// untick-level-streak.test.js -- un-ticking takes back what the tick gave: the level with
// the XP (F60), and the streak only if that tick raised it (F32).
const { open, profile, task, check, run } = require('./_app-sandbox.js');
function tab(char, o){
  const t = open(profile());
  t.sb.__t = [task('d', 'daily', 'Read', Object.assign({ value: 0, streak: 10, history: [] }, o)), task('t', 'todo', 'Post', { value: 0 })];
  t.sb.__c = char;
  t.ev('S.tasks=structuredClone(__t); Object.assign(S.char,__c); S.prefs.paused=false; S.lastCron=dayStamp(new Date()); save()');
  return t;
}
const tick = (t, id) => t.ev(`completeTask(S.tasks.find(x=>x.id==='${id}'))`);
const untick = (t, id) => t.ev(id === 'd' ? 'uncompleteDaily(S.tasks[0])' : 'uncompleteTodo(S.tasks[1])');
const lx = t => t.ev('S.char.lvl+"/"+S.char.xp');
const streak = t => t.ev('S.tasks[0].streak');
run([
  ['F60 level', () => {
    const t = tab({ lvl: 12, xp: 290, hp: 7, gold: 10, mp: 0 });
    tick(t, 'd'); check('F60: the tick gives level 13', t.S.char.lvl === 13, lx(t));
    untick(t, 'd'); check('F60: the un-tick takes it back: 12/290', lx(t) === '12/290', lx(t));
    check('F60: HP stay as they are', t.S.char.hp === 50, t.S.char.hp);
    tick(t, 't'); untick(t, 't'); check('F60: the same for a to-do', lx(t) === '12/290', lx(t));
    const bad = [];
    for(let l = 1; l <= 30; l++){
      t.ev(`S.char.lvl=${l}; S.char.xp=xpToLevel(${l})-1`); const was = lx(t);
      tick(t, 'd'); untick(t, 'd'); if(lx(t) !== was) bad.push([was, lx(t)]);
    }
    check('F60: every level border from 1 to 30', !bad.length, bad.slice(0, 3));
    t.ev('S.char.lvl=1; S.char.xp=0; S.char.gold=0'); tick(t, 'd'); t.ev('S.char.xp=0; S.char.gold=0'); untick(t, 'd');
    check('F60: never below level 1, 0 XP and 0 gold', lx(t) === '1/0' && t.S.char.gold === 0, [lx(t), t.S.char.gold]);
  }],
  ['F32 streak and pause', () => {
    let t = tab({ lvl: 3, xp: 0 });
    tick(t, 'd'); t.ev('S.prefs.paused=true'); untick(t, 'd');
    check('F32: tick, pause on, un-tick: 10', streak(t) === 10, streak(t));
    tick(t, 'd'); t.ev('S.prefs.paused=false'); untick(t, 'd');
    check('F32: paused tick, pause off, un-tick: 10', streak(t) === 10, streak(t));
    tick(t, 'd'); t.ev('delete S.tasks[0]._gr.st'); untick(t, 'd');
    check('F32: a tick of an older version: as before', streak(t) === 10, streak(t));
    tick(t, 'd'); check('F32: the mark is in _gr only', t.ev('S.tasks[0]._gr.st') === 1 && !('st' in t.ev('S.tasks[0].history.at(-1).reward')));
  }],
  ['F32 credited for yesterday', () => {
    const t = tab({ lvl: 3, xp: 0 });
    t.ev('S.lastCron=dayStamp(new Date(Date.now()-864e5)); creditYesterday(S.tasks[0]); S.prefs.paused=true'); untick(t, 'd');
    check('F32: credit, pause on, un-tick: 10', streak(t) === 10, streak(t));
  }]
]);
