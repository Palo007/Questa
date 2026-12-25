// Reminders stay silent for a daily already ticked today and while tracking is paused.
// The same cases: ReminderTickedPausedTest.kt in the Android app.
//
// Run: node tests/reminder-ticked-paused.test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { extractFunction } = require('./_extract.js');

let failures = 0;
function eq(d, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) console.log('[PASS] ' + d); else { console.error('[FAIL] ' + d + ' -- got ' + a + ', want ' + b); failures++; }
}
const src = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const helpers = src.match(/\/\* BEGIN_REMINDER_HELPERS \*\/([\s\S]*?)\/\* END_REMINDER_HELPERS \*\//)[0];
const fns = ['reminderFiredHere(key, add)', 'checkReminders()', 'loadMissedReminders()', 'saveMissedReminders(list)', 'runReminderPass()', 'setPause(n)']
  .map(f => extractFunction(src, new RegExp('^function ' + f.replace(/[()]/g, '\\$&') + ' ?\\{', 'm'), f)).join('\n');

// 2026-09-24 is a Thursday.
const at = (d, hh, mm) => new Date(2026, 8, d, hh, mm || 0).getTime();
const task = (extra, time) => Object.assign({ id: 'a', type: 'daily', title: 'Pills',
  reminders: [{ id: 'r', enabled: true, kind: 'weekly', time: time || '12:00', lastFiredKey: '' }] }, extra);

function world(tasks, prefs) {
  const w = { now: 0, shown: [], store: {}, S: { prefs: Object.assign({ notificationsEnabled: true }, prefs), tasks } };
  function D(...a) { return a.length ? new Date(...a) : new Date(w.now); }
  D.now = () => w.now;
  function N(title, o) { w.shown.push(o.body); }
  N.permission = 'granted';
  const sb = { Date: D, console, Notification: N, navigator: {}, S: w.S, save() {}, now: () => w.now, closeOpt() {}, openSettings() {}, renderStats() {}, renderMissedReminders() {},
    localStorage: { getItem: k => (k in w.store ? w.store[k] : null), setItem: (k, v) => { w.store[k] = String(v); }, removeItem: k => { delete w.store[k]; } } };
  vm.createContext(sb);
  vm.runInContext(helpers + '\n' + fns, sb);
  w.pass = ms => { w.now = ms; const n = w.shown.length; sb.runReminderPass(); return w.shown.length - n; };
  w.pause = (ms, on) => { w.now = ms; sb.setPause(on); };
  w.missed = () => JSON.parse(w.store['questa.missedReminders.v1'] || '[]').map(x => x.date);
  return w;
}

for (const [name, extra, want] of [
  ['a daily ticked today is silent', { done: true, doneDay: 20260924 }, 0],
  ['ticked without a day is silent', { done: true }, 0],
  ['ticked with day 0 is silent', { done: true, doneDay: 0 }, 0],
  ['a tick left from yesterday still rings', { done: true, doneDay: 20260923 }, 1],
  ['not ticked rings', { done: false, doneDay: 20260923 }, 1],
  ['taken back today rings', { done: false, doneDay: 20260924 }, 1],
  ['a habit rings whatever its marks say', { type: 'habit', done: true, doneDay: 20260924 }, 1],
]) {
  eq(name + ' (on time)', world([task(extra)]).pass(at(24, 12)), want);
  eq(name + ' (late)', world([task(extra)]).pass(at(24, 13)), want);
}

{
  const list = extra => { const w = world([task(extra, '21:00')]); w.store['questa.reminderLastCheck'] = String(at(23, 20)); w.pass(at(24, 7)); return w.missed(); };
  eq("yesterday's open daily is listed", list({ done: false }), ['2026-09-23']);
  eq("a daily ticked yesterday is not listed", list({ done: false, doneDay: 20260923 }), []);
  eq("a daily that is ticked now is not listed", list({ done: true, doneDay: 20260924 }), []);
}

{
  const w = world([task({}), task({ id: 'b', type: 'habit' })], { paused: true });
  eq('paused: nothing at the time', w.pass(at(24, 12)), 0);
  eq('paused: the synced fire key is not touched', w.S.tasks.map(t => t.reminders[0].lastFiredKey), ['', '']);
  w.S.prefs.paused = false;
  eq('resumed the same day: nothing comes late', w.pass(at(24, 13)), 0);
  eq('the next day rings again', w.pass(at(25, 12)), 2);
}
{
  const w = world([task({}, '21:00')], { paused: true });
  w.store['questa.reminderLastCheck'] = String(at(22, 20));
  w.pass(at(24, 7));
  eq('paused: earlier days are not listed', w.missed(), []);
  w.S.prefs.paused = false;
  w.pass(at(24, 8));
  eq('resumed: nothing of the pause is listed', w.missed(), []);
}
{
  // The slot passed during the pause, but no check has run since.
  const w = world([task({})]);
  w.pass(at(24, 11));
  w.pause(at(24, 11, 55), true);
  w.pause(at(24, 12, 5), false);
  eq('resumed before the next check: nothing comes late', [w.shown.length, w.pass(at(24, 12, 8))], [0, 0]);
  eq('and tracking runs again', [w.S.prefs.paused, w.pass(at(25, 12))], [false, 1]);
}

{
  let ok = false, asked = [];
  const sb = { S: { rewards: [{ id: 'r1', title: 'Coffee' }, { id: 'r2', title: 'Game' }] }, REDIT: { id: 'r1', title: 'Coffee', cost: 1 }, log: [],
    confirmDialog: (a, b) => { asked.push(a + ': ' + b); return Promise.resolve(ok); }, logEvent(e) { sb.log.push(e.kind); }, delMark(id) { sb.log.push('mark ' + id); },
    closeSheet() { sb.log.push('close'); }, save() {}, render() {} };
  vm.createContext(sb);
  vm.runInContext(extractFunction(src, /^function delReward\(\)\s*\{/m, 'delReward'), sb);
  const settle = () => new Promise(r => setTimeout(r, 0));
  (async () => {
    sb.delReward(); await settle();
    eq('Cancel keeps the reward', [sb.S.rewards.length, sb.log.length], [2, 0]);
    ok = true;
    sb.delReward(); await settle();
    eq('Yes deletes it', [sb.S.rewards.map(r => r.id), sb.log], [['r2'], ['rewardDelete', 'mark r1', 'close']]);
    eq('it asked both times', asked, ['Delete Reward: Delete this reward?', 'Delete Reward: Delete this reward?']);
    console.log(failures ? '\nFAILED: ' + failures : '\nALL PASSED');
    process.exit(failures ? 1 : 0);
  })();
}
