// backup-auto.test.js -- automatic Dropbox backup, event upload and force push/pull:
// faults that lost a backup, sent a short one, or said nothing.
//   F31 no backup when the history cannot be read
//   F89 event upload fails loudly instead of sending nothing or half a month
//   F11 a failed first upload is tried again
//   F46 two tabs do not delete each other's new file
//   F14 a lastTs from a wrong (ahead) clock is ignored
//   F93 pause after a failure, build errors shown, one tier cannot hide another's error
//   F92 force push / pull say how they ended
// Run: node tests/backup-auto.test.js   (also run by node tests/run.js)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { extractFunction, extractLine } = require('./_extract');

const appSrc = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const syncSrc = fs.readFileSync(path.join(__dirname, '../sync.js'), 'utf8')
  .replace(/\/\* BEGIN_BOOT_GATE \*\/[\s\S]*?\/\* END_BOOT_GATE \*\//, '');
// the real reader, so that "cannot be read" means what it means in the app
const readerSrc = extractLine(appSrc, /^var DIAGNOSTIC_KINDS/) + '\n' + extractFunction(appSrc, /^function getEvents\(/);

const HOUR = 3600000, DAY = 24 * HOUR;
const T0 = new Date(2026, 6, 15, 12, 0, 0).getTime();
const noop = function(){};
let failures = 0;
function assert(desc, cond){ if(cond) console.log('[PASS] ' + desc); else { console.error('[FAIL] ' + desc); failures++; } }
const tick = () => new Promise(r => setImmediate(r));

function cloud(){ return { files: new Set(), fail: () => false }; }
function profile(){
  let tail = Promise.resolve(), held = {};
  return { ls: {}, locks: { request: async function(name, opts, fn){
    if(typeof opts === 'function'){ fn = opts; opts = {}; }
    if(opts.ifAvailable && held[name]) return fn(null);
    held[name] = true;
    try{ return await fn({ name: name }); } finally { held[name] = false; }
  } } };
}
// One tab: the real sync.js, a clock of its own, shared storage and Dropbox.
function open(prof, dbx, events){
  const clock = { now: T0 };
  class FakeDate extends Date {
    constructor(...a){ if(a.length) super(...a); else super(clock.now); }
    static now(){ return clock.now; }
  }
  const toasts = [], dialogs = [];
  const box = {
    window: { addEventListener: noop }, navigator: { onLine: true, locks: prof.locks },
    document: { addEventListener: noop, getElementById: () => null },
    localStorage: {
      getItem: k => Object.prototype.hasOwnProperty.call(prof.ls, k) ? prof.ls[k] : null,
      setItem: (k, v) => { prof.ls[k] = String(v); }, removeItem: k => { delete prof.ls[k]; }
    },
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    console: console, Date: FakeDate,
    toast: m => toasts.push(m), logEvent: noop, save: noop, render: noop,
    confirmDialog: (title, text) => { dialogs.push(text); return Promise.resolve(true); },
    EVENTS_STORE: 'events',
    IDBKeyRange: { bound: (a, b) => [a, b], lowerBound: a => [a, Infinity], upperBound: b => [-Infinity, b] },
    buildBackupFile: async ev => ({ blob: { text: async () => JSON.stringify({ events: ev }) } })
  };
  const store = events || { rows: [], broken: () => false };
  box.idbOpen = () => store.broken(null) ? Promise.reject(new Error('idb down')) : Promise.resolve({
    transaction: () => ({ objectStore: () => ({ index: () => ({ openCursor: range => {
      const req = {};
      const rows = store.rows.filter(e => !range || (e.ts >= range[0] && e.ts <= range[1]));
      let i = 0;
      const step = () => tick().then(() => {
        if(store.broken(range) && i > 0){ req.onerror(); return; }
        req.result = i < rows.length ? { value: rows[i++], continue: step } : null;
        req.onsuccess();
      });
      step();
      return req;
    } }) }) })
  });
  vm.createContext(box);
  vm.runInContext(readerSrc, box);
  vm.runInContext(syncSrc, box);
  box.syncDeviceId = () => 'dev-abc123';
  box.dbxListFolder = async () => { await tick(); return [...dbx.files].map(n => ({ name: n.replace(/^\/[^/]+\//, '') })); };
  box.dbxUploadText = async p => { await tick(); if(dbx.fail(p)) throw new Error('network'); dbx.files.add(p); };
  box.dbxDelete = async p => { await tick(); dbx.files.delete(p); };
  box.S = { prefs: { autoBackupEnabled: {} }, tasks: [] };
  return {
    box: box, clock: clock, toasts: toasts, dialogs: dialogs,
    on: tiers => { box.S.prefs.autoBackupEnabled = tiers; },
    cfg: () => box.syncCfg(),
    run: () => box.syncMaybeAutoExport(),
    files: prefix => [...dbx.files].filter(f => f.indexOf('/questa-backups/' + prefix) === 0)
  };
}
const rows = n => ({ rows: Array.from({ length: n }, (_, i) => ({ ts: T0 - DAY + i, kind: 'x', dev: 'dev-abc123', uid: 'u' + i })), broken: () => false });
const connected = prof => { prof.ls['questa.sync.v1'] = JSON.stringify({ enabled: true, refreshToken: 't', deviceId: 'dev-abc123' }); };

async function main(){
  // F31
  for(const what of ['store cannot be opened', 'read breaks half way']){
    const store = rows(5), dbx = cloud(), tab = open(profile(), dbx, store);
    let down = true;
    // the backup reads the whole store (no range), so r is null or undefined there
    store.broken = what === 'store cannot be opened' ? () => down : r => down && !r;
    tab.on({ daily: true });
    await tab.run();
    assert('F31 (' + what + '): nothing is uploaded', dbx.files.size === 0);
    assert('F31 (' + what + '): Settings gets the reason', /history could not be read/.test(tab.cfg().lastBackupError || ''));
    assert('F31 (' + what + '): the export reminder is not silenced', !tab.box.S.prefs.lastExportTs);
    down = false; tab.clock.now += HOUR;
    await tab.run();
    assert('F31 (' + what + '): the backup is made once the history reads again, and the message goes',
      tab.files('daily').length === 1 && !tab.cfg().lastBackupError);
  }

  // F89
  {
    const store = rows(3), prof = profile(), dbx = cloud();
    connected(prof);
    const tab = open(prof, dbx, store);
    store.broken = () => true;
    await tab.box.confirmEventsForcePush();
    assert('F89: an unreadable log is reported as a failed force push',
      tab.toasts.some(t => /Force push failed: event log could not be read/.test(t)) &&
      !tab.toasts.some(t => /re-uploaded/.test(t)));
    // first read (lowerBound) works, the read of the month breaks after one row
    store.broken = r => Array.isArray(r) && r[1] !== Infinity;
    let threw = false;
    try{ await tab.box.syncEventsForcePush(); }catch(e){ threw = true; }
    assert('F89: half a month does not overwrite the file in Dropbox', threw && dbx.files.size === 0);
  }

  // F11
  {
    const dbx = cloud(), tab = open(profile(), dbx);
    tab.on({ weekly: true, monthly: true });
    dbx.fail = () => true;
    await tab.run();
    dbx.fail = () => false;
    tab.clock.now += HOUR;
    await tab.run();
    assert('F11: after a failed first upload the weekly and monthly files are written an hour later',
      tab.files('weekly').length === 1 && tab.files('monthly').length === 1);
  }

  // F46
  {
    const prof = profile(), dbx = cloud(), a = open(prof, dbx), b = open(prof, dbx);
    a.on({ daily: true }); b.on({ daily: true });
    for(let i = 0; i < 8; i++){ a.clock.now = T0 + i * DAY; await a.run(); }
    a.clock.now = T0 + 8 * DAY; b.clock.now = a.clock.now + 1500;
    await Promise.all([a.run(), b.run()]);
    assert('F46: two tabs at once leave all 7 daily files', a.files('daily').length === 7);
    assert('F46: the new day has its file', a.files('daily').some(f => f.indexOf('-20260723-') !== -1));
  }

  // F14
  {
    const dbx = cloud(), tab = open(profile(), dbx);
    tab.on({ fourHour: true, daily: true });
    tab.clock.now = T0 + 365 * DAY;
    await tab.run();
    tab.clock.now = T0 + DAY;
    await tab.run();
    assert('F14: after the clock is right again both tiers write a new file',
      tab.files('4hour').length === 2 && tab.files('daily').length === 2);
    tab.clock.now -= 2 * 60000;
    await tab.run();
    assert('F14: a clock set back by two minutes writes nothing again', dbx.files.size === 4);
  }

  // F93
  {
    const dbx = cloud(), tab = open(profile(), dbx);
    let builds = 0;
    const real = tab.box.buildBackupFile;
    tab.box.buildBackupFile = async ev => { builds++; return real(ev); };
    tab.on({ fourHour: true, daily: true });
    await tab.run();
    builds = 0;
    tab.clock.now += DAY; // both tiers are due again
    dbx.fail = p => p.indexOf('4hour') !== -1;
    await tab.run(); // 4-hour fails, daily succeeds after it
    const afterFirst = tab.cfg().lastBackupError || '';
    for(let i = 0; i < 4; i++){ tab.clock.now += 1000; await tab.run(); }
    assert('F93: five rounds right after a failure build the file once', builds === 1);
    assert('F93: the daily success does not hide the 4-hour failure',
      tab.files('daily').length === 2 && /^fourHour backup failed/.test(afterFirst));
    dbx.fail = () => false;
    tab.clock.now += 16 * 60000;
    await tab.run();
    assert('F93: after the pause it is tried again and the message goes',
      tab.files('4hour').length === 2 && !tab.cfg().lastBackupError);
    tab.box.buildBackupFile = async () => { throw new Error('too big'); };
    tab.clock.now += DAY;
    await tab.run();
    assert('F93: an error while building the file is shown', /backup failed: too big/.test(tab.cfg().lastBackupError || ''));
  }

  // F92
  for(const [fn, inner, ok, bad] of [
    ['confirmForcePush', '_syncForcePushAttempt', 'Dropbox now matches this device', 'Force push failed: boom'],
    ['confirmForcePull', '_syncForcePullAttempt', 'This device now matches Dropbox', 'Force pull failed: boom']
  ]){
    for(const [error, want] of [[null, ok], [(fn === 'confirmForcePush' ? 'force push' : 'force pull') + ' failed: boom', bad]]){
      const prof = profile();
      connected(prof);
      const tab = open(prof, cloud());
      tab.box[inner] = async () => { tab.box.syncCfgSave({ lastError: error }); };
      await tab.box[fn]();
      for(let i = 0; i < 10; i++) await tick();
      assert('F92 ' + fn + ': ends with "' + want + '"', tab.toasts[tab.toasts.length - 1] === want);
      if(fn === 'confirmForcePull') assert('F92: the pull dialog names Restore Snapshot',
        /Restore Snapshot/.test(tab.dialogs[0]) && !/cannot be undone/.test(tab.dialogs[0]));
    }
  }

  if(failures){ console.error('\n' + failures + ' backup-auto assertion(s) FAILED'); process.exit(1); }
  console.log('\nbackup-auto.test.js: all assertions passed');
}
main().catch(e => { console.error('Unhandled:', e); process.exit(1); });
