import { displayConfig, decorateMachines } from './display.mjs';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { isIPv4 } from 'node:net';
import { timingSafeEqual } from 'node:crypto';
import { projector, valid } from './projection.mjs';

const route = '/v1/snapshot';
const limit = 512 * 1024;
const unique = (list) => new Set(list).size === list.length;

export function readConfig(file) {
  let fd;
  try {
    const before = fs.lstatSync(file);
    if (!before.isFile() || before.size > 65536) throw Error();
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (
      !st.isFile() ||
      st.ino !== before.ino ||
      st.dev !== before.dev ||
      (process.platform !== 'win32' && (st.mode & 0o077 || st.uid !== process.getuid()))
    )
      throw Error();
    const c = JSON.parse(fs.readFileSync(fd, 'utf8'));
    const { peers, readers, port = 4748 } = c;
    if (
      !Array.isArray(peers) ||
      peers.length > 16 ||
      !Array.isArray(readers) ||
      readers.length > 16 ||
      !Number.isInteger(port) ||
      port < 0 ||
      port > 65535 ||
      (c.aliases !== undefined && (!c.aliases || typeof c.aliases !== 'object' || Array.isArray(c.aliases)))
    )
      throw Error();
    const all = [c, ...peers];
    const keys = [...readers, ...peers.map((p) => p.key)];
    if (
      !unique(keys) ||
      !keys.every((k) => typeof k === 'string' && /^[a-f0-9]{64}$/.test(k)) ||
      !unique(all.map((p) => p.id)) ||
      !unique(all.map((p) => p.host)) ||
      !unique(peers.map((p) => p.ip))
    )
      throw Error();
    for (const p of all) {
      if (
        typeof p.id !== 'string' ||
        !/^[a-z0-9][a-z0-9-]{0,30}$/.test(p.id) ||
        typeof p.host !== 'string' ||
        !/^[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.ts\.net$/.test(p.host) ||
        p.host.split('.')[1] !== c.host.split('.')[1]
      )
        throw Error();
    }
    for (const p of peers) {
      if (!isIPv4(p.ip) || !/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(p.ip)) throw Error();
    }
    return { ...c, port, ...displayConfig(c) };
  } catch {
    throw Error(
      'Invalid fleet config. Check private file permissions, machine IDs, tailnet hosts, addresses, unique keys, shared projects and badges.',
    );
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// Connect to the pinned address. TLS SNI and certificate checks use the enrolled DNS name.
export function requestPeer(peer, signal) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      {
        hostname: peer.ip,
        servername: peer.host,
        port: 8443,
        path: route,
        agent: false,
        signal,
        rejectUnauthorized: true,
        headers: { host: peer.host + ':8443', authorization: 'Bearer ' + peer.key },
      },
      (res) => {
        if (res.statusCode !== 200) {
          reject(Error([401, 403].includes(res.statusCode) ? 'denied' : 'incompatible'));
          res.destroy();
          return;
        }
        const parts = [];
        let size = 0;
        res.on('error', reject);
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > limit) res.destroy(Error('incompatible'));
          else parts.push(chunk);
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(parts).toString('utf8')));
          } catch {
            reject(Error('incompatible'));
          }
        });
      },
    );
    const timer = setTimeout(() => req.destroy(Error('timeout')), 1500);
    req.on('error', reject).on('close', () => clearTimeout(timer));
  });
}

export function roster(config, sample, request = requestPeer, now = Date.now) {
  const controller = new AbortController();
  const slots = config.peers.map((peer) => ({ peer, status: 'connecting', next: 0, failures: 0 }));
  async function refresh(slot) {
    slot.busy = true;
    try {
      const s = await request(slot.peer, controller.signal);
      if (!valid(s, slot.peer.id)) throw Error('incompatible');
      if (!s.complete) throw Error('incomplete');
      if (slot.data?.generation === s.generation && slot.data.seq >= s.seq) throw Error('retrying');
      Object.assign(slot, { data: s, status: 'reporting', received: now(), failures: 0 });
    } catch (err) {
      const hard = ['denied', 'incompatible', 'incomplete'].includes(err.message);
      slot.status = hard ? err.message : 'retrying';
      if (hard) slot.data = null;
      slot.next = now() + Math.min(30000, 2000 * 2 ** slot.failures++) + Math.random() * 300;
    } finally {
      slot.busy = false;
    }
  }
  function read() {
    const local = sample();
    const machines = [{ ...local, status: local.complete ? 'reporting' : 'incomplete', age: 0 }];
    for (const slot of slots) {
      const time = now();
      if (!slot.busy && time >= slot.next) {
        slot.next = time + 1900;
        void refresh(slot);
      }
      const age = slot.received == null ? null : time - slot.received;
      const stale = slot.data && (age >= 10000 || age < 0);
      machines.push({
        id: slot.peer.id,
        status: stale ? 'stale' : slot.status,
        age,
        generation: slot.data?.generation,
        sessions: stale ? [] : (slot.data?.sessions ?? []),
      });
    }
    return { machines: decorateMachines(config, machines) };
  }
  return { read, close: () => controller.abort() };
}

export function readerHealthy({ runner }) {
  if (runner.scanErr || runner.attachErrors?.size) return false;
  for (const file of runner.files.values()) if (file.pollErrors) return false;
  return true;
}

export function createFleet(config, store, hooks, ready) {
  const project = projector(config, store, hooks, ready);
  function sample() {
    const snapshot = project();
    return valid(snapshot, config.id) ? snapshot : { ...snapshot, complete: false, sessions: [] };
  }
  const viewer = roster(config, sample);
  const keys = config.readers.map((k) => Buffer.from('Bearer ' + k));
  const server = http.createServer({ headersTimeout: 5000, requestTimeout: 5000 }, (req, res) => {
    const deny = (code) => res.writeHead(code, { 'cache-control': 'no-store' }).end();
    if (req.url !== route || req.method !== 'GET') return deny(404);
    const hosts = [config.host + ':8443', '127.0.0.1:' + server.address().port];
    if (!hosts.includes(req.headers.host) || req.headers.origin !== undefined || req.headers['sec-fetch-site'])
      return deny(403);
    const auth = Buffer.from(req.headers.authorization ?? '');
    if (!keys.some((k) => auth.length === k.length && timingSafeEqual(k, auth))) return deny(401);
    try {
      const body = JSON.stringify(sample());
      if (Buffer.byteLength(body) > limit) return deny(503);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(body);
    } catch {
      deny(503);
    }
  });
  return {
    read: viewer.read,
    async listen() {
      if (!keys.length) return null;
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, '127.0.0.1', resolve);
      });
      return server.address().port;
    },
    close() {
      viewer.close();
      server.close();
      server.closeAllConnections();
    },
  };
}
