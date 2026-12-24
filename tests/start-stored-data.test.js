// start-stored-data.test.js -- the start of the app with damaged data, with a second copy that
// is newer, and with a database that answers late or never (F55, F69, F98).
const { open, profile, cloud, task, check, run, wait } = require('./_app-sandbox.js');
const KEY = 'questa.save.v1';
const D = new Date(), TODAY = D.getFullYear() * 10000 + (D.getMonth() + 1) * 100 + D.getDate();
const state = (seq, ids, o) => Object.assign({ version: 1, char: { name: 'A', lvl: 12, xp: 0, hp: 50, maxHp: 50, mp: 0, gold: 300, updatedAt: 5 },
  tasks: ids.map(id => task(id, 'todo', id)), rewards: [], tags: [], lastCron: TODAY, prefs: {}, __seq: seq, __savedAt: 1000 + seq }, o || {});
function stored(ls, idb){
  const p = profile();
  if(ls !== null) p.ls.set(KEY, typeof ls === 'string' ? ls : JSON.stringify(ls));
  if(ls && ls.__seq) p.ls.set(KEY + '.seq', String(ls.__seq));
  if(idb) p.idb.stores.state.m.set('S', JSON.stringify(idb));
  return p;
}
const ids = s => (s.tasks || []).map(t => t.id).join();
const mirror = p => JSON.parse(p.idb.stores.state.m.get('S'));
const disk = p => JSON.parse(p.ls.get(KEY));
const start = (p, opt) => { try{ return open(p, cloud(), opt); }catch(e){ return { err: String(e), S: {} }; } };
// The database answers when answer() is called; until then open() is silent.
function silent(p){
  const real = p.idb.open, waiting = [], timers = [];
  p.idb.open = () => { const r = {}; waiting.push(() => { r.result = real().result; r.onsuccess(); }); return r; };
  return { opt: { setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; } }, calls: () => waiting.length,
    limit(){ timers.splice(0).forEach(t => { if(/giveUp/.test(t.f)) t.f(); else timers.push(t); }); },
    async answer(){ p.idb.open = real; waiting.splice(0).forEach(f => f()); await wait(10); timers.splice(0).forEach(t => { if(!t.ms) t.f(); }); await wait(60); } };
}
const good = state(40, ['a', 'b']);
run([
  ['damaged localStorage', async () => {
    const cases = { 'cut off': JSON.stringify(good).slice(0, 300), 'the word null': 'null', 'tasks missing': JSON.stringify(state(40, [], { tasks: null })),
      'a null row in tasks': JSON.stringify(state(40, ['a'], { tasks: [good.tasks[0], null] })), 'a null row in rewards': JSON.stringify(state(40, ['a', 'b'], { rewards: [null] })) };
    for(const n of Object.keys(cases)){
      const p = stored(cases[n], good), t = start(p); await wait(40);
      check(n + ': the second copy is used', !t.err && ids(t.S) === 'a,b' && t.S.char.lvl === 12, t.err || ids(t.S));
      check(n + ': localStorage is repaired, the damaged text is kept', ids(disk(p)) === 'a,b' && [...p.ls].some(([k, v]) => /corrupt/.test(k) && v === cases[n]));
      check(n + ': no list is damaged', !t.err && [].concat(t.S.tasks, t.S.rewards).every(x => x && x.id !== undefined));
    }
  }],
  ['damaged localStorage, one save ahead of the second copy', async () => {
    const p = stored(state(41, [], { tasks: 'x' }), good), t = start(p); await wait(40);
    check('the good second copy is used', ids(t.S) === 'a,b', ids(t.S));
    t.ev('S.prefs.x=1; save()'); await wait(40);
    check('and an edit keeps it in both stores', ids(mirror(p)) === 'a,b' && ids(disk(p)) === 'a,b', [ids(mirror(p)), ids(disk(p))]);
    check('the number counts on from the damaged one', disk(p).__seq > 41, disk(p).__seq);
  }],
  ['no second copy', async () => {
    const bad = '{"tasks":[', p = stored(bad);
    for(let i = 0; i < 3; i++){ start(p); await wait(20); }
    check('three starts keep one copy of the damaged text', [...p.ls.keys()].filter(k => /corrupt/.test(k)).length === 1, [...p.ls.keys()]);
    check('and do not save an empty state over it', p.ls.get(KEY) === bad);
    p.ls.set(KEY, bad + 'x'); start(p); await wait(20);
    check('later damage replaces the kept text', [...p.ls].some(([k, v]) => /corrupt/.test(k) && v === bad + 'x'));
    const q = stored(state(40, ['a'], { tasks: [good.tasks[0], null] })), t = start(q); await wait(20);
    check('one bad row costs only that row', ids(t.S) === 'a' && t.S.char.lvl === 12, t.err);
  }],
  ['the second copy is one step newer', async () => {
    const p = stored(good, state(41, ['a', 'b', 'c'])), t = start(p);
    t.ev('S.prefs.x=1; save()');   // what a reminder does at the start
    check('an early save writes localStorage at once', disk(p).prefs.x === 1);
    await wait(60);
    check('the last change survives an early save', ids(t.S) === 'a,b,c', ids(t.S));
    check('in both stores', ids(mirror(p)) === 'a,b,c' && ids(disk(p)) === 'a,b,c', [ids(mirror(p)), ids(disk(p))]);
    const u = start(p); await wait(40);
    check('and at the next start', ids(u.S) === 'a,b,c');
  }],
  ['an early save, storage full', async () => {
    const p = stored(good, good), t = start(p); t.ls.setItem = () => { throw new Error('quota'); };
    t.ev('S.tasks=S.tasks.concat([{id:"n",type:"todo",title:"n"}]); save()'); await wait(60);
    check('it reaches the second store after the read', ids(mirror(p)) === 'a,b,n', ids(mirror(p)));
  }],
  ['the database never answers', async () => {
    const p = stored(good, good), s = silent(p), t = start(p, s.opt);
    let done = false; t.ev('reconcileDurableState()').then(() => { done = true; });
    await wait(20); check('the start waits', !done && s.calls() === 1);
    s.limit(); await wait(20);
    check('for 5 s at most', done);
    t.ev('S.prefs.x=1; save()'); const w = t.ev('_stateWritePromise'); await wait(10); s.limit(); await w;
    check('a later save still works', disk(p).prefs.x === 1);
  }],
  ['the newer second copy was taken, the user only looks and leaves', async () => {
    const p = stored(good, state(41, ['a', 'b', 'c'])), t = start(p); await wait(60);
    t.ev('flushState()');
    check('localStorage has it too', ids(disk(p)) === 'a,b,c', ids(disk(p)));
  }],
  ['an import while the database has not answered', async () => {
    const p = stored(good, state(41, ['a', 'b', 'c'])), s = silent(p), t = start(p, s.opt); await wait(10);
    t.sb.__d = state(1, ['z']);
    const done = t.ev('applyImportSections(__d, ["todos"], "replace")'); await wait(10);
    await s.answer(); await done; await wait(40);
    check('the import stays', ids(t.S) === 'z' && ids(mirror(p)) === 'z', [ids(t.S), ids(mirror(p))]);
  }],
  ['another tab saved to the second store only, storage full', async () => {
    for(const [name, act, want] of [
      ['a restore holds', async B => { const id = await B.ev('writeSnapshot("full")'); return () => B.ev('confirmRestore(' + id + ')'); }, 'a,b'],
      ['an import holds', async B => () => { B.sb.__d = state(1, ['z']); return B.ev('applyImportSections(__d, ["todos"], "replace")'); }, 'z'],
      ['a merge import keeps the other change', async B => () => { B.sb.__d = state(1, ['z']); return B.ev('applyImportSections(__d, ["todos"], "merge")'); }, 'a,b,n,z']]){
      const p = stored(good, good), c = cloud(), X = open(p, c), B = open(p, c); await wait(40);
      const go = await act(B);
      X.ls.setItem = B.ls.setItem = () => { throw new Error('quota'); };
      X.ev('S.tasks=S.tasks.concat([{id:"n",type:"todo",title:"n"}]); save()'); await wait(40);
      await go(); await wait(60);
      const got = ids(mirror(p)).split(',').sort().join();
      check(name, got === want, got);
    }
  }],
  ['the default analytics views are saved when they are made', async () => {
    const p = stored(good, good), t = start(p); await wait(40);
    const made = t.ev('anPrefs().views.map(v=>v.id).join()');
    const kept = (disk(p).prefs.an || {}).views || [];
    check('they are stored at once', kept.map(v => v.id).join() === made, kept.length);
    const seq = disk(p).__seq; t.ev('anPrefs()');
    check('and only once', disk(p).__seq === seq);
  }],
  ['switching screens asks for a sync, after the usual delay', async () => {
    const timers = [], t = start(stored(good, good), { setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; } }); await wait(40);
    let n = 0; t.sb.__n = () => n++; t.ev('_syncAuto=()=>__n()'); timers.length = 0;
    t.ev('switchTab("todos",0)');
    const due = timers.filter(x => x.ms === t.ev('SYNC_DEBOUNCE_MS'));
    check('not at once', n === 0 && due.length === 1, [n, due.length]);
    due.forEach(x => x.f());
    check('after the delay', n === 1, n);
  }],
  ['the database answers after the limit', async () => {
    const make = () => { const p = stored(good, state(41, ['a', 'b', 'c'])), s = silent(p); return { p, s, t: start(p, s.opt) }; };
    const x = make(); await wait(10); x.s.limit(); await wait(10); await x.s.answer();
    check('nothing was changed meanwhile: the newer copy is taken', ids(x.t.S) === 'a,b,c', ids(x.t.S));
    const y = make(); await wait(10); y.s.limit(); await wait(10);
    y.t.ev('S.tasks=S.tasks.concat([{id:"n",type:"todo",title:"n"}]); save()'); await y.s.answer();
    check('changes were made: they stay', ids(y.t.S) === 'a,b,n' && ids(mirror(y.p)) === 'a,b,n', [ids(y.t.S), ids(mirror(y.p))]);
    const snap = y.t.snapshots().find(x => x.type === 'delta');
    check('the other copy is a snapshot, and the user is told', !!snap && snap.verified && ids(JSON.parse(snap.payload).stateSnapshot) === 'a,b,c' && y.t.said(/second copy/), [y.t.snapshots().map(x => [x.type, x.verified, ids(JSON.parse(x.payload).stateSnapshot)]), y.t.D]);
  }],
  ['reset', async () => {
    const p = stored(good, state(41, ['a', 'b', 'c'])), s = silent(p), t = start(p, s.opt); await wait(10); s.limit(); await wait(10);
    t.ev('_idbWriteState(null).catch(()=>{}); S=freshState(); S.__seq=40; save()'); await s.answer();
    check('the erased data does not come back', ids(t.S) === '' && ids(mirror(p)) === '', [ids(t.S), ids(mirror(p))]);
  }],
]);
