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

test('publish only the reviewed tarball, then release the same commit without pushing master', () => {
  const wf = code(read('.github/workflows/publish.yml'));
  const steps = topBlock(wf, 'jobs').split(/\n(?= {6}- )/).slice(1);
  const index = text => steps.findIndex(step => step.includes(text));
  const testAt = index('npm test');
  const pack = index('npm pack --json');
  const check = index('node scripts/check-release.mjs');
  const publish = index('npm publish --provenance --access public');
  const release = index('gh release create');
  assert.ok(testAt >= 0 && testAt < pack && pack <= check && check < publish && publish < release);
  for (const i of [publish, release]) assert.match(steps[i], /\n {8}if: inputs\.dry_run == false\n/);
  assert.match(steps[check], /inputs.expected_sha/);
  assert.match(steps[check], /inputs.expected_integrity/);
  assert.match(steps[publish], /office-sim-.*tgz/);
  assert.match(steps[release], /--target "\$GITHUB_SHA"/);
  assert.doesNotMatch(wf, /git (push|commit|tag|rebase)|npm version/);
  assert.equal(wf.match(/npm publish/g).length, 1);
});

test('publish.yml (D23): a real release runs only on refs/heads/master; a dry run may run on any ref', () => {
  const raw = read('.github/workflows/publish.yml');
  const jobs = topBlock(code(raw), 'jobs');
  // one job, one job-level condition, written before the steps
  assert.deepEqual(jobs.split('\n').filter((l) => /^ {2}\S/.test(l)), ['  publish:']);
  const jobIfs = jobs.match(/^ {4}if: .*$/gm) ?? [];
  assert.deepEqual(jobIfs, ["    if: inputs.dry_run != false || github.ref == 'refs/heads/master'"]);
  assert.ok(jobs.indexOf(jobIfs[0]) < jobs.indexOf('\n    steps:\n'), 'the condition is on the job, not on a step');
  // the condition is the complement of the step gate (inputs.dry_run == false) unless the ref is master: evaluated
  // here as written (the operators and quoting it uses read the same in JavaScript)
  const expr = jobIfs[0].replace(/^ {4}if: /, '');
  const runs = (dryRun, ref) => vm.runInNewContext(expr, { inputs: { dry_run: dryRun }, github: { ref } });
  for (const ref of ['refs/heads/master', 'refs/heads/feat/x', 'refs/heads/main', 'refs/tags/v0.12.0', 'refs/pull/7/merge']) {
    assert.equal(runs(true, ref), true, `a dry run on ${ref}`);
  }
  assert.equal(runs(false, 'refs/heads/master'), true, 'a real release on master');
  for (const ref of ['refs/heads/feat/x', 'refs/heads/main', 'refs/heads/master-2', 'refs/heads/x/master', 'refs/tags/master', 'refs/tags/v0.12.0', 'master', '']) {
    assert.equal(runs(false, ref), false, `a real release on ${ref || 'no ref'} must not run`);
  }
  // so no publishing step can run off master: each is gated on dry_run == false, which the job allows only there
  assert.doesNotMatch(jobs, /github\.ref_name|github\.head_ref|github\.base_ref/, 'the full ref is compared, not a short name');
  // the header says so, and no longer says the ref is not checked
  const header = raw.split('\nname: ')[0];
  assert.match(header, /dry_run=false[^\n]*\n?[^\n]*refs\/heads\/master/);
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
