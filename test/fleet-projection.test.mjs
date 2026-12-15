import test from 'node:test';
import assert from 'node:assert/strict';
import { projector, valid } from '../src/fleet/projection.mjs';

test('fleet keeps safe basenames and approval state without exposing transcript data', () => {
  const events = [
    { type: 'session', sessionId: 'private', agent: 'codex', title: 'private', project: 'C:\\private\\client' },
    { type: 'tool_start', sessionId: 'private', toolUseId: 'private', tool: 'mcp__private', summary: 'private' },
    { type: 'tool_wait', sessionId: 'private', toolUseId: 'private', waiting: true },
  ];
  const store = { snapshot: () => ({ events }), subscribe: () => {} };
  const project = projector({ id: 'one' }, store, { decorate: (x) => x });
  const snap = project();
  assert.equal(snap.sessions[0].label, 'client');
  assert.equal(snap.sessions[0].wait, 'permission');
  assert.equal(snap.sessions[0].calls, 1);
  assert.doesNotMatch(JSON.stringify(snap), /private/);
  assert.ok(valid(snap, 'one'));
  assert.equal(valid({ ...snap, extra: true }, 'one'), false);
});
