// reminder-passed-notice.test.js -- saving a to-do whose reminder time is already past says so, once.
// Same cases as ReminderPassedNoticeTest.kt in the Android app.
const { open, profile, task, check, run, wait } = require('./_app-sandbox.js');
const TEXT = 'Saved, but the reminder time has already passed';
const once = s => { if(!s) return null; const off = /^off /.test(s), [date, time] = s.replace('off ', '').split(' ');
  return { id: 'r', enabled: !off, kind: 'once', time, date, lastFiredKey: '' }; };
// name, reminder before, reminder saved, to-do done, now, message
const CASES = [
  ["new, this morning",null,"2026-12-24 09:00",false,"2026-12-24T20:15:00",true],
  ["new, an earlier day",null,"2026-12-23 23:00",false,"2026-12-24T08:00:00",true],
  ["new, this very minute",null,"2026-12-24 20:15",false,"2026-12-24T20:15:30",false],
  ["new, one minute ago",null,"2026-12-24 20:14",false,"2026-12-24T20:15:00",true],
  ["new, later today",null,"2026-12-24 21:00",false,"2026-12-24T20:15:00",false],
  ["new, tomorrow morning",null,"2026-12-25 09:00",false,"2026-12-24T20:15:00",false],
  ["new, next year",null,"2027-01-01 00:00",false,"2026-12-31T23:59:59",false],
  ["old and unchanged","2026-12-23 09:00","2026-12-23 09:00",false,"2026-12-24T20:15:00",false],
  ["time changed","2026-12-24 08:00","2026-12-24 09:00",false,"2026-12-24T20:15:00",true],
  ["date changed","2026-12-23 09:00","2026-12-24 09:00",false,"2026-12-24T20:15:00",true],
  ["switched on again","off 2026-12-24 09:00","2026-12-24 09:00",false,"2026-12-24T20:15:00",true],
  ["a to-do that is done",null,"2026-12-24 09:00",true,"2026-12-24T20:15:00",false],
  ["a date that is no date",null,"nope 09:00",false,"2026-12-24T20:15:00",false],
];
async function start(now, t0){
  const t = open(profile(), null); await wait(20); t.S.tasks = [t0]; t.S.tags = [];
  const at = new Date(now).getTime();
  t.sb.Date = class extends Date { constructor(...a){ if(a.length) super(...a); else super(at); } static now(){ return at; } };
  return t;
}
const said = t => t.D.filter(x => String(x).includes(TEXT)).length;
const save = (t, js) => { t.ev('openEdit("a","todo")'); t.el('eTitle').value = 'x'; t.el('eNotes').value = ''; t.ev((js || '') + ';saveTask()'); };
run([
  ['when saving', async () => {
    for (const [name, prev, saved, done, now, msg] of CASES) {
      const p = once(prev), r = once(saved);
      const t = await start(now, task('a', 'todo', 'a', { done, reminders: p ? [p] : [] }));
      save(t, 'EDIT._reminderEnabled=true;EDIT._tempReminderTime=' + JSON.stringify(r.time) + ';EDIT._tempReminderDate=' + JSON.stringify(r.date));
      check(name + (msg ? ': says so once' : ': says nothing'), said(t) === (msg ? 1 : 0), t.D);
      check(name + ': is saved', t.S.tasks[0].title === 'x' && t.S.tasks[0].reminders[0].date === r.date, t.S.tasks[0]);
    }
  }],
  ['not for others', async () => {
    const NOW = '2026-12-24T20:15:00';
    let t = await start(NOW, task('a', 'daily', 'a', { repeat: [true,true,true,true,true,true,true] }));
    save(t, 'EDIT._reminderEnabled=true;EDIT._tempReminderTime="09:00"');
    check('a daily rings again, no message', said(t) === 0, t.D);
    t = await start(NOW, task('a', 'todo', 'a', { reminders: [once('2026-12-24 09:00')] }));
    save(t, 'EDIT._reminderEnabled=false');
    check('switching it off, no message', said(t) === 0, t.D);
  }],
]);
