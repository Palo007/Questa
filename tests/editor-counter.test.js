// editor-counter.test.js -- a counter changed in the task editor corrects the number and
// nothing else (F2, F33), and taps that arrived while the editor was open stay (F34).
const { open, profile, task, check, run } = require('./_app-sandbox.js');
const HABITS = [task('h', 'habit', 'Pushups', { up: true, down: true, cUp: 4, cDown: 1, value: 0 }),
  task('l', 'habit', 'Logged', { up: true, down: true, difficulty: 'log', cUp: 0, cDown: 0 })];
function tab(){
  const t = open(profile());
  t.sb.__t = HABITS; t.ev('S.tasks=structuredClone(__t); Object.assign(S.char,{lvl:3,xp:5,gold:300,hp:40,mp:7}); S.lastCron=dayStamp(new Date()); save()');
  return t;
}
const hero = t => t.ev('JSON.stringify([S.char.lvl,S.char.xp,S.char.gold,S.char.hp,S.char.mp])');
// Opens the editor, runs `mid` (a sync, a tap) and `edit` in the sheet, saves.
function save(t, id, mid, edit){
  t.ev(`openEdit(${JSON.stringify(id)})`);
  if(mid) t.ev(mid);
  t.el('eTitle').value = t.ev('EDIT.title');
  t.ev(edit); t.ev('saveTask()');
  return t.ev(`S.tasks.find(x=>x.id===${JSON.stringify(id)})`);
}
run([
  ['F34 taps that arrive while the editor is open', () => {
    const t = tab();
    let h = save(t, 'h', "S.tasks[0].cUp=9; S.tasks[0].cDown=3", 'adjustCount(1,1); adjustCount(-1,-1)');
    check('F34: live 9, one more in the editor: 10', h.cUp === 10, h.cUp);
    check('F34: the same for minus: live 3, one less: 2', h.cDown === 2, h.cDown);
    h = save(t, 'h', 'S.tasks[0].cUp=0', 'adjustCount(-1,1)');
    check('F34: never below 0', h.cUp === 0, h.cUp);
    h = save(t, 'h', 'S.tasks[0].cUp=6', 'document.getElementById("eNotes").value="x"');
    check('F34: an untouched counter stays live', h.cUp === 6 && h.notes === 'x', h.cUp);
  }],
  ['F2 repetitions without a reward', () => {
    const t = tab(), before = hero(t);
    t.ev("addReps('h',20)");
    const h = save(t, 'h', '', 'EDIT.cUp=0; EDIT.cDown=4');
    check('F2: counter corrected', h.cUp === 0 && h.cDown === 4, [h.cUp, h.cDown]);
    check('F2: XP, gold, HP and MP stay', hero(t) === before, [before, hero(t)]);
    check('F2: the habit keeps its colour (value)', h.value === 0, h.value);
  }],
  ['F33 a habit that only logs', () => {
    const t = tab(), before = hero(t);
    const h = save(t, 'l', '', 'EDIT.cUp=3; EDIT.cDown=2');
    check('F33: counters 3 and 2, nothing earned or lost', h.cUp === 3 && h.cDown === 2 && hero(t) === before, [h.cUp, h.cDown, hero(t)]);
  }],
  ['activity log', async () => {
    const t = tab(); save(t, 'h', '', 'adjustCount(1,1)');
    await new Promise(r => setTimeout(r, 30));
    const e = t.events().filter(x => x.kind === 'edit')[0];
    check('the edit is logged without amounts', !!e && e.changes[0].field === 'counter' && !e.counter, e);
  }]
]);
