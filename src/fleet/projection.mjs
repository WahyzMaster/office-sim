import { createHmac, randomBytes } from 'node:crypto';
import { cleanText } from '../summarize.mjs';
import { SessionRecapTracker } from '../session-recap.mjs';
import { isBlockingAskToolStart } from '../../public/js/blocking-ask.js';

const providers = ['codex', 'claude-code', 'grok', 'antigravity', 'gemini-cli'];
const tools = [
  'Read',
  'Edit',
  'Write',
  'Bash',
  'Grep',
  'Glob',
  'WebSearch',
  'WebFetch',
  'Agent',
  'AskUserQuestion',
  'ExitPlanMode',
  'MCP',
  'Tool',
];
const categories = new Map([
  ['exec_command', 'Bash'],
  ['run_command', 'Bash'],
  ['read_file', 'Read'],
  ['view_file', 'Read'],
  ['write_to_file', 'Write'],
  ['write_file', 'Write'],
  ['apply_patch', 'Edit'],
  ['replace_file_content', 'Edit'],
  ['search_file', 'Grep'],
  ['list_dir', 'Glob'],
  ['search_web', 'WebSearch'],
]);
function tool(name) {
  const category = categories.get(name);
  if (category) return category;
  return tools.includes(name) ? name : /^mcp__/i.test(name) ? 'MCP' : 'Tool';
}
export function safeLabel(value) {
  return (
    typeof value === 'string' &&
    /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,47}$/u.test(value) &&
    !/(?:secret|password|api.key|token|^sk-|^gh[pousr]_|^[\da-f-]{24,}$)/i.test(value) &&
    cleanText(value, 48) === value
  );
}

const exact = (o, keys) =>
  !!o &&
  typeof o === 'object' &&
  !Array.isArray(o) &&
  Object.keys(o).length === keys.length &&
  keys.every((k) => Object.hasOwn(o, k));
const opaque = (x) => typeof x === 'string' && /^[a-f0-9]{24}$/.test(x);
const count = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12;
const fields = 'id parent sub project label agent age wait open last calls input output'.split(' ');

export function valid(s, id) {
  if (
    !exact(s, ['version', 'id', 'generation', 'seq', 'complete', 'sessions']) ||
    s.version !== 1 ||
    s.id !== id ||
    !opaque(s.generation) ||
    !count(s.seq) ||
    typeof s.complete !== 'boolean' ||
    !Array.isArray(s.sessions) ||
    s.sessions.length > 500
  )
    return false;
  const seen = new Set();
  for (const a of s.sessions) {
    if (
      !exact(a, fields) ||
      !opaque(a.id) ||
      seen.has(a.id) ||
      !opaque(a.project) ||
      (a.parent !== null && !seen.has(a.parent)) ||
      typeof a.sub !== 'boolean' ||
      !safeLabel(a.label) ||
      !providers.includes(a.agent) ||
      !(a.age === null || count(a.age)) ||
      ![null, 'question', 'plan', 'permission'].includes(a.wait) ||
      !count(a.open) ||
      !(a.last === null || tools.includes(a.last)) ||
      ![a.input, a.output, a.calls].every((x) => x === null || count(x))
    )
      return false;
    seen.add(a.id);
  }
  return true;
}

// Only structured fields cross this boundary. Never spread a transcript event or recap.
export function projector(config, store, hooks, ready = () => true) {
  const salt = randomBytes(32);
  const key = (...parts) => createHmac('sha256', salt).update(JSON.stringify(parts)).digest('hex').slice(0, 24);
  const metrics = new SessionRecapTracker();
  function observe(ev) {
    const rec = metrics.ensure(ev.sessionId);
    if (!rec) return;
    if (ev.type === 'tool_start') {
      rec.openIds ??= new Set();
      if (rec.openIds.has(ev.toolUseId)) return;
      if (rec.openIds.size >= 2048) return;
      rec.openIds.add(ev.toolUseId);
      rec.last = tool(ev.tool);
    }
    if (ev.type === 'tool_end') rec.openIds?.delete(ev.toolUseId);
    metrics.observeEvent({
      type: ev.type,
      sessionId: ev.sessionId,
      tool: rec.last,
      text: ev.type === 'say' ? ev.text : undefined,
      kind: ev.kind,
    });
  }
  // Initial reads build session state silently. Count those events without publishing them.
  // On a reattach the transcript is read from the beginning, so start its totals over.
  store.historyObserver = (id) => {
    const history = (ev) => {
      if (ev.sessionId === id) observe(ev);
    };
    history.reset = () => metrics.sessions.delete(id);
    history.reset();
    return history;
  };
  store.snapshot().events.forEach(observe);
  store.subscribe(({ event }) => observe(event));
  let seq = 0;
  return () => {
    const sessions = new Map();
    const t = Date.now();
    for (const e of hooks.decorate(store.snapshot().events)) {
      const sid = e.sessionId;
      if (e.type === 'session') {
        const rec = metrics.sessions.get(sid);
        const project = e.project || e.projectLabel || '';
        const base = project.split(/[\\/]/).filter(Boolean).pop();
        const label = Object.hasOwn(config.aliases ?? {}, base) ? config.aliases[base] : base;
        const last = store.byChar?.get(sid)?.state.lastActivityMs;
        sessions.set(sid, {
          id: key('session', sid),
          parent: sessions.get(e.parentSessionId)?.id ?? null,
          sub: !!e.isSubagent,
          project: (label !== null && e.project && config.roots?.get(e.project)) || key('project', project),
          label: safeLabel(label) && !project.includes('://') ? label : 'Project',
          agent: e.agent,
          age: last > 0 ? Math.min(1e12, Math.max(0, Math.round(t - last))) : null,
          wait: null,
          open: 0,
          last: rec?.last ?? null,
          calls: rec?.toolCalls ?? null,
          input: rec?.estimatedInputTokens ?? null,
          output: rec?.estimatedOutputTokens ?? null,
        });
      }
      const row = sessions.get(sid);
      if (!row) continue;
      if (e.type === 'tool_start') {
        row.open++;
        if (isBlockingAskToolStart(e)) {
          row.wait = e.tool === 'ExitPlanMode' || e.tool === 'exit_plan_mode' ? 'plan' : 'question';
        }
      }
      if (e.type === 'tool_wait' && e.waiting) row.wait = 'permission';
    }
    const complete = ready() && sessions.size <= 500;
    return {
      version: 1,
      id: config.id,
      generation: key('generation'),
      seq: ++seq,
      complete,
      sessions: complete ? [...sessions.values()] : [],
    };
  };
}
