import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

// The viewer's preference lives beside the private configuration. Never rewrite the keys.
export function fleetPreference(configPath) {
  const file = configPath + '.desktop-alerts';
  function read() {
    let fd;
    try {
      const st = fs.lstatSync(file);
      if (!st.isFile() || st.size > 4) throw Error('invalid preference');
      const { O_NOFOLLOW, O_RDONLY, O_NONBLOCK } = fs.constants;
      fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
      const opened = fs.fstatSync(fd);
      if (opened.ino !== st.ino || opened.dev !== st.dev ||
          (process.platform !== 'win32' && (opened.uid !== process.getuid() || opened.mode & 0o077))) {
        throw Error('unsafe preference');
      }
      const value = fs.readFileSync(fd, 'utf8').trim();
      if (!['off', 'en', 'ko'].includes(value)) throw Error('invalid preference');
      return value;
    } catch (err) {
      if (err.code === 'ENOENT') return 'off';
      throw err;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }
  function save(enabled, lang) {
    const value = enabled ? (lang === 'ko' ? 'ko' : 'en') : 'off';
    if (read() === value) return;
    const tmp = file + '.' + randomUUID();
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      try {
        fs.writeFileSync(fd, value + '\n');
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, file);
    } catch (err) {
      fs.rmSync(tmp, { force: true });
      throw err;
    }
  }
  return { read, save };
}
