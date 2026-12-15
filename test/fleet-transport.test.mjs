import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { PassThrough } from 'node:stream';
import * as fleet from '../src/fleet/transport.mjs';

test('a poll failure invalidates a source until the reader recovers', () => {
  const file = { pollErrors: 0 };
  const entry = { runner: { files: new Map([['log', file]]) } };
  assert.equal(fleet.readerHealthy(entry), true);
  file.pollErrors++;
  assert.equal(fleet.readerHealthy(entry), false);
  file.pollErrors = 0;
  assert.equal(fleet.readerHealthy(entry), true);
});

test('peer client pins address and name, limits bytes and times out', async (t) => {
  const peer = { ip: '100.64.0.1', host: 'mac.example.ts.net', key: 'a'.repeat(64) };
  let reply;
  t.mock.method(https, 'get', (opts, callback) => {
    assert.equal(opts.hostname, peer.ip);
    assert.equal(opts.servername, peer.host);
    assert.equal(opts.headers.host, peer.host + ':8443');
    assert.equal(opts.headers.authorization, 'Bearer ' + peer.key);
    assert.equal(opts.rejectUnauthorized, true);
    assert.equal(opts.path, '/v1/snapshot');
    reply = new PassThrough();
    reply.statusCode = 200;
    callback(reply);
    const req = new PassThrough();
    reply.once('close', () => req.destroy());
    return req;
  });
  const good = fleet.requestPeer(peer);
  reply.end('{"ok":true}');
  assert.deepEqual(await good, { ok: true });
  const large = fleet.requestPeer(peer);
  reply.end(Buffer.alloc(512 * 1024 + 1));
  await assert.rejects(large, /incompatible/);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stalled = fleet.requestPeer(peer);
  t.mock.timers.tick(1500);
  await assert.rejects(stalled, /timeout/);
});
