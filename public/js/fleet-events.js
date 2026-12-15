// Shared by the browser and the local desktop alert loop. Keep this module free of UI dependencies.
export function fleetView(machines, elapsed, machine = '', provider = '') {
  const rows = [];
  const sources = machines.map((m) => {
    const age = m.age == null ? null : m.age + elapsed;
    const expired = age != null && (age >= 10000 || age < 0);
    const status = expired && ['reporting', 'retrying'].includes(m.status) ? 'stale' : m.status;
    if (age != null && !expired && ['reporting', 'retrying'].includes(status ?? 'reporting') && (!machine || m.id === machine)) {
      const prefix = m.id + ':' + m.generation + ':';
      for (const s of m.sessions) {
        if (provider && s.agent !== provider) continue;
        const state =
          s.wait || (s.open || (s.age != null && s.age + age < 30000) ? 'working' : s.age == null ? 'unknown' : 'idle');
        rows.push({
          ...s,
          state,
          reportAge: age,
          machine: m.id,
          id: prefix + s.id,
          parent: s.parent && prefix + s.parent,
          project: s.sharedLabel ? 'shared:' + s.project : prefix + s.project,
        });
      }
    }
    return { id: m.id, generation: m.generation, status, age };
  });
  return { sources, rows };
}

export function changesSince(prev, row) {
  if (!prev || prev.id !== row.id || (prev.calls != null && row.calls != null && prev.calls > row.calls)) return [];
  const changes = [];
  if (prev.wait !== row.wait) changes.push(row.wait || 'cleared');
  if (prev.calls != null && row.calls > prev.calls) changes.push(row.calls - prev.calls);
  else if (prev.open !== row.open && prev.wait === row.wait) changes.push(row.open ? 'working' : 'closed');
  return changes;
}

// A healthy, empty report establishes a baseline too. A new machine generation starts silently.
export function observeFleet(previous, machines, rows, emit) {
  const sources = new Map(machines.filter(m => m.status === 'reporting' && m.age != null).map(m => [m.id, m.generation]));
  const live = new Map();
  for (const row of rows) {
    if (!sources.has(row.machine)) continue;
    live.set(row.id, row);
    if (!previous?.sources.has(row.machine) || previous.sources.get(row.machine) !== sources.get(row.machine)) continue;
    const before = previous.live.get(row.id);
    const changes = before ? changesSince(before, row) : row.wait ? [row.wait] : [];
    for (const change of changes) emit(row, change);
  }
  return {sources, live};
}
