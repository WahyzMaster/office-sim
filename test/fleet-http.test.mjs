import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { start } from '../src/server.mjs';
import { parseArgs } from '../src/cli-args.mjs';

test('fleet separates peer reads, guarded viewer and local controls', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'config');
  const key = randomBytes(32).toString('hex');
  const config = { id: 'mac', host: 'mac.example.ts.net', port: 0, readers: [key], peers: [] };
  fs.writeFileSync(file, JSON.stringify(config), { mode: 0o600 });
  const { fleetConfig } = parseArgs(['--fleet-config', file]);
  const opts = { root, port: 0, fleetConfig, notifyOpts: { platform: 'darwin', execFileFn: (_f, _a, _o, done) => done(null) } };
  const app = await start(opts);
  t.after(() => app.close());
  await app.ready;
  const peer = 'http://127.0.0.1:' + app.fleetPort;
  const url = peer + '/v1/snapshot';
  const headers = { authorization: 'Bearer ' + key };
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers })).status, 200);
  for (const p of ['/events', '/state', '/api/fleet/v1', '/api/fleet/alerts', '/v1/snapshot?extra']) {
    assert.equal((await fetch(peer + p, { headers })).status, 404);
  }
  const local = app.url + 'api/fleet/v1';
  assert.equal((await fetch(local, { headers: { origin: 'https://example.org' } })).status, 403);
  const result = await (await fetch(local)).json();
  assert.equal(result.machines[0].status, 'reporting');
  assert.deepEqual(result.desktopAlerts, { enabled: false, failed: false });
  const alerts = app.url + 'api/fleet/alerts';
  const post = (enabled, headers = {}) => fetch(alerts, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ enabled }),
  });
  assert.equal((await post(true, { origin: 'https://example.org' })).status, 403);
  assert.equal((await post(true, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post('yes')).status, 400);
  assert.equal((await post(true)).status, 200);
  assert.equal((await (await fetch(local)).json()).desktopAlerts.enabled, true);
  assert.equal(app.notifier.enabled, false);
  assert.equal((await (await post(false)).json()).enabled, false);
  assert.ok(!JSON.stringify(result).includes(key));
  await app.close();
  fs.writeFileSync(
    file,
    JSON.stringify({ ...config, peers: [{ id: 'pc', host: 'pc.example.ts.net', ip: '127.0.0.1', key }] }),
  );
  await assert.rejects(start(opts), /fleet/);
});

import { createRecordBuilder, toJsonl } from './fixtures/records.mjs';

test('real synthetic log reaches both summaries but local token gate still applies', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'config');
  const key = randomBytes(32).toString('hex');
  const sharedProjects = [{ id: 'd'.repeat(24), label: 'Shared', paths: ['/private/work/demo'] }];
  const badges = { self: { text: 'PC', color: 'amber' } };
  const config = { id: 'self', host: 'self.example.ts.net', port: 0, readers: [key], peers: [], sharedProjects, badges };
  fs.writeFileSync(file, JSON.stringify(config), {
    mode: 0o600,
  });
  const sessionId = 'c1a0de00-4444-4333-8444-555566667779';
  const builder = createRecordBuilder({ sessionId, cwd: '/private/work/demo', startMs: Date.now() - 1000 });
  fs.mkdirSync(path.join(root, '-private-work-demo'));
  fs.writeFileSync(
    path.join(root, '-private-work-demo', sessionId + '.jsonl'),
    toJsonl([builder.humanPrompt({ text: 'canary' })]),
  );
  const app = await start({ root, port: 0, auth: true, fleetConfig: file });
  t.after(() => app.close());
  await app.ready;
  const url = new URL('/api/fleet/v1', app.url);
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(new URL('/api/fleet/alerts', app.url), { method: 'POST' })).status, 401);
  const res = await fetch(app.url, { redirect: 'manual' });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const local = await (await fetch(url, { headers: { cookie } })).json();
  const peer = await (
    await fetch('http://127.0.0.1:' + app.fleetPort + '/v1/snapshot', { headers: { authorization: 'Bearer ' + key } })
  ).json();
  assert.equal(peer.sessions[0].label, 'demo');
  assert.equal(peer.sessions[0].input, 650);
  assert.equal(peer.sessions[0].project, sharedProjects[0].id);
  assert.equal(local.machines[0].sessions[0].sharedLabel, 'Shared');
  assert.deepEqual(local.machines[0].badge, badges.self);
  assert.doesNotMatch(JSON.stringify(peer), /Shared|amber|badge/);
  assert.doesNotMatch(JSON.stringify(local), /private|canary|c1a0de00/);
  assert.equal(local.machines[0].sessions[0].id, peer.sessions[0].id);
  assert.doesNotMatch(JSON.stringify(peer), /private|canary|c1a0de00/);
});

test('Fleet desktop alerts survive restarts and reject unsafe preference files', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-save-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'pilot.json');
  const pref = file + '.desktop-alerts';
  const config = JSON.stringify({ id: 'mac', host: 'mac.example.ts.net', readers: [], peers: [] });
  fs.writeFileSync(file, config, { mode: 0o600 });
  async function cycle(expected, enabled, status = 200) {
    const app = await start({ root, port: 0, fleetConfig: file, notifyOpts: { platform: 'darwin' } });
    try {
      await app.ready;
      const active = async () => (await (await fetch(app.url + 'api/fleet/v1')).json()).desktopAlerts.enabled;
      assert.equal(await active(), expected);
      const res = await fetch(app.url + 'api/fleet/alerts', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled, lang: 'ko' }),
      });
      assert.equal(res.status, status);
      assert.equal(await active(), status === 200 ? enabled : expected);
    } finally { await app.close(); }
  }
  await cycle(false, true);
  assert.equal(fs.readFileSync(pref, 'utf8'), 'ko\n');
  if (process.platform !== 'win32') assert.equal(fs.statSync(pref).mode & 0o077, 0);
  await cycle(true, false);
  await cycle(false, false);
  fs.writeFileSync(pref, 'bad');
  await cycle(false, true, 500);
  if (process.platform !== 'win32') {
    fs.unlinkSync(pref);
    fs.symlinkSync(file, pref);
    await cycle(false, true, 500);
    assert.ok(fs.lstatSync(pref).isSymbolicLink());
  }
  assert.equal(fs.readFileSync(file, 'utf8'), config);
});
