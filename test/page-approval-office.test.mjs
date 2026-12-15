// 라이브 승인 대기(P5g tool_wait)를 office.js 에 붙인 연결: three.js 를 가짜 모듈로 바꿔(아래 loader) 진짜 Agent/Office 메서드로
// 내 자리 방문, 승인됨/거절됨, 오래된 질문 닫기, 스냅샷 대조까지 따라간다. 걷기와 그리기는 건너뛴다. 순수 규칙은
// page-approval.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { textKey } from '../public/js/approval.js';

const TEXT = 'run_terminal_command npm test';

// ---- 진짜 Agent/Office 메서드로 ----
// 'three' 와 'three/addons/...' 를 아무 속성이나 받아 주는 가짜 모듈로 바꾼다. 이름은 public/js 에서 읽어 만든다.
const PAGE = fileURLToPath(new URL('../public/js/', import.meta.url));
const names = new Set();
for (const f of readdirSync(PAGE).filter((n) => n.endsWith('.js'))) {
  const src = readFileSync(PAGE + f, 'utf8');
  for (const m of src.matchAll(/THREE\.([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'three[^']*'/g)) for (const n of m[1].split(',')) names.add(n.trim());
}
const STUB = `const H = { get(t, k) { if (k === Symbol.toPrimitive) return () => 0; if (k === Symbol.iterator) return function* () {};
  if (k === 'then') return undefined; if (!(k in t.s)) t.s[k] = mk(); return t.s[k]; },
  set(t, k, v) { t.s[k] = v; return true; }, apply() { return mk(); }, construct() { return mk(); } };
function mk() { const f = function () {}; f.s = {}; return new Proxy(f, H); }
export const ${[...names].map((n) => `${n} = mk()`).join(', ')};`;
const STUB_URL = `data:text/javascript,${encodeURIComponent(STUB)}`;
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, next) {
  if (s === 'three' || s.startsWith('three/')) return { url: ${JSON.stringify(STUB_URL)}, shortCircuit: true };
  return next(s, c);
}`)}`);
globalThis.window ??= { matchMedia: () => ({ matches: false }) };
const { Agent } = await import('../public/js/agent.js');
const { buildAgentMesh, buildBrandFlair, animateAgentMesh } = await import('../public/js/agent-mesh.js');
const { buildThemeGround } = await import('../public/js/theme-grounds.js');
const { buildPalaceProps, buildHanokProps, buildStarshipProps, buildDogsProps, buildCatsProps } = await import('../public/js/theme-props.js');
const { Office, GLOBAL_FLOOR_KEY, GLOBAL_FLOOR_LABEL } = await import('../public/js/office.js');

const HUD = { renderFloors() {}, log() {}, ping() {}, inspect() {}, clearPing() {}, pings: new Set() };
const FLOOR = { key: 'p', label: 'P', release() {}, board: { set() {} } };
const T0 = Date.parse('2026-01-01T00:00:00.000Z');
const at = (s) => new Date(T0 + s * 1000).toISOString();

function setup(id = 's1') {
  const office = new Office({ setViewFn() {} }, HUD);
  office.byKey.set('p', FLOOR);
  const a = Object.create(Agent.prototype);
  Object.assign(a, {
    office, id, floor: FLOOR, isSub: false, parentId: null, agentType: '', agent: 'grok', name: 'g', childSeq: 0,
    queue: [], current: null, path: [], room: 'lounge', slot: -1, pending: new Map(), history: [],
    mode: 'idle', activity: '', idleT: 0, bubbleT: 0, panicT: 0, sweatEl: { hidden: true }, bubbles: [],
  });
  a.bubble = function bubble(kind, payload) { this.bubbles.push([kind, typeof payload === 'string' ? payload : payload.question]); };
  a.refreshTag = () => {};
  a.goTo = function goTo(room, prefer = -1) {
    this.room = room;
    this.slot = prefer >= 0 ? prefer : 1;
    this.path = [{}];
  };
  office.agents.set(id, a);
  const send = (ev) => office.onEvent({ sessionId: id, ...ev });
  return { office, a, send };
}

// Agent.update 의 대기열 부분: 다음 일 시작, 도착, 시간 흐름.
const next = (a) => { if (!a.current && a.queue.length) a.start(a.queue.shift()); };
const arrive = (a) => { a.path = []; a.arrived(); };
function wait(a, sec) {
  for (let t = 0; t < sec; t += 0.25) {
    const it = a.current;
    if (!it?.arrived) return;
    it.t += 0.25;
    if (a.isDone(it)) return a.finish(it);
  }
}
const lastBubble = (a) => a.bubbles[a.bubbles.length - 1];
const start = (id, s = 0) => ({ type: 'tool_start', ts: at(s), toolUseId: id, tool: 'run_terminal_command', summary: 'npm test', room: 'server' });
const waitEv = (id, waiting, s) => ({ type: 'tool_wait', ts: at(s), toolUseId: id, waiting });

test('Office: an allow at the desk shows 승인됨, then the character walks back to the tool room until tool_end', () => {
  const { office, a, send } = setup();
  send(start('A', 0));
  assert.ok(office.toolTexts.has(textKey('s1', 'A')));
  send(waitEv('A', true, 1));
  assert.equal(a.queue.length, 1);
  assert.equal(a.queue[0].kind, 'ask');
  assert.equal(a.history[0].text, `승인 대기 · ${TEXT}`);
  next(a);
  assert.equal(a.room, 'desk');
  arrive(a);
  assert.equal(a.mode, 'ask');
  assert.deepEqual(lastBubble(a), ['ask', `승인 대기 · ${TEXT}`]);
  send(waitEv('A', false, 9));
  wait(a, 2);
  assert.deepEqual(lastBubble(a), ['info', '승인됨']);
  assert.equal(a.current, null);
  next(a);
  assert.equal(a.room, 'server');
  assert.equal(a.activity, TEXT);
  arrive(a);
  assert.equal(a.mode, 'work');
  wait(a, 3);
  assert.equal(a.current?.kind, 'tool', 'an open tool keeps the character in its room');
  send({ type: 'tool_end', ts: at(12), toolUseId: 'A', ok: true });
  assert.equal(a.pending.size, 0);
  assert.equal(office.toolTexts.has(textKey('s1', 'A')), false, 'the text map is cleaned at tool_end');
  wait(a, 2);
  assert.equal(a.current, null);
});

test('Office: an allow while the ask is still queued sends the character straight to the tool room', () => {
  const { a, send } = setup();
  send({ type: 'tool_start', ts: at(0), toolUseId: 'X', tool: 'edit_file', summary: 'a.js', room: 'dev' });
  next(a);
  arrive(a);
  send(start('A', 1));
  send(waitEv('A', true, 2));
  send(waitEv('A', false, 4));
  assert.deepEqual(a.queue.map((i) => i.kind), ['tool']);
  send({ type: 'tool_end', ts: at(4), toolUseId: 'X', ok: true });
  wait(a, 2);
  next(a);
  assert.equal(a.room, 'server', 'no desk visit');
  assert.ok(!a.bubbles.some(([, t]) => t === '승인됨'));
});

test('Office: a deny arrives as tool_end denied and shows 거절됨 through the ask branch', () => {
  const { a, send } = setup();
  send(start('A', 0));
  send(waitEv('A', true, 1));
  next(a);
  arrive(a);
  send({ type: 'tool_end', ts: at(20), toolUseId: 'A', ok: false, errorKind: 'denied', error: '사용자가 실행을 거절함' });
  assert.deepEqual(a.history[0], { at: a.history[0].at, text: '거절 · 사용자가 실행을 거절함', kind: 'denied' });
  wait(a, 2);
  assert.deepEqual(lastBubble(a), ['denied', '거절됨']);
  assert.equal(a.current, null);
  assert.equal(a.queue.length, 0, 'no return to the tool room after a deny');
});

test('Office: a tool_end while waiting finishes the live ask like replay (ok shows 승인됨, failed panics)', () => {
  const ok = setup();
  ok.send(start('A', 0));
  ok.send(waitEv('A', true, 1));
  next(ok.a);
  arrive(ok.a);
  ok.send({ type: 'tool_end', ts: at(5), toolUseId: 'A', ok: true });
  wait(ok.a, 2);
  assert.deepEqual(lastBubble(ok.a), ['info', '승인됨']);
  ok.send(waitEv('A', false, 6));
  assert.equal(ok.a.queue.length, 0, 'a late false after the end does nothing');

  const bad = setup();
  bad.send(start('A', 0));
  bad.send(waitEv('A', true, 1));
  next(bad.a);
  arrive(bad.a);
  bad.send({ type: 'tool_end', ts: at(5), toolUseId: 'A', ok: false, errorKind: 'failed', error: 'exit 1' });
  wait(bad.a, 2);
  assert.deepEqual(lastBubble(bad.a), ['error', 'exit 1']);
});

test('Office: live asks survive thinking, say and sibling tool_start; prompt and turn_end close them', () => {
  for (const closer of ['prompt', 'turn_end']) {
    const { a, send } = setup();
    send(start('A', 0));
    send(waitEv('A', true, 1));
    send({ type: 'thinking', ts: at(2), text: 'hmm' });
    send({ type: 'say', ts: at(30), text: 'still here' });
    send({ ...start('B', 40), tool: 'read_file', summary: 'x', room: 'archive' });
    assert.equal(a.pending.get('A')?.kind, 'ask', 'the live ask is still open');
    assert.equal(a.pending.get('A').answered, undefined);
    send({ type: closer, ts: at(50) });
    assert.equal(a.pending.has('A'), false, closer);
  }
  // 재생 모드 질문은 예전처럼 thinking 에 닫힌다.
  const { a, send } = setup();
  send({ ...start('R', 0), awaitsApproval: true });
  send({ type: 'thinking', ts: at(1), text: 'hmm' });
  assert.equal(a.pending.has('R'), false);
});

test('Office: replay awaitsApproval asks keep their shape and ignore tool_wait', () => {
  const { office, a, send } = setup();
  send({ ...start('R', 0), awaitsApproval: true });
  const it = a.pending.get('R');
  assert.deepEqual(it, {
    kind: 'ask', approval: true, room: 'desk', prefer: 0, question: `승인 대기 · ${TEXT}`, options: ['허용', '거절'],
    ids: ['R'], open: 1, ts: at(0), activity: '승인 받으러 가는 중',
  });
  assert.equal(office.toolTexts.has(textKey('s1', 'R')), false);
  send(waitEv('R', true, 1));
  send(waitEv('R', false, 2));
  assert.equal(a.pending.get('R'), it);
  assert.equal(it.answered, undefined);
  assert.deepEqual(a.queue, [it]);
});

test('Office.applySnapshot: an open tool without its tool_wait ends the live wait; a waiting one stays', () => {
  const { office, a, send } = setup();
  send(start('A', 0));
  send(start('B', 0));
  send(waitEv('A', true, 1));
  send(waitEv('B', true, 1));
  send(start('C', 2));
  next(a);
  assert.equal(a.current.ids[0], 'A');
  arrive(a);
  const session = { type: 'session', project: 'p', projectLabel: 'P' };
  office.applySnapshot([session, start('A', 0), start('B', 0), waitEv('B', true, 1)].map((e) => ({ sessionId: 's1', ...e })));
  assert.equal(a.pending.get('A').kind, 'tool', 'A was allowed while disconnected');
  assert.equal(a.pending.get('B').kind, 'ask', 'B still waits');
  assert.equal(a.pending.has('C'), false, 'C ended while disconnected');
  assert.deepEqual([...office.toolTexts.keys()].sort(), [textKey('s1', 'A'), textKey('s1', 'B')]);
  wait(a, 2);
  assert.deepEqual(lastBubble(a), ['info', '승인됨']);
});

test('Office.applySnapshot: a wait the page missed is rebuilt from tool_start then tool_wait', () => {
  const { office, a } = setup();
  const evs = [{ type: 'session', project: 'p', projectLabel: 'P' }, start('A', 0), waitEv('A', true, 1)].map((e) => ({ sessionId: 's1', ...e }));
  office.applySnapshot(evs);
  assert.deepEqual(a.queue.map((i) => i.kind), ['ask']);
  assert.equal(a.queue[0].live, true);
  assert.equal(a.pending.get('A'), a.queue[0]);
  office.applySnapshot(evs);
  assert.deepEqual(a.queue.map((i) => i.kind), ['ask'], 'the same snapshot again changes nothing');
});

test('Office: session_end clears the text map of that session only', () => {
  const { office, send } = setup();
  send(start('A', 0));
  office.toolTexts.set(textKey('s2', 'Z'), { text: 'z' });
  send({ type: 'session_end', ts: at(1) });
  assert.deepEqual([...office.toolTexts.keys()], [textKey('s2', 'Z')]);
});

// ---- P5g review ----

test('Office: a wait on a tool merged with a failed same-room tool still sends the character to the desk', () => {
  const { a, send } = setup();
  for (const id of ['F', 'C', 'B', 'D', 'E', 'G', 'H']) send({ ...start(id, 0), summary: id });
  assert.equal(a.queue.length, 1, 'a backlog: seven server-room tools merge');
  send({ type: 'tool_end', ts: at(1), toolUseId: 'F', ok: false, errorKind: 'failed', error: 'exit 1' });
  send(waitEv('C', true, 2));
  assert.equal(a.pending.get('C')?.kind, 'ask');
  assert.deepEqual(a.queue.map((i) => i.kind), ['tool', 'ask']);
  assert.equal(a.history[0].text, '승인 대기 · run_terminal_command C', 'the newest log line');
});

test('Office: after a restart whose first snapshot lacks a still-open wait, the new server core\'s true asks again', () => {
  const { office, a, send } = setup();
  send(start('A', 0));
  send(waitEv('A', true, 1));
  next(a);
  arrive(a);
  const session = { type: 'session', project: 'p', projectLabel: 'P' };
  // the new server has read the transcript but not yet events.jsonl: tool_start A, no tool_wait
  office.applySnapshot([session, start('A', 0)].map((e) => ({ sessionId: 's1', ...e })));
  assert.equal(a.pending.get('A').kind, 'tool');
  send(waitEv('A', true, 3)); // its next events.jsonl read finds the prompt still open
  assert.equal(a.pending.get('A')?.kind, 'ask', 'the character goes back to the desk');
  assert.equal(a.pending.get('A').live, true);
});

test('Office: an allow after a long desk wait shows 승인됨 at once and keeps the character at the desk 1.2 s', () => {
  const { a, send } = setup();
  send(start('A', 0));
  send(waitEv('A', true, 1));
  next(a);
  arrive(a);
  const ask = a.current;
  wait(a, 5);
  assert.equal(a.mode, 'ask', 'still waiting after 5 s at the desk');
  send(waitEv('A', false, 9));
  assert.deepEqual(lastBubble(a), ['info', '승인됨'], 'at the allow, not 1.2 s later');
  assert.notEqual(a.mode, 'ask', 'no longer counted as an open approval (HUD, inspect)');
  wait(a, 1);
  assert.equal(a.current, ask, 'still at the desk 1 s after the allow');
  wait(a, 1);
  assert.equal(a.current, null);
  next(a);
  assert.equal(a.room, 'server');
});

test('Office: an allow while the character walks to the desk never shows the open question on arrival', () => {
  const { a, send } = setup();
  send(start('A', 0));
  send(waitEv('A', true, 1));
  next(a);
  assert.deepEqual([a.room, a.current.kind, a.current.arrived], ['desk', 'ask', false]);
  send(waitEv('A', false, 2));
  arrive(a);
  assert.notEqual(a.mode, 'ask');
  assert.ok(!a.bubbles.some(([kind]) => kind === 'ask'), 'no 승인 대기 bubble with 허용/거절 chips');
  assert.deepEqual(lastBubble(a), ['info', '승인됨']);
  wait(a, 2);
  assert.equal(a.current, null);
  next(a);
  assert.equal(a.room, 'server');
  // a deny during the walk: no open question either, 거절됨 after the dwell
  const d = setup();
  d.send(start('A', 0));
  d.send(waitEv('A', true, 1));
  next(d.a);
  d.send({ type: 'tool_end', ts: at(2), toolUseId: 'A', ok: false, errorKind: 'denied', error: 'denied' });
  arrive(d.a);
  assert.notEqual(d.a.mode, 'ask');
  wait(d.a, 2);
  assert.deepEqual(lastBubble(d.a), ['denied', '거절됨']);
  assert.ok(!d.a.bubbles.some(([kind]) => kind === 'ask'));
});

test('Office.upsert: workspace-less main sessions share the unified _global floor instead of agent-named floors', () => {
  const { office } = setup();
  const seen = [];
  office.floorFor = (key, label) => {
    seen.push([key, label]);
    return null;
  };
  office.upsert({ sessionId: 'agy-1', agent: 'antigravity', project: '', projectLabel: '', isSubagent: false });
  office.upsert({ sessionId: 'cx-1', agent: 'codex', project: '', projectLabel: '', isSubagent: false });
  assert.deepEqual(seen, [
    [GLOBAL_FLOOR_KEY, GLOBAL_FLOOR_LABEL],
    [GLOBAL_FLOOR_KEY, GLOBAL_FLOOR_LABEL],
  ]);
});

test('buildBrandFlair and Office.refreshLabels: remodels character costumes, pet breeds and floors across all 7 themes', () => {
  globalThis.document ??= {
    createElement: () => ({ getContext: () => ({ fillRect() {} }), style: {} }),
    documentElement: {},
  };
  globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '#888888' });
  const { office } = setup();
  let rebuilt = null;
  office.floors.push({ rebuildTheme(t) { rebuilt = t; }, refreshSigns() {} });
  for (const theme of ['studio', 'office', 'palace', 'hanok', 'starship', 'dogs', 'cats']) {
    office.refreshLabels('Global', theme);
    assert.equal(rebuilt, theme);
    const g = { add() {} };
    const doors = buildThemeGround(g, theme);
    assert.equal(doors.length, 2, `${theme} doors`);
    for (const id of ['claude-code', 'codex', 'grok', 'antigravity']) {
      const dummy = {
        agent: id, surface: 'app', isSub: true, hue: 18, light: 0.53,
        rig: { add() {}, remove() {} }, head: { add() {}, remove() {} },
        bodyMat: { color: { setHSL() {}, setHex() {} } },
        legsMat: { color: { setHSL() {}, setHex() {} } },
        packMesh: { visible: true },
      };
      buildBrandFlair(dummy, theme);
      assert.ok(dummy.brandGroup, `${theme}/${id} brandGroup`);
      assert.ok(dummy.costumeGroup, `${theme}/${id} costumeGroup`);
      assert.equal(dummy.packMesh.visible, theme === 'studio' || theme === 'office');
      if (theme === 'dogs' || theme === 'cats') assert.ok(dummy.tailPivot, `${theme}/${id} tailPivot`);
    }
  }
  const board = { material: {} };
  for (const fn of [buildPalaceProps, buildHanokProps, buildStarshipProps, buildDogsProps, buildCatsProps]) {
    const res = fn({ add() {} }, board);
    assert.ok(res.leds.length > 0 && res.globe);
  }

  // bipod / tetrapod posture switching, tail waving, and pet() sound
  const model = { agent: 'claude-code', surface: '', hue: 18, light: 0.53, isSub: false, t: 1.2, path: [{}], queue: [], mode: 'work', panicT: 0, soundT: 0 };
  buildAgentMesh(model);
  buildBrandFlair(model, 'dogs', 'tetrapod');
  assert.equal(model.posture, 'tetrapod');
  assert.ok(model.tailPivot);
  animateAgentMesh(model, false);
  buildBrandFlair(model, 'dogs', 'bipod');
  assert.equal(model.posture, 'bipod');
  assert.ok(model.tailPivot);
  animateAgentMesh(model, false);

  const { office: petOffice, a } = setup('pet-1');
  const petRes = a.pet('flip');
  assert.ok(petRes?.soundId);
  assert.ok(a.soundT > 0);
  assert.equal(a.maneuver?.kind, 'flip');
  assert.deepEqual(lastBubble(a), ['say', petRes.text]);
  a.maneuver = null;
  petOffice.select(a);
  assert.ok(a.maneuver, 'clicking/selecting a character triggers its acrobatic motion in addition to pet voice');
});

// 라운지 자리에 앉아 있던 직원이 퇴근할 때: 그 자리에서 사라지지 말고 엘리베이터까지 걸어간다.
// (엘리베이터 문은 다가갈 때 Agent.update 가 연다. 자리에서 바로 사라지면 먼 엘리베이터 문만 혼자 열린다.)
test('Agent.start: leaving from a lounge seat walks to the elevator instead of vanishing at the seat', async () => {
  const { ELEVATOR } = await import('../public/js/rooms.js');
  const { office, a } = setup('leaver');
  let opened = 0;
  a.floor = { ...FLOOR, openElevator() { opened++; } };
  a.room = 'lounge';
  a.slot = 2;
  a.dispose = () => {};
  let walked = null;
  a.walkTo = function walkTo(room, x, z) { walked = [room, x, z]; this.path = [{ x, z }]; };
  a.start({ kind: 'leave', room: 'lounge' });
  assert.ok(office.agents.has('leaver'), 'still on the floor while walking out');
  assert.deepEqual(walked, ['lounge', ELEVATOR.x, ELEVATOR.z]);
  assert.equal(opened, 0, 'no door opens while the agent is still at its seat');
});

test('Hud.inspect preserves <select> dropdown elements across periodic refreshes so open menus do not close', async () => {
  const { Hud } = await import('../public/js/hud.js');
  const mkNode = (tag) => ({
    tagName: tag.toUpperCase(), dataset: {}, style: {}, children: [], options: [], value: '', textContent: '',
    append(...ns) { this.children.push(...ns); if (this.tagName === 'SELECT') this.options = this.children; },
    replaceChildren(...ns) { this.children = [...ns]; if (this.tagName === 'SELECT') this.options = this.children; },
    addEventListener() {}, setAttribute() {},
    querySelector(sel) {
      if (sel.startsWith('dd[data-row="')) return this.children.find((c) => c.dataset?.row === sel.slice(13, -2)) || null;
      if (sel.startsWith('select[data-sel="')) {
        const key = sel.slice(17, -2);
        for (const c of this.children) for (const sub of c.children || []) if (sub.dataset?.sel === key) return sub;
      }
      return null;
    },
  });
  const prevDoc = globalThis.document;
  const dl = mkNode('dl');
  const ol = mkNode('ol');
  const dot = mkNode('span');
  const h2 = mkNode('h2');
  const followBtn = mkNode('button');
  const motionSel = mkNode('select');
  motionSel.replaceChildren(Object.assign(mkNode('option'), { value: 'auto' }), Object.assign(mkNode('option'), { value: 'flip' }));
  const box = {
    hidden: true, dataset: {},
    querySelector(s) { return { '.dot': dot, h2, dl, ol, '[data-act="motion"]': motionSel, '[data-act="follow"]': followBtn }[s] || null; },
  };
  globalThis.document = { createElement: (t) => mkNode(t), activeElement: null };
  try {
    const hud = Object.assign(Object.create(Hud.prototype), { lang: 'ko', el: { insp: box } });
    const { office, a } = setup('insp-1');
    a.floor = { number: '1F', label: 'proj' };
    a.activity = '탐색 중';
    hud.inspect(a, office);
    const charSel1 = dl.querySelector('select[data-sel="charOverride"]');
    const motionRowSel1 = dl.querySelector('select[data-sel="motionOverride"]');
    assert.ok(charSel1 && motionRowSel1);
    assert.equal(dl.querySelector('dd[data-row="activity"]')?.textContent, '탐색 중');

    // Simulate user opening/focusing the dropdown while periodic inspect() runs
    globalThis.document.activeElement = motionRowSel1;
    motionRowSel1.value = 'spin';
    a.activity = '작성 중';
    hud.inspect(a, office);
    assert.equal(dl.querySelector('select[data-sel="charOverride"]'), charSel1, 'charOverride <select> DOM node is preserved');
    assert.equal(dl.querySelector('select[data-sel="motionOverride"]'), motionRowSel1, 'motionOverride <select> DOM node is preserved');
    assert.equal(motionRowSel1.value, 'spin', 'focused <select> value is not overwritten during periodic inspect');
    assert.equal(dl.querySelector('dd[data-row="activity"]')?.textContent, '작성 중', 'status text updates in-place without replacing <dl>');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Fleet snapshots leave both floors silent until an observed change', async () => {
  const { sceneTool, observeFleet } = await import('../public/js/fleet.js');
  const { waitsOnHuman } = await import('../public/js/needs-you.js');
  const { office, a } = setup('a');
  const b = setup('b').a;
  b.floor = { ...FLOOR, key: 'other' };
  b.office = office;
  office.agents.set(b.id, b);
  office.byKey.set(b.floor.key, b.floor);
  const pings = [];
  office.hud = { ...HUD, fleet: {}, ping: f => pings.push(f.key) };
  const rows = [a, b].map(agent => ({ id: agent.id, machine: 'pc', open: 1, last: 'AskUserQuestion', wait: null }));
  const snapshot = () => office.applySnapshot(rows.flatMap(row => [
    { type: 'session', sessionId: row.id, project: office.agents.get(row.id).floor.key },
    { type: 'tool_start', sessionId: row.id, ...sceneTool(row) },
  ]));
  snapshot();
  assert.equal(waitsOnHuman(a), false);
  const sources = [{ id: 'pc', status: 'reporting', age: 0, generation: 'g' }];
  const ping = row => office.hud.ping(office.agents.get(row.id).floor, 'activity');
  const before = observeFleet(null, sources, structuredClone(rows), ping);
  for (const wait of ['permission', 'plan', 'question']) {
    rows[0].wait = wait;
    snapshot();
    assert.equal(waitsOnHuman(a), true);
    assert.equal(waitsOnHuman(b), false);
    assert.equal(a.pending.size, 1);
  }
  assert.deepEqual(pings, []);
  observeFleet(before, sources, rows, ping);
  assert.deepEqual(pings, ['p']);
});
