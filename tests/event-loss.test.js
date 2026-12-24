// Events must not get lost: a lost log on this device (F68), old files that could not be deleted (F58),
// a clock that was ahead (F84), one file that cannot be read (F99).
const vm = require('vm'), { world, copy } = require('./_sync-world.js');
let bad = 0;
const ok = (d, c, x) => { console.log((c ? '[PASS] ' : '[FAIL] ') + d + (c || x === undefined ? '' : ': ' + JSON.stringify(x))); if(!c) bad++; };
const KEY = 'questa.sync.v1', PURGE = 'questa.events.pendingPurgeDev', MONTH = '202612';

function setup(n){
  const w = world(n); w.files = {}; w.revs = {}; w.down = []; w.failDown = {}; w.failDelete = false; w.failUp = false;
  const err = (s, status) => vm.runInContext(`new HttpError("status ${status}", ${status})`, s);
  for(const s of w.devs){
    s.events = [];
    s.getEvents = async o => s.events.filter(e => e.ts >= (o.from || 0) && e.ts <= (o.to || Infinity)).map(copy);
    s.evtInsertNew = async l => { l.forEach(e => s.events.push(copy(e))); return { added: l.length, ok: true }; };
    s.dbxListFolder = async () => Object.keys(w.files).sort().map(name => ({ name, rev: 'r' + w.revs[name] }));
    s.dbxUploadText = async (p, t) => { if(w.failUp) throw err(s, 507); const f = p.split('/').pop(); w.files[f] = t; w.revs[f] = (w.revs[f] || 0) + 1; };
    s.dbxDownloadRaw = async p => { const f = p.split('/').pop(); w.down.push(f); if(w.failDown[f]) throw err(s, w.failDown[f]);
      return f in w.files ? { text: w.files[f], rev: 'r' + w.revs[f] } : null; };
    s.dbxDelete = async p => { if(w.failDelete) throw err(s, 500); delete w.files[p.split('/').pop()]; };
    s.navigator.locks = undefined;
    s.tapped = (...ids) => ids.forEach(u => { w.T += 1000; s.events.push({ id: s.events.length + 1, uid: u, dev: s.uid(), ts: w.T, kind: 'up' }); });
    s.cfg = c => { const v = JSON.parse(s.localStorage.getItem(KEY)); if(c) s.localStorage.setItem(KEY, JSON.stringify(Object.assign(v, c))); return v; };
    s.round = async () => { w.T += 61000; s.syncEventsSync(); while(vm.runInContext('_evtSyncInFlight', s)) await new Promise(setImmediate); };
    s.uids = () => s.events.map(e => e.uid).sort().join();
  }
  w.up = f => f in w.files ? JSON.parse(w.files[f]).map(e => e.uid).sort().join() : null;
  return w;
}
const F0 = 'dev0-' + MONTH + '.json';

(async () => {
  { const w = setup(1), a = w.devs[0];
    a.tapped('a', 'b', 'c'); await a.round(); a.events = []; a.tapped('d', 'e', 'f', 'g'); await a.round();
    ok('F68: a longer new log does not overwrite the lost one', w.up(F0) === 'a,b,c,d,e,f,g', w.up(F0));
    ok('F68: the lost events are back on the device, once', a.uids() === 'a,b,c,d,e,f,g', a.uids());
    w.down = []; a.tapped('h'); await a.round();
    ok('F68: nothing lost, nothing downloaded', !w.down.length && w.up(F0) === 'a,b,c,d,e,f,g,h', w.down); }
  { const w = setup(1), a = w.devs[0];
    a.tapped('a', 'b', 'c'); await a.round(); a.events = []; a.tapped('d'); w.failDown[F0] = 500; await a.round();
    ok('F68: without the old file the upload stays blocked', w.up(F0) === 'a,b,c', w.up(F0));
    ok('F68: the sync status says so', /^Sync blocked/.test(a.cfg().lastError || ''), a.cfg().lastError);
    w.failDown = {}; await a.round();
    ok('F68: it goes on by itself later', w.up(F0) === 'a,b,c,d', w.up(F0)); }
  { const w = setup(1), a = w.devs[0];
    a.tapped('a', 'b'); await a.round(); a.events = []; a.cfg({ evtFileCounts: {} }); a.tapped('c'); await a.syncEventsForcePush();
    ok('F68: a forced upload deletes nothing', w.up(F0) === 'a,b,c', w.up(F0)); }
  { const w = setup(1), a = w.devs[0];
    a.tapped('a'); await a.round(); a.events = []; a.cfg({ evtFileCounts: {}, evtLastUploadTs: 0 }); a.localStorage.setItem(PURGE, 'dev0');
    a.tapped('n'); w.failDelete = true; await a.round();
    ok('F58: old files that cannot be deleted: nothing goes up, the note stays', w.up(F0) === 'a' && a.localStorage.getItem(PURGE) === 'dev0', w.up(F0));
    w.failDelete = false; await a.round();
    ok('F58: next round deletes first, then uploads', w.up(F0) === 'n' && !a.localStorage.getItem(PURGE), w.up(F0)); }
  { const w = setup(2), [a, b] = w.devs, far = w.T + 30 * 864e5;
    b.tapped('x'); await b.round();
    a.cfg({ evtLastUploadTs: far, evtFullPushAt: far, evtLastPullAt: far, evtFullScanAt: far }); a.tapped('a'); await a.round();
    ok('F84: marks in the future do not stop the upload', w.up(F0) === 'a', w.up(F0));
    ok('F84: nor the download', a.uids() === 'a,x', a.uids());
    const c = a.cfg(); ok('F84: the marks are right again', [c.evtLastUploadTs, c.evtFullPushAt, c.evtLastPullAt, c.evtFullScanAt].every(t => t <= w.T), c); }
  { const w = setup(4), [a, b, c, d] = w.devs;
    for(const s of [b, c, d]){ s.tapped(s.uid()); await s.round(); }
    w.failDown['dev1-' + MONTH + '.json'] = 409; await a.round();
    ok('F99: the other files are read', a.uids() === 'dev2,dev3', a.uids());
    ok('F99: the error is shown', /event sync failed/.test(a.cfg().lastError || ''), a.cfg().lastError);
    w.down = []; await a.round(); ok('F99: files already read are not loaded again', !w.down.some(f => /dev[23]/.test(f)), w.down); }
  { const w = setup(2), [a, b] = w.devs;
    b.tapped('x'); await b.round(); a.tapped('a'); w.failUp = true; await a.round();
    ok('a failed upload does not stop the download', a.uids() === 'a,x', a.uids());
    ok('and its error is shown', /507/.test(a.cfg().lastError || ''), a.cfg().lastError); }
  { // resetEverything() of app.js, with a device whose delete in Dropbox fails
    const src = require('fs').readFileSync(process.env.QUESTA_APP_JS || require('path').join(__dirname, '../app.js'), 'utf8');
    const store = {}; let cfg = { refreshToken: 'x', evtFileCounts: { [F0]: { count: 3 } }, evtPushBlocked: { [F0]: {} } };
    let done; const end = new Promise(r => { done = r; }), nop = () => {};
    const s = { confirmDialog: async () => true, alertDialog: (t, m) => done(m), syncDeviceId: () => 'dev0', syncCfg: () => cfg, syncCfgSave: c => Object.assign(cfg, c),
      syncEventsDeleteDevice: async () => { throw new Error('500'); }, clearAllEvents: async () => {}, _idbWriteState: async () => {}, STORE_KEY: 'k', _topSeq: () => 1, freshState: () => ({}),
      localStorage: { setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } }, save: nop, applyWidth: nop, applyCardThick: nop, closeSheet: nop, render: () => done() };
    vm.runInNewContext(src.match(/function resetEverything\(\) \{[\s\S]*?\r?\n\}/)[0] + '\nresetEverything();', s);
    const e = await end;
    ok('F27: a reset forgets the old counts', !e && !Object.keys(cfg.evtFileCounts).length && !Object.keys(cfg.evtPushBlocked).length, [e, cfg]);
    ok('F58: a delete that failed leaves the note', store[PURGE] === 'dev0', store); }
  if(bad){ console.error(bad + ' failed'); process.exit(1); }
  console.log('All event loss tests passed'); process.exit(0);
})().catch(e => { console.error('[FAIL]', e); process.exit(1); });
