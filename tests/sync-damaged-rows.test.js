// Web D (2026-12-23): F86 + F90 damaged rows in /state.json do not stop the sync and delete
// nothing, F116 deepEqual answers as the comparison of the sorted JSON did.
const { open, profile, cloud, wait, task, check, run } = require('./_app-sandbox.js');
const copy = x => JSON.parse(JSON.stringify(x));

run([
['damaged data in Dropbox', async () => {
  const row = o => Object.assign({ id: 'x', type: 'todo', title: 'x', createdAt: 1, updatedAt: 1 }, o);
  const kinds = { 'checklist {}': { tasks: [row({ checklist: {} })] }, 'checklist [null]': { tasks: [row({ checklist: [null] })] },
    'monthlyBackups {}': { monthlyBackups: {} }, 'an null': { an: null }, 'views [null]': { an: { views: [null], metrics: {} } } };
  for(const k of ['tasks', 'rewards', 'tags', 'devices', 'deletions'])
    for(const v of [[null], {}, 'x', [1, 'a'], [{ title: 'no id' }]]) kinds[k + ' ' + JSON.stringify(v)] = { [k]: v };
  const c = cloud(), A = open(profile(), c, { id: 'a'.repeat(12) }); await wait(30);
  A.S.tasks = [task('t', 'todo', 'mine')]; A.S.tags = [{ id: 'g', name: 'home', updatedAt: 1 }]; A.S.rewards = [{ id: 'r', title: 'tea', cost: 1, updatedAt: 1 }];
  A.ev('save()'); await A.ev('syncNow()'); await wait(5); await A.ev('syncNow()'); await wait(5);
  const p = A.p, sound = JSON.parse(c.files.get('/state.json').text), stopped = [], lost = [], left = [], empty = []; let n = 100;
  for(const k in kinds){
    c.files.set('/state.json', { text: JSON.stringify(Object.assign(copy(sound), { state: Object.assign(copy(sound.state), kinds[k]) })), rev: 'x' + (++n) });
    await A.ev('syncNow()'); await wait(2);
    if(A.ev('syncCfg().lastError')) stopped.push(k + ': ' + A.ev('syncCfg().lastError'));
    if(!A.S.tasks.some(t => t.id === 't') || !A.S.tags.length || !A.S.rewards.length) lost.push(k);
    const now = JSON.parse(c.files.get('/state.json').text).state;
    if(['tasks', 'rewards', 'tags', 'devices', 'deletions'].some(l => !Array.isArray(now[l]) || now[l].some(x => !x || x.id == null)) || now.tasks.some(t => t.checklist && !Array.isArray(t.checklist))) left.push(k);
    // A new start reads what the round has saved: it must not fail and begin empty.
    const again = open(p, c, { id: 'a'.repeat(12) }); await wait(2); p.tabs.pop();
    if(!again.S.tasks.some(t => t.id === 't') || [...p.ls.keys()].some(x => /corrupt/.test(x))) empty.push(k);
  }
  check(Object.keys(kinds).length + ' kinds: the sync goes on', !stopped.length, stopped);
  check('tasks, tags and rewards of this device stay', !lost.length, lost);
  check('Dropbox is sound again after the round', !left.length, left);
  check('the next start has all the data', !empty.length, empty);
}],
['a checklist that is no list', async () => {
  const c = cloud(), p = profile(), A = open(p, c, { id: 'a'.repeat(12) }); await wait(30);
  const sub = [{ id: 'c1', text: 'step', done: false }];
  A.S.tasks = [task('t', 'todo', 'mine', { checklist: sub })]; A.ev('save()'); await A.ev('syncNow()'); await wait(5);
  const w = JSON.parse(c.files.get('/state.json').text);
  w.state.tasks[0].checklist = {}; w.state.tasks[0].updatedAt = Date.now(); w.state.tasks.push(task('n', 'todo', 'only there', { checklist: 5 }));
  c.files.set('/state.json', { text: JSON.stringify(w), rev: 'y1' });
  A.ev("S.tasks[0].title='edited here';S.tasks[0].updatedAt=now();save()"); await A.ev('syncNow()'); await wait(5);
  const t = A.S.tasks.find(x => x.id === 't'), o = A.S.tasks.find(x => x.id === 'n');
  check('both sides changed the task: it keeps its subtasks', !A.ev('syncCfg().lastError') && t.title === 'edited here' && t.checklist.length === 1, [A.ev('syncCfg().lastError'), t]);
  check('a task that is only in the damaged file is kept, without the list', !!o && Array.isArray(o.checklist) && !o.checklist.length, o);
  const raw = JSON.parse(p.ls.get(A.ev('STORE_KEY'))); raw.tasks[0].checklist = {}; p.ls.set(A.ev('STORE_KEY'), JSON.stringify(raw));
  const again = open(p, c, { id: 'a'.repeat(12) }); await wait(5);
  check('a start with such a row already saved works', again.S.tasks.length === 2, again.S.tasks.length);
}],
['deepEqual', async () => {
  const A = open(profile(), cloud()); await wait(5);
  const r = A.ev(`(()=>{ let s=5; const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}, pick=a=>a[Math.floor(rnd()*a.length)];
    const val=d=>{const x=rnd(); if(d<=0||x<.55) return pick([0,-0,1,1.5,'','a',true,false,null,undefined,NaN,Infinity]);
      if(x<.75) return Array.from({length:Math.floor(rnd()*3)},()=>val(d-1));
      const o={}; for(let i=0;i<Math.floor(rnd()*4);i++) o[pick(['a','b','c','toString'])]=val(d-1); return o};
    const near=v=>{ if(!v||typeof v!=='object') return rnd()<.5?v:val(1);
      const c=Array.isArray(v)?v.slice():Object.fromEntries(Object.entries(v).reverse()), k=Object.keys(c); if(k.length&&rnd()<.5) c[pick(k)]=val(1); return c};
    let same=0, wrong=0;
    for(let i=0;i<30000;i++){ const a=val(3), b=rnd()<.7?near(a):val(3), want=stableStringify(a)===stableStringify(b); if(want) same++; if(deepEqual(a,b)!==want) wrong++; }
    return [same,wrong] })()`);
  check('30000 random pairs: the same answer as before', r[1] === 0 && r[0] > 5000, r);
}]]);
