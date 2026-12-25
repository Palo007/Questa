// sw-one-build.test.js -- the real sw.js in a small model of the browser: one
// cache storage, a server with builds, workers that install and take over.
// F75 (opens from the stored copy), F62 (never two builds in one page),
// F12 (one copy for every start address), F20 (no bad icon kept), F19 (right window).
// Run: node tests/sw-one-build.test.js   (QUESTA_SW_JS=/path tests another sw.js)

const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(process.env.QUESTA_SW_JS || path.join(__dirname, '../sw.js'), 'utf8');
const SCOPE = 'https://palo007.github.io/Questa-web/';
let fail = 0;
function ok(cond, name){ console.log((cond ? '[PASS] ' : '[FAIL] ') + name); if(!cond) fail++; }
const HANG = new Promise(() => {});
const within = p => Promise.race([Promise.resolve(p), new Promise(r => setTimeout(() => r('HANGS'), 60))]);
const keyOf = (r, base) => new URL(typeof r === 'string' ? r : r.url, base || SCOPE).href;

class Res {
  constructor(body, init){ this.body = body; init = init || {}; this.status = init.status || 200; this.ok = this.status < 300; this.redirected = !!init.redirected; }
  clone(){ return new Res(this.body, { status: this.status, redirected: this.redirected }); }
  text(){ return Promise.resolve(this.body); }
  static error(){ const r = new Res('', { status: 599 }); r.type = 'error'; return r; }
}
// The server: build(n) answers every file with its build number inside.
const server = { build: 1, mode: () => 'ok', served: 0 };
function answerOf(url){
  const f = new URL(url).pathname.replace('/Questa-web/', '') || 'index.html';
  const m = server.mode(f);
  if(m === 'hang') return HANG;
  if(m === 'offline') return Promise.reject(new TypeError('offline'));
  if(m === 404) return Promise.resolve(new Res('404 page', { status: 404 }));
  const b = typeof m === 'number' ? m : server.build;
  server.served++;
  const stamp = /^(index\.html|sync\.js|lantern(-\w+)?\.js)$/.test(f) ? 'build: v' + b + ' ' : '';
  return Promise.resolve(new Res(f === 'app.js' ? 'const APP_VERSION = "v' + b + '"; b' + b : stamp + f + ' b' + b, { redirected: m === 'redirected' }));
}
function browser(){
  const store = new Map();
  const b = { store, active: null, windows: [], broken: false, putFails: null };
  const guard = () => b.broken ? Promise.reject(new Error('storage broken')) : null;
  const find = (m, r) => { const h = m && m.get(keyOf(r)); return h && h.clone(); };
  b.caches = {
    open: n => guard() || Promise.resolve((() => { if(!store.has(n)) store.set(n, new Map()); const m = store.get(n); return {
      put: (r, res) => b.putFails && b.putFails(keyOf(r)) ? Promise.reject(new Error('QuotaExceeded')) : (m.set(keyOf(r), res), Promise.resolve()),
      match: r => Promise.resolve(find(m, r)),
      addAll: rs => Promise.all(rs.map(r => answerOf(keyOf(r)).then(x => { if(!x.ok) throw new TypeError('bad'); return [keyOf(r), x]; }))).then(l => { if(b.putFails && l.some(x => b.putFails(x[0]))) throw new Error('QuotaExceeded'); return l; }).then(l => l.forEach(x => m.set(x[0], x[1]))),
    }; })()),
    keys: () => guard() || Promise.resolve([...store.keys()]),
    delete: n => guard() || Promise.resolve(store.delete(n)),
    match: (r, o) => guard() || Promise.resolve(o && o.cacheName ? find(store.get(o.cacheName), r) : [...store.values()].map(m => find(m, r)).find(Boolean)),
  };
  b.worker = n => {
    const h = {}, w = { h, skipped: 0, opened: [] };
    const self = {
      location: { href: SCOPE + 'sw.js' }, registration: { scope: SCOPE },
      addEventListener: (t, f) => { h[t] = f; }, skipWaiting: () => { w.skipped++; return Promise.resolve(); },
      clients: { claim: () => Promise.resolve(), matchAll: () => Promise.resolve(b.windows), openWindow: u => { w.opened.push(u); return Promise.resolve(); } },
    };
    class Request { constructor(u, i){ this.url = keyOf(u); this.init = i; } }
    const ctx = { self, caches: b.caches, URL, Request, Response: Res, console, fetch: r => answerOf(keyOf(r)) };
    vm.createContext(ctx);
    vm.runInContext(src.replace(/^const VERSION = "[^"]*"/m, 'const VERSION = "v' + n + '"'), ctx);
    w.ev = (t, x) => { const ps = []; h[t](Object.assign({ waitUntil: p => ps.push(p) }, x)); return Promise.all(ps); };
    return w;
  };
  // What the browser does with a new sw.js: install, and only on success take over.
  b.update = async n => {
    const w = b.worker(n);
    try { await w.ev('install'); } catch(e){ return false; }
    if(w.skipped){ await w.ev('activate'); b.active = w; }
    return true;
  };
  let ids = 0;
  b.get = (url, x) => {
    let p; b.active.h.fetch(Object.assign({ request: { method: 'GET', url: keyOf(url), mode: 'no-cors' }, waitUntil(){}, respondWith(r){ p = r; } }, x));
    return within(p === undefined ? answerOf(keyOf(url)) : Promise.resolve(p).then(r => r === undefined ? 'INVALID' : r.type === 'error' ? 'ERR' : r.body, e => 'ERR ' + e.message));
  };
  b.nav = async url => { const id = 'c' + (++ids); return { id, html: await b.get(url || './', { request: { method: 'GET', url: keyOf(url || './'), mode: 'navigate' }, resultingClientId: id, clientId: '' }) }; };
  b.script = (page, f) => b.get(f, { clientId: page.id });
  b.open = async url => { const p = await b.nav(url); return [p.html, await b.script(p, 'app.js'), await b.script(p, 'sync.js')].map(s => { const m = /b(\d+)$/.exec(s); return m ? m[1] : s; }).join(','); };
  return b;
}
const online = () => { server.mode = () => 'ok'; };
async function installed(){ online(); server.build = 1; const b = browser(); await b.update(1); return b; }

(async function(){
  let b = await installed();
  server.mode = () => 'hang';
  ok(await b.open() === '1,1,1', 'S1 a network that never answers: the app opens from the stored copy');
  server.mode = () => 'offline';
  ok(await b.open() === '1,1,1', 'S2 offline: the app opens');

  server.build = 2; server.mode = f => f === 'sync.js' ? 'offline' : 'ok';
  ok(await b.open() === '1,1,1', 'S2b a new build of which only sync.js fails to load: still one build in the page');
  b = await installed(); server.build = 2;
  ok(await b.open() === '1,1,1', 'S3a a new build on the server: this start still shows the stored one, whole');
  ok(await b.update(2) && await b.open() === '2,2,2', 'S3b the next start shows the new one, whole');
  ok([...b.store.keys()].join() === 'questa-v2', 'S3c the old copy is gone after that');

  for(const [name, mode] of [
    ['sync.js fails', f => f === 'sync.js' ? 'offline' : 'ok'],
    ['sync.js is a 404', f => f === 'sync.js' ? 404 : 'ok'],
    ['an icon is a 404', f => f === 'icon.svg' ? 404 : 'ok'],
    ['index.html is redirected (sign-in page)', f => f === 'index.html' ? 'redirected' : 'ok'],
    ['app.js is still the old build', f => f === 'app.js' ? 1 : 'ok'],
    ['sync.js is still the old build', f => f === 'sync.js' ? 1 : 'ok'],
    ['index.html is still the old build', f => f === 'index.html' ? 1 : 'ok'],
  ]){
    b = await installed(); server.build = 2; server.mode = mode;
    const done = await b.update(2);
    server.mode = () => 'offline';
    ok(!done && await b.open() === '1,1,1', 'S4 broken download (' + name + '): not taken, the old build stays whole');
    online();
    ok(await b.update(2) && await b.open() === '2,2,2', 'S4 ... and a later try succeeds');
  }
  b = await installed(); server.build = 2; b.putFails = u => /icon-512/.test(u);
  ok(!await b.update(2) && !(b.store.get('questa-v2') || new Map()).size && await b.open() === '1,1,1', 'S5 storage full while storing: nothing half stays, the old build works');

  // the new worker takes over while a page is half loaded
  b = await installed();
  let p = await b.nav(); const app1 = await b.script(p, 'app.js');
  server.build = 2; await b.update(2);
  const s = await b.script(p, 'sync.js');
  ok(/b1$/.test(app1) && /^location\.reload\(\);?$/.test(s), 'S6a takeover in the middle of a load: the page reloads instead of getting the other sync.js (got ' + s + ')');
  ok(/^location\.reload/.test(await b.script(p, 'lantern-store.js')), 'S6a2 the same for the game scripts');
  const p2 = { id: 'other tab' }, back = [];
  for(const q of [p, p2]) for(const f of ['sync.js', 'lantern.js', 'lantern-store.js']) back.push(/^location\.reload/.test(await b.script(q, f)));
  ok(back.every(Boolean), 'S6a3 two half-loaded pages: every script of both is a reload');
  ok(await b.open() === '2,2,2', 'S6b the reload shows the new build, whole');
  let n = 0; for(let i = 0; i < 10; i++) if(/reload/.test(await b.script({ id: 'x' + i }, 'app.js'))) n++;
  ok(n < 4, 'S6c no endless reload when the browser reports unknown pages');

  b = await installed();
  b.store.get('questa-v1').delete(SCOPE + 'sync.js'); server.build = 2;
  ok(await b.open() === '2,2,2', 'S7a an incomplete copy is not used: all three files from the network');
  b = await installed(); await b.caches.delete('questa-v1');
  await b.open(); await new Promise(r => setTimeout(r, 5)); server.mode = () => 'offline';
  ok(await b.open() === '1,1,1', 'S7c a dropped cache is filled again by an online start');
  b = await installed(); b.broken = true;
  ok(await b.open() === '1,1,1', 'S7b broken cache storage: the network answers');

  b = await installed();
  for(const u of ['./', './index.html', './?nr=1', './?tab=habits', './?code=SECRET&state=x']) await b.nav(u);
  await new Promise(r => setTimeout(r, 5));
  const keys = [...b.store.get('questa-v1').keys()];
  ok(!keys.some(k => k.includes('?')) && keys.filter(k => /\/(index\.html)?$/.test(k)).length === 1, 'S8 every start address uses one copy, no login code is stored');

  b = await installed();
  b.store.get('questa-v1').delete(SCOPE + 'icon.svg');
  server.mode = () => 404; await b.get('icon.svg'); await new Promise(r => setTimeout(r, 5)); online();
  ok(/^icon\.svg/.test(await b.get('icon.svg')), 'S9a a 404 for an icon is not kept');
  b.store.get('questa-v1').delete(SCOPE + 'icon.svg'); server.mode = () => 'offline';
  ok(/^ERR/.test(await b.get('icon.svg')), 'S9b offline without the icon: a clean error');
  online(); server.served = 0; const before = [...b.store.values()].reduce((a, m) => a + m.size, 0);
  await b.get('https://api.example.com/data'); await new Promise(r => setTimeout(r, 5));
  ok([...b.store.values()].reduce((a, m) => a + m.size, 0) === before, 'S9c answers of other servers are not stored');

  b = await installed();
  const focused = []; const win = url => ({ url, focus(){ focused.push(url); return Promise.resolve(); } });
  b.windows = [win('https://palo007.github.io/other-app/'), win(SCOPE + '?tab=habits')];
  await b.active.ev('notificationclick', { notification: { close(){} } });
  ok(focused.join() === SCOPE + '?tab=habits', 'S10a a tap on a reminder brings Questa to the front, not another app');
  b.windows = [win('https://palo007.github.io/other-app/')];
  await b.active.ev('notificationclick', { notification: { close(){} } });
  ok(b.active.opened.length === 1, 'S10b without a Questa window one is opened');

  console.log(fail ? 'FAILED: ' + fail : 'ALL SW-ONE-BUILD TESTS PASSED');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
