import '../scripts/fake-root-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFleetAlerts } from '../src/fleet/alerts.mjs';
import { SystemNotifier } from '../src/system-notify.mjs';

function setup(t) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const sent = [];
  const machines = ['here', 'there', 'other'].map(id => ({
    id, status: 'reporting', age: 0, generation: 'first', sessions: [],
  }));
  const row = (wait, id = 'secretSession') => ({ id, project: 'privateProject', label: 'sensitive', wait });
  let error = null;
  const notifier = new SystemNotifier({
    platform: 'darwin',
    execFileFn: (_, args, opts, done) => { sent.push(args.slice(-4)); done(error); },
  });
  const ctl = createFleetAlerts(() => ({ machines }), notifier);
  t.after(() => ctl.configure(false));
  const tick = async () => {
    t.mock.timers.tick(2000);
    await Promise.resolve();
  };
  return { machines, ctl, sent, notifier, row, tick, fail: value => { error = value; } };
}

test('Fleet desktop alerts run once per batch without a viewer and never include project details', async t => {
  const { machines: [here, there, other], ctl, sent, row, tick } = setup(t);
  here.sessions = [row('question')];
  await tick();
  assert.deepEqual(ctl.status(), { enabled: false, failed: false });
  ctl.configure(true, 'en');
  await tick();
  assert.equal(sent.length, 0, 'existing waits do not alert');
  there.sessions = [row('permission')];
  other.sessions = [row('plan')];
  ctl.configure(true, 'en');
  await tick();
  await tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0][0], /2 new requests/);
  assert.doesNotMatch(JSON.stringify(sent), /secretSession|sensitive|privateProject|there|other/);
  here.sessions = [row(null)];
  await tick();
  here.sessions = [row('question')];
  await tick();
  assert.equal(sent.length, 2);
  ctl.configure(false);
  other.sessions.push(row('question', 'more'));
  await tick();
  assert.equal(sent.length, 2);
});

test('Fleet desktop alerts respect Local delivery and recover after a failed native command', async t => {
  const { machines: [here, peer], ctl, sent, notifier, row, tick, fail } = setup(t);
  notifier.configure({ enabled: true, categories: ['ask'] });
  ctl.configure(true, 'ko');
  here.sessions = [row('permission')];
  await tick();
  assert.equal(sent.length, 0, 'Local native ask channel already covers this wait');
  fail(Error('unavailable'));
  peer.sessions = [row('question')];
  await tick();
  assert.equal(ctl.status().failed, true);
  assert.equal(notifier.nativeOk, null, 'Fleet does not change Local status');
  fail(null);
  notifier.configure({ categories: ['done'] });
  here.sessions.push(row('plan', 'another'));
  await tick();
  assert.deepEqual(ctl.status(), { enabled: true, failed: false });
  assert.equal(sent.length, 2);
  assert.match(sent[1][0], /새 요청 1건/);
});

test('first report, recovery and a new generation are silent for native Fleet alerts', async t => {
  const { machines: [, peer], ctl, sent, row, tick } = setup(t);
  peer.status = 'connecting';
  ctl.configure(true);
  peer.status = 'reporting';
  peer.sessions = [row('question')];
  await tick();
  peer.age = 10000;
  await tick();
  peer.age = 0;
  peer.sessions.push(row('plan', 'new'));
  await tick();
  peer.generation = 'new';
  await tick();
  assert.deepEqual(sent, []);
});
