import test from 'node:test';
import assert from 'node:assert/strict';
import { roster } from '../src/fleet/transport.mjs';
test('simultaneous viewers share polls, stale peers expire, revocation is immediate', async () => {
  let now = 1,
    calls = 0,
    fail;
  const snapshot = (id) => ({ version: 1, id, complete: true, generation: 'a'.repeat(24), seq: now, sessions: [] });
  const r = roster(
    { id: 'self', peers: ['a', 'b', 'c'].map((id) => ({ id })) },
    () => snapshot('self'),
    async (p) => {
      calls++;
      if (p.id === 'a' && fail) throw Error(fail);
      return snapshot(p.id);
    },
    () => now,
  );
  const read = async () => {
    const x = r.read();
    await new Promise((res) => setImmediate(res));
    return x;
  };
  r.read();
  await read();
  assert.equal(calls, 3);
  assert.equal((await read()).machines.filter((m) => m.status === 'reporting').length, 4);
  fail = 'retrying';
  now += 11000;
  await read();
  assert.equal((await read()).machines[1].status, 'stale');
  fail = null;
  now += 40000;
  await read();
  assert.equal((await read()).machines[1].status, 'reporting');
  fail = 'denied';
  now += 3000;
  await read();
  assert.equal((await read()).machines[1].status, 'denied');
  r.close();
});
