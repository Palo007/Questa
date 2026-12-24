// A force pull replaces this device: a copy of it is saved first (Restore Snapshot), kept over later
// snapshots of the same day, and without a copy nothing is replaced.
const { open, profile, cloud, wait, task, check, run } = require('./_app-sandbox.js');
async function two(){
  const c = cloud(), p = profile();
  const B = open(profile(), c, { id: 'b'.repeat(12) }); await wait(30);
  B.S.tasks = [task('t', 'todo', 'from Dropbox')]; B.S.char.gold = 5; B.ev('save()'); await B.ev('syncForcePush()');
  const A = open(p, c, { id: 'a'.repeat(12) }); await wait(30);
  A.S.tasks = [task('m', 'todo', 'only here')]; A.S.char.gold = 100; A.ev('save()');
  return A;
}
const safety = async A => (await A.ev('listSnapshots()')).filter(s => s.tier === 'safety');
run([
['the copy holds what this device had', async () => {
  const A = await two();
  await A.ev('syncForcePull()');
  check('pulled', A.ev('S.char.gold') === 5, A.ev('S.char.gold'));
  const s = await safety(A);
  const was = s.length && JSON.parse((await A.ev('readSnapshot(' + s[0].id + ')')).payload).stateSnapshot;
  check('one verified copy with the old data', s.length === 1 && s[0].verified && was.char.gold === 100 && was.tasks[0].title === 'only here', s.length);
  await A.ev('writeSnapshot("full")'); await A.ev('rotateSnapshots()');
  check('a later snapshot of the same day does not push it out', (await safety(A)).length === 1);
  for(let i = 0; i < 7; i++) await A.ev('writeSnapshot("full","safety")');
  await A.ev('rotateSnapshots()'); await wait(20); // the deletes are not awaited
  const n = (await safety(A)).length;
  check('the five newest stay', n === 5, n);
}],
['no copy, no pull', async () => {
  const A = await two();
  A.ev('writeSnapshot = async () => null');
  await A.ev('syncForcePull()');
  check('this device is untouched', A.ev('S.char.gold') === 100 && A.ev('S.tasks[0].title') === 'only here', A.ev('S.char.gold'));
  check('the reason is shown', /safety copy/.test(A.ev('syncCfg().lastError') || ''), A.ev('syncCfg().lastError'));
}],
]);
