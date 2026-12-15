import test from 'node:test';
import assert from 'node:assert/strict';
import { projector, valid } from '../src/fleet/projection.mjs';
import { toolStartOf } from '../src/adapters/grok/records.mjs';
import { startFields } from '../src/core/session-items.mjs';

test('Fleet distinguishes Grok plan approval from ordinary questions', () => {
  const sessionId = 'example';
  const events = [{ type: 'session', sessionId, agent: 'grok' }];
  const store = { snapshot: () => ({ events }), subscribe() {} };
  const project = projector({ id: 'one' }, store, { decorate: x => x });
  for (const [tool, wait] of [['ask_user_question', 'question'], ['exit_plan_mode', 'plan']]) {
    events[1] = { type: 'tool_start', sessionId, ...startFields(tool, toolStartOf(tool, {})).fields };
    assert.equal(project().sessions[0].wait, wait);
  }
});

test('Fleet ignores nonblocking plan exits and asynchronous input requests', () => {
  const events = [
    { type: 'session', sessionId: 'a', agent: 'antigravity' },
    { type: 'tool_start', sessionId: 'a', toolUseId: 'x', tool: 'exit_plan_mode', room: 'meeting' },
    { type: 'session', sessionId: 'b', agent: 'codex' },
    { type: 'tool_start', sessionId: 'b', toolUseId: 'y', tool: 'request_user_input_async', room: 'desk', question: 'Q' },
  ];
  const store = { snapshot: () => ({ events }), subscribe() {} };
  const project = projector({ id: 'one' }, store, { decorate: x => x });
  assert.deepEqual(project().sessions.map(s => s.wait), [null, null]);
});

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

import { CodexSession } from '../src/adapters/codex/session.mjs';
import { createCodexBuilder, CODEX_THREAD, CODEX_CHILD, NEW_VERSION } from './fixtures/codex.mjs';

test('discarded Codex fork history contributes no parent tool calls or tokens', () => {
  const id = 'codex-' + CODEX_CHILD;
  const events = [];
  const store = { snapshot: () => ({ events }), subscribe() {} };
  const project = projector({ id: 'one' }, store, { decorate: (x) => x });
  const child = new CodexSession({ id, now: () => Date.parse('2026-10-20T09:00:00.000Z'), kind: 'sub', parentId: 'codex-' + CODEX_THREAD, onHistory: store.historyObserver(id) });
  const p = createCodexBuilder({ threadId: CODEX_THREAD, cliVersion: NEW_VERSION });
  const c = createCodexBuilder({ threadId: CODEX_CHILD, cliVersion: NEW_VERSION });
  const inherited = [p.sessionMeta(), p.taskStarted(), p.exec('await tools.exec_command({ cmd: "pwd" });'), p.spawnAgent()];
  const meta = c.sessionMeta({ sub: { parent: CODEX_THREAD, role: 'explorer' }, historyStart: inherited.length + 1 });
  for (const record of [meta, ...c.inherit(inherited)].flat()) child.apply(record, { replay: true });
  child.idle(Date.parse('2026-10-20T09:00:00.000Z'));
  events.push(...child.snapshotEvents());
  const row = project().sessions[0];
  assert.equal(row.calls ?? 0, 0);
  assert.equal(row.input ?? 0, 0);
  assert.equal(row.last, null);
});
