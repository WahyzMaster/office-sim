import { safeLabel } from './projection.mjs';

// Never serialize the private root map. Only a configured opaque ID replaces the
// per-process project hash, keeping the v1 snapshot readable by older viewers.
export function displayConfig({ sharedProjects = [], badges = {} }) {
  const roots = new Map();
  const labels = new Map();
  if (!Array.isArray(sharedProjects)) throw Error();
  for (const { id, label, paths } of sharedProjects) {
    if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id) || labels.has(id) ||
        !safeLabel(label) || !Array.isArray(paths)) throw Error();
    labels.set(id, label);
    for (const path of paths) {
      if (typeof path !== 'string' || !/^(?:\/|[a-z]:[\\/]|\\\\).+/i.test(path) ||
          /[\0\r\n]/.test(path) || roots.has(path)) throw Error();
      roots.set(path, id);
    }
  }
  if (!badges || typeof badges !== 'object' || Array.isArray(badges)) throw Error();
  const chips = new Map();
  const used = new Set();
  for (const [machine, { text, color }] of Object.entries(badges)) {
    if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(machine) ||
        typeof text !== 'string' || !/^[A-Z0-9]{1,5}$/.test(text) || used.has(text) ||
        !['blue', 'purple', 'teal', 'amber'].includes(color)) throw Error();
    used.add(text);
    chips.set(machine, { text, color });
  }
  return { roots, labels, chips };
}

export function decorateMachines(config, machines) {
  for (const m of machines) {
    const badge = config.chips?.get(m.id);
    if (badge) m.badge = badge;
    if (config.labels?.size) {
      m.sessions = m.sessions.map(s => {
        const sharedLabel = config.labels.get(s.project);
        return sharedLabel ? { ...s, sharedLabel } : s;
      });
    }
  }
  return machines;
}
