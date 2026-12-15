import test from 'node:test';
import assert from 'node:assert/strict';
import { projector, valid } from '../src/fleet/projection.mjs';
import { roster } from '../src/fleet/transport.mjs';
import { fleetView } from '../public/js/fleet.js';
import { displayConfig } from '../src/fleet/display.mjs';
import { machineBadges } from '../public/js/fleet-badges.js';

const id = 'b'.repeat(24);
const hosts = ['laptop', 'mini', 'travel', 'desktop'];
function source(machine, path, aliases) {
  const display = displayConfig({ sharedProjects: [{ id, label: 'Atlas', paths: [path] }] });
  const events = [path, '/different/repo'].map((project, i) =>
    ({ type: 'session', agent: 'codex', sessionId: 'same' + i, project }));
  const store = { snapshot: () => ({ events }), subscribe() {} };
  return projector({ id: machine, aliases, ...display }, store, { decorate: e => e })();
}
test('shared roots retain distinct agents, isolate equal basenames and never expose mappings', async () => {
  const samples = hosts.map((h, i) => source(h, i === 3 ? 'C:\\work\\repo' : '/work/repo'));
  for (const s of samples) {
    assert.ok(valid(s, s.id));
    assert.equal(s.sessions[0].project, id);
    assert.doesNotMatch(JSON.stringify(s), /work|Atlas|different/);
  }
  assert.notEqual(source('hidden', '/work/repo', { repo: null }).sessions[0].project, id);
  const display = displayConfig({ sharedProjects: [{ id, label: 'Atlas', paths: [] }] });
  const r = roster({ ...display, peers: samples.slice(1) }, () => samples[0], async p => p, () => 0);
  r.read();
  await new Promise(resolve => setImmediate(resolve));
  const { machines } = r.read();
  const { rows } = fleetView(machines, 0);
  assert.equal(new Set(rows.map(a => a.project)).size, 5);
  assert.equal(new Set(rows.map(a => a.id)).size, 8);
  assert.equal(rows[0].project, rows[6].project);
  assert.equal(rows[0].sharedLabel, 'Atlas');
  assert.equal(fleetView(machines, 0, 'mini').rows[0].project, rows[0].project);
  assert.equal(new Set(fleetView(samples.map(s => ({ ...s, age: 0 })), 0).rows.map(a => a.project)).size, 8);
  assert.ok(valid(samples[0], 'laptop'));
  r.close();
});
test('invalid or ambiguous mappings fail closed', () => {
  const entry = { id, paths: ['/repo'], label: 'Atlas' };
  for (const sharedProjects of [[entry, entry], [{ ...entry, id: 'secret' }], [{ ...entry, paths: ['repo'] }],
    [{ ...entry, label: '../secret' }], [entry, { ...entry, id: 'c'.repeat(24) }]]) {
    assert.throws(() => displayConfig({ sharedProjects }));
  }
  for (const badge of [{ text: '<>', color: 'blue' }, { text: 'PC', color: 'url(x)' }]) {
    assert.throws(() => displayConfig({ badges: { desktop: badge } }));
  }
});
test('badges are distinct and independent of viewer order', () => {
  const machines = ['work-a','work-b','work-c','mini'].map(id => ({ id }));
  machines[3].badge = { text: 'MINI', color: 'purple' };
  const badges = machineBadges(machines);
  assert.deepEqual(badges, machineBadges([...machines].reverse()));
  assert.equal(new Set([...badges.values()].map(b => b.text)).size, 4);
  assert.equal(badges.get('mini').text, 'MINI');
});
