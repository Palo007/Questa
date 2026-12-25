// reminder-default-date.test.js -- the date a new to-do reminder starts with: today, or tomorrow
// once 09:00 has come. Same cases as ReminderDefaultDateTest.kt in the Android app.
const { open, profile, task, check, run, wait } = require('./_app-sandbox.js');
const clock = (t, s) => { const at = new Date(s).getTime();
  t.sb.Date = class extends Date { constructor(...a){ if(a.length) super(...a); else super(at); } static now(){ return at; } }; };
async function start(now, tasks){
  const t = open(profile(), null); await wait(20);
  t.S.tasks = tasks || [task('a', 'todo', 'a')]; t.S.tags = []; clock(t, now); return t;
}
const edit = (t, id, type) => { t.ev('openEdit(' + JSON.stringify(id) + ',' + JSON.stringify(type || 'todo') + ')');
  t.el('eTitle').value = 'x'; t.el('eNotes').value = ''; return t.ev('EDIT._tempReminderTime+" "+EDIT._tempReminderDate'); };
const CASES = [
  ['2026-12-24T00:00:00', '2026-12-24'],
  ['2026-12-24T08:59:59', '2026-12-24'],
  ['2026-12-24T09:00:00', '2026-12-25'],
  ['2026-12-24T20:15:00', '2026-12-25'],
  ['2026-12-31T23:59:59', '2027-01-01'],
  ['2028-02-28T12:00:00', '2028-02-29'],
  ['2026-10-24T20:00:00', '2026-10-25'],
];
run([
  ['default date', async () => {
    for (const [now, date] of CASES) {
      let t = await start(now), got = edit(t, 'a');
      check('a to-do opened at ' + now + ' suggests ' + date, got === '09:00 ' + date, got);
      got = edit(t, null, 'todo');
      check('a new to-do too', got === '09:00 ' + date, got);
    }
  }],
  ['it rings', async () => {
    const t = await start('2026-12-24T20:15:00'); edit(t, 'a');
    t.ev('EDIT._reminderEnabled=true;saveTask()');
    const at = (f, s) => { t.sb.__d = new Date(s); return t.ev(f + '(S.tasks[0],S.tasks[0].reminders[0],__d)'); };
    check('saved for tomorrow', t.S.tasks[0].reminders[0].date === '2026-12-25', t.S.tasks[0].reminders);
    check('not missed this evening', at('isReminderMissed', '2026-12-24T20:16:00') === false);
    check('due tomorrow at 09:00', at('isReminderDue', '2026-12-25T09:00:00') === true);
  }],
  ['a stored date stays', async () => {
    const t = await start('2026-12-24T20:15:00', [task('a', 'todo', 'a', { reminders: [{ id: 'r', enabled: true, kind: 'once', time: '08:00', date: '2026-12-24', lastFiredKey: '' }] })]);
    const got = edit(t, 'a');
    check('a set reminder opens as it was saved', got === '08:00 2026-12-24', got);
  }],
]);
