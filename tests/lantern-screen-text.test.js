// lantern-screen-text.test.js -- the screens of the story game in Slovak (lantern-ui/sk.json).
// Run: node tests/lantern-screen-text.test.js   (also run by node tests/run.js)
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
const three = ['#111111', '#222222', '#333333'];
const table = keys => Object.fromEntries(keys.map(k => [k, three]));
const ART = { v: 1, size: [200, 250], colors: { skin: table(['1', '2', '3', '4', '5', '6']),
  haircolor: table(['1', '2', '3', '4', '5', '6']), virtue: table(['might', 'wit', 'grit', 'heart']) },
  layers: { body: { front: [{ d: 'M0 0L1 1', f: 'skin0' }] }, star_hat: { box: [0, 0, 9, 9], front: [{ d: 'M0 0L2 2', f: 'v0' }] } } };
let serveScreens = true;
global.fetch = async url => {
  if (url === 'story/hero-art.json') return { ok: true, json: async () => ART };
  if (url.startsWith('lantern-ui/') && !serveScreens) return { ok: false };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', url), 'utf8')) };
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
  tags: () => h.tags, pause: () => ({ paused: false, pausedDays: [] }), now: () => NOW, dev: () => 'me', zone: () => 'UTC',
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
// The list of stories has no tabs: a check that wants a page of the story goes back into it first.
const press = async (act, match) => {
  if (['road', 'gear'].includes(act) && !find(act, match)){ UI.open('road'); await idle(); }
  if (act !== 'road' || match || find('road')) tap(act, match);
  await idle();
};
const stored = () => L.parse(disk.data.get('game')).game;
const tale = (g = stored()) => L.storyOf(g, L.activePack(g));   // the story that is played
const gearOf = (id = ROAD) => L.packOf(stored(), id).gear;
const reopen = async () => { UI.close(); UI.open(); await idle(); };
const local = async patch => { await Store.change(x => { Object.assign(x.local, patch); return x; }); await idle(); };

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const SK = JSON.parse(read('lantern-ui/sk.json')).texts;
const STORY_WORD = /^(an )?(opponent|road)s?$/i;

// ---------------------------------------------------------------- the keys

const LIT = "'(?:\\\\.|[^'\\\\\\n])*'(?:\\s*\\+\\s*'(?:\\\\.|[^'\\\\\\n])*')*";   // also 'a' + 'b'
const literals = (source, one, many) => [
  ...source.matchAll(new RegExp('\\b' + one + '\\(\\s*(' + LIT + ')', 'g')),
  ...source.matchAll(new RegExp('\\b' + many + '\\(\\s*' + LIT + '\\s*,\\s*(' + LIT + ')', 'g')),
].map(m => new Function('return ' + m[1])());

// The value of a constant of lantern-ui.js, from its source.
function constant(source, name){
  const start = source.search(new RegExp('^  const (?:[^\\n]*, )?' + name + ' = ', 'm'));
  if (start < 0) throw new Error('no constant ' + name);
  const from = source.indexOf(name + ' = ', start) + name.length + 3;
  for (let end = source.indexOf(';', from); end > 0; end = source.indexOf(';', end + 1)){
    for (const code of [source.slice(from, end), source.slice(from, end).replace(/, [A-Z_]+ = [\s\S]*$/, '')]){
      try { return new Function('UPDATE_APP', 'NOTHING', 'return (' + code + '\n)')('Update Questa to continue the game here',
        'That did not work. Nothing was changed.'); } catch (e) { /* not the end yet */ }
    }
  }
  throw new Error('cannot read ' + name);
}

function keys_(){
  const ui = read('lantern-ui.js'), app = read('app.js');
  const at = app.indexOf('function lanternChipText(');
  const chip = app.slice(at, app.indexOf('\n}\n', at));
  const values = name => Object.values(constant(ui, name));
  const used = [...literals(ui, 'tr', 'trn'), ...literals(chip, 'say', 'some'),
    ...constant(ui, 'VIRTUES').map(v => v[1]), ...values('TIER'), ...values('NOTE'), ...values('TARGET'), ...values('SLOT_LABEL'),
    ...values('LOOK_LABEL'), ...values('STEP_LABEL'), ...values('STEP_MEANS'), ...values('STORY_STATES').map(s => s[0]),
    ...constant(ui, 'PROBLEMS').values(), ...constant(ui, 'RULES'),
    ...['NO_TITLE', 'UPDATE_APP', 'NOTHING', 'ALWAYS_STAYS', 'ROAD_TITLE', 'ROAD_SUMMARY', 'ROAD_CREDITS'].map(n => constant(ui, n)),
    ...global.LanternStory.CLASSES.flatMap(c => [c.id[0].toUpperCase() + c.id.slice(1), c.line, c.fit, c.skill]), 'habit', 'daily'];
  const missing = [...new Set(used)].filter(k => !Object.prototype.hasOwnProperty.call(SK, k));
  check('every text of the screens is a key of sk.json (' + used.length + ')', used.length > 200 && !missing.length, JSON.stringify(missing));
  if (missing.length) console.log('missing: ' + JSON.stringify(missing, null, 1));

  const names = s => [...new Set([...s.matchAll(/\{([^{}]+)\}/g)].map(m => m[1]).filter(n => !STORY_WORD.test(n)))].sort().join();
  const wrong = [];
  for (const [key, value] of Object.entries(SK)){
    const forms = typeof value === 'string' ? [value] : [value.one, value.few, value.other];
    if (forms.some(f => typeof f !== 'string' || !f) || forms.some(f => names(f) !== names(key))) wrong.push(key);
  }
  check('every entry has the names of its key, and all its forms', !wrong.length, JSON.stringify(wrong));
}

// ---------------------------------------------------------------- the pages

const file = name => {
  const data = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures/lantern/samples', name + '.questapack')));
  return { size: data.length, arrayBuffer: async () => data.slice().buffer };
};
const add = async name => { const picker = body.children[1]; picker.files = [file(name)]; picker.listeners.change(); await idle(); await press('installFile'); };
const of = id => e => e.getAttribute('data-pack') === id;
const html = () => dialog().html;
const spoken = () => [...html().matchAll(/ aria-label="([^"]*)"/g)].map(m => unescape(m[1])).join('\n');
const ENGLISH = /\b(Your|You|Nothing|the |Install|Back|Close|Gear|Hero|Stories|Today|Choose|gold|tasks?|strikes?|Scene|Stage)\b|[{}]/;
// The text without the elements that say they are English: the story of a package without Slovak.
const ownText = () => unescape(html().replace(/<(p|span|h3)\b[^>]* lang="en"[^>]*>(?:[^<]|<span[^>]*>[^<]*<\/span>)*<\/\1>/g, '')
  .replace(/<span lang="[a-z]{2}">([^<]*)<\/span>/g, '$1').replace(/<[^>]*>/g, '\n'));
function slovak(name, ...parts){
  const all = ownText() + '\n' + spoken(), left = ENGLISH.exec(all);
  const gone = parts.filter(p => !all.includes(p));
  check(name, !gone.length && !left && /^<div class="lt-page( lt-tabbed)?" lang="sk">/.test(html()),
    left ? 'English: ' + all.slice(Math.max(0, left.index - 80), left.index + 80) : JSON.stringify(gone) + all.replace(/\n+/g, ' | '));
}

async function pages(){
  const kept = new Map();
  global.localStorage = { getItem: k => kept.has(k) ? kept.get(k) : null, setItem: (k, v) => { kept.set(k, String(v)); } };
  navigator.languages = ['sk'];
  h.tasks = [{ id: 't1', type: 'daily', title: 'Beh', streak: 9, done: false }];
  h.gold = 1000;
  UI.open(); await idle();
  slovak('before the first game', 'Tvoje úlohy môžu rozsvietiť cestu', 'Cesta na teba počká', 'Začať', 'Všetky príbehy');
  await press('howOpen');
  slovak('how it works', 'Tvoje úlohy osvetľujú túto cestu', 'Jednorazová úloha: 3 údery', 'Skryť, ako to funguje');
  await press('howOpen');
  await press('begin');
  for (let i = 0; i < 40 && !find('class'); i++){
    if (find('choose')) await press('choose');
    else if (find('finish')) await press('finish');
    else if (find('open')) await press('open');
    else await press('story');
  }
  slovak('the class page', 'Kto sa vydá na cestu?', 'Cnosť: ', 'Podľa tvojich prvých volieb', 'k jednému hodu za kapitolu');
  await press('pick'); await press('class');
  slovak('the road', 'Dnes', 'Cesta lampášov', '1 iskra', 'Otvoriť ďalšiu scénu (1 iskra)', 'Prejdené scény: ');
  await press('hero');
  slovak('the hero', 'Cnosti', 'Úlohy do ďalšieho bodu: 0 z 12', 'Tvoje zvyky a denné úlohy', 'Spomienky', 'Tvoja postava, ');
  await press('chronicle');
  slovak('the chronicle', 'Kronika', 'Tvoja voľba: ');

  const game = stored();
  tale(game).shades = [{ stage: 1, health: 10, carried: 0, vow: null, fellBy: 'Read' }];
  L.packOf(game, ROAD).gear = [];
  game.hero = [];
  disk.data.set('game', L.canon(game));
  await reopen();
  await press('gear');
  slovak('a pick', 'Vyber si jeden kus z troch.', 'Vziať toto: ', 'Zatiaľ bez výstroja.');
  // The last one: a rare one comes first and is +2 already, then there is nothing to temper.
  const last = parse(dialog()).filter(e => e.getAttribute('data-act') === 'take').pop().getAttribute('data-id');
  await press('take', e => e.getAttribute('data-id') === last);
  await press('shopOpen'); await press('lookOpen'); await press('forge');
  slovak('the gear', 'Výstroj', 'Tvoje zlato: 1000', 'Upraviť u kováča', 'Na sebe a v batohu', 'Pleť: 1 z ', 'Zmeniť cnosť: ', 'Zakaliť na +2: ',
    'Kúpiť za ');
  await press('stories');
  await press('fold', e => e.getAttribute('data-part') === 'about');
  slovak('the stories', 'Tento príbeh práve hráš.', 'Jazyk', 'Pre celú aplikáciu aj príbehy, iba v tomto zariadení.',
    'Je súčasťou Questy.', 'Nainštalovať príbeh zo súboru', 'O príbehu');

  const shown = [1, 2, 5].map(n => UI.trn('{n} spark', '{n} sparks', { n }, ROAD));
  check('the forms of 1, 2 and 5', shown.join() === '1 iskra,2 iskry,5 iskier', shown);
  const next = [1, 2, 5].map(n => UI.trn('Next spark: {n} more task.', 'Next spark: {n} more tasks.', { n }, ROAD));
  check('... in a sentence', next.join('|') === 'Ďalšia iskra: ešte 1 úloha.|Ďalšia iskra: ešte 2 úlohy.|Ďalšia iskra: ešte 5 úloh.', next);

  // Saved in English, also when bought and changed on a Slovak screen.
  await press('gear');
  const english = id => global.LanternPackStore && UI.book().gear.find(x => x.id === L.splitRef(id)[1]).name;
  const buy = find('buy'), bought = buy.getAttribute('data-id');
  h.paid.length = 0; h.toasts.length = 0; h.questions.length = 0;
  await press('buy', e => e.getAttribute('data-id') === bought);
  check('bought in Slovak, saved in English', h.paid.length === 1 && h.paid[0].title === english(bought) &&
    h.paid[0].effect === 'Gear for the Lantern Road' && h.questions[0][1].startsWith('Kúpiť za ') && h.questions[0][2] === 'Áno' &&
    h.toasts[0].startsWith('Kúpené: '), JSON.stringify([h.paid, h.questions, h.toasts]));
  if (!find('attune')) await press('forge');
  const change = find('attune'), changed = change.getAttribute('data-id'), virtue = change.getAttribute('data-virtue');
  h.paid.length = 0;
  await press('attune', e => e.getAttribute('data-id') === changed && e.getAttribute('data-virtue') === virtue);
  check('attuned in Slovak, saved in English', h.paid.length === 1 && h.paid[0].title === english(changed) &&
    h.paid[0].effect === 'Now for ' + virtue[0].toUpperCase() + virtue.slice(1), JSON.stringify(h.paid));

  await press('stories');
  await press('storyLang', e => e.getAttribute('data-code') === 'en');
  check('English chosen: English screens', shows('For the whole app and the stories, on this device only.') && shows('You are playing this story.') &&
    html().startsWith('<div class="lt-page"><div'), text());
  await press('storyLang', e => e.getAttribute('data-code') === '');
  check('the screens tell the app their language', UI.lang() === 'sk', UI.lang());
}

async function packages(){
  await press('road'); await press('stories');
  await add('good-moss');
  await press('play', of('moss'));
  await press('road');
  const story = () => [...html().matchAll(/ lang="en"/g)].length;
  slovak('a package with English only: Slovak screens', 'Výstroj', 'Dnes');
  check('... its story says it is English', story() > 0 && UI.trn('{n} spark', '{n} sparks', { n: 2 }, 'moss') === '2 iskry',
    UI.trn('{n} spark', '{n} sparks', { n: 2 }, 'moss'));

  await press('stories');
  h.questions.length = 0; h.yes = false;
  await press('uninstall', of('moss'));
  check('a question in Slovak', JSON.stringify(h.questions[0]) === JSON.stringify(['Odinštalovať príbeh? The Moss Stair',
    SK['The story and its gear go from all your devices.\n\nYour place, gear and finds are remembered. They come back when you install it again.'],
    'Odinštalovať']), JSON.stringify(h.questions));
  h.yes = true;
  await Packs.uninstall(ROAD); await idle();   // the built-in story has no button for it
  await reopen(); await press('stories');
  check('no story in Slovak, Slovak screens: the choice stays', shows('Moss') && find('storyLang', e => e.getAttribute('data-code') === 'en') &&
    find('storyLang', e => e.getAttribute('data-code') === 'sk'), text());
  await press('fold', e => e.getAttribute('data-part') === 'about' && e.getAttribute('data-pack') === 'moss');
  const credits = Packs.info('moss').credits;
  check('... the credits are marked as English', !credits || parse(dialog()).some(e => e.getAttribute('lang') === 'en') &&
    html().includes('<span lang="en">' + credits.slice(0, 5).replace(/[&<>"]/g, '')), credits);
  await add('good-moss-sk');
  await press('road');
  const forms = () => [1, 2, 5].map(n => UI.trn('{n} spark', '{n} sparks', { n }, 'moss')).join();
  check('one name in every story, whatever the package calls it', forms() === '1 iskra,2 iskry,5 iskier' &&
    UI.trn('Next spark: {n} more task.', 'Next spark: {n} more tasks.', { n: 5 }, 'moss') === 'Ďalšia iskra: ešte 5 úloh.', forms());
  slovak('... on the road', 'isk');
  check('... and nowhere its own word', !/spór|spore/i.test(text()), text());
  await press('hero');
  const usual = global.LanternStory.CLASSES.find(c => text().includes(SK[c.line] || '-'));
  check('a story without classes has the usual ones in Slovak', usual && !html().includes(usual.line), text());
  await press('road');
  const word = global.LanternPackStore.word;
  global.LanternPackStore.word = () => null;
  check('own words without forms',
    UI.tr('The {road} goes on', {}, 'moss') === 'Príbeh pokračuje', forms());
  global.LanternPackStore.word = word;
}

async function noTexts(){
  UI.close(); await idle();
  serveScreens = false;
  delete require.cache[require.resolve('../lantern-ui.js')];
  const fresh = require('../lantern-ui.js'), warn = console.warn;
  console.warn = () => {};
  fresh.use(host);
  fresh.open();
  for (let i = 0; i < 8; i++){ await fresh.settled(); await queue; await new Promise(r => setImmediate(r)); }
  console.warn = warn;
  check('sk.json does not load: English screens', shows('Gear') && shows('All stories') && /^<div class="lt-page( lt-tabbed)?"><div/.test(html()) &&
    fresh.tr('Back') === 'Back', text());
  fresh.close();
}

(async () => {
  keys_();
  await pages();
  await packages();
  await noTexts();
  console.log(failed ? failed + ' FAILED' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
