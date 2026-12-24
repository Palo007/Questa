// F73: what was pushed by force stays, also after the next ordinary sync of the other devices.
// F6: force push replaces a damaged state.json.
const { open, profile, cloud, wait, task, check, run } = require('./_app-sandbox.js');
const A_ID = 'a'.repeat(12), B_ID = 'b'.repeat(12);
const state = c => JSON.parse(c.files.get('/state.json').text).state;
const err = d => d.ev('syncCfg().lastError');
const sync = async d => { await d.ev('syncNow()'); await wait(10); };
const titles = s => s.tasks.map(t => t.title).sort().join();
const plain = s => JSON.stringify([titles(s), s.char.gold, s.rewards.map(r => r.title).sort(), s.tags.map(t => t.name).sort(), !!(s.pause || s.prefs).paused]);

async function pair(){
  const c = cloud(), clock = { v: 0 }, A = open(profile(), c, { id: A_ID, offset: clock }), B = open(profile(), c, { id: B_ID, offset: { v: 1000 } }); await wait(30);
  A.S.tasks = [task('k', 'todo', 'keep'), task('e', 'todo', 'right'), task('j', 'todo', 'deleted by B')];
  A.S.rewards = [{ id: 'r1', title: 'coffee', cost: 1, createdAt: 1, updatedAt: 1 }]; A.S.tags = [{ id: 'g1', name: 'home', createdAt: 1, updatedAt: 1 }];
  A.S.char.gold = 100; A.ev('save()'); await sync(A); await sync(B); await sync(A);
  return { c, A, B, clock };
}
// B makes changes and uploads them. A never saw them and pushes its own state.
async function wrongByB(B){
  B.S.tasks.find(t => t.id === 'e').title = 'wrong'; B.S.tasks.find(t => t.id === 'e').updatedAt = B.ev('now()');
  B.ev("delMark('j')"); B.S.tasks = B.S.tasks.filter(t => t.id !== 'j'); B.S.tasks.unshift(task('n', 'todo', 'unwanted'));
  B.S.rewards[0].title = 'tea'; B.S.rewards[0].updatedAt = B.ev('now()'); B.S.tags.push({ id: 'g2', name: 'extra', createdAt: 1, updatedAt: B.ev('now()') });
  B.S.char.gold = 999; B.S.char.updatedAt = B.ev('now()'); B.S.prefs.paused = true; B.S.prefs.pausedAt = B.ev('now()');
  B.ev('save()'); await sync(B);
}
const lvls = (c, A, B) => [state(c), A.S, B.S].map(s => s.char.lvl).join(), xps = (c, A, B) => [state(c), A.S, B.S].map(s => s.char.xp).join();
// Both have level 9, then A starts again and pushes that with a clock that is `ahead`. `old` is a backup with level 9.
async function freshAhead(ahead = 600000){
  const p = await pair(), { c, A, B, clock } = p; Object.assign(A.S.char, { lvl: 9, xp: 50 }); A.ev('save()'); await sync(A); await sync(B); await sync(A);
  const old = await A.backup(), old9 = state(c).char; clock.v = ahead;
  A.ev('S.char=freshState().char'); A.ev('save()'); await A.ev('syncForcePush()'); await wait(10); await sync(B);
  check('level 1 on both', lvls(c, A, B) === '1,1,1', lvls(c, A, B));
  return Object.assign(p, { old, old9 });
}
run([
['F73: the pushed state holds on both devices', async () => {
  const { c, A, B } = await pair(); await wrongByB(B); const want = plain(A.S);
  check('the changes of B are in Dropbox before', titles(state(c)).includes('unwanted') && state(c).char.gold === 999);
  await A.ev('syncForcePush()'); await wait(10);
  check('Dropbox has the state of A', plain(state(c)) === want, [plain(state(c)), want]);
  await sync(B); await sync(A); await sync(B);
  check('after the next syncs Dropbox still has it', plain(state(c)) === want, plain(state(c)));
  check('and B', plain(B.S) === want, plain(B.S));
  check('and A', plain(A.S) === want, plain(A.S));
  const revs = []; for(let i = 0; i < 6; i++){ await sync(i % 2 ? B : A); revs.push(c.files.get('/state.json').rev); }
  check('then it is quiet', new Set(revs.slice(2)).size === 1, revs);
}],
['F73: a later change of the other device still counts', async () => {
  const { c, A, B } = await pair(); await wrongByB(B); await A.ev('syncForcePush()'); await wait(10);
  B.S.tasks.find(t => t.id === 'k').title = 'edited later'; B.S.tasks.find(t => t.id === 'k').updatedAt = B.ev('now()') + 5000; B.ev('save()'); await sync(B); await sync(A);
  check('it is on A', titles(A.S).includes('edited later') && !titles(A.S).includes('unwanted'), titles(A.S));
}],
['F73: a push without differences changes no stamps', async () => {
  const { c, A } = await pair(); const at = JSON.stringify(A.S.tasks.map(t => t.updatedAt)); await A.ev('syncForcePush()'); await wait(10);
  check('same stamps, no marks', JSON.stringify(state(c).tasks.map(t => t.updatedAt)) === at && !state(c).deletions.length, state(c).deletions);
}],
['a fresh start that is pushed holds: the old character does not come back', async () => {
  const { c, A, B } = await pair(); Object.assign(A.S.char, { lvl: 9, xp: 50, updatedAt: A.ev('now()') }); A.ev('save()'); await sync(A); await sync(B); await sync(A);
  check('B has level 9', B.S.char.lvl === 9);
  A.S.tasks = [task('n', 'todo', 'real life')]; A.ev('S.char=freshState().char'); A.ev('save()'); await A.ev('syncForcePush()'); await wait(10);
  await sync(B); await sync(A); await sync(B);
  check('level 1 everywhere', [state(c), A.S, B.S].every(s => s.char.lvl === 1 && s.char.gold === 0), [state(c).char, A.S.char, B.S.char]);
  Object.assign(B.S.char, { xp: 7, updatedAt: B.ev('now()') }); B.ev('save()'); await sync(B); await sync(A);
  check('and new progress counts', A.S.char.xp === 7 && state(c).char.xp === 7, A.S.char);
}],
['a fresh start pushed by a clock that is ahead: later progress stays', async () => {
  const { c, A, B, clock } = await freshAhead();
  B.S.char.xp = 7; B.ev('save()'); await sync(B); await sync(A); await sync(B);
  check('7 xp everywhere', xps(c, A, B) === '7,7,7', xps(c, A, B));
  clock.v = 0; A.S.char.xp = 12; A.ev('save()'); await sync(A); await sync(B); await sync(A);
  check('also on A, once its clock is right', xps(c, A, B) === '12,12,12', xps(c, A, B));
  B.S.char.xp = 20; B.ev('save()'); await sync(B); await sync(A); await sync(B);
  check('and with the next change', xps(c, A, B) === '20,20,20', xps(c, A, B));
}],
['the same: another fresh start still replaces that progress', async () => {
  const { c, A, B, clock } = await freshAhead(); clock.v = 0;
  B.S.char.xp = 7; B.ev('save()'); await sync(B); await sync(A);
  A.ev('S.char=freshState().char'); A.ev('save()'); await A.ev('syncForcePush()'); await wait(10);
  await sync(B); await sync(A); await sync(B);
  check('0 xp everywhere', xps(c, A, B) === '0,0,0', xps(c, A, B));
}],
['the same: a backup and a forced push of the old character hold', async () => {
  const { c, A, B, clock, old } = await freshAhead(); clock.v = 0;
  await B.apply(old, ['char'], 'replace'); await sync(B); await sync(A); await sync(B);
  check('the imported level 9 stays', lvls(c, A, B) === '9,9,9', lvls(c, A, B));
  const x = await freshAhead(); x.clock.v = 0;
  x.B.sb.__old = x.old9; x.B.ev("S.char=Object.assign({},__old,{updatedAt:5});_adoptStateStamps();save()"); await x.B.ev('syncForcePush()'); await wait(10);
  await sync(x.B); await sync(x.A); await sync(x.B);
  check('the pushed level 9 stays', lvls(x.c, x.A, x.B) === '9,9,9', lvls(x.c, x.A, x.B));
}],
['a forced push of the old character holds, also when Dropbox has it already', async () => {
  const { c, A, B, old9, clock } = await freshAhead(1500);
  // a device with an older app version put level 9 back, the mark stayed
  const f = c.files.get('/state.json'), w = JSON.parse(f.text); w.state.char = old9; c.files.set('/state.json', { text: JSON.stringify(w), rev: 'old-app' });
  await B.ev('syncForcePull()'); await wait(10); check('B took level 9', B.S.char.lvl === 9);
  await B.ev('syncForcePush()'); await wait(10); await sync(A); await sync(B); await sync(A);
  check('level 9 everywhere', lvls(c, A, B) === '9,9,9', lvls(c, A, B));
}],
['a failed force push changes nothing here, and nothing later', async () => {
  const { c, A, B } = await pair(); await wrongByB(B); const before = A.ev('JSON.stringify(syncSubset())');
  A.ev("__up=dbxUpload;dbxUpload=async()=>{throw new TypeError('Failed to fetch')}"); await A.ev('syncForcePush()'); await wait(10);
  check('the failure is told', /force push failed/.test(err(A) || ''), err(A));
  check('no new stamps and no deletion marks', A.ev('JSON.stringify(syncSubset())') === before);
  A.ev('dbxUpload=__up'); await sync(A); await sync(B);
  check('the changes of B are still there', ['unwanted', 'wrong'].every(t => titles(state(c)).includes(t) && titles(A.S).includes(t)), titles(state(c)));
}],
['a change made while the force push uploads is kept', async () => {
  const { c, A, B } = await pair(); await wrongByB(B);
  A.ev("__up=dbxUpload;dbxUpload=async(...a)=>{const t=S.tasks.find(t=>t.id==='k');t.title='edited meanwhile';t.updatedAt=now();save();return __up(...a)}");
  await A.ev('syncForcePush()'); A.ev('dbxUpload=__up'); await wait(10);
  check('it is still here', titles(A.S).includes('edited meanwhile'), titles(A.S));
  await sync(A); await sync(B); await sync(A);
  check('and reaches the others, the rest holds', [state(c), A.S, B.S].every(s => titles(s) === 'deleted by B,edited meanwhile,right'), [titles(state(c)), titles(A.S), titles(B.S)]);
}],
['F6: a damaged file is replaced', async () => {
  const { c, A, B, clock } = await pair(); await wrongByB(B); const want = plain(A.S); c.files.get('/state.json').text = '{"state":'; clock.v = 5000;
  await A.ev('syncForcePush()'); await wait(10);
  let s = null; try{ s = state(c); }catch(e){}
  check('readable again, no error', !!s && plain(s) === want && !err(A), err(A));
  await sync(B); await sync(A);
  check('A keeps its rows', ['keep', 'right'].every(t => titles(A.S).includes(t)) && !titles(A.S).includes('wrong') && A.S.char.gold === 100, plain(A.S));
}],
]);
