// 배포 워크플로 (.github/workflows): 릴리스는 수동 실행만 (plan D17), Pages 데모는 scripts/build-demo.mjs 로 만든다.
// YAML 파서 없이 글자로만 확인한다 (의존성 없음). 파일만 읽고 아무것도 실행하지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8');

// 최상위 키 하나의 블록 (다음 최상위 키 전까지)
function topBlock(yaml, key) {
  const lines = yaml.split('\n');
  const from = lines.findIndex((l) => l === `${key}:` || l.startsWith(`${key}: `));
  assert.notEqual(from, -1, `top-level key ${key}`);
  let to = from + 1;
  while (to < lines.length && (lines[to] === '' || /^[\s#]/.test(lines[to]))) to += 1;
  return lines.slice(from, to).join('\n');
}

// 주석이 아닌 줄만
const code = (yaml) => yaml.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

// jobs: 하위 특정 잡 블록 (다음 2칸 들여쓰기 잡 전까지)
function jobBlock(jobsYaml, name) {
  const lines = jobsYaml.split('\n');
  const from = lines.findIndex((l) => l === `  ${name}:`);
  assert.notEqual(from, -1, `job ${name}`);
  let to = from + 1;
  while (to < lines.length && (lines[to] === '' || /^(?: {4}|\s*#)/.test(lines[to]))) to += 1;
  return lines.slice(from, to).join('\n');
}

// 특정 들여쓰기 키 블록
function subBlock(block, indent, key) {
  const lines = block.split('\n');
  const prefix = ' '.repeat(indent);
  const from = lines.findIndex((l) => l === `${prefix}${key}:` || l.startsWith(`${prefix}${key}: `));
  assert.notEqual(from, -1, `key ${key}`);
  let to = from + 1;
  const childRe = new RegExp(`^(?: {${indent + 2}}|\\s*#)`);
  while (to < lines.length && (lines[to] === '' || childRe.test(lines[to]))) to += 1;
  return lines.slice(from, to).join('\n');
}

function jobHeader(job) {
  const idx = job.indexOf('\n    steps:\n');
  assert.notEqual(idx, -1, 'job declares steps:');
  return job.slice(0, idx);
}

function jobSteps(job) {
  const idx = job.indexOf('\n    steps:\n');
  assert.notEqual(idx, -1, 'job declares steps:');
  return job.slice(idx + '\n    steps:\n'.length).split(/\n(?= {6}- )/);
}

test('publish.yml runs on workflow_dispatch only, with dry_run defaulting to true', () => {
  const wf = code(read('.github/workflows/publish.yml'));
  const on = topBlock(wf, 'on');
  const triggers = on.split('\n').filter((l) => /^ {2}\S/.test(l)).map((l) => l.trim());
  assert.deepEqual(triggers, ['workflow_dispatch:'], 'the only trigger');
  assert.match(on, /\n {6}dry_run:\n(?: {8}.*\n)*? {8}default: true\n/);
  assert.match(on, /\n {8}type: boolean/);
  assert.doesNotMatch(wf, /^\s*push:/m, 'no push trigger');
  assert.doesNotMatch(wf, /head_commit/, 'nothing reads a push payload');
  assert.doesNotMatch(wf, /github\.event_name/, 'nothing branches on the event name');
  assert.doesNotMatch(wf, /\[skip release\]/, 'the push-era opt-out marker is gone');
});

test('dry-run and publish jobs enforce least privilege and reviewed-tarball release order', () => {
  const raw = read('.github/workflows/publish.yml');
  const wf = code(raw);

  // Top-level permissions are strictly read-only
  const topPerms = topBlock(wf, 'permissions')
    .split('\n')
    .slice(1)
    .map((l) => l.trim())
    .filter(Boolean);
  assert.deepEqual(topPerms, ['contents: read'], 'top-level permissions are read-only');

  const jobs = topBlock(wf, 'jobs');
  const dryRun = jobBlock(jobs, 'dry-run');
  const dryHeader = jobHeader(dryRun);
  const drySteps = jobSteps(dryRun);
  const dryIndex = (text) => drySteps.findIndex((step) => step.includes(text));

  assert.doesNotMatch(dryRun, /^\s*environment:/m, 'dry-run must not attach an environment');
  assert.doesNotMatch(dryHeader, /^\s*permissions:/m, 'dry-run inherits read-only top-level permissions');
  assert.doesNotMatch(dryRun, /:\s*write\b/, 'dry-run has no write permissions');
  assert.doesNotMatch(dryRun, /npm publish/, 'dry-run never publishes to npm');
  assert.doesNotMatch(dryRun, /gh release create/, 'dry-run never creates a GitHub release');

  const dryTestAt = dryIndex('npm test');
  const dryPack = dryIndex('npm pack --json');
  const dryCheck = dryIndex('node scripts/check-release.mjs');
  assert.ok(dryTestAt >= 0 && dryTestAt < dryPack && dryPack <= dryCheck, 'dry-run runs test -> pack -> check');
  assert.match(drySteps[dryCheck], /DRY_RUN:\s*'?true'?/);
  assert.match(drySteps[dryCheck], /inputs\.expected_sha/);
  assert.match(drySteps[dryCheck], /inputs\.expected_integrity/);

  const publishJob = jobBlock(jobs, 'publish');
  const publishHeader = jobHeader(publishJob);
  const publishSteps = jobSteps(publishJob);
  const pubIndex = (text) => publishSteps.findIndex((step) => step.includes(text));

  assert.match(publishHeader, /^ {4}environment: npm-publish$/m, 'publish requires npm-publish environment');
  const pubPerms = subBlock(publishHeader, 4, 'permissions')
    .split('\n')
    .slice(1)
    .map((l) => l.trim())
    .filter(Boolean)
    .sort();
  assert.deepEqual(pubPerms, ['contents: write', 'id-token: write'], 'publish job scopes write and OIDC permissions');

  const testAt = pubIndex('npm test');
  const pack = pubIndex('npm pack --json');
  const check = pubIndex('node scripts/check-release.mjs');
  const publish = pubIndex('npm publish --provenance --access public');
  const release = pubIndex('gh release create');
  assert.ok(testAt >= 0 && testAt < pack && pack <= check && check < publish && publish < release);
  assert.match(publishSteps[check], /DRY_RUN:\s*'?false'?/);
  assert.match(publishSteps[check], /inputs\.expected_sha/);
  assert.match(publishSteps[check], /inputs\.expected_integrity/);
  assert.match(publishSteps[publish], /env -u NODE_AUTH_TOKEN -u NPM_CONFIG_USERCONFIG npm publish --provenance --access public/);
  assert.match(publishSteps[publish], /office-sim-.*tgz/);
  assert.match(publishSteps[release], /--target "\$GITHUB_SHA"/);
  assert.doesNotMatch(wf, /git (push|commit|tag|rebase)|npm version/);
  assert.doesNotMatch(raw, /NPM_TOKEN/, 'OIDC trusted publishing never references NPM_TOKEN');
  assert.equal(wf.match(/npm publish/g).length, 1);
});

test('publish.yml (D23): dry-run rehearses on any ref; protected publish runs only on refs/heads/master', () => {
  const raw = read('.github/workflows/publish.yml');
  const jobs = topBlock(code(raw), 'jobs');
  assert.deepEqual(jobs.split('\n').filter((l) => /^ {2}\S/.test(l)), ['  dry-run:', '  publish:']);

  const dryHeader = jobHeader(jobBlock(jobs, 'dry-run'));
  const pubHeader = jobHeader(jobBlock(jobs, 'publish'));
  const dryIfs = dryHeader.match(/^ {4}if: .*$/gm) ?? [];
  const pubIfs = pubHeader.match(/^ {4}if: .*$/gm) ?? [];
  assert.deepEqual(dryIfs, ['    if: inputs.dry_run != false']);
  assert.deepEqual(pubIfs, ["    if: inputs.dry_run == false && github.ref == 'refs/heads/master'"]);

  const evalIf = (line, dryRun, ref) =>
    vm.runInNewContext(line.replace(/^ {4}if: /, ''), { inputs: { dry_run: dryRun }, github: { ref } });
  const dryRuns = (dryRun, ref) => evalIf(dryIfs[0], dryRun, ref);
  const pubRuns = (dryRun, ref) => evalIf(pubIfs[0], dryRun, ref);

  const anyRefs = ['refs/heads/master', 'refs/heads/feat/x', 'refs/heads/main', 'refs/tags/v0.12.0', 'refs/pull/7/merge'];
  const nonMasterRefs = ['refs/heads/feat/x', 'refs/heads/main', 'refs/heads/master-2', 'refs/heads/x/master', 'refs/tags/master', 'refs/tags/v0.12.0', 'master', ''];

  for (const ref of anyRefs) {
    assert.equal(dryRuns(true, ref), true, `dry-run runs for dry_run=true on ${ref}`);
    assert.equal(pubRuns(true, ref), false, `publish must not run for dry_run=true on ${ref}`);
  }
  assert.equal(dryRuns(false, 'refs/heads/master'), false, 'dry-run must not run when dry_run=false on master');
  assert.equal(pubRuns(false, 'refs/heads/master'), true, 'publish runs for dry_run=false on refs/heads/master');
  for (const ref of nonMasterRefs) {
    assert.equal(dryRuns(false, ref), false, `dry-run must not run when dry_run=false on ${ref || 'no ref'}`);
    assert.equal(pubRuns(false, ref), false, `publish must not run for dry_run=false on ${ref || 'no ref'}`);
  }

  assert.doesNotMatch(jobs, /github\.ref_name|github\.head_ref|github\.base_ref/, 'the full ref is compared, not a short name');
  const header = raw.split('\nname: ')[0];
  assert.match(header, /dry_run=true[^\n]*any ref/);
  assert.match(header, /dry_run=false[^\n]*refs\/heads\/master[^\n]*npm-publish/);
  assert.doesNotMatch(header, /does not check which ref/);
});

test('pages.yml builds the demo site with scripts/build-demo.mjs on Node 24', () => {
  const wf = code(read('.github/workflows/pages.yml'));
  assert.match(wf, /run: node scripts\/build-demo\.mjs --out _site\n/);
  assert.match(wf, /uses: actions\/setup-node@[0-9a-f]{40}(?: # v\d[^\n]*)?\n\s+with:\n\s+node-version: 24\n/);
  assert.ok(wf.indexOf('actions/checkout@') < wf.indexOf('actions/setup-node@'), 'checkout first');
  assert.ok(wf.indexOf('actions/setup-node@') < wf.indexOf('node scripts/build-demo.mjs'), 'Node before the build');
  assert.ok(wf.indexOf('node scripts/build-demo.mjs') < wf.indexOf('actions/upload-pages-artifact@'), 'build before upload');
  assert.match(wf, /uses: actions\/upload-pages-artifact@[0-9a-f]{40}(?: # v\d[^\n]*)?\n\s+with:\n\s+path: _site\n/);
  assert.doesNotMatch(wf, /cp -R public|cp _site\/office\.html/, 'the bare fragment is no longer copied as index.html');
});
