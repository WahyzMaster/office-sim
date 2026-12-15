import assert from 'node:assert/strict';
import test from 'node:test';
import { fleetView } from '../public/js/fleet.js';

test('duplicate IDs on two machines remain distinct and expire independently', () => {
  const row = { id: 'same', project: 'repo', label: 'demo', agent: 'codex', wait: 'question', age: 100, open: 1 };
  const machines = ['a', 'b'].map((id, i) => ({ id, generation: 'g', age: i * 9000, status: 'reporting', sessions: [row] }));
  const all = fleetView(machines, 0);
  assert.equal(all.rows.length, 2);
  assert.equal(new Set(all.rows.map((a) => a.id)).size, 2);
  assert.equal(all.rows[0].state, 'question');
  assert.equal(fleetView(machines, 1000).rows.length, 1);
  assert.equal(fleetView(machines, 0, 'a', 'grok').rows.length, 0);
  assert.equal(fleetView(machines, 0, 'b').rows.length, 1);
  assert.equal(fleetView(machines, 10000).rows.length, 0);
});
