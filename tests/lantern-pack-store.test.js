// lantern-pack-store.test.js -- the files of story packages in a pretend browser: database, cache storage,
// locks and several tabs. The packages are the shared samples, the modules are the real ones.
// Run: node tests/lantern-pack-store.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const source = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const L = require('../lantern.js'), P = require('../lantern-pack.js');
const Story = new Function('Lantern', source('lantern-story.js') + '\nreturn LanternStory;')(L);
const sample = name => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures/lantern/samples', name + '.questapack')));
const NOW = Date.UTC(2026, 11, 26, 12);
const wait = ms => new Promise(r => setTimeout(r, ms));

let failed = 0;
function check(name, ok, detail){
  if (ok) console.log('[PASS] ' + name);
  else { failed++; console.log('[FAIL] ' + name + (detail === undefined ? '' : ' -- ' + JSON.stringify(detail))); }
}

// ---------------------------------------------------------------- a pretend browser

function fakeDB(b){
  const db = { version: 0, stores: new Map(), open: new Set(), fail: null };
  let queue = Promise.resolve();
  function connection(){
    const c = { closed: false, close(){ c.closed = true; db.open.delete(c); },
      objectStoreNames: { contains: n => db.stores.has(n) }, createObjectStore: n => { db.stores.set(n, new Map()); },
      transaction(name, mode){
        if (c.closed || !db.stores.has(name)) throw new Error('InvalidStateError');
        const tx = {}, ops = [];
        let staged, aborted = false;
        const request = fn => { const r = {}; ops.push(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); }); return r; };
        const write = (key, fn) => { if (mode !== 'readwrite') throw new Error('ReadOnlyError');
          return request(() => { if (db.fail && db.fail(key)) aborted = true; else fn(); }); };
        tx.abort = () => { aborted = true; };
        tx.objectStore = () => ({ get: k => request(() => structuredClone(staged.get(k))),
          put: (v, k) => { v = structuredClone(v); return write(k, () => staged.set(k, v)); }, delete: k => write(k, () => staged.delete(k)) });
        queue = queue.then(() => new Promise(done => setImmediate(() => {
          staged = new Map(db.stores.get(name));
          while (ops.length && !aborted) ops.shift()();
          if (aborted){ if (tx.onabort) tx.onabort(); } else { db.stores.set(name, staged); if (tx.oncomplete) tx.oncomplete(); }
          done();
        })));
        return tx;
      } };
    return c;
  }
  db.api = { open(name, version){
    const r = {};
    b.opened.push(version);
    setImmediate(async () => {
      if (db.silent) return;
      const want = version || db.version || 1;
      if (want < db.version){ r.onerror(); return; }
      if (want > db.version){
        for (const c of [...db.open]) if (c.onversionchange) c.onversionchange();
        if (db.open.size){ b.blocks++; if (r.onblocked) r.onblocked(); return; }
        let gone = false;
        r.result = connection();
        r.transaction = { abort: () => { gone = true; } };
        r.onupgradeneeded();
        if (gone){ r.onerror(); return; }
        db.version = want;
      }
      r.result = connection();
      db.open.add(r.result);
      r.onsuccess();
    });
    return r;
  } };
  return db;
}

function fakeCaches(b){
  const url = r => new URL(typeof r === 'string' ? r : r.url, 'https://x.github.io/Questa-web/').href;
  const find = (m, r) => { const hit = m && m.get(url(r)); return hit && new Response(hit); };
  return {
    keys: async () => [...b.files.keys()],
    delete: async n => { b.deleted.push(n); return b.files.delete(n); },
    match: async (r, o) => find(b.files.get(o.cacheName), r),
    open: async n => {
      if (!b.files.has(n)) b.files.set(n, new Map());
      const m = b.files.get(n);
      return { keys: async () => [...m.keys()].map(u => ({ url: u })), match: async r => find(m, r),
        put: async (r, res) => {
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (b.onPut) await b.onPut(url(r), bytes, m);
          m.set(url(r), bytes);
        } };
    }
  };
}

function browser(){
  const b = { files: new Map(), deleted: [], ls: new Map(), tabs: [], opened: [], blocks: 0, asked: 0, onPut: null };
  b.db = fakeDB(b);
  let tail = Promise.resolve();
  b.locks = { request(name, work){ const run = tail.then(() => work()); tail = run.catch(() => {}); return run; } };
  b.kv = key => b.db.stores.has('kv') ? b.db.stores.get('kv').get(key) : undefined;
  b.names = () => [...b.files.keys()].sort().join();
  b.pointer = () => JSON.stringify(b.kv('packs') || {});
  return b;
}

// One tab. opt.without: names this browser does not have; opt.asleep: not started.
async function tab(b, opt = {}){
  const without = opt.without || [], listeners = [], me = { listeners };
  const give = (name, v) => without.includes(name) ? undefined : v;
  const localStorage = { getItem: k => b.ls.has(k) ? b.ls.get(k) : null, setItem: (k, v) => { b.ls.set(k, v);
    for (const t of b.tabs) if (t !== me) for (const f of t.listeners) f({ key: k, newValue: v }); } };
  const outside = {
    indexedDB: give('indexedDB', b.db.api), caches: give('caches', fakeCaches(b)), localStorage,
    navigator: { locks: give('locks', b.locks), storage: { persist: () => { b.asked++; return Promise.reject(new Error('no')); } } },
    addEventListener: (type, f) => { if (type === 'storage') listeners.push(f); },
    createImageBitmap: async () => { if (opt.badPicture) throw new Error('no picture'); return { close(){} }; },
    console: { warn: (...a) => { me.warned = a; } }, Lantern: L, LanternStory: Story
  };
  const load = (file, name) => { outside[name] = new Function(...Object.keys(outside), source(file) + '\nreturn ' + name + ';')(...Object.values(outside)); return outside[name]; };
  if (!without.includes('LanternPack')) load('lantern-pack.js', 'LanternPack');
  me.game = load('lantern-store.js', 'LanternStore');
  me.packs = load('lantern-pack-store.js', 'LanternPackStore');
  me.game.use({ events: async () => [], tasks: () => [], tags: () => [], pause: () => ({ paused: false, pausedDays: [] }),
    book: () => null, now: () => NOW, zone: () => 'UTC', dev: () => 'dev' });
  b.tabs.push(me);
  if (!opt.asleep){ me.packs.start(); await me.packs.ready(); await settle(me); }
  me.pick = name => { const data = typeof name === 'string' ? sample(name) : name; return me.packs.check({ size: data.length, arrayBuffer: async () => data.slice().buffer }); };
  me.add = async name => { const c = await me.pick(name); return c.ok ? me.packs.install(c) : c; };
  me.books = () => me.packs.books() && Object.keys(me.packs.books()).sort().join();
  return me;
}
// The clean-up that start() and a change begin on their own: let it end.
const settle = async t => { await wait(15); await t.packs.clean(); await wait(5); };
const packRow = (b, id) => L.packOf(L.parse(b.kv('game')).game, id);
// Changes the stored game behind the back of all tabs.
const edit = (b, change) => { const g = L.parse(b.kv('game')).game; change(g); b.db.stores.get('kv').set('game', L.canon(g)); };
const setGame = (t, change) => t.game.change(held => { change(held.game); return held; });

// An exported story is the package it came from, byte for byte (the samples have the layout of writeZip).
async function exporting(){
  const b = browser(), t = await tab(b);
  const same = async (id, name) => { const r = await t.packs.exportPack(id);
    return r.ok && Buffer.from(await r.blob.arrayBuffer()).equals(Buffer.from(sample(name))) && r.name; };
  for (const [id, name, version] of [['moss', 'good-moss', 1], ['moss', 'good-moss-v2', 2], ['', 'good-gear-body'], ['', 'good-html-text'], ['', 'good-odd-ids']]){
    const r = await t.add(name), got = await same(r.id, name);
    check('export gives the bytes of ' + name, r.ok && got === r.id + '-v' + (version || t.packs.info(r.id).manifest.version) + '.questapack', got);
  }
  const files = b.files.get('lantern-pack-moss-2'), key = [...files.keys()].find(u => u.endsWith('/art/cover.webp')), kept = files.get(key);
  files.set(key, kept.map((x, i) => i === kept.length - 1 ? x ^ 1 : x));
  let r = await t.packs.exportPack('moss');
  check('a damaged file: nothing is exported', !r.ok && r.code === 'E_HASH' && r.path === 'art/cover.webp' && !r.blob, r);
  files.delete(key);
  r = await t.packs.exportPack('moss');
  check('a missing file too', !r.ok && r.code === 'E_HASH' && r.path === 'art/cover.webp', r);
  check('installed again it works', (await t.add('good-moss-v2')).ok && await same('moss', 'good-moss-v2') === 'moss-v2.questapack');
  for (const id of ['nobody', 'lantern-road', 'toString']) check('no export of ' + id, (await t.packs.exportPack(id)).code === 'E_STORE');
  const poor = await tab(browser(), { without: ['caches'] });
  check('no export without storage', (await poor.packs.exportPack('moss')).code === 'E_STORE');
}

// A package with Slovak texts (1.6): loaded with it, laid over a copy, English for everything the game does.
async function languages(){
  const b = browser(), t = await tab(b);
  const c = await t.pick('good-moss-sk');
  const before = t.packs.named(c, 'sk');
  check('before the install: languages, and title and summary of one', c.languages.join() === 'en,sk' && c.title === 'The Moss Stair' &&
    before.title === 'Machové schody' && before.summary !== c.summary && t.packs.named(c, 'en').title === c.title &&
    t.packs.named(c, 'cs').summary === c.summary, before);
  check('it installs', (await t.packs.install(c)).ok && packRow(b, 'moss').name[1] === 'The Moss Stair');
  const again = await tab(b);
  for (const [name, one] of [['the tab that installed', t], ['another tab', again]]){
    const info = one.packs.info('moss'), english = one.packs.books().moss, sk = one.packs.shown('moss', 'sk');
    check(name + ': languages and the English manifest', info.languages.join() === 'en,sk' && info.manifest.title === 'The Moss Stair' &&
      one.packs.named('moss', 'sk').title === 'Machové schody');
    check(name + ': a laid book, the same one twice, the English one untouched', sk !== english && sk === one.packs.shown('moss', 'sk') &&
      sk.title !== english.title && sk.scenes[0].text !== english.scenes[0].text && sk.scenes[0].id === english.scenes[0].id &&
      one.packs.shown('moss', 'en') === english && one.packs.shown('moss', 'cs') === english);
  }
  check('nothing there: null', t.packs.shown('oak', 'sk') === null && t.packs.named('oak', 'sk') === null);
  check('the export holds the language file', P.readZip(new Uint8Array(await (await t.packs.exportPack('moss')).blob.arrayBuffer())).has('sk/text.json'));
  const file = [...b.files.get('lantern-pack-moss-' + c.version).keys()].find(u => u.endsWith('sk/text.json'));
  b.files.get('lantern-pack-moss-' + c.version).delete(file);
  check('without its language file the package is not whole', (await tab(b)).books() === '');
}

async function main(){
  await languages();
  await exporting();
  // A database that never answers takes its 10 seconds beside the rest.
  const mute = browser();
  mute.db.silent = true;
  const muteTab = tab(mute, { asleep: true }).then(async m => { m.packs.start(); await m.packs.ready(); return m; });

  // ------------------------------------------------------------ install, restart
  let b = browser(), t = await tab(b);
  check('no packages: books are {} and nothing is made', t.books() === '' && b.names() === '' && b.kv('packs') === undefined);
  let c = await t.pick('good-moss');
  check('check gives what the question needs', c.ok && c.kind === 'NEW' && c.id === 'moss' && c.version === 1 && c.title !== '' && c.author !== '' &&
    c.installedVersion === 0 && c.otherAuthor === '' && c.size === sample('good-moss').length && c.files === 8 && c.cover.size === 50, c);
  check('check alone keeps nothing', b.names() === '' && b.kv('packs') === undefined);
  let r = await t.packs.install(c);
  check('install: files, pointer, game and book', r.ok && r.id === 'moss' && b.names() === 'lantern-pack-moss-1' && t.books() === 'moss' && packRow(b, 'moss').on[0] === 1, r);
  const sha = require('crypto').createHash('sha256').update(P.readZip(sample('good-moss')).get('manifest.json')).digest('hex');
  check('the pointer has exactly version and manifestSha', b.pointer() === JSON.stringify({ moss: { version: 1, manifestSha: sha } }), b.pointer());
  check('the game has version and content as whole numbers', packRow(b, 'moss').name[0] === 1 && L.storyOf(L.parse(b.kv('game')).game, 'moss').content === 1);
  check('the browser was asked once to keep the files, its no is no error', b.asked === 1);
  check('no connection stays open but the one of the game', b.db.open.size === 1);
  check('the pointer is opened without a version, the game with 2', b.opened.every(v => v === undefined || v === 2) && b.db.version === 2);

  t = await tab(b);
  const full = await P.check(sample('good-moss'), 1, null, async () => true);
  check('after a restart the same book as from the check', JSON.stringify(t.packs.books().moss) === JSON.stringify(Story.makeBook([full.book], full.manifest.content)));
  check('LanternStore gets it too, nothing is missing', !!t.game.books().moss && (await t.game.missingPacks()).length === 0);
  const info = t.packs.info('moss');
  check('info: manifest, hero, credits, size', info.manifest.id === 'moss' && JSON.stringify(info.hero) === JSON.stringify(full.hero) && info.credits.length === 66 && info.size === 6275, info && info.size);
  check('info of an unknown package is null', t.packs.info('constructor') === null);

  // ------------------------------------------------------------ pictures
  const url = await t.packs.picture('moss', 'art/cover.webp');
  check('picture: a blob address with the bytes, the same one twice', /^blob:/.test(url) && (await (await fetch(url)).arrayBuffer()).byteLength === 50 && await t.packs.picture('moss', 'art/cover.webp') === url);
  check('picture: null for what is no picture of it', await t.packs.picture('moss', 'art/none.webp') === null && await t.packs.picture('moss', 'hero.json') === null && await t.packs.picture('fen', 'art/cover.webp') === null);
  const open = t.packs.picture('moss', 'art/moss_king.webp');
  t.packs.freePictures();
  const late = await open; await wait(5);
  const dead = async u => fetch(u).then(() => false, () => true);
  check('freePictures frees all, also one still being made', await dead(url) && await dead(late));
  check('... and a new address can be asked for', /^blob:/.test(await t.packs.picture('moss', 'art/cover.webp')));
  t.packs.freePictures();

  // ------------------------------------------------------------ errors of a file
  let read = false;
  r = await t.packs.check({ size: P.MAX_BYTES + 1, arrayBuffer: async () => { read = true; } });
  check('too big: refused before it is read', r.code === 'E_TOO_BIG' && !read, r);
  r = await t.pick('hash-byte');
  check('a bad file: its code and path', !r.ok && r.code === 'E_HASH' && r.path !== '', r);
  check('The Lantern Road can not come from a file', (await t.pick('id-lantern-road')).code === 'E_ID');
  r = await (await tab(browser(), { badPicture: true })).pick('good-moss');
  check('a picture the browser can not decode', r.code === 'E_PICTURE', r);
  let threw = false;
  try { await t.packs.install({ ok: true, id: 'moss' }); } catch (e) { threw = true; }
  check('install takes only a result of check', threw);

  // ------------------------------------------------------------ same version, update
  check('the same file again is a repair', (await t.pick('good-moss')).kind === 'REPAIR');
  check('same version with other bytes: E_SAME', (await t.pick('moss-v1-other-bytes')).code === 'E_SAME');
  c = await t.pick('good-moss-v2');
  check('update: knows the installed version', c.kind === 'UPDATE' && c.installedVersion === 1, c);
  r = await t.packs.install(c);
  check('update: the new files, the old ones gone', r.ok && b.names() === 'lantern-pack-moss-2' && JSON.parse(b.pointer()).moss.version === 2 && t.packs.books().moss.stages.length === 2 && packRow(b, 'moss').name[0] === 2, b.names());
  check('older: E_OLDER; a gear id gone: E_REMOVED', (await t.pick('good-moss')).code === 'E_OLDER' && (await t.pick('moss-v3-gear-gone')).code === 'E_REMOVED');

  // ------------------------------------------------------------ the game step fails
  const before = b.pointer();
  b.db.fail = key => key === 'game';
  r = await t.add('good-moss-v3');
  check('game not saved at an update: old pointer, old files, old book', r.code === 'E_GAME' && b.pointer() === before && b.names() === 'lantern-pack-moss-2' && t.packs.info('moss').manifest.version === 2, [r, b.names()]);
  const onGame = b.kv('game');
  edit(b, g => { L.packOf(g, 'moss').on[0] = 0; });   // else a repair has nothing to save
  r = await t.add('good-moss-v2');
  b.db.stores.get('kv').set('game', onGame);
  check('game not saved at a repair: the files in use stay', r.code === 'E_GAME' && b.pointer() === before && b.names() === 'lantern-pack-moss-2' && t.books() === 'moss', r);
  r = await t.add('good-odd-ids');
  check('game not saved at a new one: no pointer, no files', r.code === 'E_GAME' && b.pointer() === before && b.names() === 'lantern-pack-moss-2' && t.books() === 'moss', r);
  check('uninstall not saved: false, everything stays', await t.packs.uninstall('moss') === false && b.pointer() === before && b.names() === 'lantern-pack-moss-2');
  b.db.fail = null;

  // ------------------------------------------------------------ broken write
  b.onPut = async u => { if (/moss_king/.test(u)) throw new Error('QuotaExceeded'); };
  r = await t.add('good-moss-v3');
  check('no space: E_SPACE, nothing half stays', r.code === 'E_SPACE' && b.names() === 'lantern-pack-moss-2' && b.pointer() === before, r);
  b.onPut = async (u, bytes) => { if (/moss_king/.test(u)) bytes[30] ^= 1; };
  r = await t.add('good-moss-v3');
  check('a byte wrong when read back: E_SPACE, nothing half stays', r.code === 'E_SPACE' && b.names() === 'lantern-pack-moss-2' && b.pointer() === before, r);
  b.onPut = null;
  b.db.fail = key => key === 'packs';
  r = await t.add('good-moss-v3');
  check('pointer not written: E_SPACE, the old version works', r.code === 'E_SPACE' && b.names() === 'lantern-pack-moss-2' && b.pointer() === before && t.books() === 'moss', r);
  b.db.fail = null;
  b.files.set('lantern-pack-moss-3', new Map([['https://x.github.io/Questa-web/lantern-pack/moss/3/old', new Uint8Array(3)]]));
  r = await t.add('good-moss-v3');
  check('leftovers of a cut-off install are not mixed in', r.ok && b.files.get('lantern-pack-moss-3').size === 8 && b.names() === 'lantern-pack-moss-3', r);

  // ------------------------------------------------------------ damaged and lost files
  await t.add('good-odd-ids');
  check('a package called "constructor" works', t.books() === 'constructor,moss' && Object.keys(JSON.parse(b.pointer())).sort().join() === 'constructor,moss');
  const moss = b.files.get('lantern-pack-moss-3'), keyOf = p => [...moss.keys()].find(k => k.endsWith(p));
  const goodBook = moss.get(keyOf('en/book.json'));
  const badBook = goodBook.slice(); badBook[20] ^= 1;
  moss.set(keyOf('en/book.json'), badBook);
  t = await tab(b);
  check('one damaged package does not stop the other', t.books() === 'constructor', t.books());
  check('the damaged one is "Install here"', (await t.game.missingPacks()).map(p => p.id + p.version).join() === 'moss3');
  check('... and its files and pointer stay', b.names() === 'lantern-pack-constructor-1,lantern-pack-moss-3');
  check('damaged story: an older one and other bytes are still refused', (await t.pick('good-moss')).code === 'E_OLDER');
  r = await t.pick('good-moss-v3');
  check('damaged story: the same file repairs it', r.kind === 'REPAIR' && (await t.packs.install(r)).ok && t.books() === 'constructor,moss', r);
  moss.delete(keyOf('art/moss_king.webp'));
  t = await tab(b);
  check('a lost picture: "Install here"', t.books() === 'constructor');
  b.files.delete('lantern-pack-moss-3');
  t = await tab(b);
  check('all files lost: "Install here", and nothing is made by looking', t.books() === 'constructor' && !b.files.has('lantern-pack-moss-3') && (await t.game.missingPacks()).length === 1, b.names());
  check('... and the same file brings it back', (await t.add('good-moss-v3')).ok && t.books() === 'constructor,moss');
  b.files.get('lantern-pack-moss-3').set(keyOf('art/cover.webp') || [...b.files.get('lantern-pack-moss-3').keys()].find(k => k.endsWith('cover.webp')), new Uint8Array(50));
  check('a picture with other bytes is not shown', await t.packs.picture('moss', 'art/cover.webp') === null);

  // ------------------------------------------------------------ uninstall, forget
  b.files.set('lantern-pack-moss-2-1', new Map());   // the id "moss-2"
  check('uninstall: the game remembers, files and pointer go', await t.packs.uninstall('moss') === true && packRow(b, 'moss').on[0] === 0 && !!packRow(b, 'moss').story &&
    !/moss/.test(b.pointer()) && !b.files.has('lantern-pack-moss-3') && t.books() === 'constructor');
  await settle(t);
  check('clean-up takes files without a pointer', b.names() === 'lantern-pack-constructor-1', b.names());
  edit(b, g => { L.packOf(g, 'moss').name[2] = 'Somebody else'; });
  check('another author is named in the check', (await t.pick('good-moss')).otherAuthor === 'Somebody else');
  check('forget: the game forgets, files and pointer go', await t.packs.forget('constructor') === true && packRow(b, 'constructor').gen === 1 && b.names() === '' && b.pointer() === '{}' && t.books() === '');
  check('forget twice is refused', await t.packs.forget('constructor') === false);

  // ------------------------------------------------------------ uninstall by sync, other caches
  b = browser(); t = await tab(b);
  await t.add('good-moss'); await t.add('good-odd-ids');
  b.files.set('questa-v1', new Map()); b.files.set('other-app', new Map()); b.files.set('lantern-other', new Map());
  await setGame(t, g => { L.packOf(g, 'moss').on = [0, NOW + 5]; });
  await wait(40);
  check('an uninstall by sync deletes the files on its own, other caches stay', b.names() === 'lantern-other,lantern-pack-constructor-1,other-app,questa-v1' && t.books() === 'constructor' && !/moss/.test(b.pointer()), b.names());
  await setGame(t, g => { g.packs = g.packs.filter(p => p[0] !== 'constructor'); g.active = ['', NOW]; });
  await wait(40);
  check('a package that is not in the game any more goes too', b.names() === 'lantern-other,other-app,questa-v1' && b.pointer() === '{}', b.names());

  // ------------------------------------------------------------ clean-up with a game that can't be read
  b = browser(); t = await tab(b);
  await t.add('good-moss');
  b.files.set('lantern-pack-stray-1', new Map());
  const kv = () => b.db.stores.get('kv'), good = b.kv('game'), all = b.names(), ptr = b.pointer();
  for (const [name, text] of [['damaged', '{"v":2'], ['newer', '{"v":99}'], ['none', undefined]]){
    if (text === undefined) kv().delete('game'); else kv().set('game', text);
    const other = await tab(b);
    check('game ' + name + ': nothing is deleted', (await other.game.read()).status === name && b.names() === all && b.pointer() === ptr, [(await other.game.read()).status, b.names()]);
    if (name !== 'none') check('game ' + name + ': an install is refused and leaves nothing', (await other.add('good-odd-ids')).code === 'E_GAME' && b.names() === all && b.pointer() === ptr);
  }
  kv().set('game', good);
  b.db.version = 3;   // a later Questa: the game is "blocked"
  let other = await tab(b);
  check('game blocked: nothing is deleted, books are {}, a check says so', (await other.game.read()).status === 'blocked' && b.names() === all && other.books() === '' && (await other.pick('good-moss')).code === 'E_STORE');
  b.db.version = 2;
  other = await tab(b);
  check('readable again: only the stray files go', b.names() === 'lantern-pack-moss-1' && other.books() === 'moss');

  // ------------------------------------------------------------ reset
  await other.game.reset();
  await wait(30);
  check('a reset alone leaves pointer and files readable', b.pointer() === ptr && (await tab(b)).books() === 'moss');
  b.files.set('questa-v1', new Map());
  await other.packs.clear();
  check('clear() after a reset deletes all files of packages, nothing else', b.names() === 'questa-v1' && b.pointer() === '{}' && other.books() === '', b.names());
  check('after a reset a package can be installed again', (await other.add('good-moss')).ok);
  await other.packs.clear();
  check('clear() with a game there deletes nothing that is on', b.names() === 'lantern-pack-moss-1,questa-v1');
  check('the app connects it: start in lanternStart, clear in lanternReset', /function lanternStart\(\)\{[^}]*LanternPackStore\.start\(\)/.test(source('app.js')) && /function lanternReset\(\)\{[\s\S]{0,700}LanternStore\.reset\(\)[\s\S]{0,200}LanternPackStore\.clear\(\)/.test(source('app.js')));

  // ------------------------------------------------------------ two tabs
  b = browser(); t = await tab(b); other = await tab(b);
  await t.add('good-moss');
  await wait(30);
  check('the other tab gets the new book', other.books() === 'moss');
  let gate, waiting = new Promise(go => { gate = go; }), reached;
  const inside = new Promise(go => { reached = go; });
  b.onPut = async u => { if (/moss_king/.test(u)){ reached(); await waiting; } };
  const running = t.add('good-moss-v2');
  await inside;
  const cleaning = other.packs.clean();
  await wait(20);
  check('a clean-up in another tab waits for the install', b.names() === 'lantern-pack-moss-1,lantern-pack-moss-2', b.names());
  b.onPut = null; gate();
  r = await running; await cleaning; await wait(20);
  check('... and then finds nothing to delete', r.ok && b.names() === 'lantern-pack-moss-2' && other.packs.info('moss').manifest.version === 2, b.names());

  const [c1, c2] = [await t.pick('good-moss-v3'), await other.pick('good-moss-v3')];
  const both = await Promise.all([t.packs.install(c1), other.packs.install(c2), t.add('good-odd-ids')]);
  await wait(20);
  check('installs at once in two tabs: one after the other, all whole', both.every(x => x.ok) && b.names() === 'lantern-pack-constructor-1,lantern-pack-moss-3' && t.books() === 'constructor,moss' && other.books() === 'constructor,moss', [both, b.names()]);

  b = browser(); t = await tab(b); other = await tab(b);
  const v1 = await t.pick('good-moss'), v2 = await other.pick('good-moss-v2');
  await other.packs.install(v2);
  r = await t.packs.install(v1);
  check('checked before another tab installed a newer one: checked again', r.code === 'E_OLDER' && b.names() === 'lantern-pack-moss-2', r);
  await other.packs.uninstall('moss');
  await wait(30);
  check('uninstall in one tab reaches the other', t.books() === '' && b.names() === '');

  // Without navigator.locks.
  b = browser(); t = await tab(b, { without: ['locks'] }); other = await tab(b, { without: ['locks'] });
  waiting = new Promise(go => { gate = go; });
  let started; const begun = new Promise(go => { started = go; });
  b.onPut = async u => { if (/moss\/1\/art\/moss_king/.test(u)){ started(); await waiting; } };
  const slow = t.add('good-moss');
  await begun;
  await other.add('good-odd-ids'); await other.packs.clean(); await wait(20);
  check('without locks: a clean-up in another tab leaves the running install alone', b.files.has('lantern-pack-moss-1') && b.files.has('lantern-pack-constructor-1'), b.names());
  b.onPut = null; gate();
  check('... which then ends well', (await slow).ok && t.books() === 'constructor,moss' && Object.keys(JSON.parse(b.pointer())).length === 2);
  const two = await Promise.all([t.add('good-moss-v2'), t.add('good-moss-v2')]);
  check('without locks: two at once in one tab do not mix', two.every(x => x.ok) && b.files.get('lantern-pack-moss-2').size === 8 && t.books() === 'constructor,moss', two);
  waiting = new Promise(go => { gate = go; });
  let third; const thirdBegun = new Promise(go => { third = go; });
  let hold = true;
  b.onPut = async u => { if (hold && /moss_king/.test(u)){ hold = false; third(); await waiting; } };
  const loser = t.add('good-moss-v3');
  await thirdBegun;
  const winner = await other.add('good-moss-v3');
  gate();
  r = await loser; await wait(20);
  check('without locks: the pointer moved during an install: it gives up, the files of the winner stay', winner.ok && r.code === 'E_SPACE' && b.files.has('lantern-pack-moss-3') && (await tab(b, { without: ['locks'] })).books() === 'constructor,moss', [winner, r, b.names()]);
  b.onPut = null;

  // ------------------------------------------------------------ the database is not blocked
  b = browser(); t = await tab(b);
  await t.add('good-moss');
  await new Promise(done => { const q = b.db.api.open('questa-lantern', 3); q.onupgradeneeded = () => {}; q.onsuccess = q.onblocked = done; });
  check('a later version of the database is not blocked by this one', b.db.version === 3 && b.blocks === 0);

  // ------------------------------------------------------------ missing parts of the browser
  for (const name of ['caches', 'indexedDB', 'LanternPack']){
    b = browser(); t = await tab(b, { without: [name] });
    check('without ' + name + ': books are {}, a check says E_STORE', t.books() === '' && (await t.pick('good-moss')).code === 'E_STORE' && await t.packs.picture('moss', 'art/cover.webp') === null);
    await t.packs.clear();
  }
  b = browser(); t = await tab(b, { without: ['caches'], asleep: true });
  await t.game.install({ id: 'moss', version: 1, title: 'Moss', author: 'A', content: 1 });
  t.packs.start();
  check('without caches: known at once, and the game step of uninstall still works', t.books() === '' && await t.packs.uninstall('moss') === true && packRow(b, 'moss').on[0] === 0);
  b = browser(); t = await tab(b);
  await t.add('good-moss');
  t = await tab(b, { asleep: true });
  check('books are null while loading', (t.packs.start(), t.packs.books() === null));
  await t.game.packsReady();
  check('LanternStore waits for them', !!t.game.books().moss);

  t = await muteTab;
  check('a database that never answers: ready settles, books are {}', t.books() === '');

  // ------------------------------------------------------------ The Lantern Road
  t = await tab(b);
  await t.game.install({ id: L.LANTERN_ROAD, version: 1, title: 'The Lantern Road', author: '', content: 1 });
  const had = b.names();
  check('The Lantern Road: only the game step', await t.packs.uninstall(L.LANTERN_ROAD) === true && packRow(b, L.LANTERN_ROAD).on[0] === 0 && b.names() === had && t.books() === 'moss');

  // ------------------------------------------------------------ the service worker
  b = browser(); t = await tab(b);
  await t.add('good-moss');
  b.files.set('questa-v1', new Map());
  const handlers = {}, scope = 'https://x.github.io/Questa-web/', store = fakeCaches(b);
  const version = source('sw.js').match(/const VERSION = "([^"]+)"/)[1];
  class Request { constructor(u){ this.url = u; } }
  vm.runInNewContext(source('sw.js'), { URL, Request, Response, console, caches: store,
    fetch: async () => new Response('build: ' + version + ' APP_VERSION = "' + version + '"'),
    self: { registration: { scope }, skipWaiting: async () => {}, clients: { claim: async () => {} }, addEventListener: (type, f) => { handlers[type] = f; } } });
  const fire = async type => { const jobs = []; handlers[type]({ waitUntil: p => jobs.push(p) }); await Promise.all(jobs); };
  await fire('install'); await fire('activate');
  check('sw: an update deletes the old build, not the packages', b.names() === 'lantern-pack-moss-1,questa-' + version && b.files.get('lantern-pack-moss-1').size === 8, b.names());
  const own = [...b.files.get('questa-' + version).keys()];
  check('sw: stores both package scripts, no package file', own.includes(scope + 'lantern-pack.js') && own.includes(scope + 'lantern-pack-store.js') && !own.some(u => u.includes('/lantern-pack/')));
  let answered = false;
  handlers.fetch({ request: { method: 'GET', url: scope + 'lantern-pack/moss/1/art/cover.webp', mode: 'no-cors' }, respondWith: () => { answered = true; }, waitUntil(){} });
  check('sw: does not answer for package files', !answered);
  check('the package still opens after the update', (await tab(b)).books() === 'moss');
}
let ended = false;
process.on('exit', () => { if (!ended){ console.log('[FAIL] a promise never settled'); process.exitCode = 1; } });
main().then(() => {
  ended = true;
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
}).catch(e => { ended = true; console.log('[FAIL] threw ' + e.stack); process.exit(1); });
