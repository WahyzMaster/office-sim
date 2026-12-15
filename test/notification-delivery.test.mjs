import '../scripts/fake-root-guard.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { SystemNotifier } from '../src/system-notify.mjs';
import { installSystemNotifications } from '../public/js/system-notify.js';

function setup({ fleet, permission = 'granted', fetchFn } = {}) {
  const alerts = [];
  const button = { addEventListener() {}, setAttribute(k, v) { this[k] = v; }, after(el) { this.next = el; } };
  const note = {};
  const doc = { hidden: true, getElementById: id => ({ 'notify-toggle': button, 'notify-status': note })[id] };
  doc.createElement = () => ({ ...button, addEventListener(type, fn) { this[type] = fn; } });
  const win = { Notification: class {
    static permission = permission;
    constructor(title, { body }) { alerts.push([title, body]); }
  } };
  const hud = { lang: 'en', fleet, prefs: {} };
  const ctl = installSystemNotifications({ office: {}, hud, doc, win, fetchFn });
  return { alerts, button, note, ctl, hud };
}

test('Fleet identifies denied permission and explains the scope of tab alerts', () => {
  const { button, note, ctl } = setup({ fleet: { rows: new Map() }, permission: 'denied' });
  ctl.toggleNotify();
  assert.equal(button.textContent, 'Alerts blocked');
  assert.equal(button['aria-label'], button.textContent);
  assert.match(button['aria-description'], /all filters.*hidden.*reload/);
  assert.match(note.textContent, /site settings/);
  ctl.toggleNotify();
  assert.equal(note.hidden, true);
});

test('Fleet desktop option syncs across tabs, pauses browser duplicates and reports failed saves', async () => {
  const posts = [];
  const { button, note, ctl, alerts } = setup({ fleet: { rows: new Map() }, fetchFn: async (url, opts) => {
    const body = JSON.parse(opts.body);
    posts.push([url, body]);
    return { ok: posts.length === 1, json: async () => body };
  } });
  ctl.applyDesktop(undefined);
  assert.equal(button.next, undefined, 'unsupported servers offer browser alerts only');
  ctl.toggleNotify();
  ctl.applyDesktop({ enabled: false, failed: false });
  await button.next.click();
  assert.deepEqual(posts, [['/api/fleet/alerts', { enabled: true, lang: 'en' }]]);
  assert.equal(button.hidden, true);
  ctl.dispatch({ type: 'tool_wait', sessionId: 'a' });
  assert.equal(alerts.length, 0);
  ctl.applyDesktop({ enabled: true, failed: true });
  assert.match(button.next.textContent, /failed/);
  assert.equal(button.hidden, false);
  ctl.dispatch({ type: 'tool_wait', sessionId: 'b' });
  assert.equal(alerts.length, 1);
  await button.next.click();
  assert.match(note.textContent, /not saved/);
  assert.equal(button.next['aria-pressed'], 'true');
});

test('retry a failed Local save without changing categories, then follow server changes', async () => {
  const posts = [];
  const { button, ctl, alerts, hud } = setup({ fetchFn: async (_, options) => {
    if (options) posts.push(JSON.parse(options.body));
    return { ok: posts.length !== 1, json: async () => ({
      enabled: !!posts.length, supported: false, categories: ['ask', 'tool_error'],
    }) };
  } });
  await tick();
  ctl.toggleNotify();
  await tick();
  assert.equal(button.textContent, 'Alerts not saved');
  ctl.toggleNotify();
  await tick();
  assert.deepEqual(posts, Array(2).fill({ enabled: true, test: true }));
  assert.equal(button.textContent, 'Browser alerts');
  assert.equal(hud.prefs.notify, true);
  ctl.dispatch({ type: 'turn_end', sessionId: 's' });
  ctl.dispatch({ type: 'tool_end', sessionId: 's', ok: false, tool: 'Read' });
  assert.equal(alerts.length, 1);
  ctl.applyStatus({ enabled: false, supported: false });
  assert.equal(button.textContent, 'Notify Off');
  assert.equal(hud.prefs.notify, false);
});

test('native failure triggers a single browser fallback and the next native attempt can recover', async () => {
  let attempts = 0;
  const notifier = new SystemNotifier({
    platform: 'darwin', enabled: true, categories: ['ask'],
    execFileFn: (_path, _argv, _opts, cb) => cb(++attempts === 1 ? new Error('unavailable') : null),
    onNativeStatus: fallback => ctl.applyStatus({ ...notifier.status(), fallback }),
  });
  const { ctl, alerts, button, note } = setup({ fetchFn: async () => ({ ok: true, json: async () => notifier.status() }) });
  await tick();
  for (const sessionId of ['first', 'next']) {
    const event = { sessionId, type: 'tool_start', tool: 'AskUserQuestion', question: 'Private detail' };
    ctl.dispatch(event);
    notifier.observeEvent(event);
    await tick();
    if (attempts === 1) {
      assert.equal(button.textContent, 'Browser alerts');
      assert.match(note.textContent, /failed/);
    }
  }
  assert.equal(attempts, 2);
  assert.equal(button.textContent, 'Native alerts');
  assert.equal(note.hidden, true);
  assert.deepEqual(alerts, [['Office Sim', 'Waiting for your input or approval']]);
});
