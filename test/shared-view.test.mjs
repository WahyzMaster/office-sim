import test from 'node:test';
import assert from 'node:assert/strict';
import { fleetView, sceneTool, changesSince, observeFleet } from '../public/js/fleet.js';
import { installSystemNotifications } from '../public/js/system-notify.js';

const base = { id:'s', agent:'codex', label:'Repo', project:'p', wait:null, last:'AskUserQuestion', open:1, calls:3 };
const report = (row, generation='g') => fleetView([{id:'pc', age:0, status:'reporting', generation, sessions:[row]}], 0).rows[0];

test('closed question alongside an open operation cannot send the character to the desk', () => {
  const row = report(base);
  assert.equal(row.state, 'working');
  assert.equal(sceneTool(row).room, 'here');
  assert.equal(sceneTool({...row, open:0}), null);
});

for (const wait of ['question', 'plan', 'permission']) {
  test('shared wait semantics and silent baselines for ' + wait, () => {
    const row = report({...base, wait});
    const tool = sceneTool(row);
    assert.equal(tool.toolUseId, row.id + ':' + wait);
    if (wait === 'permission') assert.equal(tool.awaitsApproval, true);
    else assert.equal(tool.room, 'desk');
    assert.deepEqual(changesSince(undefined, row), []);
    assert.deepEqual(changesSince(row, row), []);
    assert.deepEqual(changesSince(report(base), row), [wait]);
    assert.deepEqual(changesSince(report(base,'old'), row), []);
  });
}

test('counter deltas reflect only the last interval', () => {
  assert.deepEqual(changesSince(report(base), report({...base,calls:6})), [3]);
  assert.deepEqual(changesSince(report(base), report({...base,calls:1})), []);
});

test('waits are tracked across all machines, including new sessions after an empty healthy report', () => {
  const changes = [];
  let previous;
  const poll = (sessions, status = 'reporting', generation = 'g', elapsed = 0) => {
    const machines = [{id:'desktop', status, age:0, generation, sessions},
      {id:'laptop', status:'reporting', age:0, generation:'g', sessions:[base]}];
    const { rows, sources } = fleetView(machines, elapsed);
    previous = observeFleet(previous, sources, rows, (r, change) => changes.push([r.machine, change]));
  };
  const wait = { ...base, wait:'permission' };
  poll([]);
  poll([wait]);
  poll([wait]);
  poll([base]);
  poll([wait]);
  assert.deepEqual(changes, [['desktop','permission'], ['desktop','cleared'], ['desktop','permission']]);
  poll([], 'retrying');
  poll([wait]);
  poll([], 'reporting', 'g', 10000);
  poll([wait]);
  poll([wait], 'reporting', 'new');
  previous = null;
  poll([wait]);
  assert.equal(changes.length, 3, 'recovery, restarts and initial snapshots are quiet');
});

test('Fleet clicks reveal a hidden wait and ignore an expired one', () => {
  const row = report({...base, wait:'question'});
  const seen = [], notices = [];
  class Notification {
    static permission = 'granted';
    constructor() { notices.push(this); }
    close() { this.closed = true; }
  }
  const fleet = {rows:new Map(), allRows:new Map([[row.id,row]]), reveal:id => seen.push(id)};
  const ctl = installSystemNotifications({office:{agents:new Map()}, hud:{fleet}, doc:{hidden:true}, win:{Notification}});
  ctl.toggleNotify();
  ctl.dispatch({type:'tool_wait', sessionId:row.id, waiting:true});
  notices[0].onclick();
  fleet.allRows.clear();
  ctl.clearMissing(fleet.allRows);
  notices[0].onclick();
  assert.deepEqual(seen, [row.id]);
  assert.equal(notices[0].closed, true);
});

test('inactive sources and expired reports cannot carry sessions', () => {
  const m = { id:'box', generation:'gen', sessions:Array(500).fill(base), age:9500 };
  for (const status of ['denied', 'incomplete', 'incompatible', 'stale']) {
    assert.equal(fleetView([{...m, status}], 0).rows.length, 0);
  }
  assert.equal(fleetView([{...m, status:'retrying'}], 499).rows.length, 500);
  assert.equal(fleetView([{...m, status:'retrying'}], 500).rows.length, 0);
});

test('Fleet browser alerts opt in separately, expire and never invoke local actions', async () => {
  const calls = [], alerts = [], selected = [];
  class Notification {
    static permission = 'granted';
    constructor(title, options) { alerts.push(this); this.title = title; this.body = options.body; }
    close() { this.closed = true; }
  }
  const row = report({...base, wait:'question'});
  const fleet = { rows:new Map([[row.id, row]]) };
  const office = { agents:fleet.rows, select:(...args) => selected.push(args) };
  const notify = installSystemNotifications({
    office, hud:{fleet, lang:'en'}, doc:{hidden:true},
    win:{Notification, localStorage:{getItem:() => '1', setItem:() => calls.push('write')}},
    fetchFn:url => calls.push(url),
  });
  const event = {type:'tool_wait', waiting:true, sessionId:row.id};
  notify.dispatch(event);
  assert.equal(alerts.length, 0);
  notify.toggleNotify();
  await notify.syncToServer();
  notify.dispatch({...event, replay:true});
  notify.dispatch(event);
  notify.dispatch(event);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].title, 'Office Sim');
  assert.ok(!alerts[0].body.includes(row.id));
  alerts[0].onclick();
  fleet.rows.clear();
  notify.clearMissing(fleet.rows);
  assert.ok(alerts[0].closed);
  alerts[0].onclick();
  assert.deepEqual(selected, [[row, { focusPan: true, silent: true }]]);
  assert.deepEqual(calls, []);
});
