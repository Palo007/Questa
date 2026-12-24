// yester-answered-twice.test.js -- the question about yesterday is open on two devices (F54).
// One answers it, the state arrives here by sync, then it is answered here too.
const { open, profile, task, check, run } = require('./_app-sandbox.js');
const day = (t, n) => t.ev(`dayStamp(new Date(localDayDateAtOffset(Date.now(),${n})))`);
function asked(){
  const t = open(profile());
  t.sb.__t = [task('d', 'daily', 'Read', { streak: 10, checklist: [{ id: 'c', text: 'page', done: false }] })];
  t.ev(`S.tasks=structuredClone(__t); S.prefs.paused=false; Object.assign(S.char,{lvl:3,xp:5,hp:50,gold:0});
    S.lastCron=dayStamp(new Date(localDayDateAtOffset(Date.now(),-1))); save(); startDay()`);
  return t;
}
// The state of the other device replaces this one, as a sync round does.
const arrive = (t, code) => t.ev('S.tasks=JSON.parse(JSON.stringify(S.tasks));' + code + ';S.lastCron=dayStamp(new Date())');
const d = t => t.ev('S.tasks[0]');
const isOpen = t => t.ev('_yesterMissed.length') > 0;
const complete = t => t.events().filter(e => e.kind === 'complete').length;
const settle = () => new Promise(r => setTimeout(r, 30));
run([
  ['both say done', async () => {
    const t = asked(); check('the question is open', isOpen(t));
    t.ev("toggleYesterTick('d')");
    arrive(t, 'creditYesterday(S.tasks[0]); S.tasks[0].done=false');
    const xp = t.S.char.xp;
    t.ev('commitYesterCheck()'); await settle();
    check('the second answer gives nothing', d(t).streak === 11 && t.S.char.xp === xp, [d(t).streak, t.S.char.xp, xp]);
    check('one entry in the log', complete(t) === 1, complete(t));
  }],
  ['the other device closed the day with a miss', async () => {
    const t = asked(); t.ev("toggleYesterTick('d')");
    arrive(t, `S.tasks[0].streak=0; S.tasks[0].missedOn=${day(t, -1)}; logHistory(S.tasks[0],{value:0,completed:false,isDue:true},localDayDateAtOffset(Date.now(),-1))`);
    t.ev('commitYesterCheck()'); await settle();
    check('the credit is given once', d(t).streak === 1 && complete(t) === 1, [d(t).streak, complete(t)]);
    check('today is still open: not done, checklist empty', d(t).done === false && d(t).checklist[0].done === false);
    check('the credit is for yesterday, the miss is gone', d(t).doneDay === day(t, -1) && !d(t).missedOn && d(t).history.length === 1 && d(t).history[0].completed === true, d(t).history);
  }],
  ['a tick an old version left on an open day', async () => {
    const t = asked(); t.ev("toggleYesterTick('d')");
    t.ev(`S.tasks[0].done=false; S.tasks[0].doneDay=${day(t, -1)}`); // its new day took the tick off, the day is open here
    t.ev('commitYesterCheck()'); await settle();
    check('yes counts: the streak goes on and no miss is charged', d(t).streak === 11 && d(t).done === false && !d(t).missedOn && t.S.char.hp === 50 && complete(t) === 1, [d(t).streak, t.S.char.hp, complete(t)]);
  }],
  ['a subtask ticked today stays', async () => {
    const t = asked(); t.ev("toggleYesterTick('d')");
    arrive(t, 'S.tasks[0].streak=0; S.tasks[0].checklist[0].done=true');
    t.ev('commitYesterCheck()'); await settle();
    check('the subtask is still ticked', d(t).checklist[0].done === true && d(t).done === false, d(t));
  }],
  ['a tick of today stays', () => {
    const t = asked(); t.ev("toggleYesterTick('d')");
    arrive(t, 'completeTask(S.tasks[0])');
    t.ev('commitYesterCheck()');
    check('done today stays as it is', d(t).done === true && d(t).streak === 11 && d(t).doneDay === day(t, 0), d(t));
  }],
  ['after a sync round', () => {
    let t = asked();
    arrive(t, 'S.tasks[0].streak=0'); t.ev('onQuestaSyncRound()');
    check('day closed elsewhere, nothing ticked here: the question goes', !isOpen(t));
    t = asked(); t.ev("toggleYesterTick('d')");
    arrive(t, 'S.tasks[0].streak=0'); t.ev('onQuestaSyncRound()');
    check('day closed elsewhere with a miss, ticked here: the tick stays', isOpen(t) && t.ev("_yesterTick['d']") === true);
    t = asked(); t.sb.__t = [task('d2', 'daily', 'Run', { streak: 4 })];
    t.ev("S.tasks.push(__t[0]); openYesterCheck(missedYesterdayDailies()); toggleYesterTick('d2'); S.tasks[0].done=true; S.tasks[0].doneDay=dayStamp(new Date(localDayDateAtOffset(Date.now(),-1))); onQuestaSyncRound()");
    check('day open, one is done by now: it leaves the list, the tick stays', t.ev('_yesterMissed.map(x=>x.id).join()') === 'd2' && t.ev("_yesterTick['d2']") === true);
  }],
  ['midnight passes while the question is open', () => {
    const t = asked(); t.ev("toggleYesterTick('d')");
    t.off.v += 864e5; t.ev('commitYesterCheck()');
    check('asked again for the new yesterday, nothing credited', isOpen(t) && d(t).streak === 10 && !t.ev("!!_yesterTick['d']"), [isOpen(t), d(t).streak]);
    t.ev("toggleYesterTick('d'); commitYesterCheck()");
    check('then it counts', d(t).streak === 11 && t.S.lastCron === day(t, 0));
  }]
]);
