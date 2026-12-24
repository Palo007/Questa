// A broken connection to Dropbox is repeated by itself (F104), a lost login is told (F103), an old answer does
// not touch a new login (F51), a file of a newer version stays as it is (F96), one round per edit (F112).
const vm = require('vm'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(f, 'utf8').replace(/\/\* BEGIN_BOOT_GATE \*\/[\s\S]*?\/\* END_BOOT_GATE \*\//, '').replace(/\r?\nsyncInit\(\);\s*$/, '\n');
const SRC = read(process.env.QUESTA_SYNC_JS || path.join(__dirname, '../sync.js')), KEY = 'questa.sync.v1';
let bad = 0;
const ok = (d, c, x) => { console.log((c ? '[PASS] ' : '[FAIL] ') + d + (c || x === undefined ? '' : ': ' + JSON.stringify(x))); if(!c) bad++; };
const json = (status, o, h) => ({ ok: status < 300, status, headers: { get: k => (h || {})[k.toLowerCase()] || null }, json: async () => o, text: async () => JSON.stringify(o) });

function device(){
  const w = { T: Date.parse('2026-12-01T09:00:00'), timers: [], calls: [], toasts: [], file: { schema: 1, state: { tasks: [], rewards: [], tags: [] } }, listeners: {}, answer: {} };
  const store = {}, noop = () => {};
  const s = w.s = { window: { addEventListener: (k, f) => { w.listeners[k] = f; } }, navigator: { onLine: true }, console, Blob, URLSearchParams, TextEncoder, crypto: globalThis.crypto,
    document: { addEventListener: (k, f) => { w.listeners[k] = f; }, getElementById: () => null, visibilityState: 'visible' },
    location: { search: '', origin: 'https://x', pathname: '/' }, history: { replaceState: noop },
    localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    toast: t => w.toasts.push(t), render: noop, save: noop, now: () => w.T, uid: () => 'dev0', logEvent: noop, setInterval: () => 0,
    setTimeout: (f, ms) => { const t = { f, at: w.T + (ms || 0) }; w.timers.push(t); return t; }, clearTimeout: t => { w.timers = w.timers.filter(x => x !== t); },
    S: { char: { name: 'h', updatedAt: 1 }, tasks: [], rewards: [], tags: [], devices: [], prefs: {}, deletions: [], charHistory: [], history: [], monthlyBackups: [], lastCron: 20261201 } };
  s.globalThis = s; s.self = s.window; vm.createContext(s);
  s.fetch = async (url, o) => {
    const what = url.replace(/^.*\/(2\/files\/|oauth2\/)/, ''); w.calls.push(what);
    const a = w.answer[what]; if(a){ const r = await a(url, o); if(r) return r; }
    if(what === 'token') return json(200, { access_token: 'tok', expires_in: 14400 });
    if(what === 'download') return { ok: true, status: 200, headers: { get: k => /api-result/i.test(k) ? '{"rev":"r1"}' : null }, text: async () => JSON.stringify(w.file) };
    if(what === 'upload'){ w.uploaded = JSON.parse(o.body); return json(200, { rev: 'r2' }); }
    return json(200, { entries: [] });
  };
  vm.runInContext('Date.now = () => __w.T', Object.assign(s, { __w: w })); vm.runInContext(SRC, s);
  s.syncBaseGet = async () => null; s.syncBasePut = async () => true; s.syncEventsSync = noop; s.syncMaybeAutoExport = noop;
  s.syncInboxConsume = async () => []; s.syncInboxFinish = noop; s.syncInboxWriteMeta = async () => {}; s.syncInboxWriteReminders = async () => {};
  store[KEY] = JSON.stringify({ enabled: true, refreshToken: 'OLD', deviceId: 'dev0' });
  w.cfg = c => { const v = JSON.parse(store[KEY]); if(c) store[KEY] = JSON.stringify(Object.assign(v, c)); return v; };
  const flush = async () => { for(let i = 0; i < 60; i++) await new Promise(setImmediate); };
  // Time goes on by ms; every timer that is due fires.
  w.run = async ms => { const end = w.T + ms; await flush(); for(;;){ const t = w.timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0]; if(!t) break;
    w.timers = w.timers.filter(x => x !== t); w.T = Math.max(w.T, t.at); t.f(); await flush(); } w.T = end; };
  w.edit = () => { s.S.tasks.push({ id: 't' + w.T, type: 'todo', title: 'x', updatedAt: w.T, createdAt: w.T }); s.scheduleSync(); };
  w.count = k => w.calls.filter(c => c === k).length;
  return w;
}
const once = (n, f) => { let i = 0; return (...a) => i++ < n ? f(...a) : null; };

(async () => {
  for(const [name, what, f] of [
    ['a 503 to the token request', 'token', () => json(503, {})],
    ['no network for one request', 'download', () => { throw new TypeError('Failed to fetch'); }],
    ['a connection that breaks while reading', 'download', () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => { throw new TypeError('network error'); } })] ]){
    const w = device(); w.answer[what] = once(1, f); w.edit(); await w.run(3600e3);
    ok('F104: ' + name + ': the edit goes out by itself', w.uploaded && w.uploaded.state.tasks.length === 1, w.cfg().lastError);
  }
  { const w = device(); w.answer.download = () => { throw new TypeError('Failed to fetch'); }; w.edit(); await w.run(3600e3);
    ok('F104: a long outage: few tries (30 s, 2 min, then every 10 min)', w.count('download') <= 9, w.count('download')); }
  { const w = device(); w.answer.download = once(1, () => json(429, {}, { 'retry-after': '300' })); w.edit(); await w.run(10e3);
    const n = w.count('download'); for(let i = 0; i < 10; i++){ w.edit(); await w.run(10e3); }
    ok('F104: while Dropbox asks to wait, edits send nothing', w.count('download') === n, w.count('download') - n);
    await w.run(400e3); ok('F104: then everything goes out', w.uploaded && w.uploaded.state.tasks.length === 11, w.cfg().lastError); }
  { const w = device(); w.answer.token = () => json(400, { error: 'invalid_grant', error_description: 'refresh token is invalid or revoked' }); w.edit(); await w.run(3600e3);
    ok('F103: a lost login: one message', w.toasts.filter(t => /connection lost/.test(t)).length === 1, w.toasts);
    ok('F103: the reason stays in the settings', !w.cfg().enabled && /connect again/.test(w.cfg().lastError || ''), w.cfg());
    ok('F103: and no more tries', w.count('token') === 1, w.count('token')); }
  { const w = device(); w.s.location.search = '?error=access_denied'; await w.s.syncHandleRedirect();
    ok('F103: Cancel at Dropbox gives a message', w.toasts.length === 1, w.toasts); }
  for(const [name, change, good] of [['a new login', { refreshToken: 'NEW', enabled: true, lastError: null }, c => c.enabled && c.refreshToken === 'NEW'],
    ['Disconnect', { refreshToken: null, enabled: false, lastError: null }, c => !c.enabled && !c.accessToken]])
    for(const [kind, reply] of [['refusal', () => json(400, { error: 'invalid_grant' })], ['token', () => json(200, { access_token: 'late' })]]){
      const w = device(); w.answer.token = once(1, async () => { w.cfg(change); return reply(); }); w.s.syncNow(); await w.run(1000);
      ok('F51: the late ' + kind + ' of the old login changes nothing after ' + name, good(w.cfg()) && w.cfg().accessToken !== 'late' && !w.cfg().lastError, w.cfg());
    }
  { const w = device(); w.file = { schema: 2, state: { tasks: [], game: 1 } }; w.edit(); await w.run(60e3); await w.s.syncForcePush();
    ok('F96: a file of a newer version is never written', !w.uploaded, w.uploaded);
    ok('F96: and the reason is shown', /newer Questa/.test(w.cfg().lastError || ''), w.cfg().lastError); }
  { const w = device(); w.edit(); await w.run(1000); w.s.syncNow(); await w.run(60e3);
    ok('F112: an edit and leaving the app: one round', w.count('download') === 1, w.count('download')); }
  { // the badge
    const src = fs.readFileSync(process.env.QUESTA_APP_JS || path.join(__dirname, '../app.js'), 'utf8'), f = vm.runInNewContext('const SYNC_STALE_MS=1,LONG_OFFLINE_MS=2;' + src.match(/function syncStatusFrom\([\s\S]*?\r?\n\}/)[0] + ';syncStatusFrom');
    ok('F103: the badge knows a lost login from Disconnect', f({ enabled: false, refreshToken: 'x', lastError: 'e' }, 0, 1).lost === true && f({ enabled: false, lastError: null }, 0, 1).lost === false); }
  if(bad){ console.error(bad + ' failed'); process.exit(1); }
  console.log('All connection tests passed'); process.exit(0);
})().catch(e => { console.error('[FAIL]', e); process.exit(1); });
