// HUD notification toggle (#notify-toggle, shortcut N), server /api/notify sync,
// and Web Notification API fallback when native OS notifications are unavailable.
// `isLive()` false (the hosted page, #demo) keeps /api/notify off: the toggle then only saves the browser-side choice.
// It also keeps a clicked notification from posting to /api/focus-terminal.
// Events marked `demo: true` (the first-run demo that plays while a live server has no session) are never announced.
import { langOf } from './rooms.js';

const STORAGE_KEY = 'office-sim:v1';
const ASK_TOOLS = new Set([
  'AskUserQuestion',
  'ExitPlanMode',
  'ask_user_question',
  'exit_plan_mode',
  'request_user_input',
  'ask_question',
]);
const DONE_REASONS = new Set(['end_turn', 'wrap_up', 'stop_hook']);

export const NOTIFY_TEXT = Object.freeze({
  ko: Object.freeze({
    btnOff: '알림 꺼짐',
    btnTitle: 'macOS · Windows 시스템 알림 및 브라우저 알림 전환 (단축키 N)',
    askTitle: (name, floor) => `${name} (${floor}) · 응답 대기`,
    errTitle: (name, floor) => `${name} (${floor}) · 오류 발생`,
    doneTitle: (name, floor) => `${name} (${floor}) · 작업 완료`,
    askFallback: '사용자 입력 또는 승인을 기다리고 있어요',
    errFallback: '에이전트 오류가 발생했어요',
    doneFallback: '턴 작업을 마쳤어요',
  }),
  en: Object.freeze({
    btnOff: 'Notify Off',
    btnTitle: 'Toggle macOS / Windows native & browser notifications (Shortcut N)',
    askTitle: (name, floor) => `${name} (${floor}) · Input Needed`,
    errTitle: (name, floor) => `${name} (${floor}) · Error`,
    doneTitle: (name, floor) => `${name} (${floor}) · Turn Complete`,
    askFallback: 'Waiting for your input or approval',
    errFallback: 'Agent encountered an error',
    doneFallback: 'Agent finished its turn',
  }),
});

export const notifyText = (lang = 'ko') => NOTIFY_TEXT[langOf(lang)];

export function shouldDispatchBrowserNotification({
  enabled = false,
  permission = 'default',
  docHidden = false,
  serverNativeSupported = false,
  serverNativeEnabled = false,
} = {}) {
  if (!enabled || permission !== 'granted') return false;
  if (serverNativeSupported && serverNativeEnabled) return false;
  return Boolean(docHidden);
}

export function classifyBrowserNotifyEvent(ev, agent, lang = 'ko') {
  if (!ev || typeof ev !== 'object' || ev.replay) return null;
  const t = notifyText(lang);
  const name = agent?.name || ev.sessionId || 'Agent';
  const floor = agent?.floor?.label || ev.projectLabel || 'Office';

  if (ev.type === 'tool_start') {
    if (ev.tool === 'request_user_input_async') return null;
    const isAsk = Boolean(ev.room === 'desk' || ev.question || (typeof ev.tool === 'string' && ASK_TOOLS.has(ev.tool)));
    if (!isAsk) return null;
    return {
      category: 'ask',
      title: t.askTitle(name, floor),
      body: String(ev.question || ev.summary || ev.tool || t.askFallback).slice(0, 140),
    };
  }

  if (ev.type === 'tool_wait' || ev.type === 'approval_request') {
    if (ev.waiting === false) return null;
    return {
      category: 'ask',
      title: t.askTitle(name, floor),
      body: String(ev.question || ev.summary || ev.tool || t.askFallback).slice(0, 140),
    };
  }

  if (ev.type === 'tool_end' && ev.ok === false) {
    return {
      category: 'tool_error',
      title: t.errTitle(name, floor),
      body: String(ev.summary || ev.tool || t.errFallback).slice(0, 140),
    };
  }

  if (ev.type === 'system' && (ev.kind === 'api_error' || ev.kind === 'refusal')) {
    return {
      category: 'error',
      title: t.errTitle(name, floor),
      body: String(ev.text || t.errFallback).slice(0, 140),
    };
  }

  if (ev.type === 'turn_end') {
    if (ev.reason === 'api_error') {
      return {
        category: 'error',
        title: t.errTitle(name, floor),
        body: String(ev.text || t.errFallback).slice(0, 140),
      };
    }
    if (agent?.isSub || ev.isSubagent) return null;
    const reasonOk = ev.reason === undefined || DONE_REASONS.has(ev.reason);
    if (!reasonOk) return null;
    return {
      category: 'done',
      title: t.doneTitle(name, floor),
      body: String(ev.text || t.doneFallback).slice(0, 140),
    };
  }

  return null;
}

function readStoredNotify(storage) {
  try {
    const raw = storage?.getItem?.(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return parsed?.notify === true;
  } catch {
    return false;
  }
}

function writeStoredNotify(storage, enabled) {
  try {
    const raw = storage?.getItem?.(STORAGE_KEY);
    const prev = raw ? JSON.parse(raw) : {};
    const next = { ...(prev && typeof prev === 'object' ? prev : {}), notify: Boolean(enabled) };
    storage?.setItem?.(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function installSystemNotifications({
  office,
  hud,
  doc = globalThis.document,
  win = globalThis.window,
  fetchFn = globalThis.fetch,
  isLive = () => true,
} = {}) {
  const storage = win?.localStorage ?? null;
  const summary = hud?.fleet;
  let enabled = summary ? false : readStoredNotify(storage);
  let serverSupported = false;
  let serverEnabled = false;
  const turnNotifiedBySid = new Set();
  const lastNotifyAt = new Map();
  const pending = new Map();
  function clearMissing(rows) {
    for (const [sid, notification] of pending) {
      if (enabled && rows.get(sid)?.wait) continue;
      notification.close?.();
      pending.delete(sid);
      lastNotifyAt.delete(sid + ':ask');
    }
  }

  let btn = doc?.getElementById?.('notify-toggle') ?? null;
  if (!btn && doc) {
    const controls = doc.querySelector?.('.bar .controls');
    if (controls) {
      btn = doc.createElement('button');
      btn.type = 'button';
      btn.id = 'notify-toggle';
      btn.className = 'ghost';
      const soundBtn = doc.getElementById?.('sound-toggle');
      if (soundBtn?.nextSibling) controls.insertBefore(btn, soundBtn.nextSibling);
      else controls.appendChild(btn);
    }
  }

  let saving = false, saveFailed = false, loadFailed = false, browserFailed = false;
  let desktop, desktopBtn, desktopSaving = false, desktopSaveFailed = false;
  const usingDesktop = () => desktop?.enabled && !desktop.failed;
  function applyDesktop(status) {
    if (!summary || desktopSaving || !btn) return;
    desktop = status;
    if (desktop && !desktopBtn) {
      desktopBtn = doc.createElement('button');
      desktopBtn.type = 'button';
      desktopBtn.id = 'fleet-desktop';
      desktopBtn.className = 'ghost';
      btn.after(desktopBtn);
      desktopBtn.addEventListener('click', async () => {
        if (desktopSaving || !desktop) return;
        desktopSaving = true;
        desktopSaveFailed = false;
        renderButton();
        try {
          const enabled = !desktop.enabled;
          const res = await fetchFn('/api/fleet/alerts', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ enabled, lang: hud.lang }), signal: AbortSignal.timeout(5000),
          });
          if (!res.ok) throw Error('fleet alerts');
          const data = await res.json();
          if (data?.enabled !== enabled) throw Error('fleet alerts');
          desktop = data;
        } catch {
          desktopSaveFailed = true;
        } finally {
          desktopSaving = false;
          renderButton();
        }
      });
    }
    renderButton();
  }
  let categories = ['ask', 'error', 'done'];
  let nativeFailed = false;
  const note = doc?.getElementById?.('notify-status');
  function renderButton() {
    if (!btn) return;
    const t = notifyText(hud?.lang);
    const tr = (en, ko) => hud?.lang === 'ko' ? ko : en;
    const native = serverSupported && serverEnabled && !nativeFailed;
    const allowed = win?.Notification?.permission === 'granted' && !browserFailed;
    let name = summary ? tr('Tab alerts off', '탭 알림 꺼짐') : t.btnOff;
    let message = '';
    if (desktopBtn) {
      desktopBtn.hidden = !desktop;
      btn.hidden = !!usingDesktop();
      desktopBtn.disabled = desktopSaving;
      desktopBtn.textContent = desktopSaving ? tr('Saving…', '저장 중…')
        : desktop?.failed ? tr('Fleet desktop alerts failed', '전체 기기 시스템 알림 실패')
        : desktop?.enabled ? tr('Fleet desktop alerts on', '전체 기기 시스템 알림 켜짐')
          : tr('Fleet desktop alerts off', '전체 기기 시스템 알림 꺼짐');
      desktopBtn.setAttribute('aria-pressed', String(!!desktop?.enabled));
      desktopBtn.title = tr('Get alerts here for new waits on every machine, even with all tabs closed. Saved across server restarts.',
        '탭을 닫아도 이 컴퓨터에서 모든 기기의 새 응답 대기를 알립니다. 서버를 재시작해도 설정이 유지됩니다.');
      desktopBtn.setAttribute('aria-description', desktopBtn.title);
    }
    if (saving) name = tr('Saving alerts…', '알림 저장 중…');
    else if (saveFailed || loadFailed) {
      name = loadFailed ? tr('Check alert status', '알림 상태 확인') : tr('Alerts not saved', '알림 저장 실패');
      message = tr('Check the server and retry.', '서버를 확인한 뒤 다시 시도하세요.');
    } else if (enabled && !usingDesktop()) {
      if (native) name = tr('Native alerts', '시스템 알림');
      else if (allowed) name = summary ? tr('Tab alerts · waits', '탭 알림 · 응답 대기') : tr('Browser alerts', '브라우저 알림');
      else {
        name = tr('Alerts blocked', '알림 차단됨');
        message = win?.Notification && !browserFailed
          ? tr('Allow notifications in site settings.', '사이트 설정에서 알림을 허용하세요.')
          : tr('Check browser notification support.', '브라우저 알림 지원 여부를 확인하세요.');
      }
      if (nativeFailed) message = tr('Native alert failed. Retrying on next event. ', '시스템 알림 실패. 다음 이벤트에 재시도합니다. ') + message;
    }
    if (desktopSaveFailed) message = tr('Desktop alert setting not saved. Check the server and retry.', '시스템 알림 설정 저장 실패. 서버를 확인하고 다시 시도하세요.');
    else if (desktop?.failed) message = tr('Fleet desktop alert failed. Retrying on the next wait.', '전체 기기 알림 실패. 다음 응답 대기에 재시도합니다.');
    btn.textContent = name;
    btn.title = summary ? tr('New waits across all filters while this tab is hidden. Resets on reload (N).', '이 탭이 숨겨져 있을 때 모든 새 응답 대기 알림. 새로고침하면 꺼집니다 (N).')
      : t.btnTitle + ' · ' + categories.join(', ');
    btn.setAttribute('aria-pressed', String(enabled));
    btn.setAttribute('aria-label', name);
    btn.setAttribute('aria-description', btn.title);
    if (note) {
      note.hidden = !message;
      note.textContent = message;
    }
  }

  function remember(value) {
    enabled = value;
    if (!summary) {
      writeStoredNotify(storage, value);
      if (hud?.prefs) hud.prefs.notify = value;
    }
  }

  function serverStatus(data) {
    loadFailed = false;
    serverEnabled = Boolean(data.enabled);
    nativeFailed = Boolean(data.supported && data.nativeOk === false);
    serverSupported = Boolean(data.supported);
    if (Array.isArray(data.categories)) categories = data.categories;
  }

  async function syncToServer({ test = false } = {}) {
    if (summary || !isLive() || typeof fetchFn !== 'function' || saving) return;
    saving = true;
    renderButton();
    try {
      const res = await fetchFn('/api/notify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled, test }),
      });
      if (!res?.ok) throw Error('notify');
      serverStatus(await res.json());
      saveFailed = serverEnabled !== enabled;
    } catch {
      saveFailed = true;
    } finally {
      saving = false;
      renderButton();
    }
  }

  let touched = false;
  async function initFromServer() {
    if (summary || !isLive() || typeof fetchFn !== 'function') return;
    try {
      const res = await fetchFn('/api/notify');
      if (!res?.ok) throw Error('notify');
      const data = await res.json();
      if (touched) return;
      serverStatus(data);
      if (serverEnabled && !enabled) remember(true);
      else if (enabled && !serverEnabled) await syncToServer();
    } catch {
      if (!touched) loadFailed = true;
    }
    renderButton();
  }

  function toggleNotify() {
    if (saving || usingDesktop()) return enabled;
    if (loadFailed) {
      void initFromServer();
      return enabled;
    }
    touched = true;
    if (!saveFailed) remember(!enabled);
    saveFailed = browserFailed = false;
    if (summary && !enabled) clearMissing(summary.rows);
    renderButton();
    if (enabled && win?.Notification?.permission === 'default' && (!serverSupported || nativeFailed)) {
      try {
        Promise.resolve(win.Notification.requestPermission()).then(renderButton, renderButton);
      } catch {
        browserFailed = true;
        renderButton();
      }
    }
    void syncToServer({ test: enabled });
    return enabled;
  }

  doc?.addEventListener?.('visibilitychange', renderButton);
  win?.addEventListener?.('focus', renderButton);

  btn?.addEventListener?.('click', () => { toggleNotify(); });

  const langBtn = doc?.getElementById?.('lang-toggle');
  langBtn?.addEventListener?.('click', () => { renderButton(); });

  win?.addEventListener?.('keydown', (e) => {
    if (e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.toLowerCase() === 'n') {
      e.preventDefault();
      toggleNotify();
    }
  });

  function dispatch(ev, fallback = null) {
    if (!ev || ev.replay || ev.demo || usingDesktop()) return;
    const sid = ev.sessionId;
    if (ev.type === 'user' || ev.type === 'prompt' || ev.type === 'thinking' || ev.type === 'say' || ev.type === 'tool_start') {
      if (sid) turnNotifiedBySid.delete(sid);
    }
    const permission = win?.Notification?.permission ?? 'default';
    if (!shouldDispatchBrowserNotification({
      enabled,
      permission,
      docHidden: Boolean(doc?.hidden),
      serverNativeSupported: serverSupported && !fallback,
      serverNativeEnabled: serverEnabled,
    })) {
      return;
    }
    const agent = sid ? office.agents?.get?.(sid) : null;
    const item = fallback ?? classifyBrowserNotifyEvent(ev, summary ? null : agent, hud?.lang);
    if (!item || !categories.includes(item.category)) return;
    if (item.category === 'done' && sid) {
      if (turnNotifiedBySid.has(sid)) return;
      turnNotifiedBySid.add(sid);
    }
    const key = `${sid || 'global'}:${item.category}`;
    const now = Date.now();
    if (now - (lastNotifyAt.get(key) ?? -Infinity) < (item.category === 'error' ? 15000 : 4000)) return;
    lastNotifyAt.set(key, now);

    try {
      const n = new win.Notification(summary ? 'Office Sim' : item.title, {
        body: item.body,
        tag: `office-sim-${sid || 'agent'}-${item.category}`,
      });
      if (summary) pending.set(sid, n);
      n.onerror = () => {
        if (summary && pending.get(sid) !== n) return;
        browserFailed = true;
        lastNotifyAt.delete(key);
        renderButton();
      };
      n.onclick = () => {
        if (summary && (pending.get(sid) !== n || !(summary.allRows ?? summary.rows).get(sid)?.wait)) return;
        win?.focus?.();
        if (summary?.reveal) return summary.reveal(sid);
        if (agent) hud?.revealAgent?.(agent);
        if (agent) {
          if (agent.floor?.index !== office.focusIndex || office.overview) office.focus?.(agent.floor.index);
          office.select?.(agent, { focusPan: true, silent: true });
        }
        if (!summary && sid && isLive() && typeof fetchFn === 'function') {
          fetchFn('/api/focus-terminal', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId: sid }),
          })?.catch?.(() => {});
        }
      };
    } catch {
      lastNotifyAt.delete(key);
      browserFailed = true;
      renderButton();
    }
  }

  if (!summary && office?.onEvent) {
    const original = office.onEvent.bind(office);
    office.onEvent = ev => { original(ev); dispatch(ev); };
  }

  renderButton();
  void initFromServer();

  return {
    get enabled() { return enabled; },
    dispatch, clearMissing, toggleNotify, applyDesktop,
    applyStatus(data) {
      if (summary || saving || !data) return;
      serverStatus(data);
      if (!saveFailed && enabled !== serverEnabled) remember(serverEnabled);
      renderButton();
      if (data.fallback) {
        const { category, sessionId } = data.fallback;
        const t = notifyText(hud?.lang);
        const body = category === 'ask' ? t.askFallback : category === 'done' ? t.doneFallback : t.errFallback;
        dispatch({ sessionId }, { category, title: 'Office Sim', body });
      }
    },
    renderButton,
    syncToServer,
  };
}
