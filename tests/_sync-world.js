// Simulated devices with one simulated Dropbox, for the sync tests: the real _syncNowAttempt,
// _pushWithConflictRetry and merge run on each. QUESTA_SYNC_JS=/path/sync.js runs a test against
// another version, QUESTA_SYNC_JS2 gives every second device a different one (mixed versions).
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(f, 'utf8').replace(/\/\* BEGIN_BOOT_GATE \*\/[\s\S]*?\/\* END_BOOT_GATE \*\//, '').replace(/\r?\nsyncInit\(\);\s*$/, '\n');
const FILE = process.env.QUESTA_SYNC_JS || path.join(__dirname, '../sync.js');
const SRC = [FILE, process.env.QUESTA_SYNC_JS2 || FILE].map(f => new vm.Script(read(f)));
const copy = x => JSON.parse(JSON.stringify(x)), noop = () => {};
const DAY1 = 20261201;

function world(n, o){
  o = o || {};
  const w = { T: Date.parse('2026-12-01T09:00:00'), file: null, rev: 0, uploads: 0, devs: [] };
  for(let i = 0; i < n; i++){
    const store = {}, id = 'dev' + i, s = {
      window: {}, navigator: { onLine: true }, document: { addEventListener: noop, getElementById: () => null },
      localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, x) => { store[k] = String(x); }, removeItem: k => { delete store[k]; } },
      setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, console, toast: noop, render: noop, crypto: globalThis.crypto, TextEncoder,
      uid: () => id, clock: () => w.T + (s.skew || 0), skew: 0, tz: null, last: 0, log: [] };
    s.globalThis = s; s.self = s; vm.createContext(s);
    vm.runInContext('Date.now=()=>clock()', s);
    // s.tz: hours from UTC, null = the zone of this computer.
    vm.runInContext(`for(const k of ['FullYear', 'Month', 'Date', 'Day', 'Hours']){ const own = Date.prototype['get' + k];
      Date.prototype['get' + k] = function(){ return tz == null ? own.call(this) : new Date(this.getTime() + tz * 36e5)['getUTC' + k](); }; }`, s);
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
module.exports = { world, copy };
