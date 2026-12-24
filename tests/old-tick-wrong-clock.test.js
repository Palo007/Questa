// old-tick-wrong-clock.test.js -- what the start of a day makes of old data:
// a tick from days ago is not a tick for yesterday (F37), and a lastCron far in the future,
// left by a wrong clock, does not stop the new day (F43).
const { open, profile, task, check, run } = require('./_app-sandbox.js');
const day = (t, n) => t.ev(`dayStamp(new Date(localDayDateAtOffset(Date.now(),${n})))`);
function tab(tasks, lastCron){
  const t = open(profile());
  t.sb.__t = tasks;
  t.ev(`S.tasks=structuredClone(__t); S.prefs.paused=false; Object.assign(S.char,{lvl:3,xp:5,hp:50,gold:0}); S.lastCron=dayStamp(new Date(localDayDateAtOffset(Date.now(),${lastCron})));`);
  return t;
}
// A daily ticked n days from today (null: a tick without a day).
const ticked = (t, i, n) => t.ev(`Object.assign(S.tasks[${i}], {done:true}, ${n === null} ? {} : {doneDay:dayStamp(new Date(localDayDateAtOffset(Date.now(),${n}))), doneAt:localDayDateAtOffset(Date.now(),${n})})`);
const missed = t => t.ev("missedYesterdayDailies().map(x=>x.id).join()");
const dailies = n => Array.from({ length: n }, (_, i) => task('d' + i, 'daily', 'D' + i, { streak: 10 }));
run([
  ['F37', () => {
    const t = tab(dailies(6), -5);
    ticked(t, 0, -5); ticked(t, 1, -1); ticked(t, 2, 0); ticked(t, 3, null); ticked(t, 4, -2);
    check('5 days away: asked about the old ticks and the unticked one', missed(t) === 'd0,d4,d5', missed(t));
    check('an old tick can be credited', t.ev('creditYesterday(S.tasks[4])') === true && t.S.tasks[4].streak === 11 && t.S.tasks[4].doneDay === day(t, -1));
    check('a tick of yesterday, of today or without a day is not credited again', t.ev('[1,2,3].some(i=>creditYesterday(S.tasks[i]))') === false);
    t.ev('runCron()');
    check('the new day: a miss for the old tick, once', t.ev('S.tasks.map(x=>x.streak).join()') === '0,10,10,10,11,0', t.ev('S.tasks.map(x=>x.streak).join()'));
    check('only yesterday costs HP', t.S.char.hp > 45 && t.S.char.hp < 50 && t.S.tasks[0].missedOn === day(t, -1), t.S.char.hp);
    check('all are open for today', t.ev('S.tasks.every(x=>!x.done)'));
    const old = tab(dailies(1), -5); ticked(old, 0, -5); old.ev('delete S.tasks[0].doneDay');
    check('a tick of an older version: the day comes from doneAt', missed(old) === 'd0', missed(old));
  }],
  ['F43', () => {
    let t = tab([task('d', 'daily', 'Read', { streak: 10 }), task('h', 'habit', 'Walk', { cUp: 4, cDown: 1, resetFreq: 'daily' })], 365);
    check('a year ahead: the question comes', missed(t) === 'd', missed(t));
    t.ev('runCron()');
    check('a year ahead: the new day starts and sets the right date', t.S.lastCron === day(t, 0) && t.S.tasks[1].cUp === 0 && t.S.tasks[0].streak === 0, [t.S.lastCron, t.S.tasks[1].cUp]);
    t = tab([task('h', 'habit', 'Walk', { cUp: 4, resetFreq: 'daily' })], 365);
    t.ev('S.prefs.paused=true; runCron()');
    check('a year ahead, paused: the same', t.S.lastCron === day(t, 0) && t.S.tasks[0].cUp === 0);
    t = tab(dailies(1), 1); ticked(t, 0, 0); t.ev('runCron()');
    check('one day ahead (flight west): nothing happens', t.S.lastCron === day(t, 1) && t.S.tasks[0].done === true && missed(t) === '');
    t = tab(dailies(1), 365); ticked(t, 0, 365); t.ev('S.tasks[0].done=false');
    check('a tick from the wrong clock does not refuse the credit', t.ev('creditYesterday(S.tasks[0])') === true);
  }]
]);
