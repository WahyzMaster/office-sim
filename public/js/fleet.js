import { machineBadges, machineChip, tagCharacters } from './fleet-badges.js';
import { fleetStyle } from './fleet-style.js';
import { forgetTexts } from './approval.js';
import { classify, setLlmFilter } from './rooms.js';
import { fleetView, observeFleet } from './fleet-events.js';
export { fleetView, observeFleet, changesSince } from './fleet-events.js';

// A snapshot is a replacement. Last started does not mean still running.
export function sceneTool(row) {
  if (row.wait === 'permission') return { room: 'here', tool: 'Tool', awaitsApproval: true, toolUseId: row.id + ':permission' };
  if (row.wait) return { room: 'desk', tool: 'AskUserQuestion', toolUseId: row.id + ':' + row.wait };
  if (!row.open) return null;
  const last = row.last;
  const neutral = !last || classify(last) === 'desk';
  return { room: neutral ? 'here' : undefined, tool: neutral ? 'Tool' : last, toolUseId: row.id + ':work:' + last };
}

const names = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  grok: 'Grok',
  antigravity: 'Antigravity',
  'gemini-cli': 'Gemini CLI',
};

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
    cleared: tr('Wait cleared', '응답 대기 종료'),
    closed: tr('No open tools', '실행 중인 도구 없음'),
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
  toggle.after(local);
  provider.id = 'fleet-provider';
  machine.id = 'fleet-machine';
  const panel = create('section', root);
  panel.id = 'fleet-panel';
  panel.className = 'panel';
  const project = create('select', panel);
  project.id = 'fleet-project';
  let projectKey;
  const summary = create('p', panel);
  const reveal = create('button', bar);
  reveal.hidden = true;
  let savedFilter;
  let hiddenTarget;
  reveal.onclick = () => {
    if (!savedFilter) return view.reveal(hiddenTarget);
    [machine.value, provider.value, project.value] = savedFilter;
    savedFilter = null;
    office.select(null);
    show(true);
    render();
    toggle.focus();
  };
  function selectAgent(id) {
    const agent = office.agents.get(id);
    if (!agent) return;
    if (!hud.el.log.hidden) hud.el.logBtn.click();
    office.focus(agent.floor.index);
    office.select(agent, { focusPan: true, silent: true });
    render();
    hud.el.insp.querySelector('[data-act=follow]').focus();
  }
  for (const button of [toggle, local, reveal]) button.className = 'ghost';
  const agents = create('div', panel);
  const roster = create('div', panel);
  toggle.setAttribute('aria-controls', panel.id);
  const announcement = create('span', bar);
  announcement.className = 'fleet-status';
  announcement.setAttribute('role', 'status');
  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }
  show(true);
  toggle.onclick = () => {
    const open = panel.hidden || !!office.selected || !hud.el.log.hidden;
    office.select(null);
    if (!hud.el.log.hidden) hud.el.logBtn.click();
    show(open);
  };
  hud.el.logBtn.addEventListener('click', () => {
    if (!hud.el.log.hidden) { office.select(null); show(false); }
  });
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
  const view = hud.fleet;
  const records = [];
  let previous;
  const overrides = new Map();
  const describe = change => typeof change === 'number'
    ? '+' + change + tr(' tool calls', '회 도구 호출') : states()[change];
  view.reveal = id => {
    if (!view.allRows.has(id)) return;
    if (!view.rows.has(id) || (project.value && view.allRows.get(id).project !== project.value)) {
      savedFilter = [machine.value, provider.value, project.value];
      machine.value = provider.value = project.value = '';
      render();
    }
    selectAgent(id);
  };
  view.history = id => records.filter(r => r.id === id).map(r => ({at:r.at, text:describe(r.change)}));
  view.details = a => {
    const r = view.rows.get(a.id);
    if (!r) return [];
    const age = ms => ms == null ? '—' : Math.floor(ms / 1000) + tr('s ago','초 전');
    return [
      ['activity', tr('Status','상태'), states()[r.state] + (r.wait ? tr(' · Respond on ', ' · 응답 기기 ') + r.machine : '')],
      ['machine', tr('Machine','기기'), r.machine + ' · ' + age(r.reportAge)],
      ['project', tr('Project','프로젝트'), a.floor.label],
      ['agent', tr('Agent','에이전트'), names[r.agent] + (r.sub ? tr(' · subagent',' · 하위') : '')],
      ['parent', tr('Parent','상위'), office.agents.get(r.parent)?.name || '—'],
      ['last', tr('Last tool','최근 도구'), (r.last && r.last !== 'Tool' ? r.last : '—') + ' · ' + r.open + tr(' open',' 실행 중')],
      ['age', tr('Last active','최근 활동'), age(r.age == null ? null : r.age + r.reportAge)],
      ['usage', tr('Usage','사용량'), stats([r])],
    ];
  };
  view.recap = a => view.details(a).map(([, label, value]) => '- ' + label + ': ' + value).join('\n');

  function observe(fresh, sources) {
    const live = view.allRows;
    for (const id of overrides.keys()) if (!live.has(id)) overrides.delete(id);
    for (let i = records.length - 1; i >= 0; i--) {
      const r = records[i];
      if (!live.has(r.id)) { r.li.remove(); records.splice(i, 1); continue; }
      r.li.hidden = !view.rows.has(r.id);
      r.li.querySelector('span').textContent = describe(r.change);
    }
    view.alerts.clearMissing(live);
    if (!fresh) return;
    previous = observeFleet(previous, sources, live.values(), (r, change) => {
      const a = office.agents.get(r.id);
      if (a) hud.ping(a.floor, 'activity');
      hud.log(a ?? { ...r, name:r.machine + ' · ' + r.label, floor:{number:''} }, describe(change), 'activity');
      const li = hud.el.list.firstElementChild;
      li.hidden = !view.rows.has(r.id);
      records.unshift({id:r.id, change, at:new Date(), li});
      if (records.length > hud.el.list.children.length) records.pop();
      if (change === r.wait) view.alerts.dispatch({type:'tool_wait', waiting:true, sessionId:r.id});
    });
  }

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
      const tool = sceneTool(a);
      if (tool) events.push({ type: 'tool_start', sessionId, ...tool, question: states()[a.wait] });
    }
    const scene = JSON.stringify(events);
    if (lastScene === scene) return;
    lastScene = scene;
    const ids = new Set(rows.map((r) => r.id));
    for (const a of [...office.agents.values()]) if (!ids.has(a.id)) {
      const { charOverride, postureOverride, motionOverride } = a;
      overrides.set(a.id, { charOverride, postureOverride, motionOverride });
      forgetTexts(office.toolTexts, a.id);
      office.removeAgent(a);
    }
    office.applySnapshot(events);
    office.pruneEmptyFloors(0);
    view.refreshBoard?.();
    for (const a of office.agents.values()) if (overrides.has(a.id)) {
      Object.assign(a, overrides.get(a.id));
      overrides.delete(a.id);
      a.refreshCharacter();
    }
    tagCharacters(office, rows, badges);
    hud.floorStats(office);
  }
  function render(fresh = false) {
    const elapsed = Date.now() - received;
    const key = hud.lang + JSON.stringify(data.map(m => [m.id, m.badge]));
    if (key !== lastOptions) {
      badges = machineBadges(data);
      lastScene = undefined;
      options(machine, [['', tr('All machines', '모든 기기')], ...data.map((m) => [m.id, m.id])]);
      options(provider, [['', tr('All agents', '모든 에이전트')], ...Object.entries(names)]);
      lastOptions = key;
    }
    const { sources, rows: all } = fleetView(data, elapsed);
    const rows = all.filter(r => (!machine.value || machine.value === r.machine) && (!provider.value || provider.value === r.agent));
    view.allRows = new Map(all.map(r => [r.id,r]));
    view.rows = new Map(rows.map(r => [r.id,r]));
    const projects = new Map(all.map(r => [r.project, r.sharedLabel || r.label + ' · ' + r.machine]));
    const nextKey = hud.lang + JSON.stringify([...projects]);
    if (projectKey !== nextKey) {
      options(project, [['',tr('All projects','모든 프로젝트')], ...projects]);
      projectKey = nextKey;
    }
    const listed = project.value ? rows.filter(r => r.project === project.value) : rows;
    const outside = all.filter(r => r.wait && (!view.rows.has(r.id) || (project.value && r.project !== project.value)));
    hiddenTarget = outside[0]?.id;
    const hidden = outside.length;
    reveal.hidden = !savedFilter && !hidden;
    reveal.textContent = savedFilter ? tr('Restore filters','필터 복원') : hidden + tr(' waiting elsewhere','명 필터 밖 대기');
    const unknown = all.filter(r => r.state === 'unknown').length;
    const labels = states();
    const count = sources.filter((m) => m.status === 'reporting').length;
    const status = sources.map((m) => m.id + ' ' + labels[m.status]).join(', ');
    if (status !== announcement.textContent) announcement.textContent = status;
    const text = tr('Fleet ', '기기 ') + count + '/' + sources.length + tr(' reporting', ' 수신 중');
    if (toggle.textContent !== text) toggle.textContent = text;
    local.textContent = tr('Local', '로컬');
    hud.el.sub.textContent = problem ||
      all.filter(a => a.state === 'working').length + tr(' working · ', ' 작업 중 · ') +
      all.filter(a => a.wait).length + tr(' waiting · ', ' 확인 필요 · ') +
      all.filter(a => a.state === 'idle').length + tr(' idle', ' 대기 중') + (unknown ? ' · ' + unknown + tr(' unknown',' 알 수 없음') : '');
    const subs = listed.filter(a => a.sub).length;
    summary.textContent = listed.filter(a => a.wait).length + tr(' waiting · ', ' 확인 필요 · ') +
      (listed.length - subs) + tr(' main · ', ' 메인 · ') + subs + tr(' sub · ', ' 하위 · ') + stats(listed);
    summary.title = tr(
      'Estimated input / output from observed events for visible sessions. A dash means missing data.',
      '표시된 세션의 이벤트 기반 추정 입력 / 출력. 자료가 없으면 — 로 표시합니다.',
    );
    reconcile(rows);
    observe(fresh, sources);
    view.refreshWaits?.();
    if (fresh) view.refreshRooms();
    const focus = rows.find((a) => a.id === office.selected?.id);
    if (focus && selected !== focus.id) {
      show(false);
      announcement.textContent = focus.machine + ' · ' + labels[focus.state];
    } else if (!focus && selected && !view.allRows.has(selected) && hud.el.log.hidden) {
      // A poll can remove the inspected session before the user presses Escape.
      show(true);
      if (document.activeElement === document.body || hud.el.insp.contains(document.activeElement)) toggle.focus();
    }
    selected = focus?.id;
    if (focus) {
      hud.inspect(office.selected, office);
      view.extras.renderInspectorExtras(office.selected);
    }
    const signature = JSON.stringify([
      key,
      machine.value,
      provider.value,
      project.value,
      selected,
      problem,
      rows.map(({ age, reportAge, ...r }) => r),
      sources.map((s) => s.status),
    ]);
    if (lastList !== signature) {
      lastList = signature;
      const active = document.activeElement?.dataset?.fleetId;
      const scroll = panel.scrollTop;
      agents.replaceChildren();
      roster.replaceChildren();
      for (const m of sources) {
        const b = create('button', roster);
        b.dataset.fleetId = m.id;
        b.append(machineChip(m.id, badges.get(m.id)), document.createTextNode(''));
        b.firstChild.setAttribute('aria-hidden', 'true');
        b.onclick = () => {
          savedFilter = null;
          machine.value = machine.value === m.id ? '' : m.id;
          render();
        };
        b.setAttribute('aria-pressed', String(machine.value === m.id));
      }
      if (!listed.length) {
        const filtered = machine.value || provider.value || project.value;
        create('p', agents, problem || (filtered ? tr('No matching sessions','일치하는 세션 없음') :
          count ? tr('No sessions reported','보고된 세션 없음') : tr('Check machine status','기기 상태 확인')));
        if (filtered) create('button', agents, tr('Clear filters','필터 초기화')).onclick = () => {
          machine.value = provider.value = project.value = '';
          savedFilter = null;
          render();
        };
      }
      for (const a of [...listed].sort((a, b) => Number(!!b.wait) - Number(!!a.wait))) {
        const b = create('button', agents);
        b.dataset.fleetId = a.id;
        b.setAttribute('aria-pressed', String(a.id === selected));
        b.append(machineChip(a.machine, badges.get(a.machine)));
        b.firstChild.setAttribute('aria-hidden', 'true');
        create('strong', b, a.machine + ' / ' + a.label);
        create(
          'span',
          b,
          names[a.agent] +
            (a.sub ? tr(' · subagent', ' · 하위') : '') +
            ' · ' +
            labels[a.state] +
            (a.last && a.last !== 'Tool' ? tr(' · Last tool ', ' · 최근 도구 ') + a.last : '') +
            ' · ' +
            a.open +
            tr(' open', ' 실행 중'),
        );
        b.dataset.waiting = String(!!a.wait);
        b.onclick = () => selectAgent(a.id);
      }
      panel.scrollTop = scroll;
      if (active) {
        const match = [...panel.querySelectorAll('button')].find((b) => b.dataset.fleetId === active);
        (match ?? toggle).focus({ preventScroll: true });
      }
    }
    sources.forEach((m, i) => {
      const age = m.age == null ? tr(' · No report yet', ' · 수신 기록 없음') : ' · ' + Math.floor(m.age / 1000) + tr('s ago', '초 전');
      const visible = all.filter((a) => a.machine === m.id);
      const awaiting = visible.filter((a) => a.wait).length;
      const counts = visible.length
        ? ' · ' + visible.length + tr(visible.length === 1 ? ' agent' : ' agents', '명') + (awaiting ? ' · ' + awaiting + tr(' waiting', ' 확인 필요') : '')
        : '';
      const guide = {
        stale: tr('Check power and network', '전원과 네트워크 확인'),
        incomplete: tr('Check log folders and scan health', '기록 폴더와 탐색 상태 확인'),
        incompatible: tr('Check machine ID and version', '기기 ID와 버전 확인'),
        denied: tr('Check reader access', '읽기 권한 확인'),
      }[m.status];
      const label = m.id + (i === 0 ? tr(' (here)', ' (현재)') : '') + ' · ' + labels[m.status] + age + counts +
        (guide ? tr(' · Excluded. ', ' · 집계 제외. ') + guide : '');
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
      const result = await response.json();
      if (!Array.isArray(result?.machines)) {
        data = [];
        problem = states().incompatible;
        return;
      }
      data = result.machines;
      view.alerts.applyDesktop(result.desktopAlerts);
      if (Date.now() - received >= 10000) previous = null;
      received = Date.now();
      problem = '';
    } catch {
      problem = tr('Connection lost · retrying', '연결 끊김 · 재시도 중');
    } finally {
      busy = false;
      if (problem) previous = null;
      render(!problem);
    }
  }
  machine.onchange = provider.onchange = project.onchange = () => {
    savedFilter = null;
    office.select(null);
    show(true);
    render();
  };
  hud.el.floors.addEventListener('click', e => {
    const i = e.target.closest?.('button')?.dataset.i;
    if (i == null) return;
    project.value = office.floors[i]?.key || '';
    if (!hud.el.log.hidden) hud.el.logBtn.click();
    project.onchange();
  });
  function returnToList() {
    const id = selected;
    show(true);
    render();
    const row = [...agents.children].find(el => el.dataset.fleetId === id);
    (row ?? toggle).focus();
  }
  hud.el.insp.querySelector('[data-act=close]').addEventListener('click', returnToList);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selected && !office.selected) return returnToList();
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
