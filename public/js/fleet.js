import { machineBadges, machineChip, tagCharacters } from './fleet-badges.js';
import { fleetStyle } from './fleet-style.js';
import { setLlmFilter } from './rooms.js';

const names = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  grok: 'Grok',
  antigravity: 'Antigravity',
  'gemini-cli': 'Gemini CLI',
};

export function fleetView(machines, elapsed, machine = '', provider = '') {
  const rows = [];
  const sources = machines.map((m) => {
    const age = m.age == null ? null : m.age + elapsed;
    const expired = age != null && (age >= 10000 || age < 0);
    const status = expired && ['reporting', 'retrying'].includes(m.status) ? 'stale' : m.status;
    if (!expired && (!machine || m.id === machine)) {
      const prefix = m.id + ':' + m.generation + ':';
      for (const s of m.sessions) {
        if (provider && s.agent !== provider) continue;
        const state =
          s.wait || (s.open || (s.age != null && s.age + age < 30000) ? 'working' : s.age == null ? 'unknown' : 'idle');
        rows.push({
          ...s,
          state,
          machine: m.id,
          id: prefix + s.id,
          parent: s.parent && prefix + s.parent,
          project: s.sharedLabel ? 'shared:' + s.project : prefix + s.project,
        });
      }
    }
    return { id: m.id, status, age };
  });
  return { sources, rows };
}

const create = (tag, parent, text = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
};

export function installFleet(office, hud) {
  const root = document.getElementById('hud');
  create('style', document.head, fleetStyle);
  root.classList.add('fleet');
  hud.llmFilter = setLlmFilter('all');
  const tr = (en, ko) => (hud.lang === 'ko' ? ko : en);
  const states = () => ({
    connecting: tr('Connecting', '연결 중'),
    reporting: tr('Reporting', '수신 중'),
    stale: tr('No recent report', '수신 중단'),
    denied: tr('Access denied', '접근 거부'),
    retrying: tr('Retrying', '재시도 중'),
    incomplete: tr('Incomplete', '불완전'),
    incompatible: tr('Invalid report', '형식 오류'),
    question: tr('Question', '질문'),
    permission: tr('Permission', '권한 승인'),
    plan: tr('Plan approval', '계획 승인'),
    working: tr('Working', '작업 중'),
    idle: tr('Idle', '대기 중'),
    unknown: tr('Unknown', '알 수 없음'),
  });
  const bar = hud.el.source.parentElement;
  const toggle = create('button', bar);
  toggle.id = 'fleet-toggle';
  bar.prepend(toggle);
  const machine = create('select', bar);
  const provider = create('select', bar);
  const local = create('button', bar);
  provider.id = 'fleet-provider';
  machine.id = 'fleet-machine';
  const panel = create('section', root);
  panel.id = 'fleet-panel';
  panel.className = 'panel';
  const heading = create('h2', panel);
  const summary = create('p', panel);
  const details = create('p', panel);
  details.tabIndex = -1;
  const roster = create('div', panel);
  const agents = create('div', panel);
  toggle.setAttribute('aria-controls', panel.id);
  const announcement = create('span', bar);
  announcement.className = 'fleet-status';
  announcement.setAttribute('role', 'status');
  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }
  show(true);
  toggle.onclick = () => show(panel.hidden);
  local.onclick = () => location.replace(location.pathname + location.search + '#local');
  const options = (select, items) => {
    const old = select.value;
    select.replaceChildren(...items.map(([v, label]) => new Option(label, v)));
    select.value = items.some(([v]) => v === old) ? old : '';
    select.setAttribute('aria-label', items[0][1]);
  };
  let data = [],
    received = Date.now(),
    problem = '',
    lastScene,
    lastList,
    lastOptions,
    selected;
  function stats(rows) {
    const sum = (field) =>
      rows.some((a) => a[field] == null) ? '—' : rows.reduce((n, a) => n + a[field], 0).toLocaleString();
    return (
      sum('calls') +
      tr(' calls · est. tokens ', '회 호출 · 토큰 추정 ') +
      sum('input') +
      tr(' in / ', ' 입력 / ') +
      sum('output') +
      tr(' out', ' 출력')
    );
  }
  let badges = new Map();
  function reconcile(rows) {
    const events = [];
    for (const a of rows) {
      const sessionId = a.id;
      const title = a.machine + ' · ' + a.label;
      events.push({
        type: 'session',
        sessionId,
        agent: a.agent,
        title,
        isSubagent: a.sub,
        project: a.project,
        projectLabel: a.sharedLabel || a.label + ' · ' + a.machine,
        parentSessionId: a.parent,
        agentType: names[a.agent],
      });
      if (a.wait || a.open) {
        const tool = a.wait ? 'AskUserQuestion' : a.last || 'Tool';
        events.push({
          type: 'tool_start',
          sessionId,
          tool,
          toolUseId: sessionId + ':' + (a.wait || tool),
          room: a.wait ? 'desk' : undefined,
          question: a.wait && states()[a.wait],
        });
      }
    }
    const scene = JSON.stringify(events);
    if (lastScene === scene) return;
    lastScene = scene;
    const ids = new Set(rows.map((r) => r.id));
    for (const a of [...office.agents.values()]) if (!ids.has(a.id)) office.removeAgent(a);
    office.applySnapshot(events);
    office.pruneEmptyFloors(0);
    tagCharacters(office, rows, badges);
    hud.floorStats(office);
  }
  function render() {
    const elapsed = Date.now() - received;
    const key = hud.lang + JSON.stringify(data.map(m => [m.id, m.badge]));
    if (key !== lastOptions) {
      badges = machineBadges(data);
      lastScene = undefined;
      options(machine, [['', tr('All machines', '모든 기기')], ...data.map((m) => [m.id, m.id])]);
      options(provider, [['', tr('All agents', '모든 에이전트')], ...Object.entries(names)]);
      lastOptions = key;
    }
    const { sources, rows } = fleetView(data, elapsed, machine.value, provider.value);
    const labels = states();
    const count = sources.filter((m) => m.status === 'reporting').length;
    const status = sources.map((m) => m.id + ' ' + labels[m.status]).join(', ');
    if (status !== announcement.textContent) announcement.textContent = status;
    const text = tr('Fleet ', '기기 ') + count + '/' + sources.length + tr(' reporting', ' 수신 중');
    if (toggle.textContent !== text) toggle.textContent = text;
    local.textContent = tr('Local', '로컬');
    hud.el.sub.textContent =
      problem ||
      rows.filter((a) => a.state === 'working').length +
        tr(' working · ', ' 작업 중 · ') +
        rows.filter((a) => a.wait).length +
        tr(' waiting · ', ' 확인 필요 · ') +
        rows.filter((a) => a.state === 'idle').length +
        tr(' idle', ' 대기 중');
    heading.textContent =
      (machine.value || machine.options[0].text) + ' / ' + (names[provider.value] || provider.options[0].text);
    const subs = rows.filter((a) => a.sub).length;
    summary.textContent =
      rows.length - subs + tr(' main · ', ' 메인 · ') + subs + tr(' subagents', ' 하위 에이전트') + ' · ' + stats(rows);
    summary.title = tr(
      'Estimated input / output from observed events for visible sessions. A dash means missing data.',
      '표시된 세션의 이벤트 기반 추정 입력 / 출력. 자료가 없으면 — 로 표시합니다.',
    );
    reconcile(rows);
    const focus = rows.find((a) => a.id === office.selected?.id);
    if (focus && selected !== focus.id) {
      show(true);
      panel.scrollTop = 0;
    }
    selected = focus?.id;
    details.hidden = !focus;
    if (focus) {
      const description =
        focus.machine +
        ' / ' +
        focus.label +
        ' · ' +
        names[focus.agent] +
        ' · ' +
        labels[focus.state] +
        (focus.wait ? tr(' · Respond on ', ' · 응답 기기 ') + focus.machine : '') +
        ' · ' +
        stats([focus]);
      if (details.lastChild?.data !== description || details.firstChild?.textContent !== badges.get(focus.machine).text)
        details.replaceChildren(machineChip(focus.machine, badges.get(focus.machine)), description);
    }
    const signature = JSON.stringify([
      key,
      machine.value,
      provider.value,
      selected,
      problem,
      rows.map(({ age, ...r }) => r),
      sources.map((s) => s.status),
    ]);
    if (lastList !== signature) {
      lastList = signature;
      const active = document.activeElement?.dataset?.fleetId;
      agents.replaceChildren();
      roster.replaceChildren();
      for (const m of sources) {
        const b = create('button', roster);
        b.dataset.fleetId = m.id;
        b.append(machineChip(m.id, badges.get(m.id)), document.createTextNode(''));
        b.onclick = () => {
          machine.value = machine.value === m.id ? '' : m.id;
          render();
        };
        b.setAttribute('aria-pressed', String(machine.value === m.id));
      }
      if (!rows.length) create('p', agents, problem || tr('No sessions in this view', '표시할 세션이 없습니다'));
      for (const a of [...rows].sort((a, b) => Number(!!b.wait) - Number(!!a.wait))) {
        const b = create('button', agents);
        b.dataset.fleetId = a.id;
        b.setAttribute('aria-pressed', String(a.id === selected));
        b.append(machineChip(a.machine, badges.get(a.machine)));
        create('strong', b, a.machine + ' / ' + a.label);
        create(
          'span',
          b,
          names[a.agent] +
            (a.sub ? tr(' · subagent', ' · 하위') : '') +
            ' · ' +
            labels[a.state] +
            (a.last ? ' · ' + a.last : '') +
            ' · ' +
            a.open +
            tr(' open', ' 실행 중'),
        );
        create('span', b, stats([a]));
        b.onclick = () => {
          const agent = office.agents.get(a.id);
          if (!agent) return;
          office.focus(agent.floor.index);
          office.select(agent, { focusPan: true, silent: true });
          render();
          details.focus();
        };
      }
      if (active) {
        const match = [...panel.querySelectorAll('button')].find((b) => b.dataset.fleetId === active);
        (match ?? toggle).focus({ preventScroll: true });
      }
    }
    sources.forEach((m, i) => {
      const age = m.age == null ? '' : ' · ' + Math.floor(m.age / 1000) + tr('s ago', '초 전');
      const visible = rows.filter((a) => a.machine === m.id);
      const awaiting = visible.filter((a) => a.wait).length;
      const counts = visible.length
        ? ' · ' + visible.length + tr(visible.length === 1 ? ' agent' : ' agents', '명') + (awaiting ? ' · ' + awaiting + tr(' waiting', ' 확인 필요') : '')
        : '';
      const label = m.id + (i === 0 ? tr(' (here)', ' (현재)') : '') + ' · ' + labels[m.status] + age + counts;
      const b = roster.children[i];
      if (b.lastChild.data !== label) b.lastChild.data = label;
    });
  }
  let busy = false;
  async function poll() {
    if (busy) return;
    busy = true;
    try {
      const response = await fetch('/api/fleet/v1', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      if (!response.ok) {
        data = [];
        problem = tr('Check fleet setup and local sign-in', '기기 설정과 로컬 인증을 확인하세요');
        return;
      }
      data = (await response.json()).machines;
      received = Date.now();
      problem = '';
    } catch {
      problem = tr('Connection lost · retrying', '연결 끊김 · 재시도 중');
    } finally {
      busy = false;
      render();
    }
  }
  machine.onchange = provider.onchange = render;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) {
      show(false);
      toggle.focus();
    }
  });
  window.addEventListener('hashchange', () => location.reload());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      render();
      void poll();
    }
  });
  render();
  void poll();
  setInterval(poll, 2000);
  setInterval(render, 500);
}
