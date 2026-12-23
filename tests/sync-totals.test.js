// F1 and its companions (2026-12-23): gold, XP and habit counters stay right whatever happens
// to an upload. The real _syncNowAttempt, _pushWithConflictRetry and merge run on two or
// three simulated devices with one simulated Dropbox; the truth is the sum of all operations.
// QUESTA_SYNC_JS=/path/sync.js runs it against another version, QUESTA_SYNC_JS2 gives every
// second device a different one (mixed versions).
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(f, 'utf8').replace(/\/\* BEGIN_BOOT_GATE \*\/[\s\S]*?\/\* END_BOOT_GATE \*\//, '').replace(/\r?\nsyncInit\(\);\s*$/, '\n');
const FILE = process.env.QUESTA_SYNC_JS || path.join(__dirname, '../sync.js');
const SRC = [FILE, process.env.QUESTA_SYNC_JS2 || FILE].map(f => new vm.Script(read(f)));
const copy = x => JSON.parse(JSON.stringify(x)), noop = () => {};
let failed = 0;
function check(name, got, want){
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if(!ok) failed++;
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (ok ? '' : ' -- got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want)));
}
const DAY1 = 20261201;

function world(n, o){
  o = o || {};
  const w = { T: Date.parse('2026-12-01T09:00:00'), file: null, rev: 0, uploads: 0, devs: [] };
  for(let i = 0; i < n; i++){
    const store = {}, id = 'dev' + i, s = {
      window: {}, navigator: { onLine: true }, document: { addEventListener: noop, getElementById: () => null },
      localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, x) => { store[k] = String(x); }, removeItem: k => { delete store[k]; } },
      setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, console, toast: noop, render: noop, crypto: globalThis.crypto, TextEncoder,
      uid: () => id, clock: () => w.T + (s.skew || 0), skew: 0, last: 0, log: [] };
    s.globalThis = s; s.self = s; vm.createContext(s);
    vm.runInContext('Date.now=()=>clock()', s);
    // The clock of app.js: never goes back, follows others within the tolerance, heals itself.
    s.now = () => { const p = s.clock(); if(s.last > p + 120000) s.last = p; return s.last = Math.max(p, s.last + 1); };
    s.ratchetHlc = t => { if(t <= s.clock() + 120000) s.last = Math.max(s.last, t); };
    s.logEvent = e => { s.log.push(e.kind); };
    s.S = copy({ char: { name: 'h', lvl: 1, xp: 0, hp: 50, maxHp: 50, mp: 0, gold: 5000, updatedAt: 1000 },
      tasks: [Object.assign({ id: 'h1', type: 'habit', title: 'w', cUp: 50, cDown: 1, createdAt: 1000, updatedAt: 1000 }, o.nomark ? {} : { cResetOn: DAY1 })],
      rewards: [], tags: [], devices: [], lastCron: DAY1, history: [], charHistory: [], prefs: {}, monthlyBackups: [], deletions: [] });
    s.save = () => { s.S.__seq = (s.S.__seq || 0) + 1; s.S.__savedAt = s.now(); };
    SRC[i % 2].runInContext(s);
    store['questa.sync.v1'] = JSON.stringify({ enabled: true, refreshToken: 'x', deviceId: id });
    let base = null;   // the real envelope, through a database of one key
    s.idbOpen = async () => ({ transaction: () => { const t = { objectStore: () => ({
      put: v => { if(s.baseFails){ setImmediate(() => t.onabort()); return; } base = v; setImmediate(() => t.oncomplete()); },
      get: () => { const r = { result: base }; setImmediate(() => r.onsuccess()); return r; } }) }; return t; } });
    s.oldBase = () => { const e = JSON.parse(base); delete e.n; base = JSON.stringify(e); };   // as the version before stored it
    s.syncInboxConsume = async () => []; s.syncInboxFinish = noop;
    s.dbxDownload = async () => w.file ? Object.assign(copy(w.file), { rev: 'r' + w.rev }) : null;
    // fail 1: nothing arrives. fail 2: it arrives, but the answer is lost. hook: runs just before.
    s.dbxUpload = async (p, body, rev) => {
      if(s.hook){ const h = s.hook; s.hook = null; await h(); }
      if(rev !== (w.file ? 'r' + w.rev : null)) throw vm.runInContext('new ConflictError("c")', s);
      const f = s.fail; s.fail = 0;
      if(f === 1) throw new Error('net');
      w.file = copy(body); w.rev++; w.uploads++;
      if(f === 2) throw new Error('net, answer lost');
      return { rev: 'r' + w.rev };
    };
    s.sync = async () => { w.T += 1000; try{ await s._syncNowAttempt(0); }catch(e){ if(!/net/.test(e.message)) throw e; } };
    s.earn = (gold, xp) => { const c = s.S.char; c.gold += gold;
      if(xp) Object.assign(c, copy(s._charFromTotalXp(s._charTotalXp(c) + xp)));
      c.updatedAt = s.now(); s.save(); };
    s.tap = k => { const t = s.S.tasks[0]; t.cUp += k; t.updatedAt = s.now(); s.save(); };
    s.sum = () => [+s.S.char.gold.toFixed(2), s._charTotalXp(s.S.char), s.S.tasks[0].cUp];
    w.devs.push(s);
  }
  w.sync = async (...l) => { for(const d of l.length ? l : w.devs) await d.sync(); };
  return w;
}

// 60 random steps: earn, spend, un-tick, tap, sync; uploads fail or collide.
async function random(seed, o){
  let r = seed; const rnd = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; }, pick = n => Math.floor(rnd() * n);
  const w = world(o.n, o), D = w.devs; await w.sync(); await w.sync();
  let gold = 5000, xp = 0, taps = 50;
  for(let k = 0; k < 60; k++){
    w.T += 60000; const i = pick(o.n), d = D[i], x = rnd();
    if(x < .3){ const g = 1 + pick(9), e = 1 + pick(20); d.earn(g, e); gold += g; xp += e; }
    else if(x < .4 && o.spend){ const g = Math.min(Math.floor(d.S.char.gold / 2), 30); d.earn(-g); gold -= g; }
    else if(x < .45 && o.undo){ const e = Math.min(5, d._charTotalXp(d.S.char)); d.tap(-1); d.earn(-3, -e); taps--; gold -= 3; xp -= e; }
    else if(x < .6){ d.tap(1); taps++; }
    else {
      if(o.fail && rnd() < .25) d.fail = 1 + pick(o.lost ? 2 : 1);
      if(o.race && rnd() < .3){ const other = D[(i + 1) % o.n]; d.hook = () => other.sync(); }
      const lost = d.fail === 2;
      await d.sync(); d.fail = 0; d.hook = null;
      // Known limit: when another device uploads before this one tries again, a lost answer still
      // counts twice. Only an upload id in the file could tell. So this device tries again first.
      if(lost) await d.sync();
    }
    if(o.days && k % 20 === 19){   // everything synced, then a new day resets the counter on each device
      await w.sync(); await w.sync(); w.T += 864e5; const day = D[0].dayStampOf(w.T);
      D.forEach(e => { e.S.tasks[0].cUp = 0; e.S.tasks[0].cResetOn = day; e.S.lastCron = day; e.save(); }); taps = 0;
    }
  }
  for(let q = 0; q < 4; q++) await w.sync();
  const before = w.uploads; await w.sync();
  return { truth: [gold, xp, taps], got: D.map(d => d.sum()), quiet: w.uploads === before };
}

const CASES = {
  '2 devices, un-ticks': { n: 2, undo: 1 },
  '2 devices, spending, failed uploads, conflicts': { n: 2, spend: 1, fail: 1, race: 1 },
  '2 devices, un-ticks, failed uploads': { n: 2, undo: 1, fail: 1 },
  '2 devices, lost answers': { n: 2, spend: 1, fail: 1, lost: 1 },
  '2 devices, new days': { n: 2, spend: 1, fail: 1, race: 1, days: 1 },
  '3 devices, all of it': { n: 3, undo: 1, spend: 1, fail: 1, race: 1, days: 1 }
};
const SEEDS = Number(process.env.SEEDS) || 20;

(async () => {
  for(const name in CASES){
    const wrong = { gold: 0, xp: 0, taps: 0, different: 0, noisy: 0 };
    for(let s = 1; s <= SEEDS; s++){
      const r = await random(s * 7919, CASES[name]), g = r.got[0];
      ['gold', 'xp', 'taps'].forEach((k, i) => { if(Math.abs(g[i] - r.truth[i]) > .01) wrong[k]++; });
      if(r.got.some(x => JSON.stringify(x) !== JSON.stringify(g))) wrong.different++;
      if(!r.quiet) wrong.noisy++;
    }
    check(name + ': runs with wrong totals, devices that differ, uploads without a change', wrong, { gold: 0, xp: 0, taps: 0, different: 0, noisy: 0 });
  }

  { // earn, then spend on one device: the old way ended at 0 gold
    const w = world(2), [A, B] = w.devs; await w.sync(); await w.sync();
    A.earn(100); B.earn(50); await w.sync(); await w.sync();
    A.earn(-5100); await w.sync(); await w.sync();
    A.earn(5); B.earn(5); await w.sync(); await w.sync();
    check('T1 spending is not undone or repeated', [A.S.char.gold, B.S.char.gold], [60, 60]);
  }
  { // F21 and F63: one stamp from a clock that was a day ahead
    const w = world(2), [A, B] = w.devs; await w.sync(); await w.sync();
    A.skew = 864e5; A.earn(10); A.S.tasks[0].title = 'old'; A.S.tasks[0].updatedAt = A.now(); A.save(); await A.sync(); A.skew = 0;
    await w.sync(); w.T += 300000;
    B.earn(5); B.S.tasks[0].title = 'my edit'; B.S.tasks[0].updatedAt = B.now(); B.save(); await w.sync(B, A, B);
    A.earn(5); await w.sync(A, B, A);
    check('T2 later gains count although the character has a future stamp', [A.S.char.gold, B.S.char.gold], [5020, 5020]);
    check('T2 an edit of a task with a future stamp stays, on both devices', [A.S.tasks[0].title, B.S.tasks[0].title], ['my edit', 'my edit']);
    check('T2 the clock warning is logged once per start, not every round', [A, B].map(d => d.log.filter(k => k === 'clockSkew').length <= 1), [true, true]);
  }
  { // the same device edits again after its clock was corrected: its save times are lower now
    const w = world(2), [A, B] = w.devs; await w.sync(); await w.sync();
    const edit = t => { w.T += 60000; A.S.tasks[0].title = t; A.S.tasks[0].updatedAt = A.now(); A.save(); };
    A.skew = 864e5; edit('ahead'); await A.sync(); A.skew = 0;
    const kept = []; for(const t of ['one', 'two', 'three']){ edit(t); await A.sync(); kept.push(A.S.tasks[0].title); }
    await B.sync();
    check('T2 own edits after a clock correction stay', [kept, B.S.tasks[0].title], [['one', 'two', 'three'], 'three']);
  }
  { // the same right after the update: the stored base has no save number yet
    const w = world(2), [A] = w.devs; await w.sync(); await w.sync();
    const edit = t => { w.T += 60000; A.S.tasks[0].title = t; A.S.tasks[0].updatedAt = A.now(); A.save(); };
    A.skew = 864e5; edit('ahead'); await A.sync(); A.skew = 0; A.oldBase();
    edit('one'); await A.sync(); edit('two'); await A.sync();
    check('T2 after an update such edits do not stay stuck', A.S.tasks[0].title, 'two');
  }
  { // the guard F63 narrows still works: a state that fell back to an older save is no edit
    const w = world(2), [A, B] = w.devs; await w.sync(); await w.sync();
    const old = copy(A.S); w.T += 60000;
    B.S.tasks[0].title = 'new'; B.S.tasks[0].updatedAt = B.now(); B.save(); await w.sync(B, A);
    A.S = old; await w.sync(A, B);
    check('T3 a state from before the last sync does not undo it', [A.S.tasks[0].title, B.S.tasks[0].title], ['new', 'new']);
  }
  { // F35: the same data on two devices that never synced
    const w = world(2), [A, B] = w.devs; await w.sync(); await w.sync();
    check('T4 first contact of two copies does not double a counter', [A, B].map(d => [d.S.tasks[0].cUp, d.S.tasks[0].cDown]), [[50, 1], [50, 1]]);
  }
  { // first contact after a reset: the stored state comes from this device, but it no longer descends from it
    const w = world(1), [A] = w.devs; await w.sync(); await A.syncBasePut(null);
    A.S.char = { name: 'h', lvl: 1, xp: 0, hp: 50, maxHp: 50, mp: 0, gold: 0, updatedAt: A.now() }; A.S.tasks = []; A.save(); await w.sync();
    check('T5 after a reset the data in Dropbox comes back', [A.S.char.gold, A.S.tasks.length], [5000, 1]);
  }
  { // the database for the base fails while the other device earned: reported, nothing lost
    const w = world(2), [A, B] = w.devs; await w.sync(); await w.sync();
    B.earn(20); await w.sync(B); A.baseFails = true; await w.sync(A);
    check('T6 a base that cannot be stored is reported', [A.S.char.gold, /base snapshot/.test(A.syncCfg().lastError)], [5020, true]);
  }
  // The base is not stored: once, for good, or because the app was closed just before it.
  const closed = d => vm.runInContext("typeof _baseUnsaved === 'undefined' || (_baseUnsaved = null)", d);
  for(const [name, rounds, close] of [['once', 1], ['five times', 5], ['app closed before it was stored', 1, true]]){
    const w = world(2), [A, B] = w.devs; await w.sync(); await w.sync(); let gold = 5000;
    for(let k = 0; k < rounds; k++){ B.earn(20); B.tap(3); await B.sync(); A.baseFails = true; if(close) A.fail = 1; await A.sync(); if(close) closed(A); A.earn(5); gold += 25; }
    A.baseFails = false; await w.sync(A, B, A, B);
    check('T7 base not stored, ' + name + ': nothing counts twice', [A.sum(), B.sum()], [[gold, 0, 50 + 3 * rounds], [gold, 0, 50 + 3 * rounds]]);
  }
  { // the answer to an upload got lost, and the app starts again with the state from before it
    const w = world(2), [A, B] = w.devs; await w.sync(); await w.sync(); w.T += 60000;
    const old = copy(A.S); A.S.tasks[0].title = 'new'; A.S.tasks[0].updatedAt = A.now(); A.earn(100); A.fail = 2; await A.sync();
    A.S = old; await w.sync(A, B);
    check('T8 an older state does not undo its own upload', [A, B].map(d => [d.S.tasks[0].title, d.S.char.gold]), [['new', 5100], ['new', 5100]]);
  }
  { // the same lost answer, and the user edits while the next round uploads a picture
    const w = world(2), [A, B] = w.devs; await w.sync(); await w.sync();
    A.earn(100); A.fail = 2; await A.sync();
    A.syncUploadPendingAttachments = async () => { if(A.once) return 0; A.once = 1; A.earn(7); return 1; };
    await w.sync(A, B, A);
    check('T9 an edit during a picture upload counts after a lost answer', [A.S.char.gold, B.S.char.gold], [5107, 5107]);
  }
  process.exit(failed ? 1 : 0);
})();
