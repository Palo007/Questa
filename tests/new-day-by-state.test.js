// new-day-by-state.test.js -- the new day starts when the state needs it, not once per page:
// an open page after midnight (F67), an old state from a force pull (F3); taps that arrive
// before the start of the day are not lost (F28) and not mixed with the old period (F23).
const { open, profile, task, check, run } = require('./_app-sandbox.js');
const HOUR = 36e5;
// A page that was started today; the clock stands at noon.
function page(tasks){
  const noon = new Date(); noon.setHours(12, 0, 0, 0);
  const off = { v: noon - Date.now() };
  const t = open(profile(), null, { offset: off });
  t.reloads = 0; t.sb.location.reload = () => { t.reloads++; };
  t.sb.__t = tasks;
  t.ev(`S.tasks=structuredClone(__t); S.prefs.paused=false; Object.assign(S.char,{lvl:3,xp:5,hp:50,gold:0}); S.lastCron=dayStamp(new Date()); _dayRolloverDone=true; _bootRolloverPending=false; _loadDayStamp=dayStamp(new Date()); save();`);
  t.day = n => t.ev(`dayStamp(new Date(localDayDateAtOffset(Date.now(),${n})))`);
  t.sheet = open => { t.el('scrim').classList.contains = () => open; };
  return t;
}
const read = () => task('d', 'daily', 'Read', { streak: 9 });
const walk = o => task('h', 'habit', 'Walk', Object.assign({ up: true, down: true, cUp: 0, cDown: 0, resetFreq: 'daily' }, o));
run([
  ['F3: an old state arrives', () => {
    const t = page([read()]);
    t.ev('S.lastCron=dayStamp(new Date(localDayDateAtOffset(Date.now(),-1))); onQuestaSyncRound()');
    check('force pull of yesterday: the question comes', t.ev('_yesterMissed.length') === 1 && t.reloads === 0);
    t.ev("toggleYesterTick('d'); onQuestaSyncRound()");
    check('the next round keeps the tick', t.ev("_yesterTick['d']") === true);
    t.ev('commitYesterCheck(); onQuestaSyncRound(); onQuestaSyncRound()');
    check('one credit, one new day', t.S.tasks[0].streak === 10 && t.S.lastCron === t.day(0) && t.ev('_yesterDay') === 0, [t.S.tasks[0].streak, t.S.lastCron]);
    const w = page([read()]);
    w.ev('_dayRolloverDone=false; S.lastCron=0; checkDay()');
    check('before the start of the page is through: nothing', w.ev('_yesterDay') === 0 && w.reloads === 0);
  }],
  ['F67: open over midnight', () => {
    const t = page([read()]);
    t.ev('checkDay()'); check('same day: nothing', t.reloads === 0);
    t.off.v += 24 * HOUR;
    t.sheet(true); t.ev('checkDay()'); check('a sheet is open: it waits', t.reloads === 0);
    t.sheet(false);
    t.sb.document.activeElement = { tagName: 'INPUT', value: 'half a ti' }; t.ev('checkDay()'); check('typed text: it waits', t.reloads === 0);
    t.sb.document.activeElement = null; t.ev('checkDay()'); check('else the page is loaded again', t.reloads === 1);
  }],
  ['F67: a tap on the old board', () => {
    const t = page([read(), walk(), task('c', 'daily', 'List', { checklist: [{ id: 's', text: 'x', done: false }] }), task('o', 'todo', 'Buy')]);
    t.off.v += 24 * HOUR;
    t.ev("toggle('d')");
    check('the first tap loads the new day and counts nothing', t.reloads === 1 && t.S.tasks[0].streak === 9 && !t.S.tasks[0].done && t.said(/New day/), [t.reloads, t.S.tasks[0].streak]);
    t.ev("toggle('d')");
    check('if the day does not start, the next tap counts', t.reloads === 1 && t.S.tasks[0].done === true);
    for(const code of ["scoreHabit('h',1)", "toggleSub('c','s')"]){
      const u = page(t.sb.__t); u.off.v += 24 * HOUR; u.ev(code);
      check(code + ' waits too', u.reloads === 1 && u.S.tasks[1].cUp === 0 && !u.S.tasks[2].checklist[0].done);
    }
    const v = page(t.sb.__t); v.off.v += 24 * HOUR; v.ev("toggle('o')");
    check('a to-do has no day: it counts', v.reloads === 0 && v.S.tasks[3].done === true);
  }],
  ['F28: taps before the start of the day', () => {
    const t = page([walk({ cUp: 1, cDown: 0, cResetOn: 0 }), walk({ id: 'w', cUp: 4 })]);
    t.ev('S.lastCron=dayStamp(new Date(localDayDateAtOffset(Date.now(),-1))); S.tasks[0].cResetOn=dayStamp(new Date())');
    check('the state still waits for today', t.ev('newDayOwed()') === true);
    t.ev('runCron()');
    check('a count that is of today already stays, an old one goes', t.S.tasks[0].cUp === 1 && t.S.tasks[1].cUp === 0, t.S.tasks.map(x => x.cUp));
    t.ev('S.prefs.paused=true; S.lastCron=dayStamp(new Date(localDayDateAtOffset(Date.now(),-1))); S.tasks[1].cUp=3; S.tasks[1].cResetOn=0; runCron()');
    check('paused: the same', t.S.tasks[0].cUp === 1 && t.S.tasks[1].cUp === 0, t.S.tasks.map(x => x.cUp));
  }],
  ['F23: one side has reset', () => {
    const t = page([]);
    const m = (l, r) => t.ev(`(()=>{ const b=${JSON.stringify(walk({ cUp: 3, cResetOn: 20260917 }))}; const x=_accumCounters(b, Object.assign({},b,${l}), Object.assign({},b,${r}), b, 'a', 'b'); return x.cUp; })()`);
    check('its count is the count of the new period, in both orders', m('{cUp:1,cResetOn:20260918}', '{cUp:6}') === 1 && m('{cUp:6}', '{cUp:1,cResetOn:20260918}') === 1, [m('{cUp:1,cResetOn:20260918}', '{cUp:6}')]);
    check('both reset: the taps add up', m('{cUp:1,cResetOn:20260918}', '{cUp:2,cResetOn:20260918}') === 3);
    check('none reset: the new taps add up', m('{cUp:4}', '{cUp:5}') === 6);
  }]
]);
