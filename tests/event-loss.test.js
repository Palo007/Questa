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
    s.dbxUploadText = async (p, t) => { if(w.failUp) throw err(s, 507); const f = p.split('/').pop(); w.files[f] = t; w.revs[f] = (w.revs[f] || 0) + 1; return { rev: 'r' + w.revs[f] }; };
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
  { const w = setup(1), a = w.devs[0]; let ups = 0; const up = a.dbxUploadText; a.dbxUploadText = (p, t) => { ups++; return up(p, t); };
    a.tapped('a'); await a.round(); a.events.push({ id: 9, uid: 'far', dev: 'dev0', ts: w.T + 400 * 864e5, kind: 'up' }); await a.round(); ups = 0;
    for(let i = 0; i < 5; i++) await a.round();
    ok('F115: an event in the future is not uploaded in every round', ups === 0, ups);
    w.T += 864e5 + 1; a.tapped('b'); await a.round(); ok('F115: the daily upload sends only what changed', ups === 1, ups);
    delete w.files[F0]; await a.round(); w.T += 864e5 + 1; await a.round();
    ok('F115: a file deleted in Dropbox comes back', w.up(F0) === 'a,b', w.up(F0)); }
  { const w = setup(2), [a, b] = w.devs; b.tapped('x'); await b.round();
    const list = a.dbxListFolder; a.dbxListFolder = async p => { a.cfg({ refreshToken: 'other', evtFileRevs: {} }); return list(p); };
    await a.round(); ok('F101: marks of the old connection are not kept', !Object.keys(a.cfg().evtFileRevs).length, a.cfg().evtFileRevs); }
  { const w = setup(1), a = w.devs[0], up = a.dbxUploadText; a.tapped('a'); await a.round(); const low = a.cfg().evtLastUploadTs - 500; a.tapped('b');
    a.dbxUploadText = async (p, t) => { a.cfg({ evtLastUploadTs: low }); return up(p, t); };
    await a.round(); ok('F101: a mark lowered during an upload stays low', a.cfg().evtLastUploadTs === low, a.cfg().evtLastUploadTs - low); }
  { // F57: the real evtInsertNew twice at once, on a store that runs write transactions one after the other
    const s = world(1).devs[0], rows = []; let last = Promise.resolve();
    s.EVENTS_STORE = 'events';
    s.idbOpen = async () => ({ transaction: () => { const t = {}, q = []; let n = 0;
      const add = f => { const r = {}; n++; q.push(() => { r.result = f(); if(r.onsuccess) r.onsuccess(); }); return r; };
      t.objectStore = () => ({ add: r => add(() => { rows.push(r); }), index: () => ({ getKey: u => add(() => { const i = rows.findIndex(x => x.uid === u); return i < 0 ? undefined : i; }) }) });
      last = last.then(() => new Promise(r => setImmediate(() => { while(q.length) q.shift()(); t.oncomplete(); r(); }))); return t; } });
    const l = ['a', 'b', 'c'].map(uid => ({ uid, ts: 1 })), [r1, r2] = await Promise.all([s.evtInsertNew(l), s.evtInsertNew(l)]);
    ok('F57: two downloads at once store each event once', rows.length === 3 && r1.added === 3 && r2.added === 0 && r2.ok, [rows.length, r1, r2]); }
  { const w = setup(1), a = w.devs[0]; a.dbxRevokeGrant = async () => true;
    a.tapped('a', 'b', 'c'); await a.round(); a.syncDisconnect(); w.files = {}; w.revs = {};   // the other account is empty
    a.cfg({ enabled: true, refreshToken: 'other-account', accessToken: 'x', tokenExp: w.T + 1e12 });
    await a.round(); await a.round();
    ok('the history reaches another account with the second round, not a day later', w.up(F0) === 'a,b,c', w.up(F0));
    let ups = 0; const up = a.dbxUploadText; a.dbxUploadText = (p, t) => { ups++; return up(p, t); };
    for(let i = 0; i < 4; i++) await a.round(); ok('then it is quiet', ups === 0, ups); }
  { // the account is changed to another one and back; revs differ between accounts
    const w = setup(1), a = w.devs[0]; a.dbxRevokeGrant = async () => true; let ups = 0;
    const up = a.dbxUploadText; a.dbxUploadText = (p, t) => { ups++; return up(p, t); };
    const go = (files, revs, token) => { a.syncDisconnect(); w.files = files; w.revs = revs; a.cfg({ enabled: true, refreshToken: token, accessToken: 'x', tokenExp: w.T + 1e12 }); };
    a.tapped('a', 'b', 'c'); await a.round(); const X = [w.files, w.revs];
    go({}, { [F0]: 40 }, 'y'); a.tapped('d'); await a.round(); await a.round(); ok('the other account gets all', w.up(F0) === 'a,b,c,d', w.up(F0));
    go(...X, 'x'); w.failDown[F0] = 500; for(let i = 0; i < 3; i++) await a.round();
    ok('back on the first: its file is not replaced unread', w.up(F0) === 'a,b,c', w.up(F0));
    w.failDown = {}; a.cfg({ evtFullPushAt: 1 }); await a.round(); await a.round();
    ok('back on the first: it gets the events of the time between', w.up(F0) === 'a,b,c,d', w.up(F0));
    ups = 0; w.down = []; for(let i = 0; i < 4; i++) await a.round(); w.T += 864e5 + 1; await a.round(); await a.round();
    ok('then it is quiet, the next day too', !ups && !w.down.length, [ups, w.down]); }
  { const w = setup(1), a = w.devs[0]; a.tapped('a', 'b'); await a.round();
    const f = a.cfg().evtFileCounts; delete f[F0].rev; a.cfg({ evtFileCounts: f });   // as an older version stored it
    let ups = 0; const up = a.dbxUploadText; a.dbxUploadText = (p, t) => { ups++; return up(p, t); }; w.down = [];
    for(let i = 0; i < 4; i++) await a.round(); w.T += 864e5 + 1; await a.round(); await a.round();
    ok('counts of an older version: nothing goes up again', !ups && !w.down.length, [ups, w.down]); }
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
