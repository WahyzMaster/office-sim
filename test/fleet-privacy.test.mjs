import test from 'node:test';
import assert from 'node:assert/strict';
import { projector, valid } from '../src/fleet/projection.mjs';

test('local aliases, hidden projects, path formats, deduplication and strict peer validation', () => {
  const events = ['codex', 'claude-code', 'grok', 'antigravity', 'gemini-cli'].map((agent, i) => ({
    type: 'session',
    agent,
    sessionId: 'session' + i,
    project: ['/canary/docs', '\\\\canary\\Share\\test', '/canary/x@y.net', '/canary/private', 'https://canary.net/x'][i],
    title: 'canary',
    branch: 'canary',
  }));
  let push;
  const store = {
    snapshot: () => ({ events }),
    subscribe: (cb) => {
      push = (event) => cb({ event });
    },
  };
  const project = projector({ id: 'office', aliases: { docs: 'Work', private: null } }, store, {
    decorate: (events) => events,
  });
  const start = { type: 'tool_start', sessionId: 'session0', tool: 'Edit', toolUseId: 'canary', summary: 'canary' };
  push(start);
  push(start);
  push({ ...start, type: 'tool_end' });
  const snap = project();
  assert.equal(snap.sessions[0].calls, 1);
  assert.equal(snap.sessions[0].input, 900);
  assert.equal(snap.sessions[0].last, 'Edit');
  assert.deepEqual(
    snap.sessions.map((s) => s.label),
    ['Work', 'test', 'Project', 'Project', 'Project'],
  );
  assert.ok(valid(snap, 'office'));
  assert.doesNotMatch(JSON.stringify(snap), /canary|session0|private|@/);
  for (const bad of [
    { label: 'x/y' },
    { last: 'arbitrary' },
    { open: -1 },
    { id: 1 },
    { parent: {} },
    { output: Infinity },
    { title: 'raw' },
  ]) {
    assert.equal(valid({ ...snap, sessions: [{ ...snap.sessions[0], ...bad }] }, 'office'), false);
  }
});
