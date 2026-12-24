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
const cron = d => {
  const day = today(d), before = d.dayStampOf(d.clock() - 86400000), S = d.S;
  if(day <= S.lastCron) return;
  for(const t of S.tasks) if(t.type === 'daily'){
    if(!t.done && !S.prefs.paused && !(S.prefs.pausedDays || []).includes(before)){ t.missedOn = before; t.streak = 0; }
    t.done = false; (t.checklist || []).forEach(c => { c.done = false; });
  }
  if(S.prefs.paused) S.prefs.pausedDays = [...(S.prefs.pausedDays || []), day].slice(-7);
  S.lastCron = day; d.save();
};
const pause = (d, on) => { d.w.T += 1000; d.S.prefs.paused = on; d.S.prefs.pausedAt = d.now(); d.save(); };
const snap = (d, lvl, hp, date) => { d.w.T += 1000; d.S.charHistory.push({ date: date || d.clock(), hp, maxHp: 50, xp: 0, mp: 0, gold: 0, lvl }); d.save(); };
const note = (d, id, text) => edit(d, id, t => { t.notes = text; });
const add = (d, id, type) => { d.w.T += 1000; const at = d.now(); d.S.tasks.unshift({ id, type: type || 'todo', title: id, done: false, createdAt: at, updatedAt: at }); d.save(); };
const del = (d, id) => { d.w.T += 1000; d.S.tasks = d.S.tasks.filter(t => t.id !== id); d.S.deletions = [{ id, at: d.now() }, ...d.S.deletions.filter(x => x.id !== id)]; d.save(); };
const drag = (d, id, to) => { const a = d.S.tasks, [t] = a.splice(a.findIndex(x => x.id === id), 1); a.splice(to, 0, t); d.save(); };
const todo = id => ({ id, type: 'todo', title: id, done: false, createdAt: 1000, updatedAt: 1000 });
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
  if(n === 3 && MIXED && process.env.QUESTA_SYNC_JS) return;   // two old devices never settle between themselves
  for(const order of n === 2 ? [[0, 1], [1, 0]] : [[0, 1, 2], [2, 1, 0], [1, 0, 2]]){
    const w = await start(n, tasks); await act(w.devs, w);
    const quiet = await settle(w, order.map(i => w.devs[i]));
    const got = w.devs.map(look);
    check(name + ' (order ' + order.join('') + ')', { quiet, got }, { quiet: true, got: got.map(() => MIXED ? got[0] : typeof want === 'function' ? want(order) : want) });
  }
}

(async () => {
  // F64
  const done = d => task(d, 'd').done, ticked = async (D, w) => { tick(D[0], 'd'); await w.sync(); await w.sync(); w.T += 60000; };
  await each('F64 an un-tick stays although the other device changed the daily before', 2, [daily('d')],
    async (D, w) => { await ticked(D, w); note(D[0], 'd', 'n'); untick(D[1], 'd'); }, done, false);
  await each('F64 ... or after it', 2, [daily('d')],
    async (D, w) => { await ticked(D, w); untick(D[1], 'd'); note(D[0], 'd', 'n'); }, done, false);
  await each('F64 ... and the note written after the un-tick stays too', 2, [daily('d')],
    async (D, w) => { await ticked(D, w); untick(D[1], 'd'); note(D[0], 'd', 'n'); },
    d => { const t = task(d, 'd'); return [t.done, t.notes, t.streak, 'doneAt' in t, 'doneDay' in t]; }, [false, 'n', 0, false, false]);
  await each('F64 ... also when the new day of the other device came before the note', 2, [daily('d')],
    async (D, w) => { await ticked(D, w); untick(D[1], 'd'); w.T += 864e5; cron(D[0]); note(D[0], 'd', 'n'); }, d => [done(d), task(d, 'd').notes, task(d, 'd').streak], [false, 'n', 0]);
  await each('F64 un-ticked on both, then ticked again on one: the tick stays', 2, [daily('d')],
    async (D, w) => { await ticked(D, w); untick(D[0], 'd'); untick(D[1], 'd'); tick(D[0], 'd'); }, d => [done(d), task(d, 'd').streak], [true, 1]);
  await each('F64 a tick stays although the other device changed the daily after it', 2, [daily('d')],
    async D => { tick(D[0], 'd'); note(D[1], 'd', 'n'); }, done, true);

  // F48
  const four = ['1', '2', '3', '4'].map(todo), ids = d => d.S.tasks.map(t => t.id).join('');
  for(const n of [2, 3]){
    const F = 'F48 (' + n + ' devices) ', last = D => D[n - 1];
    await each(F + 'one drag', n, four, async D => { drag(last(D), '4', 0); }, ids, '4123');
    await each(F + 'a new task stays at the top', n, four, async D => { add(last(D), '0'); }, ids, '01234');
    await each(F + 'two new tasks keep their order', n, four, async D => { add(D[0], 'a'); add(D[0], 'b'); }, ids, 'ba1234');
    await each(F + 'a drag here, a new task there', n, four, async D => { drag(D[0], '4', 1); add(last(D), '0'); }, ids, '01423');
    await each(F + 'a drag here, a deletion there', n, four, async D => { drag(D[0], '4', 1); del(last(D), '2'); }, ids, '143');
    await each(F + 'a new task dragged down stays behind its neighbour', n, four, async D => { add(D[0], '0'); drag(D[0], '0', 2); edit(last(D), '1', t => { t.title = 'x'; }); }, ids, '12034');
    await each(F + 'two drags: the one that syncs last', n, four, async D => { drag(D[0], '4', 0); drag(last(D), '1', 3); }, ids,
      order => order.indexOf(0) > order.indexOf(n - 1) ? '4123' : '2341');
    await each(F + 'a deleted task that was changed afterwards comes back in its place', n, four, async D => { del(D[0], '2'); edit(last(D), '2', t => { t.title = 'x'; }); }, ids, '1234');
  }
  const names = d => d.S.devices.map(x => x.id).join();
  for(const n of [2, 3]) await each('F48 (' + n + ') the list of devices settles too', n, four,
    async D => { D.forEach((d, i) => { d.S.devices = D.slice(i).concat(D.slice(0, i)).map((x, k) => ({ id: 'dev' + (i + k) % n, name: 'n', updatedAt: 5 })); d.save(); }); }, d => names(d).split(',').length, n);

  // F52: a subtask ticked today stays, whatever day its time is in the zone of the other device.
  // Known limit instead: one ticked yesterday and synced after the other device's new day stays too.
  const subs = d => task(d, 'd').checklist.filter(c => c.done).map(c => c.id).join('');
  await each('F52 a subtask ticked just after midnight stays, the other device is one zone behind', 2, [daily('d')],
    async (D, w) => { const [a, b] = D; a.tz = 1; b.tz = 0;
      w.T = Date.UTC(2026, 11, 1, 23, 30); cron(a); sub(a, 'd', 'a'); await a.sync();
      w.T = Date.UTC(2026, 11, 2, 7); await b.sync(); cron(b); }, subs, 'a');
  await each('F52 ... also after a flight to a zone where it is still the day before', 2, [daily('d')],
    async (D, w) => { D.forEach(d => { d.tz = 9; }); w.T = Date.UTC(2026, 11, 1, 23); D.forEach(cron); await w.sync(); await w.sync();
      D.forEach(d => { d.tz = -8; }); w.T += 2 * 36e5; sub(D[0], 'd', 'a'); }, subs, 'a');
  for(const order of [[0, 1], [1, 0]]){
    const w = await start(2, [daily('d')]), [a, b] = w.devs, by = order.map(i => w.devs[i]);
    a.tz = -8; b.tz = 9;
    w.T = Date.UTC(2026, 11, 2, 14); w.devs.forEach(cron); await w.sync(); await w.sync();
    sub(a, 'd', 'a'); w.T = Date.UTC(2026, 11, 2, 16); cron(b); await b.sync(); await w.sync(...by); await w.sync(...by);
    check('F52 ... and stays while the other device is a day ahead (order ' + order.join('') + ')', subs(a), 'a');
  }
  for(const order of [[0, 1], [1, 0]]){   // the last new day lies in the future, no new day runs until then
    const w = await start(2, [daily('d')]), [a, b] = w.devs, by = order.map(i => w.devs[i]), seen = [];
    a.skew = 10 * 864e5; cron(a); a.skew = 0;
    for(let k = 0; k < 4; k++){ w.T += 864e5; w.devs.forEach(cron); sub(b, 'd', 'a'); await w.sync(...by); await w.sync(...by); seen.push(subs(b)); }
    check('F52 ... and after a clock was once ten days ahead (order ' + order.join('') + ')', seen, ['a', 'a', 'a', 'a']);
  }

  // F4: D[1] is 18 hours ahead and starts its new day, for D[0] the daily is still done today.
  // Until D[0] has its new day too, both really show different things.
  for(const order of [[0, 1], [1, 0]]){
    const w = await start(2, [daily('d')]), [a, b] = w.devs, by = order.map(i => w.devs[i]);
    a.tz = -8; b.tz = 10;
    sub(a, 'd', 'a'); sub(a, 'd', 'b'); tick(a, 'd'); await w.sync(); await w.sync();
    w.T += 7 * 36e5; cron(b); await b.sync();
    sub(a, 'd', 'c'); await w.sync(...by); await w.sync(...by);
    if(!process.env.QUESTA_SYNC_JS) check('F4 a third subtask keeps the first two (order ' + order.join('') + ')', [done(a), subs(a), done(b), subs(b)], [true, 'abc', false, '']);
    w.T += 18 * 36e5; cron(a);
    check('F4 ... and after both had their new day all is equal', [await settle(w, by), done(a), subs(a), done(b), subs(b)], [true, false, '', false, '']);
  }

  // F41
  const paused = d => !!d.S.prefs.paused;
  for(const n of [2, 3]) await each('F41 the pause ends everywhere although it was started with a clock 10 minutes ahead (' + n + ')', n, null,
    async (D, w) => { D[0].skew = 6e5; pause(D[0], true); await w.sync(); await w.sync(); pause(D[1], false); }, paused, false);
  // Was `true` until 2026-12-24 ("there and back is no change"). But the user ended the pause last,
  // and the base alone cannot tell this from "nothing done": `at` can, so the later one counts.
  await each('F41 paused on both, then ended on one: the pause is over', 2, null,
    async D => { pause(D[0], true); pause(D[1], true); pause(D[1], false); }, paused, false);
  await each('F41 ... and the other way round: ended on both, then paused on one', 2, null,
    async (D, w) => { pause(D[0], true); await w.sync(); await w.sync(); pause(D[0], false); pause(D[1], false); pause(D[1], true); }, paused, true);
  await each('F41 the answer to the upload of a pause got lost, the other device uploads, then the pause ends', 2, null,
    async D => { pause(D[0], true); D[0].fail = 2; await D[0].sync(); add(D[1], 'x'); await D[1].sync(); pause(D[0], false); }, paused, false);
  for(const on of [true, false]) await each('F41 the storage falls back to before pause ' + on, 2, null,
    async (D, w) => { pause(D[0], !on); await w.sync(); await w.sync(); const old = copy(D[0].S); w.T += 60000; pause(D[0], on); await w.sync(); await w.sync(); D[0].S = old; }, paused, on);
  for(const order of [[0, 1], [1, 0]]){   // first sync ever: no base, the same time on both sides
    const w = world(2), [a, b] = w.devs; a.S.prefs = { paused: true, pausedAt: 5 }; b.S.prefs = { paused: false, pausedAt: 5 };
    const quiet = await settle(w, order.map(i => w.devs[i]));
    check('F41 without a base "paused" wins a tie (order ' + order.join('') + ')', [quiet, paused(a) === paused(b), MIXED || paused(a)], [true, true, true]);
  }

  // F53: ticked while the clock was three days ahead, the clock is right again
  const wrongDay = async (D, w) => { D[0].skew = 3 * 864e5; tick(D[0], 'd'); D[0].skew = 0; await w.sync(); await w.sync(); w.T += 864e5; };
  await each('F53 the next new day ends a tick with a future date', 2, [daily('d')],
    async (D, w) => { await wrongDay(D, w); cron(D[1]); }, done, false);
  await each('F53 ... and it does not win against the tick of today', 2, [daily('d')],
    async (D, w) => { await wrongDay(D, w); cron(D[1]); tick(D[1], 'd'); note(D[0], 'd', 'n'); }, d => task(d, 'd').doneDay, 20261202);

  // F36
  const row = d => d.S.charHistory.map(x => [x.lvl, x.hp]).join(' | ');
  for(const n of [2, 3]){
    await each('F36 the row of the day after a death counts (' + n + ')', n, null, async D => { snap(D[0], 5, 9); snap(D[n - 1], 4, 50); }, row, '4,50');
    await each('F36 ... also when the other row was synced before (' + n + ')', n, null,
      async (D, w) => { snap(D[0], 5, 9); await w.sync(); await w.sync(); snap(D[n - 1], 4, 50); }, row, '4,50');
    await each('F36 two rows of the same time (' + n + ')', n, null, async (D, w) => { const at = w.T; snap(D[0], 5, 8, at); snap(D[n - 1], 5, 9, at); }, row, '5,9');
  }

  for(const n of [2, 3]) await each('F36 the storage falls back to before the last row of the day (' + n + ')', n, null, async (D, w) => {
    snap(D[0], 5, 9); await w.sync(); await w.sync(); const old = copy(D[0].S);
    snap(D[0], 4, 50); await w.sync(); await w.sync(); D[0].S = old; }, row, '4,50');

  // F49: the round of D[1] merges twice, because D[0] changes the daily in between
  if(!MIXED){
    const w = await start(2, [daily('d')]), [a, b] = w.devs, seen = [];
    b.logEvent = e => { if(/missReverted|conflictResolved/.test(e.kind)) seen.push(e.kind + (e.reason ? ': ' + e.reason : '')); };
    tick(b, 'd'); w.T += 864e5; cron(a); await a.sync();
    b.hook = () => { note(a, 'd', 'm'); return a.sync(); };
    await b.sync();
    check('F49 a merge that runs twice is logged once', seen.sort(), ['conflictResolved: updatedAt recency', 'missReverted']);
    await settle(w); seen.length = 0; b.window.QuestaSync._testOnly._conflictLogThrottleReset(); note(a, 'd', 'n'); cron(b); tick(b, 'd'); await a.sync(); await b.sync();
    check('F49 the log names the rule that decided', seen, ['conflictResolved: daily event day']);
  }

  // The new day of a device is no edit: the edit of the other side stays, and so does the miss.
  await each('a note stays although the other device had its new day', 2, [daily('d')],
    async (D, w) => { note(D[0], 'd', 'n'); w.T += 864e5; cron(D[1]); }, d => [task(d, 'd').notes, task(d, 'd').missedOn], ['n', 20261201]);

  // Ticked yesterday, cleared by the new day, ticked again today: the same value as in the base, but an edit.
  await each('a subtask ticked again today stays although the other device had its new day', 2, [daily('d')],
    async (D, w) => { sub(D[0], 'd', 'a'); await w.sync(); await w.sync(); w.T += 864e5; w.devs.forEach(cron); sub(D[0], 'd', 'a'); note(D[1], 'd', 'n'); },
    d => [task(d, 'd').checklist.filter(c => c.done).map(c => c.id).join(''), task(d, 'd').notes], ['a', 'n']);

  // All rules together. In each phase the devices start equal, do random things and sync at random
  // (with lost answers and uploads in between), then settle. What only one device touched must survive.
  // SEED=n runs one case and prints its steps, SEEDS=n runs that many.
  const problems = [], seeds = process.env.SEED ? [+process.env.SEED] : Array.from({ length: +process.env.SEEDS || 60 }, (x, i) => i + 1);
  for(const seed of seeds){
    let z = seed * 7919; const rnd = n => (z = (z * 1103515245 + 12345) % 2147483648) / 65536 % n | 0;
    const w = await start(MIXED && process.env.QUESTA_SYNC_JS ? 2 : 2 + seed % 2, [daily('d1'), daily('d2'), todo('t1'), todo('t2'), todo('t3')]), D = w.devs, steps = [];
    // more than 2 minutes apart is a wrong clock for the app, which cannot order things then
    D.forEach(d => { d.skew = (rnd(111) - 55) * 1000; });
    for(let phase = 0; phase < 4 && !problems.length; phase++){
      const by = {}, want = {}, gone = new Set(), lost = new Set(), mark = (what, i, v) => { (by[what] = by[what] || new Set()).add(i); want[what] = v; };
      steps.push('--- phase ' + phase);
      for(let k = 0; k < 14; k++){
        const i = rnd(D.length), d = D[i], op = rnd(13), pick = d.S.tasks.filter(t => t.type !== 'habit'), t = pick[rnd(pick.length)];
        if(op > 3 || rnd(3)) cron(d);   // the app may sync before its new day, the user comes after it
        if(op < 3){ if(!rnd(6)) d.fail = 1 + rnd(2); if(d.fail === 2) lost.add(i); if(!rnd(4)) d.hook = () => D[(i + 1) % D.length].sync(); await d.sync(); d.hook = null; d.fail = 0; steps.push(i + ' sync'); continue; }
        if(op === 3){ if(rnd(2)){ w.T += 864e5; steps.push('new day'); } else w.T += rnd(3600) * 1000; continue; }
        if(op === 4){ pause(d, !d.S.prefs.paused); mark('pause', i, d.S.prefs.paused); steps.push(i + ' pause ' + d.S.prefs.paused); continue; }
        if(op === 5){ snap(d, 1 + rnd(3), rnd(50)); steps.push(i + ' snap'); continue; }
        if(op === 6 || !t){ const id = 'n' + phase + k; add(d, id, rnd(2) ? 'todo' : 'daily'); mark(id, i, 'there'); steps.push(i + ' add ' + id); continue; }
        if(op === 7){ drag(d, t.id, rnd(d.S.tasks.length)); mark('order', i, d.S.tasks.map(x => x.id)); steps.push(i + ' drag ' + t.id); continue; }
        if(op === 8){ del(d, t.id); mark(t.id, i, 'gone'); gone.add(t.id); steps.push(i + ' delete ' + t.id); continue; }
        if(op === 9 && (t.checklist || []).length) sub(d, t.id, 'abc'[rnd(3)]);
        else if(op < 12 && t.type === 'daily')(t.done ? untick : tick)(d, t.id);
        else note(d, t.id, 'n' + phase + k);
        mark(t.id, i, copy(task(d, t.id))); steps.push(i + ' change ' + t.id + ' ' + JSON.stringify(want[t.id]));
      }
      const quiet = await settle(w), S = D[0].S, bad = m => problems.push('seed ' + seed + ' phase ' + phase + ': ' + m);
      const all = d => JSON.stringify([d.S.tasks, d.S.deletions, !!d.S.prefs.paused, d.S.prefs.pausedDays, d.S.charHistory, d.S.lastCron]);
      if(!quiet) bad('uploads never end');
      if(D.some(d => D[0].stableStringify(JSON.parse(all(d))) !== D[0].stableStringify(JSON.parse(all(D[0]))))) bad('not equal');
      if(!MIXED) for(const t of S.tasks) if(t.type === 'daily'){
        if(t.done && t.doneDay < S.lastCron) bad(t.id + ' done on an old day');
      }
      if(!MIXED) for(const k in want) if(by[k].size === 1){
        const v = want[k], t = task(D[0], k), ids = S.tasks.map(x => x.id);
        // The answer to its upload got lost and others uploaded on top: the base of this device does not
        // have its own last change, so a second one (tick and un-tick, add and drag) can look like none.
        const blind = [...by[k]].some(i => lost.has(i));
        if(k === 'pause'){ if(!!S.prefs.paused !== v) bad('pause lost'); }
        else if(k === 'order'){ if(blind) continue; const both = v.filter(x => ids.includes(x) && !gone.has(x));   // a deleted task that comes back has lost its place
          if(ids.filter(x => both.includes(x)).join() !== both.join()) bad('drag lost: ' + ids + ' / ' + v); }
        else if(v === 'gone' ? !!t : !t) bad(k + (t ? ' came back' : ' lost'));
        else if(v.id){
          if((t.notes || '') !== (v.notes || '')) bad(k + ' note lost');
          if(blind) continue;
          const isDone = v.done && v.doneDay >= S.lastCron;
          if(v.type === 'daily' && t.done !== isDone) bad(k + (isDone ? ' tick lost' : ' un-tick lost'));
          const now = x => (x.checklist || []).filter(c => c.done && c.touchedAt && D[0].dayStampOf(c.touchedAt) >= S.lastCron).map(c => c.id).join('');
          if(now(t) !== now(v)) bad(k + ' subtasks ' + now(t) + ' / ' + now(v));
        }
      }
    }
    if(problems.length){ if(process.env.SEED) console.log(steps.join('\n')); break; }
  }
  check('random: ' + seeds.length + ' cases end equal and quiet, nothing is lost', problems, []);

  process.exit(failed ? 1 : 0);
})();
