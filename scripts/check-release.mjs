import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function checkRelease({ version, plugin, latest, versions, sha, master, tags, integrity, dry, expectedSha, expectedIntegrity }) {
  const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  assert.match(version, stable);
  assert.equal(plugin, version, 'Update both manifests in the release PR');
  assert.match(latest, stable);
  assert.ok(Array.isArray(versions) && versions.includes(latest), 'Incomplete registry response');
  assert.ok(!versions.includes(version), 'Already published. Verify npm and repair GitHub separately');
  assert.ok(version.localeCompare(latest, 'en', { numeric: true }) > 0, 'Version must advance latest');
  assert.equal(tags, '', 'Release tag exists');
  assert.ok(sha && integrity);
  if (dry === 'true') return;
  assert.equal(dry, 'false');
  assert.equal(sha, master, 'Master moved');
  assert.equal(sha, expectedSha, 'Repeat rehearsal on this commit');
  assert.equal(integrity, expectedIntegrity, 'Package differs from rehearsal');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = file => JSON.parse(readFileSync(file, 'utf8'));
  const git = ref => execFileSync('git', ['ls-remote', 'origin', ref], { encoding: 'utf8' }).trim();
  const { version } = read('package.json');
  const [pack] = read(process.argv[2]);
  assert.equal(pack.name, 'office-sim');
  assert.equal(pack.version, version);
  for (const path of ['bin/office-sim.mjs', 'docs/FLEET.md', 'public/js/fleet.js', 'src/fleet/transport.mjs', 'skills/office/SKILL.md']) {
    assert.ok(pack.files.some(f => f.path === path), path);
  }
  const response = await fetch('https://registry.npmjs.org/office-sim', { signal: AbortSignal.timeout(30000) });
  assert.ok(response.ok, 'Cannot verify npm registry');
  const registry = await response.json();
  const env = process.env;
  checkRelease({
    version, plugin: read('plugin/.claude-plugin/plugin.json').version,
    latest: registry['dist-tags'].latest, versions: Object.keys(registry.versions),
    sha: env.GITHUB_SHA, master: git('refs/heads/master').split(/\s/)[0],
    tags: git('refs/tags/v' + version), integrity: pack.integrity, dry: env.DRY_RUN,
    expectedSha: env.EXPECTED_SHA, expectedIntegrity: env.EXPECTED_INTEGRITY,
  });
  console.log('Release candidate', version, env.GITHUB_SHA, pack.integrity, pack.entryCount, 'files');
}
