// _app-sandbox.js -- runs the REAL app.js and sync.js whole, for tests that need the
// real import, restore, save() and merge together: several devices, several tabs of one
// browser, a fake IndexedDB per browser and a simulated Dropbox. Only the network layer
// (dbx*), dialogs, toasts and render() are replaced.
// To run a test against another version: QUESTA_APP_JS=/path/app.js node tests/x.test.js
// (QUESTA_SYNC_JS the same).
require('./_words.js');
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const APP = process.env.QUESTA_APP_JS || path.join(ROOT, 'app.js');
const SYNC = process.env.QUESTA_SYNC_JS || path.join(ROOT, 'sync.js');
const copy = x => x === undefined ? undefined : structuredClone(x);

function fakeIDB(){
  const stores = {
    events: { auto: true, m: new Map(), n: 1 }, backups: { auto: true, m: new Map(), n: 1 },
    syncmeta: { m: new Map() }, state: { m: new Map() }
  };
  const idb = { stores, fail: null };   // fail(names) true -> the transaction throws
  const db = {
    objectStoreNames: { contains: () => true }, close(){},
    transaction(names){
      const tx = { error: null }, q = []; let done = false;
      if(idb.fail && idb.fail([].concat(names))) throw new Error('idb down');
      const pump = () => setImmediate(() => {
        const f = q.shift();
        if(f){ f(); pump(); } else if(!done){ done = true; if(tx.oncomplete) tx.oncomplete(); }
      });
      const req = fn => { const r = {}; q.push(() => { r.result = fn(); if(r.onsuccess) r.onsuccess({ target: r }); }); return r; };
      tx.objectStore = name => {
        const s = stores[name] || (stores[name] = { m: new Map() });
        const cursor = sort => (range, dir) => {
          const r = {}; let list = null, i = 0;
          const step = () => {
            if(!list){
              list = [...s.m.entries()].map(([k, v]) => ({ k, v }));
              if(sort) list.sort((x, y) => (x.v[sort] || 0) - (y.v[sort] || 0));
              if(range) list = list.filter(x => range(x.v[sort]));
              if(dir === 'prev') list.reverse();
            }
            const x = list[i++];
            r.result = x ? { value: copy(x.v), key: x.k, continue(){ q.unshift(step); }, delete(){ s.m.delete(x.k); }, update(v){ s.m.set(x.k, v); } } : null;
            if(r.onsuccess) r.onsuccess({ target: r });
          };
          q.push(step); return r;
        };
        return {
          add: v => req(() => { const id = s.n++; s.m.set(id, Object.assign(copy(v), { id })); return id; }),
          put: (v, k) => req(() => { s.m.set(s.auto ? v.id : k, copy(v)); }),
          get: k => req(() => copy(s.m.get(k))), delete: k => req(() => { s.m.delete(k); }),
          count: () => req(() => s.m.size), getAll: () => req(() => [...s.m.values()].map(copy)),
          getAllKeys: () => req(() => [...s.m.keys()]), openCursor: cursor(null), clear: () => req(() => s.m.clear()),
          index: f => ({
            openCursor: cursor(f),
            count: u => req(() => [...s.m.values()].filter(v => v[f] === u).length),
            getKey: u => req(() => { for(const [k, v] of s.m) if(v[f] === u) return k; })
          })
        };
      };
      pump(); return tx;
    }
  };
  idb.open = () => { const r = { result: db }; setImmediate(() => { if(r.onsuccess) r.onsuccess(); }); return r; };
  return idb;
}
function profile(){   // one browser: storage shared by its tabs
  let tail = Promise.resolve();
  const locks = { request(n, o, f){ const p = tail.then(() => f()); tail = p.catch(() => {}); return p; } };
  return { ls: new Map(), idb: fakeIDB(), locks, tabs: [] };
}
function cloud(){ return { files: new Map(), rev: 1 }; }

function open(p, c, opt){
  opt = opt || {}; c = c || cloud();
  const els = {}, off = opt.offset || { v: 0 }, listeners = { doc: {}, win: {} };
  const mk = () => ({ style: { setProperty(){}, removeProperty(){} }, dataset: {}, classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
    children: [], value: '', innerHTML: '', textContent: '', appendChild(){}, removeChild(){}, remove(){}, setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
    addEventListener(){}, removeEventListener(){}, querySelector(){ return mk(); }, querySelectorAll(){ return []; },
    getBoundingClientRect(){ return { left: 0, top: 0, width: 0, height: 0 }; }, focus(){}, click(){}, closest(){ return null; }, insertBefore(){}, scrollTo(){},
    getContext(){ return new Proxy({}, { get: () => () => ({}) }); } });
  const on = t => (e, f) => { (listeners[t][e] = listeners[t][e] || []).push(f); };
  class FakeDate extends Date { constructor(...a){ if(a.length) super(...a); else super(Date.now() + off.v); } static now(){ return Date.now() + off.v; } }
  const tab = { p, off, D: [], listeners };
  const ls = {
    getItem: k => p.ls.has(k) ? p.ls.get(k) : null,
    setItem: (k, v) => { p.ls.set(k, String(v)); if(!opt.frozen) p.tabs.forEach(t => { if(t !== tab && !t.frozen) (t.listeners.win.storage || []).forEach(f => f({ key: k, newValue: String(v) })); }); },
    removeItem: k => { p.ls.delete(k); }, key: i => [...p.ls.keys()][i], get length(){ return p.ls.size; }
  };
  tab.ls = ls; tab.frozen = !!opt.frozen;
  const sb = {
    console: { log(){}, warn(){}, error(){}, info(){}, debug(){} }, setTimeout: opt.setTimeout || (() => 0), clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    requestAnimationFrame: () => 0, cancelAnimationFrame(){}, Date: FakeDate, TextEncoder, TextDecoder,
    URL: Object.assign(function(){}, { createObjectURL: () => '', revokeObjectURL(){} }), URLSearchParams, Blob, crypto: globalThis.crypto, structuredClone, performance, Intl, AbortController,
    indexedDB: p.idb, IDBKeyRange: { bound: (a, b) => x => x >= a && x <= b, lowerBound: a => x => x >= a, upperBound: (a, o) => x => o ? x < a : x <= a },
    navigator: { onLine: true, userAgent: 'x', language: 'en', vibrate: () => true, locks: p.locks },
    location: { href: 'https://x/', origin: 'https://x', pathname: '/', search: '', hash: '', protocol: 'https:', reload(){}, replace(){} }, history: { replaceState(){}, pushState(){} },
    localStorage: ls, sessionStorage: { getItem: () => null, setItem(){}, removeItem(){} }, matchMedia: () => ({ matches: false, addEventListener(){}, addListener(){} }),
    fetch: () => Promise.reject(new Error('no network in tests')), getComputedStyle: () => ({ getPropertyValue: () => '' }), innerWidth: 400, innerHeight: 800, scrollY: 0, scrollTo(){},
    addEventListener: on('win'), removeEventListener(){},
    FileReader: function(){ this.readAsText = f => { if(f.broken){ if(this.onerror) this.onerror(); return; } this.result = f.text; this.onload(); }; }
  };
  ['IntersectionObserver', 'ResizeObserver', 'MutationObserver'].forEach(k => { sb[k] = function(){ this.observe = () => {}; this.disconnect = () => {}; }; });
  sb.document = { getElementById: id => els[id] || (els[id] = mk()), createElement: () => mk(), createElementNS: () => mk(), querySelector: () => mk(), querySelectorAll: () => [],
    addEventListener: on('doc'), removeEventListener(){}, body: mk(), documentElement: mk(), head: mk(), visibilityState: 'visible', hidden: false, activeElement: null };
  sb.window = sb; sb.self = sb; sb.globalThis = sb; vm.createContext(sb);
  vm.runInContext(fs.readFileSync(APP, 'utf8'), sb, { filename: 'app.js' });
  vm.runInContext(fs.readFileSync(SYNC, 'utf8'), sb, { filename: 'sync.js' });
  // opt.lantern: also load the story game, with its story files read from disk ('on' switches it on).
  if(opt.lantern){
    for(const f of ['lantern.js', 'lantern-store.js', 'lantern-story.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb, { filename: f });
    sb.fetch = f => Promise.resolve({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')) });
    ls.setItem('questa.lantern.on', opt.lantern === 'on' ? '1' : '0');
    if(opt.lanternDefault) ls.removeItem('questa.lantern.on');   // as a device that never touched the switch
    vm.runInContext('lanternStart()', sb);
  }
  tab.sb = sb; tab.ev = x => vm.runInContext(x, sb);
  tab.el = id => sb.document.getElementById(id);
  Object.defineProperty(tab, 'S', { get: () => tab.ev('S') });
  sb.__D = tab.D; sb.__c = c; sb.__answer = () => true; p.tabs.push(tab);
  if(opt.id) tab.ev('syncCfgSave({deviceId:' + JSON.stringify(opt.id) + ',enabled:' + (opt.enabled !== false) + ',refreshToken:"t"})');
  // Same results and errors as the real dbx* functions give.
  tab.ev(`syncToken=async()=>'t';
    dbxDownload=async p=>{const f=__c.files.get(p);if(!f)return null;let w;try{w=JSON.parse(f.text)}catch(e){throw new Error('remote corrupt')}return{state:w.state,savedAt:w.savedAt||0,deviceId:w.deviceId||null,rev:f.rev}};
    dbxDownloadRaw=async p=>{const f=__c.files.get(p);return f?{text:f.text,rev:f.rev}:null};
    dbxUpload=async(p,w,rev)=>{const f=__c.files.get(p);if((f&&f.rev!==rev)||(!f&&rev))throw new ConflictError('upload conflict: rev');const r='r'+(++__c.rev);__c.files.set(p,{text:typeof w==='string'?w:JSON.stringify(w),rev:r});return{rev:r}};
    dbxUploadText=async(p,t)=>{const r='r'+(++__c.rev);__c.files.set(p,{text:t,rev:r});return{rev:r}};
    dbxDelete=async p=>{__c.files.delete(p);return true};
    dbxListFolder=async()=>[];
    syncEventsSync=async()=>{};syncEventsPull=async()=>{};syncMaybeAutoExport=async()=>{};
    render=()=>{};closeSheet=()=>{};
    confirmDialog=(t,x)=>{__D.push('confirm: '+t+' | '+x);return Promise.resolve(__answer(t,x))};
    alertDialog=(t,x)=>{__D.push('alert: '+t+' | '+x);return Promise.resolve()};
    toast=m=>{__D.push('toast: '+m)};`);
  tab.said = re => tab.D.some(x => re.test(x));
  tab.events = () => [...p.idb.stores.events.m.values()];
  tab.snapshots = () => [...p.idb.stores.backups.m.values()];
  // Writes a backup file with the real code and returns its text.
  tab.backup = async keys => {
    sb.__keys = keys;
    const r = await tab.ev('(async()=>buildBackupFile(await getEvents({includeDiag:true}), __keys))()');
    return r.blob.text();
  };
  // Picks a file: {data, detected} when the section dialog opens, null when it is refused.
  tab.offer = async text => {
    tab.ev('__offer=null; if(typeof __picker==="undefined") __picker=showImportSectionPicker; showImportSectionPicker=(d,k)=>{__offer={data:d,detected:k}}');
    const said = tab.D.length;
    sb.__file = typeof text === 'string' ? { size: text.length, text } : text;
    tab.ev('importData({target:{files:[__file],value:""}})');
    // A busy computer needs longer: until the dialog opens or a message comes, 3 s at most.
    for(let i = 0; i < 75; i++){
      await wait(40);
      if(tab.ev('__offer') || tab.D.length > said) break;
    }
    tab.ev('showImportSectionPicker=__picker');
    return tab.ev('__offer');
  };
  tab.apply = async (text, keys, mode) => {
    const o = await tab.offer(text);
    if(!o) throw new Error('file refused: ' + tab.D.join(' / '));
    sb.__o = o; sb.__k = keys || o.detected;
    await tab.ev('applyImportSections(__o.data, __k, ' + JSON.stringify(mode || 'replace') + ')');
    await wait(10);
  };
  return tab;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const DAY = 864e5;
const task = (id, type, title, o) => Object.assign({ id, type, title, notes: '', createdAt: Date.now() - 40 * DAY, updatedAt: Date.now() - DAY, value: 0,
  difficulty: 'easy', tags: [], checklist: [], history: [], streak: 0, repeat: [1, 1, 1, 1, 1, 1, 1] }, o || {});

// Small runner: check(name, ok, detail) and a non-zero exit on any failure.
let failed = 0;
function check(name, ok, detail){
  if(ok) console.log('[PASS] ' + name);
  else { failed++; console.log('[FAIL] ' + name + (detail === undefined ? '' : ' -- ' + JSON.stringify(detail))); }
}
async function run(cases){
  for(const [name, fn] of cases){
    try{ await fn(); }catch(e){ failed++; console.log('[FAIL] ' + name + ' threw: ' + ((e && e.stack) || e)); }
  }
  process.exit(failed ? 1 : 0);
}
module.exports = { open, profile, cloud, wait, task, check, run, DAY };
