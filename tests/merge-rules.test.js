// The merge rules of the review 2026-12-23 (group 3), on simulated devices that really sync.
// Every case: do something, sync until nothing is uploaded any more, look at all devices.
// Mixed versions: see _sync-world.js. An old version decides by its own rules, so there only
// "quiet and all the same" is asked.
const { world, copy } = require('./_sync-world.js');
const MIXED = !!process.env.QUESTA_SYNC_JS2;
let failed = 0;
function check(name, got, want){
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if(!ok) failed++;
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (ok ? '' : ' -- got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want)));
}

// ---- what the app does (app.js: completeTask, uncompleteDaily, toggleSub, runCron, ...) ----
const task = (d, id) => d.S.tasks.find(t => t.id === id), today = d => d.dayStampOf(d.clock());
function edit(d, id, change){ d.w.T += 1000; const t = task(d, id); change(t); t.updatedAt = d.now(); d.save(); }
const tick = (d, id) => edit(d, id, t => { t.done = true; t.doneAt = d.clock(); t.doneDay = today(d); delete t.missedOn; t.streak = (t.streak || 0) + 1; });
const untick = (d, id) => edit(d, id, t => { t.done = false; delete t.doneAt; delete t.doneDay; t.streak--; });
const sub = (d, id, k) => edit(d, id, t => { const c = t.checklist.find(x => x.id === k); c.done = !c.done; c.touchedAt = d.now(); });
const note = (d, id, text) => edit(d, id, t => { t.notes = text; });
const daily = id => ({ id, type: 'daily', title: id, done: false, streak: 0, createdAt: 1000, updatedAt: 1000,
                       checklist: ['a', 'b', 'c'].map(k => ({ id: k, text: k, done: false })) });

// n devices that all have `tasks`, synced
async function start(n, tasks){
  const w = world(n); w.devs.forEach(d => { d.w = w; });
  if(tasks) w.devs[0].S.tasks = copy(tasks), w.devs.slice(1).forEach(d => { d.S.tasks = []; });
  await w.sync(); await w.sync();
  w.T += 60000; return w;
}
// Syncs in the given order until a whole round uploads nothing. Quiet means: within 3 rounds.
async function settle(w, order){
  for(let k = 0; k < 4; k++){ const n = w.uploads; await w.sync(...(order || w.devs)); if(w.uploads === n) return true; }
  return false;
}
// Runs one case in every order of syncing: the result must not depend on who comes first.
async function each(name, n, tasks, act, look, want){
  for(const order of n === 2 ? [[0, 1], [1, 0]] : [[0, 1, 2], [2, 1, 0], [1, 0, 2]]){
    const w = await start(n, tasks); await act(w.devs, w);
    const quiet = await settle(w, order.map(i => w.devs[i]));
    const got = w.devs.map(look);
    check(name + ' (order ' + order.join('') + ')', { quiet, got }, { quiet: true, got: got.map(x => MIXED ? got[0] : want) });
  }
}

(async () => {
  // F64
  const done = d => task(d, 'd').done, ticked = async (D, w) => { tick(D[0], 'd'); await w.sync(); await w.sync(); w.T += 60000; };
  await each('F64 an un-tick stays although the other device changed the daily before', 2, [daily('d')],
    async (D, w) => { await ticked(D, w); note(D[0], 'd', 'n'); untick(D[1], 'd'); }, done, false);
  await each('F64 ... or after it', 2, [daily('d')],
    async (D, w) => { await ticked(D, w); untick(D[1], 'd'); note(D[0], 'd', 'n'); }, done, false);
  await each('F64 un-ticked on both, then ticked again on one: the tick stays', 2, [daily('d')],
    async (D, w) => { await ticked(D, w); untick(D[0], 'd'); untick(D[1], 'd'); tick(D[0], 'd'); }, d => [done(d), task(d, 'd').streak], [true, 1]);
  await each('F64 a tick stays although the other device changed the daily after it', 2, [daily('d')],
    async D => { tick(D[0], 'd'); note(D[1], 'd', 'n'); }, done, true);

  process.exit(failed ? 1 : 0);
})();
