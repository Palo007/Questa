// storage-faults.test.js -- two tabs with a full localStorage (F66), a database connection the
// browser has closed (F102), an event import that is taken back (F77), the clock entry at the
// start (F18).
const { open, profile, cloud, task, check, run, wait } = require('./_app-sandbox.js');
const KEY = 'questa.save.v1', ids = s => s.tasks.map(t => t.id).join();
const mirror = p => JSON.parse(p.idb.stores.state.m.get('S'));
const add = (t, id) => { t.sb.__t = task(id, 'todo', id); t.ev('S.tasks.push(structuredClone(__t)); save()'); };
async function twoTabs(){
  const p = profile(), a = open(p), b = open(p); await wait(30);
  add(a, 'a'); await wait(30);
  const full = t => { const set = t.ls.setItem; t.full = true; t.ls.setItem = (k, v) => { if(t.full && k === KEY) throw new Error('quota'); set(k, v); }; };
  full(a); full(b);
  return { p, a, b };
}
run([
  ['two tabs, localStorage full', async () => {
    const { p, a, b } = await twoTabs();
    check('both tabs start with the same state', ids(b.S) === 'a');
    add(a, 'newA'); await wait(30);
    check('tab a is told where its change is', a.said(/backup store/), a.D);
    add(b, 'newB'); await wait(30);
    check('the change of tab a is still stored', ids(mirror(p)) === 'a,newA', ids(mirror(p)));
    check('tab b shows it and says that its own was not kept', ids(b.S) === 'a,newA' && b.said(/Another tab saved first/) && !b.said(/backup store/), [ids(b.S), b.D]);
    add(b, 'newB'); await wait(30);
    check('the next change of tab b is stored', ids(mirror(p)) === 'a,newA,newB', ids(mirror(p)));
  }],
  ['only the first tab hit the limit', async () => {
    const { p, a, b } = await twoTabs(); b.full = false;
    add(a, 'newA'); await wait(30); add(b, 'x'); await wait(40);
    check('both stores and both tabs agree', [a.S, b.S, mirror(p), JSON.parse(p.ls.get(KEY))].every(s => ids(s) === 'a,newA'), [ids(a.S), ids(b.S), ids(mirror(p)), ids(JSON.parse(p.ls.get(KEY)))]);
  }],
  ['quick saves of one tab', async () => {
    const p = profile(), t = open(p); await wait(30);
    for(let i = 0; i < 5; i++) add(t, 'q' + i);
    await wait(60);
    check('all arrive, nothing is reported', ids(mirror(p)) === 'q0,q1,q2,q3,q4' && !t.said(/Another tab/), [ids(mirror(p)), t.D]);
  }],
  ['the browser closed the connection', async () => {
    const p = profile(), t = open(p); await wait(30);
    const real = p.idb.open; let dead = null, opens = 0;
    p.idb.open = () => { opens++; const r = real(), db = Object.create(r.result), tx = r.result.transaction; r.result = db;
      db.transaction = n => { if(dead === db){ const e = new Error('closing'); e.name = 'InvalidStateError'; throw e; } return tx(n); }; p.db = db; return r; };
    t.ev('_idbPromise=null; idbOpen()'); await wait(10);
    dead = p.db; const n = t.events().length;
    t.ev('logEvent({kind:"tap",taskId:"x"})'); add(t, 'late'); await wait(40);
    check('the event is stored over a new connection', t.events().length > n && t.events().some(e => e.taskId === 'x'), opens);
    check('the state too', ids(mirror(p)) === 'late');
    const o = opens; p.db.onclose(); t.ev('logEvent({kind:"tap",taskId:"y"})'); await wait(20);
    check('after the close event a new one is opened at once', opens === o + 1 && t.events().some(e => e.taskId === 'y'), opens - o);
  }],
  ['one event of an import cannot be written', async () => {
    const t = open(profile()); await wait(30);
    // The order of the standard: request error, tx error, abort.
    t.sb.__db = { transaction(){ const tx = { objectStore: () => ({ add: r => { const q = {}; setImmediate(() => r.bad ? (q.onerror && q.onerror({}), tx.onerror && tx.onerror({}), tx.onabort({})) : q.onsuccess && q.onsuccess({})); return q; } }) }; return tx; } };
    const r = await t.ev('idbOpen=()=>Promise.resolve(__db); bulkAddEvents([{ts:1},{ts:2},{ts:3,bad:1}])');
    check('nothing was stored, and the count says so', r.added === 0 && r.failed === 3 && r.aborted === true, r);
  }],
  ['the clock was ahead', async () => {
    const p = profile();
    p.ls.set(KEY, JSON.stringify({ version: 1, char: { lvl: 1, updatedAt: 1 }, tasks: [], __seq: 1, __savedAt: 1, __hlcLast: Date.now() + 40 * 864e5 }));
    const t = open(p); await wait(40);
    check('the correction at the start is in the event log, once', t.events().filter(e => e.kind === 'hlcReset').length === 1, t.events().map(e => e.kind));
    check('and the clock is right', t.ev('hlcSkewMs()') < 1000);
  }],
]);
