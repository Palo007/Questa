// ============================================================================
// lantern-pack-store.js - keeps the files of story packages on this device
// build: v2026.12.28-2033   (the version stamp; sw.js refuses another one)
// ============================================================================
// CONTRACT-PACKAGES.md 5. The files of a package are in the cache lantern-pack-<id>-<version>. The pointer,
// key "packs" beside the game, says which of them count: {id: {version, manifestSha}}. Never synced.
// Nothing here shows text to the player: an error is a code and a path, as in lantern-pack.js. Two more codes:
//   E_STORE  this browser can't keep packages (private window, storage blocked)
//   E_GAME   the files were fine, but the game could not be saved or read
// The Lantern Road has no files here.
var LanternPackStore = (function(){   // var: after a failed load typeof LanternPackStore is still safe
  const ENGINE = 1;           // what packages may ask for
  const ROAD = 'lantern-road';
  const DB_NAME = 'questa-lantern', STORE = 'kv', KEY = 'packs';   // the database belongs to lantern-store.js
  const PREFIX = 'lantern-pack-';     // never "questa-": sw.js deletes those
  const LOCK = 'questa-lantern-packs';
  const TICK = 'questa.lantern.packs';
  const OPEN_MS = 5000;
  const READY_MS = 10000;
  const MANIFEST = 'manifest.json', HERO = 'hero.json', CREDITS = 'CREDITS.md';

  // Everything from outside, null when this browser does not have it (or throws when asked).
  const OUTSIDE = { caches: () => caches, indexedDB: () => indexedDB, locks: () => navigator.locks, storage: () => navigator.storage };
  function browser(name){
    try { return OUTSIDE[name]() || null; } catch (e) { return null; }
  }
  const canKeep = () => !!browser('caches') && !!browser('indexedDB') &&
    typeof LanternPack !== 'undefined' && typeof LanternStory !== 'undefined' && typeof LanternStore !== 'undefined';

  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const rowText = row => row ? row.version + ' ' + row.manifestSha : '';

  let packs = null;           // Map id -> what readPack gives, only whole packages; null while loading
  let known = null;           // the pointer as last read; null when it could not be read
  let first = null;           // promise of the first loading
  let loading = Promise.resolve();
  const listeners = [];
  const checks = new WeakMap();   // result of check() -> what install() needs

  // ---------------------------------------------------------------- the pointer

  // A new connection each time and closed at once, so lantern-store.js is never blocked. Without a version
  // number: LanternStore.read() before it has made the database, or raised it.
  async function connect(){
    const held = await LanternStore.read();
    if (held.status === 'blocked') return null;
    return new Promise(resolve => {
      let done = false;
      const finish = db => {
        if (done){ if (db) db.close(); return; }
        done = true;
        clearTimeout(timer);
        resolve(db);
      };
      const timer = setTimeout(() => finish(null), OPEN_MS);
      try {
        const request = browser('indexedDB').open(DB_NAME);
        request.onupgradeneeded = () => request.transaction.abort();   // it was just deleted: don't make an empty one
        request.onerror = () => finish(null);
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => db.close();
          finish(db);
        };
      } catch (e) { finish(null); }
    });
  }

  // Only rows of the right shape, in an object without inherited names (a package may be called "constructor").
  function cleanRows(value){
    const rows = Object.create(null);
    for (const [id, row] of Object.entries(value && typeof value === 'object' ? value : {})){
      if (row && Number.isInteger(row.version) && typeof row.manifestSha === 'string') rows[id] = { version: row.version, manifestSha: row.manifestSha };
    }
    return rows;
  }

  // The rows {id: {version, manifestSha}}. With change(rows): stores what it changed, or nothing when it gives
  // false. Null when nothing could be read or stored.
  async function pointer(change){
    const db = await connect();
    if (!db) return null;
    try {
      return await new Promise(resolve => {
        const tx = db.transaction(STORE, change ? 'readwrite' : 'readonly');
        const store = tx.objectStore(STORE);
        let rows = null, refused = false;
        const request = store.get(KEY);
        request.onsuccess = () => {
          rows = cleanRows(request.result);
          if (!change) return;
          refused = change(rows) === false;
          if (!refused) store.put(Object.assign({}, rows), KEY);
        };
        tx.oncomplete = () => resolve(refused ? null : rows);
        tx.onabort = () => resolve(null);
      });
    } catch (e) {
      return null;
    } finally { db.close(); }
  }

  // ---------------------------------------------------------------- files

  const cacheName = (id, version) => PREFIX + id + '-' + version;
  // The id of a cache name: the version is behind the last "-", an id may have "-" and digits itself.
  const idOf = name => name.slice(PREFIX.length, name.lastIndexOf('-'));
  // Only a key in the cache, never asked from the network.
  const address = (id, version, path) => './lantern-pack/' + id + '/' + version + '/' + path;

  const typeOf = path => path.endsWith('.json') ? 'application/json' : path.endsWith('.webp') ? 'image/webp' : 'text/plain';
  const parse = bytes => JSON.parse(new TextDecoder().decode(bytes));

  async function sha256(bytes){
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
  }

  // The bytes of a stored file, null when it is gone or not the one of the manifest.
  async function readFile(id, version, path, sha){
    const hit = await browser('caches').match(address(id, version, path), { cacheName: cacheName(id, version) });
    if (!hit) return null;
    const bytes = new Uint8Array(await hit.arrayBuffer());
    return await sha256(bytes) === sha ? bytes : null;
  }

  // The story files as one book, as LanternPack.check gives it; the check has seen them, so nothing is tested here.
  function joinParts(parts){
    const book = {};
    for (const part of parts){
      for (const [k, v] of Object.entries(part)) book[k] = Array.isArray(v) && own(book, k) ? book[k].concat(v) : v;
    }
    return book;
  }

  // {row, manifest, shas, size, raw, book, hero, credits, langs, laid} from the cache. raw is null when a story file is damaged,
  // book also when any other file is missing. Null without a good manifest. Pictures are compared when shown.
  async function readPack(id, row){
    try {
      const bytes = await readFile(id, row.version, MANIFEST, row.manifestSha);
      if (!bytes) return null;
      const manifest = parse(bytes);
      if (manifest.id !== id || manifest.version !== row.version) return null;
      const shas = new Map(manifest.files.map(f => [f.path, f.sha256]));
      const pack = { row: row, manifest: manifest, shas: shas, raw: null, book: null, hero: null, credits: '',
        size: manifest.files.reduce((sum, f) => sum + f.size, bytes.length), langs: new Map(), laid: new Map() };

      const cache = await browser('caches').open(cacheName(id, row.version));
      const here = new Set((await cache.keys()).map(r => r.url.split('/lantern-pack/').pop()));
      let whole = [...shas.keys()].every(path => here.has(id + '/' + row.version + '/' + path));

      const get = path => readFile(id, row.version, path, shas.get(path));
      const parts = await Promise.all([...shas.keys()].filter(p => p.startsWith('en/')).sort().map(get));
      if (parts.length && parts.every(Boolean)) pack.raw = joinParts(parts.map(parse));
      for (const [path, use] of [[HERO, b => { pack.hero = parse(b); }], [CREDITS, b => { pack.credits = new TextDecoder().decode(b); }]]){
        if (!shas.has(path)) continue;
        const file = await get(path);
        if (file) use(file); else whole = false;
      }
      for (const code of manifest.languages.slice(1)){   // a listed file like the others
        const path = code + '/text.json';
        const file = shas.has(path) && await get(path);
        if (file) pack.langs.set(code, new Map(Object.entries(parse(file).texts))); else whole = false;
      }
      if (whole && pack.raw) pack.book = LanternStory.makeBook([pack.raw], manifest.content);
      return pack;
    } catch (e) {
      console.warn('lantern package ' + id, e);
      return null;
    }
  }

  // ---------------------------------------------------------------- what is loaded

  function tell(){
    for (const cb of listeners){
      try { cb(); } catch (e) { console.warn('lantern packages listener', e); }
    }
  }
  const onChange = cb => { listeners.push(cb); };

  function tellTabs(){
    try { localStorage.setItem(TICK, Date.now() + ':' + Math.random()); } catch (e) { /* other tabs read later */ }
  }

  async function load(){
    const rows = canKeep() ? await pointer() : {};
    known = rows;
    if (!rows){ if (!packs) packs = new Map(); return; }   // not readable now: keep what is loaded
    const next = new Map();
    for (const [id, row] of Object.entries(rows)){
      const old = packs && packs.get(id);
      const pack = old && rowText(old.row) === rowText(row) ? old : await readPack(id, row);
      if (pack && pack.book) next.set(id, pack);
    }
    packs = next;
  }

  // Reads what is new or was damaged, one call at a time. Never rejects.
  function refresh(){
    loading = loading.then(load).catch(e => {
      console.warn('lantern packages', e);
      if (!packs) packs = new Map();
    }).then(tell);
    return loading;
  }

  // Settles when books() is not null any more, also when the storage does not answer.
  function ready(){
    if (!first) first = new Promise(resolve => {
      const timer = setTimeout(() => { if (!packs) packs = new Map(); resolve(); }, READY_MS);
      refresh().then(() => { clearTimeout(timer); resolve(); });
    });
    return first;
  }

  // {id: book} of the whole packages, null while loading.
  const books = () => packs && Object.fromEntries([...packs].map(([id, pack]) => [id, pack.book]));

  // {manifest, hero, credits, size, languages} of a whole package, or null. The manifest is the English one.
  function info(id){
    const pack = packs && packs.get(id);
    return pack ? { manifest: pack.manifest, hero: pack.hero, credits: pack.credits, size: pack.size,
      languages: ['en', ...pack.langs.keys()] } : null;
  }

  // The book to show a whole package in that language (English when it has no such texts), or null. Only for the
  // screen: the game is played on books().
  function shown(id, lang){
    const pack = packs && packs.get(id);
    if (!pack) return null;
    if (!pack.langs.has(lang)) return pack.book;
    if (!pack.laid.has(lang)) pack.laid.set(lang, LanternPack.lay(pack.book, pack.langs.get(lang)));
    return pack.laid.get(lang);
  }

  // {title, summary} to show: of an installed package (its id) or of what check() gave, before the install.
  // Null when there is no such thing.
  function named(what, lang){
    const got = typeof what === 'string' ? packs && packs.get(what) : (checks.get(what) || {}).got;
    if (!got) return null;
    const texts = got.langs.get(lang) || new Map();
    return { title: texts.get('manifest/title') || got.manifest.title, summary: texts.get('manifest/summary') || got.manifest.summary };
  }

  // The forms {one, few, other} of a word of the story (ember, opponent, road) in another language, or null.
  function word(id, lang, name){
    const got = packs && packs.get(id), texts = got && got.langs.get(lang), at = 'manifest/words/' + name + '/';
    return texts && texts.has(at + 'one') ? { one: texts.get(at + 'one'), few: texts.get(at + 'few'), other: texts.get(at + 'other') } : null;
  }

  // ---------------------------------------------------------------- one at a time

  // Everything that changes files runs alone, over all tabs with navigator.locks. A closed tab lets go of the lock.
  // An old browser without it: alone in this tab only. There clean() deletes nothing, and the pointer is only
  // changed when it still is what the install began with.
  let tail = Promise.resolve();
  function alone(work){
    const locks = browser('locks');
    if (locks) return locks.request(LOCK, work);
    const run = tail.then(work);
    tail = run.catch(() => {});
    return run;
  }

  // ---------------------------------------------------------------- check a file

  const failed = (code, path) => ({ ok: false, code: code, path: path || '' });

  // LanternPack.check against the installed one. Its files can be damaged: then only the versions are compared.
  async function checkBytes(data, rows){
    let id = '';
    try { id = LanternPack.parseJson(LanternPack.readZip(data).get(MANIFEST)).id; } catch (e) { /* the check says it */ }
    const row = typeof id === 'string' && own(rows, id) ? rows[id] : null;
    const old = row && await readPack(id, row);
    const installed = old && old.raw ? { id: id, version: row.version, content: old.manifest.content, sha256: row.manifestSha, book: old.raw } : null;
    const got = await LanternPack.check(data, ENGINE, installed, LanternPack.browserDecodes);
    if (row && !installed){
      if (got.manifest.version < row.version) throw new LanternPack.PackError('E_OLDER');
      if (got.manifest.version === row.version && got.sha256 !== row.manifestSha) throw new LanternPack.PackError('E_SAME');
      got.kind = got.manifest.version === row.version ? 'REPAIR' : 'UPDATE';
    }
    LanternStory.makeBook([got.book], got.manifest.content);   // throws when the app could not read it later
    return { data: data, got: got, row: row };
  }

  // file: from <input type=file>. Gives {ok: false, code, path}, or what the question needs (see return) for install().
  async function check(file){
    if (!canKeep()) return failed('E_STORE');
    try {
      LanternPack.checkSize(file.size);
      const rows = await pointer();
      if (!rows) return failed('E_STORE');
      let data;
      try { data = new Uint8Array(await file.arrayBuffer()); }
      catch (e) { return failed('E_ZIP'); }   // the file went away
      const job = await checkBytes(data, rows);
      const m = job.got.manifest;
      const held = await LanternStore.read();
      const inGame = held.status === 'ok' && held.game.packs.find(p => p[0] === m.id);
      const author = inGame ? inGame[1].name[2] : '';
      const result = { ok: true, kind: job.got.kind,   // 'NEW', 'UPDATE' or 'REPAIR' (the same once more)
        id: m.id, title: m.title, author: m.author, summary: m.summary, version: m.version, licence: m.licence, age: m.age,
        languages: m.languages,
        installedVersion: job.row ? job.row.version : 0,
        otherAuthor: author !== '' && author !== m.author ? author : '',   // not '': ask first, "by another author"
        size: data.length, files: job.got.files.size,
        cover: new Blob([job.got.files.get(m.cover)], { type: 'image/webp' }) };
      checks.set(result, job);
      return result;
    } catch (e) {
      if (e instanceof LanternPack.PackError) return failed(e.code, e.path);
      console.warn('lantern package check', e);
      return failed('E_SHAPE');
    }
  }

  // ---------------------------------------------------------------- install

  let asked = false;
  // Asks the browser once not to throw the files away. Nobody waits for the answer; a no is fine.
  function askToKeep(){
    if (asked) return;
    asked = true;
    try { browser('storage').persist().catch(() => {}); } catch (e) { /* an old browser */ }
  }

  // Writes every file, then reads each back and compares it. False when one is not as it should be.
  async function writeFiles(got){
    const { id, version } = got.manifest;
    const cache = await browser('caches').open(cacheName(id, version));
    for (const [path, bytes] of got.files){
      await cache.put(address(id, version, path), new Response(bytes, { headers: { 'Content-Type': typeOf(path) } }));
    }
    const listed = parse(got.files.get(MANIFEST)).files.map(f => [f.path, f.sha256]);
    for (const [path, sha] of [[MANIFEST, got.sha256]].concat(listed)){
      if (!await readFile(id, version, path, sha)) return false;
    }
    return true;
  }

  // Never rejects: a cache that stays is deleted by the next clean().
  const dropCache = name => browser('caches').delete(name).catch(e => { console.warn('lantern package files', e); });

  async function installNow(job){
    const rows = await pointer();
    if (!rows) return failed('E_STORE');
    const id = job.got.manifest.id;
    // Another tab changed this package after the check: check again.
    if (rowText(rows[id]) !== rowText(job.row)) job = await checkBytes(job.data, rows);
    const m = job.got.manifest, old = job.row;
    const held = await LanternStore.read();
    if (held.status !== 'ok' && held.status !== 'none' || held.local.newer) return failed('E_GAME');

    const row = { version: m.version, manifestSha: job.got.sha256 };
    const name = cacheName(id, m.version);
    const repair = !!old && old.version === m.version;   // the same files again, into the cache in use
    let written = false;
    try {
      if (!repair) await browser('caches').delete(name);   // left by an install that was cut off
      written = await writeFiles(job.got);
    } catch (e) { console.warn('lantern package files', e); }
    const from = written && await pointer(now => {
      if (rowText(now[id]) !== rowText(old)) return false;
      now[id] = row;
    });
    if (!from){
      const now = await pointer();
      if (now && rowText(now[id]) !== rowText(row) && !repair) await dropCache(name);
      return failed('E_SPACE');
    }

    await refresh();   // the book first: the save below makes the app count
    let saved = false;
    try { saved = await LanternStore.install({ id: id, version: m.version, title: m.title, author: m.author, content: m.content }); }
    catch (e) { console.warn('lantern package', e); }
    if (!saved){
      const back = await pointer(now => {
        if (rowText(now[id]) !== rowText(row)) return false;
        if (old) now[id] = old; else delete now[id];
      });
      if (back && !repair) await dropCache(name);   // the pointer still on the new files: keep them
      await refresh();
      return failed('E_GAME');
    }
    if (old && !repair) await dropCache(cacheName(id, old.version));
    return { ok: true, id: id };
  }

  // checked: a good result of check(). Gives {ok: true, id} or {ok: false, code, path}.
  async function install(checked){
    const job = checks.get(checked);
    if (!job) throw new Error('not from check()');
    askToKeep();
    try { return await alone(() => installNow(job)); }
    catch (e) {
      if (e instanceof LanternPack.PackError) return failed(e.code, e.path);
      console.warn('lantern package install', e);
      return failed('E_STORE');
    } finally { tellTabs(); }
  }

  // ---------------------------------------------------------------- export

  // An installed story as a package again: {ok: true, name, blob} or {ok: false, code, path}.
  // E_HASH = a file of the story is damaged. Never rejects.
  async function exportPack(id){
    try {
      return await alone(async () => {
        const pack = packs && packs.get(id);
        if (!pack) return failed('E_STORE');
        const files = [];
        for (const [path, sha] of [[MANIFEST, pack.row.manifestSha], ...pack.shas]){
          const bytes = await readFile(id, pack.row.version, path, sha);
          if (!bytes) return failed('E_HASH', path);
          files.push([path, bytes]);
        }
        return { ok: true, name: id + '-v' + pack.row.version + '.questapack',
          blob: new Blob(LanternPack.writeZip(files), { type: 'application/octet-stream' }) };   // no type that adds .zip to the name
      });
    } catch (e) {
      console.warn('lantern package export', e);
      return failed('E_STORE');
    }
  }

  // ---------------------------------------------------------------- uninstall, forget, clean-up

  // Pointer first, then the files, of every package that keep(id) does not want; also files without a pointer.
  async function dropFiles(keep){
    let rows = await pointer();
    if (!rows) return;
    if (Object.keys(rows).some(id => !keep(id))){
      rows = await pointer(now => { for (const id of Object.keys(now)) if (!keep(id)) delete now[id]; });
      if (!rows) return;
      await refresh();
      tellTabs();
    }
    const wanted = new Set(Object.entries(rows).map(([id, row]) => cacheName(id, row.version)));
    for (const name of await browser('caches').keys()){
      if (name.startsWith(PREFIX) && !wanted.has(name)) await dropCache(name);
    }
  }

  // The game first: when it can't be saved, the files stay. True when the game was saved.
  async function leave(id, step){
    if (id === ROAD || !canKeep()) return step(id);
    return alone(async () => {
      if (!await step(id)) return false;
      try {
        const rows = await pointer(now => { delete now[id]; });
        if (rows) for (const name of await browser('caches').keys()){
          if (name.startsWith(PREFIX) && idOf(name) === id) await dropCache(name);
        }
      } catch (e) { console.warn('lantern package files', e); }   // clean() does it later
      await refresh();
      tellTabs();
      return true;
    });
  }
  const uninstall = id => leave(id, LanternStore.uninstall);
  const forget = id => leave(id, LanternStore.forget);

  // Deletes files nobody needs. Only when the game says so: a game that is missing or can't be read deletes nothing.
  // afterReset: a missing game is what the user wanted, so everything goes. Never rejects.
  async function clean(afterReset){
    if (!canKeep() || !browser('locks') && afterReset !== true) return;
    try {
      await alone(async () => {
        const held = await LanternStore.read();
        if (held.status === 'none' && afterReset === true) await dropFiles(() => false);
        if (held.status !== 'ok') return;
        const on = new Set(held.game.packs.filter(([, p]) => p.on[0] === 1).map(([id]) => id));
        await dropFiles(id => on.has(id));
      });
    } catch (e) { console.warn('lantern package clean-up', e); }
  }
  // Call after LanternStore.reset().
  const clear = () => clean(true);

  // After every change of the game: look only when there are packages, clean only when one is off or gone.
  let looking = false, again = false;
  async function gameChanged(){
    if (looking){ again = true; return; }
    looking = true;
    try {
      do {
        again = false;
        if (!known) await refresh();   // the storage did not answer before
        const ids = Object.keys(known || {});
        const held = ids.length ? await LanternStore.read() : null;
        if (held && held.status === 'ok' && ids.some(id => !held.game.packs.some(([k, p]) => k === id && p.on[0] === 1))) await clean();
      } while (again);
    } catch (e) { console.warn('lantern packages', e); }
    finally { looking = false; }
  }

  // ---------------------------------------------------------------- pictures

  let addresses = new Map();   // cache key -> promise of a blob: address or null

  async function makeAddress(pack, id, path){
    try {
      const bytes = await readFile(id, pack.row.version, path, pack.shas.get(path));
      return bytes && URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
    } catch (e) { return null; }
  }

  // Promise of a blob: address for a picture (path as in the book, "art/x.webp"), or null.
  function picture(id, path){
    const pack = packs && packs.get(id);
    if (!pack || !path.startsWith('art/') || !pack.shas.has(path)) return Promise.resolve(null);
    const key = address(id, pack.row.version, path);
    if (!addresses.has(key)) addresses.set(key, makeAddress(pack, id, path));
    return addresses.get(key);
  }

  // Call when the screen closes: no address from before works after it, also one still being made.
  function freePictures(){
    for (const made of addresses.values()) made.then(url => { if (url) URL.revokeObjectURL(url); });
    addresses = new Map();
  }

  // ---------------------------------------------------------------- start

  // Once, after LanternStore.use(). Does not make the caller wait.
  function start(){
    LanternStore.usePacks({ books: books, ready: ready });
    if (!canKeep()){ packs = packs || new Map(); return; }
    LanternStore.onChange(gameChanged);
    if (typeof addEventListener === 'function') addEventListener('storage', e => { if (e.key === TICK) refresh(); });
    ready().then(() => clean());
  }

  return { start, check, install, exportPack, uninstall, forget, ready, books, info, shown, named, word, picture, freePictures, clean, clear, onChange };
})();
if(typeof module!=="undefined") module.exports=LanternPackStore;
