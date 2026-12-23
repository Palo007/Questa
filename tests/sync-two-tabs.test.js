// F40: a second tab saves just before a sync round of the first tab applies its merge. save()
// then takes over the state of the second tab, so the round must stop: its merge is not in S,
// and as a base it would turn the old values into fresh edits that undo the other device.
const { open, profile, cloud, wait, task, check, run } = require('./_app-sandbox.js');
run([['second tab saves first', async () => {
  const c = cloud(), off = { v: 0 }, one = profile();
  const A = open(one, c, { id: 'a'.repeat(12), offset: off, frozen: true }); await wait(30);
  const B = open(profile(), c, { id: 'b'.repeat(12), offset: off }); await wait(30);
  const sync = async (...l) => { for(const d of l){ await d.ev('syncNow()'); await wait(5); off.v += 60e3; } };
  A.S.tasks = [task('t', 'todo', 'old title')]; A.S.char.gold = 100; A.ev('save()');
  await sync(A, B, A, B);
  const A2 = open(one, c, { id: 'a'.repeat(12), offset: off, frozen: true }); await wait(30);
  B.ev("S.char.gold=150;S.tasks[0].title='new title';S.tasks[0].updatedAt=now();save()"); await sync(B);
  A2.ev("S.tasks.push(Object.assign({},S.tasks[0],{id:'tab2',title:'from tab 2',updatedAt:now()}));save()"); off.v += 1000;
  await sync(A, B, A, B);
  for(const [n, d] of [['first tab', A], ['other device', B]]){
    check(n + ': the change of the other device stays', d.S.char.gold === 150 && d.S.tasks.some(t => t.title === 'new title'), [d.S.char.gold, d.S.tasks.map(t => t.title)]);
    check(n + ': the change of the second tab stays', d.S.tasks.some(t => t.id === 'tab2'));
  }
  check('Dropbox has both', /new title/.test(c.files.get('/state.json').text) && /from tab 2/.test(c.files.get('/state.json').text));
}]]);
