// lantern-ui.test.js -- the screens of the shared story game, with a small fake DOM.
// Run: node tests/lantern-ui.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path');
global.Lantern = require('../lantern.js');
const webcrypto = require('crypto').webcrypto;
if (!global.crypto) global.crypto = webcrypto;

// ---------------------------------------------------------------- a small IndexedDB with abort
const disk = { data: new Map(), blocked: false, dbs: [] };
let queue = Promise.resolve();
function transaction(){
  const tx = {}, ops = [];
  let staged = null, aborted = false;
  tx.abort = () => { aborted = true; };
  const request = fn => { const r = {}; ops.push(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); }); return r; };
  tx.objectStore = () => ({
    get: k => request(() => staged.get(k)),
    put: (v, k) => request(() => { staged.set(k, structuredClone(v)); }),
    delete: k => request(() => { staged.delete(k); })
  });
  queue = queue.then(() => new Promise(done => setImmediate(() => {
    staged = new Map(disk.data);
    while (ops.length && !aborted) ops.shift()();
    if (disk.failWrite && JSON.stringify([...staged]) !== JSON.stringify([...disk.data])) aborted = true;
    if (aborted){ if (tx.onabort) tx.onabort(); } else { disk.data = staged; if (tx.oncomplete) tx.oncomplete(); }
    done();
  })));
  return tx;
}
global.indexedDB = { open(){
  const r = {};
  setImmediate(() => {
    if (disk.blocked){ r.onblocked(); return; }
    const db = r.result = { transaction, close(){}, objectStoreNames: { contains: () => true } };
    r.onsuccess();
    disk.dbs.push(db);
  });
  return r;
} };
global.localStorage = { getItem: () => null, setItem: () => {} };
const windowOn = {};
global.addEventListener = (t, f) => { (windowOn[t] = windowOn[t] || []).push(f); };
const hist = { stack: [null], at: 0, get state(){ return this.stack[this.at]; },
  pushState(s){ this.stack.splice(this.at + 1, Infinity, s); this.at++; },
  back(){ setImmediate(() => { if (this.at > 0) this.at--; (windowOn.popstate || []).forEach(f => f({ state: this.state })); }); } };
global.history = hist;

// ---------------------------------------------------------------- what the store of the packages needs
const cached = new Map();
const cacheUrl = r => new URL(typeof r === 'string' ? r : r.url, 'https://x.github.io/Questa-web/').href;
const cacheHit = (m, r) => { const hit = m && m.get(cacheUrl(r)); return hit && new Response(hit); };
global.caches = { keys: async () => [...cached.keys()], delete: async n => cached.delete(n),
  match: async (r, o) => cacheHit(cached.get(o.cacheName), r),
  open: async n => {
    if (!cached.has(n)) cached.set(n, new Map());
    const m = cached.get(n);
    return { keys: async () => [...m.keys()].map(u => ({ url: u })), match: async r => cacheHit(m, r),
      put: async (r, res) => { m.set(cacheUrl(r), new Uint8Array(await res.arrayBuffer())); } };
  } };
let lockTail = Promise.resolve();
const locks = { request(name, job){ const run = lockTail.then(() => job()); lockTail = run.catch(() => {}); return run; } };
Object.defineProperty(global, 'navigator', { configurable: true, value: { locks } });
global.createImageBitmap = async () => ({ close(){} });
const blobs = new Set();   // the picture addresses that are not freed yet
let blobNo = 0;
URL.createObjectURL = () => { const url = 'blob:' + ++blobNo; blobs.add(url); return url; };
URL.revokeObjectURL = url => { blobs.delete(url); };

// ---------------------------------------------------------------- a small DOM
let scrolled = null;   // a list: elements can scroll, and it notes which did
const unescape = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function element(tag, attributes){
  const a = Object.assign({}, attributes);
  const el = { tag, html: '', scrollTop: 0, children: [], listeners: {},
    getAttribute: k => k in a ? a[k] : null, setAttribute: (k, v) => { a[k] = String(v); },
    disabled: 'disabled' in a, value: a.value || '', checked: 'checked' in a,
    addEventListener: (t, f) => { el.listeners[t] = f; }, removeEventListener: t => { delete el.listeners[t]; },
    appendChild: c => { el.children.push(c); c.parent = el; },
    remove: () => { el.parent.children.splice(el.parent.children.indexOf(el), 1); },
    contains: x => x === el || (x && x.owner === el),
    focus: () => { document.activeElement = el; }, setSelectionRange: () => {},
    closest: () => el, click: () => { el.clicked = (el.clicked || 0) + 1; },
    querySelectorAll: selector => parse(el).filter(c => selector === '[data-key]' ? c.getAttribute('data-key') !== null
      : selector === 'img[data-art]' ? c.tag === 'img' : c.tag !== 'img' && !c.disabled) };
  Object.defineProperty(el, 'innerHTML', { get: () => el.html, set: v => { el.html = v; el.parsed = null; } });
  if (scrolled) Object.assign(el, { style: {}, scrollIntoView: () => scrolled.push(a['data-act']) });
  return el;
}
function parse(root){
  if (!root.parsed) root.parsed = [...root.html.matchAll(/<(button|input|img)\b([^>]*)>/g)].map(m => {
    const a = {};
    for (const x of m[2].matchAll(/([a-z-]+)(?:="([^"]*)")?/g)) a[x[1]] = unescape(x[2] || '');
    return Object.assign(element(m[1], a), { owner: root });
  });
  return root.parsed;
}
const body = element('body'), head = element('head'), keys = {};
let onTop = null;
global.document = { body, head, querySelector: () => onTop, activeElement: body, createElement: tag => element(tag),
  getElementById: id => head.children.find(c => c.id === id) || null,
  addEventListener: (t, f) => { keys[t] = f; }, removeEventListener: t => { delete keys[t]; } };

const story = { fail: false };
// A tiny drawing: the real one is checked in lantern-gear.test.js.
const table = keys => Object.fromEntries(keys.map((k, i) => [k, ['#11111' + i, '#22222' + i, '#33333' + i]]));
const looks = Object.fromEntries(['hair1', 'hair2', 'hair3', 'hair4', 'hair5', 'face1', 'face2', 'face3', 'face4', 'face5', 'face6']
  .map((k, i) => [k, { front: [{ d: 'M0 0L3 ' + i, f: k.startsWith('hair') ? 'hair0' : 'skin1' }] }]));
const ART = { v: 1, size: [200, 250], colors: { skin: table(['1', '2', '3', '4', '5', '6']),
  haircolor: table(['1', '2', '3', '4', '5', '6']), virtue: table(['might', 'wit', 'grit', 'heart']) },
  layers: { ...looks, body: { front: [{ d: 'M0 0L1 1', f: 'skin0' }] }, star_hat: { box: [0, 0, 9, 9], front: [{ d: 'M0 0L2 2', f: 'v0' }] } } };
global.fetch = async url => {
  if (story.fail) return { ok: false };
  if (story.pictures && url.endsWith('.webp')) return new Response(new Uint8Array(1));
  if (url === 'story/hero-art.json') return { ok: true, json: async () => ART };
  // The screens stay English here, also in Slovak stories: lantern-screen-text.test.js has the translated ones.
  if (url.startsWith('lantern-ui/')) return { ok: true, json: async () => ({}) };
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', url), 'utf8'));
  // The Lantern Road only in English here; roadLanguage() brings a language of its own.
  if (url === 'story/files.json') data.files = data.files.filter(f => !/^story\/(?!en\/)[a-z]{2}\/text\.json$/.test(f.path));
  return { ok: true, json: async () => data };
};

global.LanternStory = require('../lantern-story.js');
const Store = global.LanternStore = require('../lantern-store.js');
global.LanternPack = require('../lantern-pack.js');
const Packs = global.LanternPackStore = require('../lantern-pack-store.js');
const UI = require('../lantern-ui.js');
const L = global.Lantern, ROAD = L.LANTERN_ROAD;

let failed = 0;
function check(name, ok, detail){
  if (ok) console.log('[PASS] ' + name);
  else { failed++; console.log('[FAIL] ' + name + (detail === undefined ? '' : ' -- ' + String(detail).slice(0, 300))); }
}

const NOW = Date.UTC(2026, 11, 25, 12);
const h = { events: [], tasks: [], tags: [], toasts: [], synced: 0, gold: 100, yes: true, asked: [], questions: [], answers: null, meanwhile: null, paid: [] };
const host = { events: ({ from }) => Promise.resolve(h.events.filter(e => e.ts >= from)), tasks: () => h.tasks,
  tags: () => h.tags, rewards: () => h.rewards || [], pause: () => ({ paused: false, pausedDays: [] }), now: () => NOW, dev: () => 'me', zone: () => 'UTC',
  toast: t => h.toasts.push(t), gold: () => h.gold, confirm: async (title, ask, yes) => {
    h.asked.push(ask); h.questions.push([title, ask, yes]);
    if (h.meanwhile){ const f = h.meanwhile; h.meanwhile = null; await f(); }
    return h.answers ? h.answers.shift() : h.yes;
  },
  spend: async (item, write) => {
    if (h.gold < item.cost) return 'short';
    h.gold -= item.cost;
    if (!await write()){ h.gold += item.cost; return 'failed'; }
    h.paid.push(item);
    return 'done';
  } };
Store.use(Object.assign({ book: () => UI.book(), askSync: () => h.synced++ }, host));
UI.use(host);

const dialog = () => body.children[0];
// A part of a line in the language of its story stands in its own span; the line is still one line.
const text = () => unescape(dialog().html.replace(/<span lang="[a-z]{2}">([^<]*)<\/span>/g, '$1').replace(/<[^>]*>/g, '\n'));
const shows = s => text().includes(s);
const find = (act, match) => parse(dialog()).find(e => e.getAttribute('data-act') === act && (!match || match(e)));
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };   // while a step still runs
const idle = async () => { for (let i = 0; i < 8; i++){ await UI.settled(); await queue; await new Promise(r => setImmediate(r)); } };
const MANAGED = ['restart', 'uninstall', 'forget'];   // the steps under "Manage"
const managing = id => parse(dialog()).find(e => e.getAttribute('data-part') === 'manage' && e.getAttribute('data-pack') === id);
function manage(id){
  const e = managing(id);
  if (e && e.getAttribute('aria-expanded') === 'false') dialog().listeners.click({ target: e });
}
function tap(act, match){
  if (MANAGED.includes(act) && match && !find(act, match)){
    const of = parse(dialog()).find(e => e.getAttribute('data-part') === 'manage' && match(e));
    if (of) manage(of.getAttribute('data-pack'));
  }
  const el = find(act, match);
  if (!el) throw new Error('no button ' + act + ' in: ' + text().replace(/\n+/g, ' | '));
  dialog().listeners.click({ target: el });
}
// The list of stories has no way into the story but "Continue": a check that only wants the road goes there directly.
const toStory = () => { if (UI.isOpen() && !find('road')) UI.open('road'); };
const press = async (act, match) => { if (act === 'road' && !match) toStory(); tap(act, match); await idle(); };
const escape = () => keys.keydown({ key: 'Escape', preventDefault(){}, stopPropagation(){} });
const tabs = () => parse(dialog()).filter(e => e.getAttribute('data-from') === 'nav').map(e => e.getAttribute('data-act') + (e.getAttribute('aria-current') === 'page' ? '*' : '')).join();
const stored = () => L.parse(disk.data.get('game')).game;
const tale = (g = stored()) => L.storyOf(g, L.activePack(g));   // the story that is played
const gearOf = (id = ROAD) => L.packOf(stored(), id).gear;
const reopen = async () => { UI.close(); UI.open(); await idle(); };
const local = async patch => { await Store.change(x => { Object.assign(x.local, patch); return x; }); await idle(); };

async function gearScreens(){
  const before = disk.data.get('game');
  const game = stored();
  tale(game).shades = [{ stage: 1, health: 10, carried: 0, vow: null, fellBy: 'Read' }];
  L.packOf(game, ROAD).gear = [];
  game.hero = [];
  disk.data.set('game', L.canon(game));
  UI.open(); await idle();
  check('a waiting pick is a card on the road, above Today', /left something behind\. Pick one of three\./.test(text()) &&
    text().indexOf('left something behind') < text().indexOf('Today') && !!find('take'), text());
  const first = find('take').getAttribute('data-id');
  tap('take'); tap('take');   // a double tap
  await idle();
  check('one item is taken and put on', gearOf().length === 1 && gearOf()[0][0] === first &&
    stored().hero.length === 1 && !find('take') && stored().saved === NOW, JSON.stringify([gearOf(), stored().hero]));

  await press('gear');
  check('gear page', shows('Your gear on a roll: ') && shows('Your gold: 100') && shows('Worn and carried') &&
    shows('For gold') && !!find('takeOff') && !find('buy') && !find('look'), text());
  check('the hero is drawn with a label', /<svg class="lt-hero"[^>]*role="img" aria-label="Your hero/.test(dialog().html));
  await press('takeOff');
  check('take off', shows('Your gear on a roll: Nothing yet') && !!find('wear'), text());
  await press('wear');
  check('wear', !!find('takeOff'), text());
  await press('lookOpen');
  {
    const looks = parse(dialog()).filter(e => e.getAttribute('data-act') === 'look');
    const drawn = dialog().html.match(/<button[^>]*data-act="look"[^>]*>.*?<\/button>/g) || [];
    const row = key => drawn.filter(b => b.includes('data-look="' + key + '"')).map(b => b.replace(/^<button[^>]*>/, ''));
    check('every look is shown as a small picture', drawn.length === 24 && drawn.every(b => /><svg class="lt-face"[^>]*aria-hidden="true".*<\/svg><\/button>$/.test(b)),
      drawn.length + ' ' + drawn[0]);
    check('no two pictures in a row are the same', ['skin', 'hair', 'haircolor', 'face'].every(key => new Set(row(key)).size === row(key).length));
    check('looks keep their spoken names, one of each kind is chosen', looks.some(e => e.getAttribute('aria-label') === 'Hair: None') &&
      looks.some(e => e.getAttribute('aria-label') === 'Face: 3') && looks.filter(e => e.getAttribute('aria-pressed') === 'true').length === 4);
  }
  await press('look', e => e.getAttribute('data-look') === 'hair' && e.getAttribute('data-value') === '0');
  check('without hair the hair colours still differ', new Set((dialog().html.match(/<button[^>]*data-look="haircolor"[^>]*>.*?<\/button>/g) || [])
    .map(b => b.replace(/^<button[^>]*>/, ''))).size === 6);
  await press('look', e => e.getAttribute('data-look') === 'skin' && e.getAttribute('data-value') === '5');
  check('a look is chosen', stored().hero.some(r => r[0] === 'skin' && r[1] === '5'), JSON.stringify(stored().hero));

  await press('shopOpen');
  h.yes = false;
  await press('buy', e => e.getAttribute('data-id') !== first);
  check('no is no', h.asked.length === 1 && /^Buy .+ for 40 gold\?$/.test(h.asked[0]) && h.gold === 100 && gearOf().length === 1, h.asked);
  h.yes = true;
  const want = find('buy').getAttribute('data-id');
  tap('buy'); tap('buy'); await idle();
  check('a double tap buys once', h.gold === 60 && gearOf().length === 2 && h.paid.length === 1 &&
    h.paid[0].effect === 'Gear for the Lantern Road' && h.toasts.some(t => t.startsWith('Bought: ')), JSON.stringify(h.paid));

  await press('forge', e => e.getAttribute('data-id') === want);
  await press('attune', e => e.getAttribute('data-id') === want);
  check('a new virtue for 20 gold', h.gold === 40 && /^Now for /.test(h.paid[1].effect), JSON.stringify(h.paid));
  h.gold = 80;
  disk.failWrite = true;
  await press('temper', e => e.getAttribute('data-id') === want);
  disk.failWrite = false;
  check('gold comes back when the gear is not written', h.gold === 80 && h.paid.length === 2 &&
    gearOf().find(r => r[0] === want)[2] === 1, h.gold);
  await press('temper', e => e.getAttribute('data-id') === want);
  check('tempered for 80 gold', h.gold === 0 && h.paid[2].effect === 'Tempered' && gearOf().find(r => r[0] === want)[2] === 2);
  await press('buy');
  check('not enough gold asks nothing', h.toasts[h.toasts.length - 1] === 'Not enough gold' && h.asked.length === 5, h.asked);
  await press('hero');
  check('the Hero page shows the drawn hero', dialog().html.includes('class="lt-hero"'));
  const file = require.resolve('../lantern-ui.js'), kept = require.cache[file], load = global.fetch;
  delete require.cache[file];
  const fresh = require('../lantern-ui.js');
  require.cache[file] = kept;
  global.fetch = async url => url === 'story/hero-art.json' ? { ok: false } : load(url);
  const without = await fresh.portrait(stored());
  global.fetch = load;
  check('a drawing that did not load is asked for again', without === '' && (await fresh.portrait(stored())).startsWith('<svg'), without);
  const head = await UI.portrait(stored());
  check('the header gets the head alone', head.startsWith('<svg class="heroFace" viewBox="44 6 112 112" aria-hidden="true"') && head.includes('M0 0L1 1'), head);
  UI.close(); await idle();
  disk.data.set('game', before);
}

// ---------------------------------------------------------------- stories

const file = name => {
  const data = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures/lantern/samples', name + '.questapack')));
  return { size: data.length, arrayBuffer: async () => data.slice().buffer };
};
const picker = () => body.children[1];
function offer(name){ picker().files = [file(name)]; picker().listeners.change(); }
const pickFile = async name => { offer(name); await idle(); };
const add = async name => { await pickFile(name); await press('installFile'); };
const of = id => e => e.getAttribute('data-pack') === id;
// The steps a story offers: its buttons without the folds, in their order. Opens "Manage".
const steps = id => {
  manage(id);
  return parse(dialog()).filter(e => e.tag === 'button' && of(id)(e) && e.getAttribute('data-act') !== 'fold').map(e => e.getAttribute('aria-label'));
};
const about = id => e => of(id)(e) && e.getAttribute('data-part') === 'about';
const at = s => text().indexOf(s);
const change = async patch => { await Store.change(x => { patch(x.game, x.local); return x; }); await idle(); };
const pictures = async () => { await new Promise(r => setTimeout(r, 30)); await idle(); };   // they come later than the text
const last = list => list[list.length - 1];
const answer = async (answers, act, match) => { h.questions.length = 0; h.answers = answers; await press(act, match); h.answers = null; };
const typed = () => parse(dialog()).find(e => e.getAttribute('data-draft') !== null);
const type = words => { const e = typed(); e.value = words; dialog().listeners.input({ target: e }); };
const LR = 'The Lantern Road', MOSS = 'The Moss Stair', FAILED = 'That did not work. Nothing was changed.';

// ---------------------------------------------------------------- other languages

const kept = new Map();   // localStorage, which holds the chosen language
const press2 = async code => { await press('storyLang', e => e.getAttribute('data-code') === code); };
const html = () => dialog().html;
const langButtons = () => parse(dialog()).filter(e => e.getAttribute('data-act') === 'storyLang')
  .map(e => e.getAttribute('data-code') + (e.getAttribute('aria-pressed') === 'true' ? '*' : ''));
const langs = () => [...new Set([...html().matchAll(/ lang="([a-z]*)"/g)].map(m => m[1]))].sort().join();

async function languageScreens(){
  global.localStorage = { getItem: k => kept.has(k) ? kept.get(k) : null, setItem: (k, v) => { kept.set(k, String(v)); } };
  UI.close(); await idle();
  await Packs.clear();
  disk.data.delete('game'); disk.data.delete('local');
  navigator.languages = ['sk-SK', 'en'];
  h.gold = 1000; h.yes = true; h.tasks = []; h.events = [];
  UI.open(); await idle();
  await press('stories');
  await press('play');
  await press('stories');
  await add('good-moss');
  check('no row without a second language, and all text is English', !shows('Language') && !find('storyLang') && langs() === 'en',
    langs() + text());

  await pickFile('good-moss-sk');
  check('the install question in the language of the device', shows('Machové schody') && shows('Krátky výstup po machových schodoch.') &&
    shows('by Questa samples') && shows('Licence: ') && html().includes('<span lang="sk">Machové schody</span>'), text());
  h.toasts.length = 0;
  await press('installFile');
  check('... and "Installed" names it so', h.toasts.includes('Installed: Machové schody'), h.toasts);
  check('a device in Slovak picks Slovak', shows('Machové schody') && !shows(MOSS) && html().includes('lang="sk">Machové schody</p>'), text());
  check('the row of choices', shows('Language') && shows('For the whole app and the stories, on this device only.') &&
    langButtons().join() === '*,en,sk' && shows('Same as this device') && shows('English') && shows('Slovenčina') &&
    html().includes('role="group" aria-label="Language"'), langButtons().join() + text());
  check('... under the cards, above the size', at('Language') > at('Machové schody') && at('Language') < at('Stories use '));
  await press('fold', about('moss'));
  check('About in Slovak', html().includes('lang="sk">Krátky výstup po machových schodoch.</p>') && shows('Licence: '), text());
  await press('fold', about('moss'));
  find('storyLang').focus();
  await press2('en');
  check('English chosen: at once, kept on the device', shows(MOSS) && !shows('Machové') && langButtons().join() === ',en*,sk' &&
    kept.get('questa.storyLang.v1') === 'en' && langs() === 'en,sk', langs() + text());   // sk: the button's own name
  check('... and the focus stays', !!document.activeElement, document.activeElement);
  await press2('');

  await press('play', of('moss'));
  const prompt = 'Pomenuj drobnosť, ktorú nesieš so sebou';
  check('the open scene in Slovak', tale().open.scene === 'p1' && shows(prompt) && langs() === 'sk' &&
    typed().getAttribute('placeholder') === 'mosadzný gombík' && typed().getAttribute('value') === '', langs() + text());
  type('Lyžička');
  await press('stories'); await press2('en'); await press('road'); await press('story');
  check('switched in the middle of the scene: English, the typed word stays', shows('A Damp Morning') && !shows(prompt) &&
    typed().getAttribute('value') === 'Lyžička' && typed().getAttribute('placeholder') === 'a brass button', text());
  await press('stories'); await press2('sk'); await press('road'); await press('story');
  check('... and back', shows(prompt) && typed().getAttribute('value') === 'Lyžička', text());

  // The same choice in both languages gives the same game.
  const before = structuredClone(disk.data.get('game'));
  const saved = async (code, word) => {
    disk.data.set('game', structuredClone(before));
    await reopen();
    await press('stories'); await press2(code); await press('road'); await press('story');
    type(word);
    await press('choose', e => e.getAttribute('data-id') === 'brush');
    return L.canon(stored());
  };
  const english = await saved('en', ''), slovak = await saved('sk', '');
  check('the game saved in Slovak is the one saved in English', english === slovak && tale().open.answered, slovak);
  check('the result is shown in Slovak', !!find('finish') && langs() === 'sk', langs() + text());
  const prefilled = await saved('sk', 'mosadzný gombík');
  check('the shown default, typed, saves the English one', prefilled === english, prefilled);
  await press('chronicle');
  check('the chronicle in Slovak', html().includes('You chose: <span lang="sk">') && langs() === 'sk', langs() + text());
  await press('road'); await press('story');
  await press('finish');

  // Gear: the name on the screen, the English one in what is saved.
  const gear = Packs.books().moss.gear, shown = Packs.shown('moss', 'sk').gear;
  await press('gear'); await press('shopOpen');
  const item = find('buy', e => e.getAttribute('data-id').startsWith('moss:'));
  if (item){
    const id = item.getAttribute('data-id').slice(5), en = gear.find(x => x.id === id).name, sk = shown.find(x => x.id === id).name;
    h.asked.length = 0; h.paid.length = 0; h.toasts.length = 0;
    await press('buy', e => e.getAttribute('data-id') === 'moss:' + id);
    check('gear is bought under its shown name and saved under the English one', en !== sk && h.paid.length === 1 &&
      h.paid[0].title === en && h.paid[0].effect === 'Gear for ' + MOSS && h.toasts.includes('Bought: ' + sk),
      JSON.stringify([en, sk, h.paid, h.toasts]));
  } else check('the shop sells gear of the sample', false, text());

  await press('stories');
  dialog().listeners.click({ target: Object.assign(element('button', { 'data-act': 'storyLang', 'data-code': 'cs' }), { owner: dialog() }) });
  await idle();
  check('a chosen language no story has stays listed, by its name', langButtons().join() === ',en,cs*,sk' && shows('Čeština') &&
    shows('Machové schody'), langButtons().join() + text());   // cs chosen, the device says sk

  global.localStorage = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  await press2('en');
  check('a localStorage that throws: the choice still applies', shows(MOSS) && !shows('Machové'), text());
  await press2('');
  global.localStorage = { getItem: () => null, setItem: () => {} };

  await Store.change(x => { x.game.class = ['Warrior', 0, 0]; return x; }); await idle();
  await press2('sk'); await press('road'); await press('hero');
  check('the Hero page: the stand-in classes are words of the app, not marked as the story', !langs().includes('en') &&
    /Does the hard thing first\.|Najťažšiu vec robí ako prvú\./.test(text()), langs() + text());
  await press('stories'); await press2('');

  manage('moss');
  await answer([true], 'uninstall', of('moss'));
  check('without that story no row', !find('storyLang') && !shows('Language'), text());
  await Packs.uninstall(ROAD); await idle();
  await press('road'); await press('hero');
  check('the Hero page without a story that can be played', !shows('Something went wrong') && !!find('road'), text());
  UI.close(); await idle();
  delete navigator.languages;
}

// A made-up language file in place of the real one, then one that does not load.
async function roadLanguage(broken){
  const real = global.fetch, book = await global.LanternStory.load(async p => (await real(p)).json());
  const list = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'story/files.json'), 'utf8'));
  const texts = {};
  const put = (at, row, fields) => { for (const f of fields) if (row && row[f]) texts[at + f] = 'SK ' + row[f]; };
  put('book/', book, ['title']);
  for (const s of book.stages) put('stages/' + s.number + '/', s, ['title', 'openingAlt']);
  for (const s of book.scenes){
    const at = 'scenes/' + s.id + '/';
    put(at, s, ['title', 'text', 'pictureAlt']);
    for (const i of s.inputs){ put(at + 'inputs/' + i.key + '/', i, ['prompt', 'default']); }
    for (const c of s.choices){
      put(at + 'choices/' + c.id + '/', c, ['text', 'lockedHint']);
      for (const o of ['result', 'triumph', 'cost', 'setback']) put(at + 'choices/' + c.id + '/' + o + '/', c[o], ['text']);
    }
  }
  for (const [name, fields] of [['classes', ['line', 'fit', 'skill']], ['items', ['name', 'text']], ['memories', ['line']],
    ['finds', ['text']], ['gear', ['name', 'text']]]) for (const x of book[name]) put(name + '/' + x.id + '/', x, fields);
  for (const s of book.shades) put('shades/' + s.stage + '/', s, ['name', 'pictureAlt', 'arrives', 'falls', 'fallPictureAlt']);
  for (const s of book.scenes) s.also.forEach((a, i) => put('scenes/' + s.id + '/also/' + i + '/', a, ['text']));
  book.progress.forEach((p, i) => put('progress/' + i + '/', p, ['pictureAlt']));
  put('finder/', book.finder, ['pictureAlt', 'line']);
  book.titles.forEach((t, i) => put('titles/' + i + '/', t, ['title']));
  book.kept.forEach((k, i) => put('kept/' + i + '/', k, ['label']));
  global.fetch = async url => {
    if (url === 'story/files.json') return { ok: true, json: async () => ({ files: list.files.filter(f => f.path !== 'story/sk/text.json').concat({ path: 'story/sk/text.json' }) }) };
    if (url === 'story/sk/text.json') return broken ? { ok: false } : { ok: true, json: async () => ({ v: 1, texts: texts }) };
    return real(url);
  };
  disk.data.delete('game'); disk.data.delete('local');
  navigator.languages = ['sk'];
  delete require.cache[require.resolve('../lantern-ui.js')];
  const fresh = require('../lantern-ui.js');
  const warn = console.warn;
  console.warn = () => {};
  fresh.use(host);
  fresh.open();
  const settle = async () => { for (let i = 0; i < 8; i++){ await fresh.settled(); await queue; await new Promise(r => setImmediate(r)); } };
  await settle();
  tap('begin'); await settle();
  console.warn = warn;
  if (broken){
    check('a Road text file that does not load: English', !!find('choose') && !shows('SK ') && langs() === 'en', langs() + text());
    broken = false;
    fresh.close(); await settle();
    fresh.open(); await settle();
    check('... it is asked for again the next time', shows('SK The Lantern Road'), text());
  }
  else {
    check('The Lantern Road in Slovak', shows('SK The Lantern Road') && !!find('choose') && langs() === 'sk' && shows('SK '), langs() + text());
    tap('stories'); await settle();
    check('... its card and the row', html().includes('lang="sk">SK The Lantern Road</p>') && langButtons().join() === '*,en,sk', text());
  }
  fresh.close(); await settle();
  global.fetch = real;
  delete navigator.languages;
}

// Content 2 of The Lantern Road, on the screen.
async function sagaScreens(){
  const ownWords = '<b>Tea & "books"</b>', long = 'x'.repeat(50);
  // The game stands at scene `id`; open: it is opened already.
  const stand = async (id, open, patch) => {
    disk.data.delete('game'); disk.data.delete('local');
    UI.close(); UI.open(); await idle();
    await press('begin');
    const book = UI.book();
    await change(g => {
      g.class = ['Mage', 0, 0];
      const s = L.storyOf(g, ROAD), stage = book.stages.find(x => x.scenes.includes(id));
      const walked = book.stages.flatMap(x => x.scenes).indexOf(id);
      Object.assign(s, { prologueWalked: 3, walked: walked, content: 2,
        open: open ? { scene: id, kind: 'road', seed: '1', answered: false } : null,
        shades: book.shades.filter(x => x.stage < stage.number).map(x => ({ stage: x.stage, health: 5, carried: 5, vow: null, fellBy: 'Read' })) });
      // a full day of work gives a spark
      g.days = [[20261224, 0, [['a', 'might'], ['b', 'wit'], ['c', 'might']]]];
      if (patch) patch(s, g);
      // Every finished task struck in this story, at no Shade.
      if (!g.strikes.length) g.strikes = g.days.flatMap(d => d[2].map(t => [d[0], t[0], [[1, '0', s.run]]]));
    });
    await reopen();
    if (open) await press('story');
    return book;
  };
  const alts = () => parse(dialog()).filter(e => e.tag === 'img');
  const image = name => alts().find(e => e.getAttribute('data-art') === name);
  const alt = name => image(name) ? image(name).getAttribute('alt') : null;
  h.tasks = []; h.rewards = []; h.events = []; h.yes = true;

  story.pictures = true;
  let book = await stand('s6_inn', false);
  const keptArt = () => [...(cached.get('lantern-art-v2') || new Map()).keys()].join();
  for (let i = 0; i < 200 && !keptArt().includes('art_map_saga_07'); i++) await new Promise(r => setTimeout(r, 10));
  check('the pictures of the next stage are here before it starts', keptArt().includes('art_map_saga_07') &&
    !keptArt().includes('art_map_saga_08') && !image('art_map_saga_07'), keptArt());
  story.pictures = false;
  check('a new stage opens with its map', alt('art_map_saga_06') === book.stages[5].openingAlt, html());
  await stand('s6_companion', false);
  check('... only its first scene', !image('art_map_saga_06') && shows(book.scenes.find(s => s.id === 's6_companion').title), text());

  // ---- additions and the own words
  h.tasks = [{ id: '1', type: 'habit', title: ownWords }, { id: '2', type: 'daily', title: long }, { id: '3', type: 'todo', title: 'Once' },
    { id: '4', type: 'habit', title: ownWords }, { id: '5', type: 'habit', title: long + ' other end' }].concat(Array.from({ length: 9 }, (x, i) => ({ id: 'n' + i, type: 'habit', title: 'Habit ' + i })));
  const scene = id => book.scenes.find(s => s.id === id);
  await stand('s6_companion', true);
  check('no addition without its memory', !shows(scene('s6_companion').also[0].text), text());
  const chipList = () => parse(dialog()).filter(e => e.getAttribute('data-act') === 'chip').map(e => e.getAttribute('data-text'));
  check('eight chips at most, each name once as it fits the field, no to-do', chipList().join('|') === [ownWords, 'x'.repeat(40), 0, 1, 2, 3, 4, 5].map(x => typeof x === 'number' ? 'Habit ' + x : x).join('|'), chipList());
  check('... real buttons in a named group', parse(dialog()).filter(e => e.getAttribute('data-act') === 'chip').every(e => e.tag === 'button') &&
    html().includes('role="group" aria-label="From your own list"') && shows('From your own list'), html());
  check('... a name is never HTML', !html().includes('<b>Tea') && shows(ownWords), html());
  await press('chip', e => e.getAttribute('data-text') === ownWords);
  check('a chip fills the field', typed().value === ownWords, typed().value);
  type('something else');
  await press('chip', e => e.getAttribute('data-text') === ownWords);
  check('... also over typed words', typed().value === ownWords, typed().value);
  await press('chip', e => e.getAttribute('data-text') === 'x'.repeat(40));
  check('... cut to the length of the field', typed().value === 'x'.repeat(40), typed().value);
  h.tasks = []; await stand('s6_companion', true, s => { s.memories = ['FOX']; });
  check('the addition stands below the scene', at(scene('s6_companion').also[0].text) > at(scene('s6_companion').text) &&
    at(scene('s6_companion').also[0].text) < at(scene('s6_companion').choices[0].text), text());
  check('without a list there are no chips', !find('chip') && !shows('From your own list'), text());
  h.tasks = [{ id: '1', type: 'habit', title: 'Read' }]; h.rewards = [{ title: 'Cinema' }, { title: ' ' }];
  await stand('s9_treat', true);
  check('a treat is picked from the rewards', chipList().join() === 'Cinema', chipList());

  // ---- the blocks below a scene
  await stand('s7_pack', true, s => { s.items = [book.items[0].id]; });
  check('what you carry', shows('What you carry') && shows(book.items[0].name) && alt(book.items[0].picture) === '', html());
  await stand('s7_map', true, (s, g) => { g.taskLinks = []; g.strikes = [[20261224, 'a', [[1, L.ref(ROAD, 1), 0]]]]; });
  const helping = shows('Your helpers');
  h.tasks = [{ id: 'a', type: 'habit', title: ownWords }];
  await reopen(); await press('story');
  check('your helpers', shows('Your helpers') && shows(ownWords) && !html().includes('<b>Tea'), text() + helping);
  await stand('s7_map', true, (s, g) => { g.strikes = [[20261224, '', [[1, '0', s.run]]]]; });
  check('... no empty block', !shows('Your helpers'), text());

  // ---- the ward
  await stand('s8_ward', true, s => { s.words = [['wardThen', 'I begin']]; });
  check('Your ward stands beside the bonus', text().includes('+1 (Your ward +1)'), text());
  await stand('s8_ward', true);
  check('... not without the word', !shows('Your ward'), text());

  // ---- pictures of the fallen, of memories and finds; the fox
  const fell = book.shades.find(s => s.stage === 1), found = book.finds[0];
  await stand('s6_inn', false, (s, g) => {
    s.memories = ['FOX', 'LAMP'];
    L.packOf(g, ROAD).finds = [[20261225, found.id]];
    g.days.push([20261225, 0, [['a', 'might'], ['b', 'wit'], ['c', 'might'], ['d', 'wit'], ['e', 'wit']]]);
  });
  check('the fox brings the find', alt('art_fox_finds') === book.finder.pictureAlt && shows(book.finder.line) && alt(found.picture) === '' &&
    shows(found.text), text());
  const line = book.finder.line;
  book.finder.line = 'It sits with {companion}.';
  await stand('s6_inn', false, (s, g) => {
    s.memories = ['FOX']; s.words = [['companion', 'Biscuit']];
    L.packOf(g, ROAD).finds = [[20261225, found.id]];
  });
  check('own words are filled into the line of the fox', shows('It sits with Biscuit.'), text());
  book.finder.line = line;
  await stand('s6_inn', false, (s, g) => {
    s.memories = ['FOX', 'LAMP'];
    L.packOf(g, ROAD).finds = [[20261225, found.id]];
    g.days.push([20261225, 0, [['a', 'might'], ['b', 'wit'], ['c', 'might'], ['d', 'wit'], ['e', 'wit']]]);
  });
  await press('hero');
  check('a memory has its small picture, without words', alt('art_memory_lamp') === '' && shows(book.memories.find(m => m.id === 'LAMP').line), html());
  await press('chronicle');
  check('the journal shows the fallen, the find and the village', alt(fell.fallPicture) === fell.fallPictureAlt && alt(found.picture) === '' &&
    alt('art_village_1') === book.progress[0].pictureAlt && shows('Finished tasks: 8') && !shows('Your road so far'), text());

  await stand('s6_inn', false, s => { s.memories = ['LAMP']; });
  check('no fox without its memory', !image('art_fox_finds'), html());

  // ---- the end
  await stand('s12_return', true, s => {
    s.words = [['companion', ownWords], ['kept', 'Walking'], ['treat', 'Cinema']];
    s.choices = [{ scene: 's11_breath', choice: 'b', tier: null, dice: null, bonus: 0, target: 0, skill: false, ally: null, at: NOW }];
  });
  check('the last scene shows the road so far', ['Your road so far', book.titles[1].title, 'Days on the road: 1', 'Finished tasks: 3', 'Shades that fell: 11',
    'Your small light', ownWords, 'What stays with you', 'Walking', 'Your promise to yourself', 'Cinema'].every(shows) && !html().includes('<b>Tea'), text());

  // ---- 'How this works' goes up when it unfolds
  disk.data.delete('game'); disk.data.delete('local');
  scrolled = [];
  await reopen();
  await press('howOpen');
  check('How this works scrolls up when it unfolds', scrolled.join() === 'howOpen' && shows('Hide how this works'), scrolled);
  await press('howOpen');
  check('... not when it folds', scrolled.join() === 'howOpen' && !shows('Hide how this works'), scrolled);
  scrolled = null;
  UI.close(); await idle();
}

// Every story has the tools of The Lantern Road: its own pictures, its own lines, its own count.
async function toolScreens(){
  const ID = 'moss-tools', mine = name => parse(dialog()).find(e => e.tag === 'img' && e.getAttribute('data-art') === name &&
    e.getAttribute('data-pack') === ID);
  await Packs.clear();
  disk.data.delete('game'); disk.data.delete('local');
  h.tasks = [{ id: 't1', type: 'habit', title: 'Read', streak: 0, done: false }]; h.rewards = []; h.events = []; h.yes = true;
  UI.close(); UI.open(); await idle();
  await press('stories');
  await add('good-tools');
  const book = Packs.books()[ID];
  check('a story with the tools of engine 2 installs', !!book && book.kept.length === 2, text());
  await press('play', of(ID));
  const row = (day, task, target) => [day, task, [[1, target, 0]]];
  await Store.change(x => {
    x.game.class = ['Mage', 0, 0];
    const p = L.packOf(x.game, ID), s = p.story;
    Object.assign(s, { prologueWalked: book.prologue.length, walked: book.stages[0].scenes.length, open: null, memories: ['LEAF', 'FROG'], items: ['leaf'],
      words: [['keepsake', 'Marble'], ['reward', 'Cocoa']],
      shades: [{ stage: 1, health: 5, carried: 5, vow: null, fellBy: 'Read' }] });
    p.finds = [[L.dayOf(Date.now(), x.game.zone[0]), 'pebble']];
    x.game.strikes = [row(20261201, 't1', '1'), row(20261202, 't1', '1'), row(20261203, 't1', ID + ':1'), row(20261204, 't1', ID + ':0'),
      row(20261204, 't2', ID + ':0')].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
    return x;
  });
  await idle(); await reopen();
  check('its own map opens the stage', !!mine('moss_map') && mine('moss_map').getAttribute('alt') === book.stages[1].openingAlt, html());
  await press('chronicle');
  check('three tasks of this story: its garden blooms', !!mine('moss_garden_1') && shows('Finished tasks: 3'), text());
  check('its own picture of the fallen', !!mine('moss_heap') && mine('moss_heap').getAttribute('alt') === book.shades[0].fallPictureAlt, html());
  await press('hero');
  check('its own small picture of a memory', !!mine('moss_leaf'), html());

  // Put away, tasks for another story, back again.
  await Packs.uninstall(ID); await idle();
  await Store.change(x => { x.game.strikes.push(row(20261205, 't1', '1'), row(20261206, 't1', '1')); return x; });
  await reopen();
  await press('stories'); await add('good-tools');
  if (find('play', of(ID))) await press('play', of(ID));
  await press('road'); await press('chronicle');
  check('back again: where it stood, the other tasks do not count', !!mine('moss_garden_1') && shows('Finished tasks: 3'), text());
  await Store.change(x => { L.storyOf(x.game, ID).walked = book.stages.flatMap(s => s.scenes).length; return x; });
  await reopen(); await press('chronicle');
  check('at the end its own lines with the saved words', ['Your road so far', 'Days on the road: 2', 'In your pocket', 'Marble', 'Good company', 'Cocoa'].every(shows) &&
    !shows('Your small light'), text());
  UI.close(); await idle();
  await Packs.clear();
}

async function storyScreens(){
  disk.data.delete('game'); disk.data.delete('local');
  h.tasks = [{ id: 't1', type: 'daily', title: 'Read', streak: 9, done: true }];
  h.events = [{ uid: 't1', ts: NOW - 1000, kind: 'complete', dir: 1, taskType: 'daily', taskId: 't1', taskTitle: 'Read', dev: 'me' }];
  h.yes = true; h.gold = 1000;
  UI.open(); await idle();
  check('Stories is there before the first game', !!find('begin') && !!find('stories'), text());
  await press('stories');
  escape();
  check('before the first game Back goes from the list to the welcome', UI.isOpen() && !!find('begin'), text());
  await press('stories');
  check('without a game The Lantern Road can be played', steps(ROAD).join() === 'Play this story: ' + LR && shows('Installed.') &&
    !shows('Stories use '), text());
  await press('play');
  check('Play makes the first game', stored() && tale().open.kind === 'prologue' && !!find('choose'), text());

  check('inside a story: its title, its four pages, and the way to all stories', /id="lt-title"[^>]*>The Lantern Road</.test(dialog().html) &&
    tabs() === 'road*,hero,gear,chronicle' && /class="lt-all" data-act="stories"[^>]*><span[^>]*>📚<\/span>All stories</.test(dialog().html), tabs() + text());
  for (const page of ['hero', 'gear', 'chronicle']){
    await press(page);
    check('the page that is open is marked: ' + page, tabs() === 'road,hero,gear,chronicle'.replace(page, page + '*') &&
      dialog().html.split('aria-current').length === 2, tabs());
  }
  await press('road', e => e.getAttribute('data-from') === 'top');
  check('Back from a page of the story leads to the story', tabs() === 'road*,hero,gear,chronicle' && !find('road', e => e.getAttribute('data-from') === 'top'), tabs());
  await press('stories');
  check('the list belongs to no story', />Stories<\/span><\/h2>/.test(dialog().html) && dialog().html.split('>Stories<').length === 2 &&
    tabs() === '' && !find('road') && !find('stories') && !!find('close') && !/lt-embers">\d/.test(dialog().html), text());
  escape();
  check('Back from the list closes to the tasks', !UI.isOpen());
  UI.open(); await idle(); await press('stories');
  check('the story that is played', shows('You are playing this story.') &&
    steps(ROAD).join() === ['Continue this story: ' + LR, 'Start again: ' + LR].join(), steps(ROAD));

  await press('fold', about(ROAD));
  check('About The Lantern Road, without Export', shows('A lantern, a river and a long road. Finished tasks give sparks, and sparks open new scenes.') &&
    shows('Comes with Questa.') && shows('generated with Google Gemini.') && !find('exportFile') && !shows('Version '), text());
  await press('fold', about(ROAD));
  manage(ROAD);   // About closed it, the next checks look inside

  // ---- a file
  check('the file choice', picker().tag === 'input' && picker().getAttribute('type') === 'file' && picker().getAttribute('hidden') === '' &&
    picker().getAttribute('accept') === '.questapack,application/zip,application/octet-stream');
  tap('file');
  check('the tap opens it at once', picker().clicked === 1, picker().clicked);
  const others = disk.data.get('game');
  offer('good-moss');
  check('while the file is read', shows('Checking the story...') && find('file').disabled && find('restart').disabled, text());
  await idle();
  check('the question about a new story', shows(MOSS) && shows('by Questa samples') && shows('A short climb up a mossy stair.') &&
    shows('For ages 0 and up') && shows('Licence: CC0') && shows('Size: 0.1 MB') && dialog().html.includes('>Install</button>') &&
    !shows('Careful:') && blobs.size === 1 && dialog().html.includes([...blobs][0]), text());
  await press('cancelFile');
  check('Cancel installs nothing and frees the cover', disk.data.get('game') === others && blobs.size === 0 && !!find('file') && !shows(MOSS));
  await pickFile('good-moss');
  keys.keydown({ key: 'Escape', preventDefault(){}, stopPropagation(){} });
  check('Escape leaves only the question', !!find('file') && !find('installFile') && blobs.size === 0, text());
  await pickFile('good-moss');
  tap('installFile'); tap('installFile'); await idle();   // a double tap
  check('installed, and The Lantern Road goes on', h.toasts.filter(t => t === 'Installed: ' + MOSS).length === 1 &&
    L.activePack(stored()) === ROAD && L.packOf(stored(), 'moss').on[0] === 1, h.toasts);
  check('the new story on the list', at('You are playing this story.') < at(MOSS) && shows('by Questa samples') && shows('Installed.') &&
    shows('Stories use 0.1 MB on this device.') &&
    steps('moss').join() === ['Play this story: ' + MOSS, 'Uninstall ' + MOSS, 'Forget this story: ' + MOSS].join(), text());
  await pictures();
  check('its cover and its accent', !!parse(dialog()).find(e => e.tag === 'img' && e.getAttribute('data-art') === 'cover' && of('moss')(e) &&
    /^blob:/.test(e.src)) && dialog().html.split('border-color:').length === 2 && dialog().html.includes('border-color:#5a7f3c'), dialog().html);
  await press('fold', about('moss'));
  check('About this story', find('fold', about('moss')).getAttribute('aria-expanded') === 'true' && shows('A short climb up a mossy stair.') &&
    shows('Version 1') && shows('Licence: CC0') && shows('For ages 0 and up') && shows('Size: 0.1 MB'), text());
  const exported = async meanwhile => {
    const links = [], make = document.createElement;
    document.createElement = tag => { const e = make(tag); if (tag === 'a') links.push(e); return e; };
    const before = new Set(blobs);
    tap('exportFile', of('moss'));
    if (meanwhile) meanwhile();
    await idle();
    document.createElement = make;
    for (const url of blobs) if (!before.has(url)) blobs.delete(url);   // freed after a minute
    return links;
  };
  check('Export says which story, and what is in the file', find('exportFile', of('moss')).getAttribute('aria-label') === 'Export this story: ' + MOSS &&
    shows('Makes a file to keep or to pass on. Your game is not in it.'), text());
  let links = await exported(() => check('one at a time', find('exportFile').disabled && find('play', of('moss')).disabled));
  check('Export downloads the package', links.length === 1 && links[0].download === 'moss-v1.questapack' && /^blob:/.test(links[0].href) &&
    links[0].clicked === 1 && last(h.toasts) === 'Download started. Check your Downloads folder.' && !find('exportFile').disabled, h.toasts);
  const mossFiles = cached.get('lantern-pack-moss-1'), coverKey = [...mossFiles.keys()].find(u => u.endsWith('/art/cover.webp')), cover = mossFiles.get(coverKey);
  mossFiles.set(coverKey, new Uint8Array(3));
  links = await exported();
  check('a damaged story is not exported', links.length === 0 &&
    last(h.toasts) === 'A file of this story is damaged. Install the story again, then export it.', h.toasts);
  mossFiles.set(coverKey, cover);
  await press('fold', about('moss'));
  check('the fold closes', !shows('Version 1'));
  tap('fold', e => of('moss')(e) && e.getAttribute('data-part') === 'manage');
  check('Manage says what each step means', !!find('uninstall', of('moss')) && shows('install it again and you go on where you stopped.') &&
    shows('If you install it again, it starts as new.') && shows('Your tasks, gold, level and other stories always stay as they are.'), text());
  tap('fold', e => of(ROAD)(e) && e.getAttribute('data-part') === 'manage');
  check('one part is open at a time', !find('uninstall', of('moss')) && !!find('restart', of(ROAD)) &&
    dialog().html.split('id="lt-means-restart"').length === 2, text());
  check('the built-in story can\'t be put away', !find('uninstall') && !find('forget'), text());
  tap('fold', e => of(ROAD)(e) && e.getAttribute('data-part') === 'manage');
  check('closed again', !find('restart') && !shows('from the beginning'));

  // ---- two stories, the words of a package, typed lines
  await press('road');
  await change(g => { tale(g).open = { scene: 's2_want', kind: 'road', seed: '7', answered: false }; });
  await press('story');
  type('for the road');
  await press('stories');
  h.toasts.length = 0;
  const syncs = h.synced;
  tap('play', of('moss')); tap('play', of('moss')); await idle();
  check('Play asks nothing and opens the text of the story', L.activePack(stored()) === 'moss' && h.toasts.length === 0 && h.synced > syncs &&
    /id="lt-title"[^>]*>The Moss Stair</.test(dialog().html) && tale().open.scene === 'p1' && !!find('choose') && !!typed(), text());
  await press('stories');
  tap('play', of('moss')); UI.open('hero'); await idle();
  check('who leaves the page meanwhile is not called back', dialog().html.includes('class="lt-hero"') && !find('choose'), text());
  await press('stories');
  await press('play', of('moss'));
  check('Continue goes back to the same scene', tale().open.scene === 'p1' && !!find('choose') && h.toasts.length === 0, text());
  await change(g => { tale(g).prologueWalked = 1; tale(g).open = null; });
  await press('stories'); await press('play', of('moss'));
  check('then to the class', shows('Who sets out?') && !find('open') && tale().open === null, text());
  await change(g => { g.class = ['wanderer', 0, 0]; });
  const purse = L.balance(stored());
  await press('stories'); await press('play', of('moss'));
  check('a scene that costs one is never opened by Continue', purse > 0 && L.balance(stored()) === purse && tale().open === null &&
    !!find('open') && !find('choose'), text());
  await change(g => { g.class = ['', 0, 0]; tale(g).prologueWalked = 0; tale(g).shades = []; });
  check('the words of the package', shows('Your tasks light this stair') && shows('Every stage has a sleeper in the way.') &&
    shows('They also give sparks, and a spark opens the next scene.') && /\d+ sparks?\n/.test(text()) &&
    !/ember|spore|lantern|Shade|road/i.test(text()), text());
  check('without the lantern', /lt-embers">\d+ sparks?</.test(dialog().html) && shows('Next spark: 3 more tasks.'), text());
  await change(g => { g.class = ['wanderer', 0, 0]; tale(g).prologueWalked = 1; tale(g).spent = L.balance(g); });
  check('nothing to spend: for the next one; the class of the hero is not asked again', !shows('Who sets out?') && shows('Finish 3 more different tasks today for the next spark.'), text());
  await change(g => { tale(g).prologueWalked = 0; tale(g).spent = 0; });
  await press('open');
  check('its first scene asks for a word', tale().open.scene === 'p1' && !!typed(), text());
  type('a button');
  await reopen(); await press('story');
  check('typed words of the package stay', typed().getAttribute('value') === 'a button');
  await press('stories');
  await press('play', of(ROAD));
  check('and so do those of the other story', typed().getAttribute('value') === 'for the road', dialog().html);
  await press('stories');
  await add('good-html-text');
  await press('play', of('moss-html'));
  check('a scene with the same id has its own words', tale().open.scene === 'p1' && typed().getAttribute('value') !== 'a button');
  check('hostile text is shown as text', !/<img src=x/.test(dialog().html), dialog().html);
  type('html word');
  await press('stories');
  check('also on the stories page', !/<img src=x/.test(dialog().html));
  await press('fold', about('moss-html'));
  check('and in the fold', shows('<img src=x onerror=alert(1)>') && !/<img src=x/.test(dialog().html), dialog().html);
  await pickFile('good-html-text');
  check('and in the question to install again', shows('<img src=x onerror=alert(1)>') && !/<img src=x/.test(dialog().html) &&
    dialog().html.includes('>Install again</button>'), dialog().html);
  h.toasts.length = 0;
  await press('installFile');
  check('a repair', last(h.toasts) === 'Installed: ' + Packs.info('moss-html').manifest.title && L.activePack(stored()) === 'moss-html', h.toasts);

  // A button of a story that is not played any more.
  await press('play', of('moss'));
  check('the first words are still there', typed().getAttribute('value') === 'a button');
  const old = find('choose', e => !e.disabled);
  await Store.activate('moss-html');
  dialog().listeners.click({ target: old }); await idle();
  check('a tap on the scene of another story plays nothing', tale(stored()).choices.length === 0 &&
    L.storyOf(stored(), 'moss').choices.length === 0);
  check('another story by a sync leaves the scene', !find('choose') && !!find('stories'), text());
  await press('stories');
  await press('play', of('moss'));
  await press('choose', e => !e.disabled);
  check('the word is stored with its own story', L.storyOf(stored(), 'moss').words.some(w => w[1] === 'a button') &&
    L.storyOf(stored(), 'moss-html').words.length === 0 && L.storyOf(stored(), 'moss').dev === 'me', JSON.stringify(tale().words));

  // ---- gear of two stories with the same ids
  const fell = g => { tale(g).open = null; tale(g).prologueWalked = 1; tale(g).shades = [{ stage: 1, health: 10, carried: 0, vow: null, fellBy: 'Read' }]; };
  // What is offered follows from the id of the game: with this one both stories offer an item of the same id.
  await change(g => { g.gameId = 'g1'; fell(g); });
  await press('road');
  check('the pick of a package', find('take').getAttribute('data-pack') === 'moss' && /^moss:/.test(find('take').getAttribute('data-id')), dialog().html);
  const stale = find('take');
  await Store.activate('moss-html'); await change(fell);
  dialog().listeners.click({ target: stale }); await idle();
  check('a pick of another story takes nothing', gearOf('moss').length === 0 && gearOf('moss-html').length === 0);
  await press('take');
  const twin = gearOf('moss-html')[0][0];
  await press('stories');
  await press('play', of('moss'));
  await press('take', e => e.getAttribute('data-id') === 'moss:' + twin);
  check('equal ids of two stories stay apart', gearOf('moss')[0][0] === twin && gearOf('moss-html').length === 1);
  await press('gear');
  check('gear of another story names it', text().split('From ' + MOSS).length === 2 && !shows('From ' + LR), text());
  check('a package has its own drawing', dialog().html.includes('class="lt-hero"') && !/<img src=x/.test(dialog().html));
  await press('shopOpen');
  h.paid.length = 0;
  const its = e => /^moss:/.test(e.getAttribute('data-id')), wanted = find('buy', its).getAttribute('data-id');
  await press('buy', its);
  check('gear of a package for gold', h.paid.length === 1 && h.paid[0].effect === 'Gear for ' + MOSS && /^moss:/.test(wanted) &&
    gearOf('moss').some(r => 'moss:' + r[0] === wanted), JSON.stringify(h.paid));
  await press('road');
  await press('chronicle');
  check('the chronicle has the words too', !/ember|spore|lantern|Shade|road/i.test(text()), text());

  await press('road');
  const middle = disk.data.get('game');
  await change(g => { tale(g).walked = 4; });
  check('the end of a package without words of its own', shows('The stair goes on') && !find('open'), text());
  disk.data.set('game', middle);

  // ---- questions
  await press('stories');
  const was = () => disk.data.get('game');
  let kept = was();
  await answer([false], 'restart', of('moss'));
  check('Start again asks', h.questions.join('|') === 'Start ' + MOSS + ' again from the beginning?,Gear and finds stay. Sparks you spent ' +
    'stay spent. This can\'t be undone.,Start again' && was() === kept, h.questions);
  const gearNow = gearOf('moss').length;
  h.synced = 0;
  await answer([true], 'restart', of('moss'));
  check('Start again', tale().choices.length === 0 && tale().prologueWalked === 0 && gearOf('moss').length === gearNow && h.synced > 0 &&
    shows('You are playing this story.'), JSON.stringify(tale()));
  kept = was();
  await answer([false], 'uninstall', of('moss'));
  check('Uninstall asks', h.questions.join('|') === 'Uninstall ' + MOSS + '?,The story and its gear go from all your devices.\n\nYour place, ' +
    'gear and finds are remembered. They come back when you install it again.,Uninstall' && was() === kept, h.questions);
  tap('uninstall', of('moss')); tap('uninstall', of('moss')); await idle();
  check('uninstalled and remembered', L.packOf(stored(), 'moss').on[0] === 0 && shows('Uninstalled. Your place and gear are remembered.') &&
    steps('moss').join() === ['Install again: ' + MOSS, 'Forget this story: ' + MOSS].join() && Packs.info('moss') === null, text());
  check('the uninstalled one is last', at(MOSS) > at('Installed.'));
  await press('road');
  check('no story chosen', shows('No story chosen') && shows('Your tasks still bring sparks, but nothing strikes until you choose a story.') &&
    dialog().html.includes('>Choose a story</button>') && shows('Today') && /id="lt-title"[^>]*>Stories</.test(dialog().html) && !find('open'), text());
  await press('hero'); check('the hero page without a story', shows('Virtues'), text());
  await press('gear'); check('the gear page without a story', shows('Worn and carried') || shows('Your gear on a roll'), text());
  await press('chronicle'); check('the chronicle without a story', shows('Chronicle') && !shows('could not'), text());
  await press('road');
  await press('stories', e => e.getAttribute('data-from') === 'road');
  tap('file', of('moss'));
  check('Install again opens the file choice', picker().clicked === 1, picker().clicked);
  await add('good-moss');
  check('back with its gear, and played at once', L.activePack(stored()) === 'moss' && gearOf('moss').length === gearNow &&
    shows('You are playing this story.'), text());

  // ---- update and the messages
  await pickFile('good-moss-v2');
  check('the question about an update', dialog().html.includes('>Update to version 2</button>'), text());
  await press('installFile');
  await press('fold', about('moss'));
  check('updated', shows('Version 2') && L.activePack(stored()) === 'moss', text());
  const says = async (name, words, code) => {
    await pickFile(name);
    check('message ' + code + ' of ' + name, shows(words) && new RegExp('\\n' + code + '( [^\\n]+)?\\n').test(text()) && !find('installFile') &&
      !find('file').disabled, text().slice(0, 900));
  };
  const damaged = 'This story package is damaged. Try to download it again.';
  const noPackage = 'This file is not a story package, or it is damaged. Try to download it again.';
  kept = was();
  await says('good-moss', 'You already have a newer version of this story.', 'E_OLDER');
  await says('moss-v3-gear-gone', 'This version does not fit the one you have: parts of the story are missing. Your story was not changed.', 'E_REMOVED');
  await says('zip-cut', noPackage, 'E_ZIP');
  await says('zip-deflated', noPackage, 'E_ZIP_PACKED');
  await says('no-manifest', noPackage, 'E_NO_MANIFEST');
  await says('newer-engine', 'This story needs a newer Questa. Update the app first.', 'E_NEWER');
  await says('hash-byte', damaged, 'E_HASH');
  await says('files-missing', damaged, 'E_FILES');
  await says('shape-unknown-field', 'There is a mistake in this story package. Tell the author.', 'E_[A-Z_]+');
  picker().files = [{ size: 60 * 1024 * 1024 + 1, arrayBuffer: async () => { throw new Error('read'); } }];
  picker().listeners.change(); await idle();
  check('message E_TOO_BIG', shows('This file is too big. A story can have up to 60 MB.') && shows('E_TOO_BIG'), text());
  const realCheck = Packs.check;
  const wrong = { E_SAME: 'This is a different file with the same version number. Ask the author for a new version.',
    E_SPACE: 'There is not enough space on this device.', E_PICTURE: 'A picture in this story can\'t be shown. Tell the author.',
    E_STORE: 'Questa can\'t keep story files on this device now.', E_GAME: FAILED,
    constructor: 'There is a mistake in this story package. Tell the author.' };
  for (const code of Object.keys(wrong)){
    Packs.check = async () => ({ ok: false, code: code, path: 'art/<b>.webp' });
    await pickFile('good-moss');
    check('message ' + code, shows(wrong[code]) && shows(code + ' art/<b>.webp') && !dialog().html.includes('<b>'), text());
  }
  Packs.check = async () => { throw new Error('x'); };
  h.toasts.length = 0;
  await pickFile('good-moss');
  check('a check that breaks says so', h.toasts.join() === FAILED && !find('file').disabled && !shows('Checking'), h.toasts);
  Packs.check = realCheck;
  check('no message changed the game', was() === kept);
  await press('road'); await press('stories');
  check('a message is gone after leaving the page', !shows('E_GAME'));
  await pickFile('good-moss-v3');
  disk.failWrite = true; await press('installFile'); disk.failWrite = false;
  check('a failed install says so', !!parse(dialog()).length && /role="alert"/.test(dialog().html) && !find('installFile') && was() === kept, text());

  // ---- a big file takes a while: taps get an answer, and a failure is told after closing and opening again
  h.toasts.length = 0;
  let done;
  Packs.check = () => new Promise(resolve => { done = () => resolve({ ok: false, code: 'E_ZIP', path: '' }); });
  offer('good-moss'); await flush();
  toStory(); tap('open');
  check('a tap during the check is answered', h.toasts.join() === 'One moment, a story file is being read.', h.toasts);
  done(); await idle();
  Packs.check = realCheck;
  await press('stories'); await pickFile('good-moss-v3');
  const realInstall = Packs.install;
  Packs.install = () => new Promise(resolve => { done = () => resolve({ ok: false, code: 'E_SPACE', path: '' }); });
  h.toasts.length = 0;
  tap('installFile'); await flush();
  UI.close(); UI.open('stories'); await flush();
  const off = !find('file') || find('file').disabled;
  done(); await idle(); await flush();
  Packs.install = realInstall;
  check('an install that fails after reopening is told', off && h.toasts.join() === FAILED && !find('file').disabled, [off, h.toasts]);

  // ---- steps that fail, and a sync in between
  h.toasts.length = 0;
  disk.failWrite = true; await press('uninstall', of('moss')); disk.failWrite = false;
  check('a failed step says so', h.toasts.join() === FAILED && was() === kept && !find('uninstall', of('moss')).disabled, h.toasts);
  h.toasts.length = 0;
  h.meanwhile = () => Store.restart('moss');
  await press('forget', of('moss'));
  check('a story that changed under the question is not forgotten', L.storyOf(stored(), 'moss') !== null && h.toasts.join() === FAILED, h.toasts);

  // ---- forget
  kept = was();
  await answer([false], 'forget', of('moss'));
  check('the first No keeps the story', h.questions.length === 1 && h.questions[0].join('|') === 'Forget ' + MOSS + '?|This deletes the story, your ' +
    'place, its gear and your finds on all your devices. If you install it again, it starts as new.\n\nYour tasks, gold, level and other ' +
    'stories stay. Sparks you spent stay spent. A copy of the present game is kept first.|Forget' &&
    was() === kept, h.questions);
  await answer([true, false], 'forget', of('moss'));
  check('the second No too', h.questions.length === 2 && h.questions[1].join('|') === 'Really forget ' + MOSS + '?|Installing it again will not bring your place, gear or ' +
    'finds back.|Yes, forget it' &&
    was() === kept, h.questions);
  await answer([true, true], 'forget', of('moss'));
  check('a forgotten package is not listed', !parse(dialog()).some(of('moss')) && L.packOf(stored(), 'moss').story === null && !find('forget', of('moss')), text());

  // ---- The Lantern Road can go and come back
  await change(g => { L.packOf(g, ROAD).on[0] = 0; });   // put away with an older Questa
  check('put away before, it can only come back', steps(ROAD).join() === 'Install again: ' + LR, steps(ROAD));
  await Packs.forget(ROAD); await idle();
  check('The Lantern Road is always listed', shows('Not installed.') && steps(ROAD).join() === 'Install: ' + LR, text());
  h.toasts.length = 0;
  const clicked = picker().clicked;
  await press('installRoad');
  check('it needs no file', L.packOf(stored(), ROAD).on[0] === 1 && picker().clicked === clicked && h.toasts.join() === 'Installed: ' + LR, text());

  // ---- another author under the same name
  await change(g => { const p = L.packOf(g, 'moss-html'); p.name[2] = 'So<b>mebody'; });
  await pickFile('good-html-text');
  check('another author is told first', shows('Careful: the story you had under this name was by So<b>mebody. This one is by ' +
    Packs.info('moss-html').manifest.author + '.') && at('Careful:') < at('For ages') && !dialog().html.includes('<b>'), text());
  await press('cancelFile');
  await change(g => { L.packOf(g, 'moss-html').name[2] = Packs.info('moss-html').manifest.author; });
  await pickFile('good-html-text');
  const plain = !shows('Careful:');
  const other = stored(); L.packOf(other, 'moss-html').name[2] = 'Late'; disk.data.set('game', L.canon(other));   // not redrawn yet
  h.toasts.length = 0;
  await press('installFile');
  check('an author that came with a sync is told too', plain && shows('was by Late.') && !!find('installFile') && h.toasts.length === 0, text());
  await press('installFile');
  check('then the yes counts', h.toasts.length === 1 && !find('installFile'), h.toasts);

  // ---- odd ids
  await add('good-odd-ids');
  check('a package called constructor', steps('constructor').length === 3, text());
  await press('play', of('constructor'));
  await press('choose', e => !e.disabled);
  check('it can be played', L.storyOf(stored(), 'constructor').choices.length === 1, text());
  await change(fell);
  await press('road');
  await press('take', e => e.getAttribute('data-id') === 'constructor:constructor' || e.getAttribute('data-id') === 'constructor:toString');
  await press('gear');
  check('and its gear is worn', gearOf('constructor').length === 1 && !!find('takeOff'), text());
  await press('stories');
  await add('good-gear-body');
  await press('play', of('moss-body'));
  const drawn = () => (/<svg class="lt-hero"[\s\S]*?<\/svg>/.exec(dialog().html) || [''])[0];
  await press('gear');
  const bare = drawn();
  await change(g => { L.packOf(g, 'moss-body').gear = [['body', 'might', 1, NOW, 0]]; g.hero = g.hero.filter(r => !/:/.test(r[1])); });
  check('gear called body leaves the body of the hero', bare.includes('M0 0L1 1') && drawn().includes('M0 0L1 1') && shows('From '
    + Packs.info('constructor').manifest.title), drawn());

  // ---- files that are not here, or too old
  await change(g => { L.packOf(g, 'moss-body').story.content = 9; });
  await press('road');
  const name = Packs.info('moss-body').manifest.title;
  check('the card for an old version', shows(name + ' needs its newer version') && dialog().html.includes('>Go to your stories</button>') &&
    shows('You have already read on with a newer version of this story. Install that one here to go on.') && shows('Today'), text());
  await press('stories', e => e.getAttribute('data-from') === 'road');
  check('its buttons', steps('moss-body').join() === ['Install the newer version: ' + name, 'Uninstall ' + name, 'Forget this story: ' + name].join() &&
    shows('You have already read on with a newer version of this story.'), steps('moss-body'));
  const realInfo = Packs.info, realBooks = Packs.books;
  Packs.info = id => id === 'moss-body' ? null : realInfo(id);
  Packs.books = () => { const b = Object.assign({}, realBooks()); delete b['moss-body']; return b; };
  await reopen();
  check('the card without files', shows(name + ' is not on this device') && shows('Your tasks still count. Install the story here to read on.') &&
    dialog().html.includes('>Go to your stories</button>') && shows('Today'), text());
  await press('stories', e => e.getAttribute('data-from') === 'road');
  check('and its buttons', shows('Its files are not on this device.') && steps('moss-body').join() ===
    ['Install here: ' + name, 'Uninstall ' + name, 'Forget this story: ' + name].join(), steps('moss-body'));
  await change(g => { L.packOf(g, 'moss-body').name = [0, '', '']; });
  check('a story without a name', shows('This story'), text());
  Packs.info = realInfo; Packs.books = realBooks;

  // ---- pictures
  const realPicture = Packs.picture;
  Packs.picture = async () => null;
  await reopen(); await press('stories');
  check('a picture that can\'t be read leaves no gap', parse(dialog()).filter(e => e.tag === 'img' && !of(ROAD)(e)).every(e => e.hidden) &&
    /\.lt-pic\[hidden\]\{display:none\}/.test(head.children[0].textContent));
  Packs.picture = realPicture;
  await reopen(); await press('stories'); await pictures();
  const shown = blobs.size;
  UI.close(); await idle();
  check('closing frees the pictures', shown > 0 && blobs.size === 0, shown + '/' + blobs.size);
  UI.open(); await idle(); await press('stories'); await pictures();
  check('and the next time they are read again', blobs.size === shown && body.children.length === 2, blobs.size);
  offer('good-moss');
  UI.close(); await idle();
  check('closing while a file is read leaves nothing', blobs.size === 0 && body.children.length === 0);
  await Store.activate(ROAD);
}

(async () => {
  UI.open();
  check('loading says the lantern is being lit', shows('The lantern is being lit...'));
  await idle();
  check('no game yet: first what it is for, then Begin; the rules are folded', shows('Your tasks can light a road') &&
    shows('It begins with three short scenes.') && !!find('begin') && !shows('Your tasks light this road'), text());
  await press('howOpen');
  check('the rules unfold, without a second welcome', shows('Your tasks light this road') &&
    text().split('Your tasks can light a road').length === 2, text());
  await press('howOpen');
  check('and fold again', !shows('Your tasks light this road'), text());
  await press('howOpen');   // left open: Begin folds it
  check('one style element', head.children.length === 1);

  h.tasks = [{ id: 't1', type: 'daily', title: 'Read <b> & "rest"', streak: 9, done: true },
    { id: 't2', type: 'habit', title: 'Walk', up: true }, { id: 't3', type: 'habit', title: 'Water', up: true }];
  h.events = ['t1', 't2', 't3'].map(id => ({ uid: id, ts: NOW - 1000, kind: id === 't1' ? 'complete' : 'habitTap', dir: 1,
    taskType: id === 't1' ? 'daily' : 'habit', taskId: id, taskTitle: id, dev: 'me' }));

  tap('begin'); tap('begin');   // a double tap
  await idle();
  check('Begin makes the game and opens the first scene', tale().open && tale().open.kind === 'prologue' &&
    !!find('choose'), text());
  check('a double tap acts once', tale().at === NOW && h.synced === 1, h.synced);
  check('an action is noted and a sync asked', tale().dev === 'me' && h.synced >= 1);

  const between = [];   // the road page between two scenes of the prologue
  let guard = 0;
  while (guard++ < 30){
    if (find('open') && !shows('Who sets out?')) between.push({ rules: shows('Your tasks light this road') || shows('Your tasks can light a road'), begin: !!find('open', e => dialog().html.includes('>Begin</button>')), walked: tale().prologueWalked });
    if (find('choose')) await press('choose', e => !e.disabled);
    else if (find('finish')) await press('finish');
    else if (find('open')) await press('open');
    else break;
    if (!stored().class[0] && find('story')) break;
  }
  const later = between.filter(b => b.walked > 0);
  check('the welcome, the rules and Begin do not come back under each scene', later.length > 0 && later.every(b => !b.rules && !b.begin), JSON.stringify(between));
  check('the prologue ends at the class choice', !!find('story') && shows('Who sets out?'), text());
  await press('howOpen');
  check('how this works has the welcome and the rules again', ['Your tasks can light a road', 'Your tasks light this road']
    .every(t => text().split(t).length === 2), text());
  await press('howOpen');
  await press('story');
  check('class page lists classes', !!find('pick') && !!find('class'), text());
  await press('pick');
  await press('class');
  check('class chosen', !!stored().class[0], text());

  guard = 0;
  while (guard++ < 10 && !(tale().open && tale().open.kind === 'road')){
    if (find('open')) await press('open');
    else if (find('story')) await press('story');
    else if (find('choose')) await press('choose', e => !e.disabled);
    else if (find('finish')) await press('finish');
    else break;
  }
  check('a short play reaches the first road scene', tale().open && tale().open.kind === 'road', text());
  check('the road scene cost one ember', tale().spent === 1);
  await press('choose', e => !e.disabled);
  check('the result is shown', !!find('finish') && shows('You chose: '), text());
  await press('road'); await press('story');
  await press('finish');
  check('to the road again, with the Shade and today', tale().walked === 1 && shows('Today') &&
    shows('It guards the last scene of this stage.'), text());

  await press('hero');
  check('hero page', shows('Virtues') && shows('Your habits and dailies') && shows('Your tags'), text());
  check('task titles are escaped', dialog().html.includes('Read &lt;b&gt; &amp; &quot;rest&quot;') && !dialog().html.includes('<b>'));
  const played = tale().at;
  await press('expand', e => e.getAttribute('data-kind') === 'task');
  await press('linkTask', e => e.getAttribute('data-virtue') === 'wit');
  check('a task is linked to a virtue', stored().taskLinks[0][1] === 'wit' && shows('Feeds Wit'));
  check('a link does not move story.at', tale().at === played);
  await press('chronicle');
  check('chronicle page', shows('Chronicle') && shows('You chose: '));
  keys.keydown({ key: 'Escape', preventDefault(){}, stopPropagation(){} });
  check('Escape goes to the story first', UI.isOpen() && shows('Today'));

  // typed text, a ticked box and a redraw, on a scene that asks for a word
  await press('road', e => e.getAttribute('data-from') === 'top') .catch(() => {});
  await Store.change(x => { tale(x.game).open = { scene: 's2_want', kind: 'road', seed: '7', answered: false }; return x; });
  await idle();
  await press('story');
  const field = () => parse(dialog()).find(e => e.getAttribute('data-draft') !== null);
  const box = () => parse(dialog()).find(e => e.getAttribute('data-boost') === 'skill');
  const input = field();
  input.value = 'A<&"b';
  dialog().listeners.input({ target: input });
  const tick = box();
  if (tick){ tick.checked = true; dialog().listeners.input({ target: tick }); }
  await local({ lastError: 'No <network> & "none"' });
  check('typed text survives a redraw', field().getAttribute('value') === 'A<&"b', dialog().html);
  check('a ticked box survives a redraw', !!box() && box().checked, dialog().html);
  check('lastError is shown and escaped', dialog().html.includes('No &lt;network&gt; &amp; &quot;none&quot;'));
  await local({ lastError: '' });
  await press('choose', e => !e.disabled);
  check('the typed word is stored as typed', tale().words.some(w => w[1] === 'A<&"b'), JSON.stringify(tale().words));
  check('story text with the word is escaped', !dialog().html.includes('A<&'));
  await press('road'); await press('story');
  await press('finish');

  await local({ continued: true });
  check('continued is shown', shows('Your story continued from your other device'), text());
  check('continued is cleared in storage', disk.data.get('local').continued === false);
  await reopen();
  check('continued is shown once', !shows('Your story continued from your other device'));

  await local({ newer: true, newerThan: 2 });
  check('newer asks to update', shows('Update Questa to continue the game here') && !find('open'), text());
  await local({ newer: false });
  const good = disk.data.get('game');
  disk.data.set('game', '{');
  await reopen();
  check('damaged says so', shows('The game on this device could not be read.'), text());
  disk.data.set('game', good);

  // ------------------------------------------------------------ comeback
  const game = async patch => { await Store.change(x => { patch(x.game, x.local); return x; }); await idle(); };
  const last = () => tale().choices[tale().choices.length - 1];
  await reopen();
  await game((g, l) => { tale(g).open = null; g.comeback = [NOW - 500, 0]; });
  check('a fall offers the comeback scene', !!find('open') && shows('Read'), text());
  await press('open');
  check('the comeback opening is noted', tale().open.kind === 'comeback' &&
    disk.data.get('local').comebackOpen[1] === NOW - 500, JSON.stringify(disk.data.get('local').comebackOpen));
  await game(g => { g.comeback[0] = NOW - 100; });   // a second fall while the scene is open
  for (let i = 0; i < 3 && find('choose'); i++) await press('choose', e => !e.disabled);
  await press('road'); await press('story');
  await press('finish');
  check('a second fall during the scene still waits', stored().comeback[1] === NOW - 500 &&
    disk.data.get('local').comebackOpen === null && !!find('open') && shows('Read'), JSON.stringify(stored().comeback));
  await press('open');
  await press('choose', e => !e.disabled);
  await press('road'); await press('story');
  await press('finish');
  check('the comeback ends', stored().comeback[1] === NOW - 100 && tale().open === null, JSON.stringify(stored().comeback));

  // ------------------------------------------------------------ vow
  const vowOf = () => tale().shades.find(s => s.stage === 1).vow;
  const id = v => e => e.getAttribute('data-id') === v;
  await game(g => { tale(g).shades.forEach(s => { s.vow = null; s.fellBy = null; }); });
  await press('vowOpen');
  check('This one waits for a pick', find('vow').disabled, dialog().html);
  await press('vowPick', id('t2'));
  check('a picked task is marked without brackets', find('vowPick', id('t2')).getAttribute('aria-pressed') === 'true' && !shows('[Walk]'), text());
  await press('vow');
  check('the vow is set', vowOf() && vowOf()[0] === 't2' && shows('Your chosen task: Walk. It strikes double.'), text());
  check('a standing vow offers no new one', !find('vowOpen'), text());
  h.tasks[1].difficulty = 'log';
  await reopen();
  check('a task that can no longer strike frees the vow', !!find('vowOpen') && !shows('Your chosen task:'), text());
  await press('vowOpen');
  check('the log habit is not offered', !find('vowPick', id('t2')));
  await press('vowPick', id('t3'));
  await press('vow');
  check('a new vow replaces it', vowOf()[0] === 't3' && shows('Your chosen task: Water.'), text());

  // ------------------------------------------------------------ links
  h.tags = [{ id: 'g1', name: 'He<alth>' }];
  const tag = e => e.getAttribute('data-kind') === 'tag';
  const virtue = v => e => e.getAttribute('data-virtue') === v;
  await press('hero');
  await press('expand', tag);
  await press('linkTag', virtue('heart'));
  check('a tag is linked', stored().links[0][1] === 'heart' && shows('Feeds Heart') && shows('He<alth>'), text());
  check('the picked virtue is a pressed button without brackets', find('linkTag', virtue('heart')).getAttribute('aria-pressed') === 'true' &&
    find('linkTag', virtue('wit')).getAttribute('aria-pressed') === 'false' && !shows('[Heart]'), dialog().html);
  const sheet = head.children[0].textContent;
  check('a pressed button is filled, and marked without colour', /\.lt-btn\[aria-pressed=true\]\{[^}]*background:var\(--panel2\);border-color:var\(--accent\)/.test(sheet) &&
    /\.lt-btn\[aria-pressed=true\]::before\{content:/.test(sheet));
  h.tasks[2].tags = ['g1']; await reopen(); await press('hero');
  check('a task names the virtue of its tag', /Water\n+Feeds Heart by its tag/.test(text()), text());
  h.tasks[2].tags = ['He<alth>']; await reopen(); await press('hero');
  check('also with the tag held by name', /Water\n+Feeds Heart by its tag/.test(text()), text());
  delete h.tasks[2].tags; await press('expand', tag);
  await press('linkTag', virtue(''));
  check('a tag is unlinked', stored().links[0][1] === '' && shows('Not linked'), text());
  await press('expand', tag);
  await press('expand', e => e.getAttribute('data-kind') === 'task' && e.getAttribute('data-id') === 't1');
  await press('linkTask', virtue(''));
  check('a task is unlinked', stored().taskLinks[0][1] === '' && !shows('Feeds Wit'), text());

  // ------------------------------------------------------------ Back button
  check('open game has one history entry', hist.at === 1, hist.at);
  hist.back(); await idle();
  check('Back from a sub page goes to the road', UI.isOpen() && shows('Today') && hist.at === 1, hist.at);
  hist.back(); await idle();
  check('Back on the road closes', !UI.isOpen() && hist.at === 0, hist.at);
  UI.open(); await idle();
  tap('close'); UI.open(); await idle();
  check('close and open at once keeps one entry', UI.isOpen() && hist.at === 1, hist.at);
  tap('close'); await idle();
  check('the close button drops the entry', !UI.isOpen() && hist.at === 0, hist.at);
  UI.open(); await idle();

  // ------------------------------------------------------------ class skill and ally
  const road = seed => game(g => {
    tale(g).open = { scene: 's1_lamp', kind: 'road', seed: seed, answered: false };
    tale(g).skillUsedStage = 0; tale(g).allyUsedStage = 0; tale(g).shades.forEach(s => { s.vow = null; });
  });
  const boost = which => parse(dialog()).find(e => e.getAttribute('data-boost') === which && e.getAttribute('data-id') === 's1_lamp/b');
  const setBox = async (which, on) => { const e = boost(which); e.checked = on; dialog().listeners.input({ target: e }); await idle(); };
  h.tasks[0].streak = 9;
  await road('3');
  await press('story');
  check('the ally row is shown and ticked', shows(h.tasks[0].title + ' stands with you: +1') && boost('ally').checked, text());
  check('the skill row is not ticked', !!boost('skill') && !boost('skill').checked);
  await setBox('skill', true);
  await press('choose', id('b'));
  check('a roll with skill and ally', last().skill === true && last().ally === h.tasks[0].title &&
    tale().skillUsedStage === 1 && tale().allyUsedStage === 1 && shows(' stood with you: +1'), JSON.stringify(last()));
  await press('road'); await press('story');
  await press('finish');

  await road('4');
  await press('story');
  await setBox('skill', false);
  await setBox('ally', false);
  await press('choose', id('b'));
  check('unticked: no skill, no ally', last().skill === false && last().ally === null && tale().allyUsedStage === 0,
    JSON.stringify(last()));
  await press('road'); await press('story');
  await press('finish');

  await road('5');
  await press('story');
  await setBox('ally', true);
  const before = tale().choices.length;
  h.tasks[0].title = 'Another';   // no redraw in between
  await press('choose', id('b'));
  check('a changed ally rolls nothing', tale().choices.length === before && !tale().open.answered);
  check('the new ally is shown', shows('Another stands with you'), text());
  await press('choose', id('b'));
  check('then the roll uses the new ally', last().ally === 'Another', JSON.stringify(last()));
  await press('road'); await press('story');
  await press('finish');
  await game(g => { tale(g).open = null; });

  keys.keydown({ key: 'Escape', preventDefault(){}, stopPropagation(){} });
  check('Escape closes and gives the focus back', !UI.isOpen() && document.activeElement === body && body.children.length === 0);

  disk.dbs.forEach(db => db.onversionchange && db.onversionchange());
  disk.blocked = true;
  UI.open();
  await idle();
  check('a blocked database says so', shows('storage can\'t be opened') && !!find('retry'), text());
  disk.blocked = false;
  await press('retry');
  check('retry reads again', shows('Today'), text());
  UI.close();
  await idle();

  // ------------------------------------------------------------ review findings
  UI.open(); await idle();
  await road('2'); await press('story'); await press('choose', id('b'));
  const old = find('finish'), walked = tale().walked;
  const other = stored(); tale(other).open.seed = '55'; disk.data.set('game', L.canon(other));
  dialog().listeners.click({ target: old }); await idle();
  check('Continue on an old scene does nothing', tale().walked === walked && !!tale().open);
  await press('road'); await press('story');
  await press('finish');
  check('Continue on the shown scene ends it', tale().walked === walked + 1 && !tale().open);
  await road('6'); await press('story');
  const stale = find('choose', id('b')), n = tale().choices.length;
  const put = x => disk.data.set('game', L.canon(x));
  const moved = stored(); tale(moved).open.seed = '99'; put(moved);   // changed, not redrawn yet
  dialog().listeners.click({ target: stale }); await idle();
  check('a tap on an old scene plays nothing', tale().choices.length === n);

  await game(g => { tale(g).open = null; g.class = L.newGame(NOW, 'UTC', 'me', 'a'.repeat(32)).class; tale(g).prologueWalked = 3; });
  if (find('story')) await press('story');
  await press('pick');
  let classes = 0; host.setClass = () => classes++;
  UI.use(host); h.toasts.length = 0;
  disk.failWrite = true; await press('class'); disk.failWrite = false;
  check('a blocked write says so and sets no class', classes === 0 && h.toasts.length === 1, classes + '/' + h.toasts.length);
  await game(g => { g.class = ['wanderer', 0, 0]; });

  await reopen(); await press('hero'); onTop = {};
  keys.keydown({ key: 'Escape', preventDefault(){}, stopPropagation(){} });
  check('a dialog above the game keeps Escape', shows('Virtues'));
  onTop = null; await press('road');

  UI.close(); await idle();
  const real = Store.countNow; Store.countNow = async () => { throw new Error('x'); };
  UI.open(); await idle(); Store.countNow = real;
  check('a failed count does not hang the page', !shows('The lantern is being lit...'), text());

  h.tasks = []; await game(g => { tale(g).shades.forEach(s => { s.vow = null; s.fellBy = null; }); }); await reopen();
  check('no vow button without a task that can strike', !find('vowOpen'), text());

  await game(g => { tale(g).open = { scene: 's2_want', kind: 'road', seed: '7', answered: false }; });
  await press('story');
  const word = () => parse(dialog()).find(e => e.getAttribute('data-draft') !== null);
  const w = word(); w.value = 'kept'; dialog().listeners.input({ target: w });
  await reopen(); await press('story');
  check('typed words stay over close and open', word().getAttribute('value') === 'kept' && UI.hasDrafts && UI.hasDrafts());
  await game(g => { g.gameId = 'f'.repeat(32); });
  check('a new gameId keeps the typed words', word().getAttribute('value') === 'kept' && UI.hasDrafts());
  await game(g => { tale(g).open = { scene: 's1_lamp', kind: 'road', seed: '8', answered: false }; });
  check('words of a scene that is not open are dropped', !UI.hasDrafts());
  await game(g => { tale(g).open = { scene: 's2_want', kind: 'road', seed: '7', answered: false }; });
  const w2 = word(); w2.value = 'again'; dialog().listeners.input({ target: w2 });
  const data = disk.data.get('game'); disk.data.delete('game'); await reopen();
  check('no game drops the typed words', !UI.hasDrafts());
  disk.data.set('game', data); await reopen(); await press('story');
  await press('road', e => e.getAttribute('data-from') === 'top');
  check('pictures keep their place', /<img[^>]*width="\d+" height="\d+"/.test(dialog().html), dialog().html.slice(0, 600));
  const css = head.children[0].textContent;
  check('long words wrap, the Shade is small, the bar stays', /\.lt-btn,\.lt-choice,\.lt-check\{overflow-wrap:anywhere/.test(css) &&
    /\.lt-pic\.lt-shade\{max-width:180px/.test(css) && /\.lt-top\{position:sticky/.test(css) && /z-index:49/.test(css));
  check('emberCount gives the balance', !!UI.emberCount && await UI.emberCount() === L.balance(stored()));
  const keep = disk.data.get('game'); disk.data.delete('game');
  check('emberCount is null without a game', !!UI.emberCount && await UI.emberCount() === null);
  disk.data.set('game', '{'); await reopen();
  check('damaged says what helps', shows('import a backup in Settings') && shows('Force pull'), text());
  disk.data.set('game', keep);
  UI.close(); await idle();
  hist.pushState({ layer: 1 });   // an app window that is just closing
  UI.open(); hist.back(); await idle();
  check('opening as an app window closes keeps the game', UI.isOpen() && !!hist.state && hist.state.lantern === 1,
    JSON.stringify(hist.stack));
  UI.close(); await idle();

  await gearScreens();
  await storyScreens();

  delete require.cache[require.resolve('../lantern-ui.js')];
  const fresh = require('../lantern-ui.js');
  hist.pushState({ lantern: 1 });   // left over from before a reload
  const left = hist.at;
  story.fail = true;
  fresh.use(host);
  await new Promise(r => setImmediate(r));
  check('a leftover history entry is dropped', hist.at === left - 1, hist.at);
  fresh.open();
  for (let i = 0; i < 8; i++){ await fresh.settled(); await queue; }
  check('a story that does not load offers a retry', shows('The story could not be loaded.') && !!find('retry'), text());

  await Store.activate('moss-html');
  await idle();
  check('another story does not need it', shows(MOSS) && !find('retry'), text());
  await press('stories');
  check('the card of the story that does not load', shows('The story could not be loaded.') && !!find('retry') &&
    steps(ROAD)[0] === 'Try again: ' + LR && steps('moss-html').some(s => s.startsWith('Start again: ')), text());

  fresh.close(); await idle();
  story.fail = false;
  await languageScreens();
  await roadLanguage(false);
  await roadLanguage(true);
  await sagaScreens();
  await toolScreens();

  process.exit(failed ? 1 : 0);
})().catch(e => { console.log('[FAIL] crash -- ' + e.stack); process.exit(1); });
