// lantern-ui.test.js -- the screens of the shared story game, with a small fake DOM.
// Run: node tests/lantern-ui.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path');
global.Lantern = require('../lantern.js');
const webcrypto = require('crypto').webcrypto;
if (!global.crypto) global.crypto = webcrypto;

// ---------------------------------------------------------------- a small IndexedDB with abort
const disk = { data: new Map(), blocked: false };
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
    disk.db = db;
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
    closest: () => el,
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
global.document = { body, head, activeElement: body, createElement: tag => element(tag),
  getElementById: id => head.children.find(c => c.id === id) || null,
  addEventListener: (t, f) => { keys[t] = f; }, removeEventListener: t => { delete keys[t]; } };

const story = { fail: false };
global.fetch = async url => {
  if (story.fail) return { ok: false };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', url), 'utf8')) };
};

const Store = require('../lantern-store.js');
const UI = require('../lantern-ui.js');
const L = global.Lantern;

let failed = 0;
function check(name, ok, detail){
  if (ok) console.log('[PASS] ' + name);
  else { failed++; console.log('[FAIL] ' + name + (detail === undefined ? '' : ' -- ' + String(detail).slice(0, 300))); }
}

const NOW = Date.UTC(2026, 11, 25, 12);
const h = { events: [], tasks: [], tags: [], toasts: [], synced: 0 };
const host = { events: ({ from }) => Promise.resolve(h.events.filter(e => e.ts >= from)), tasks: () => h.tasks,
  tags: () => h.tags, pause: () => ({ paused: false, pausedDays: [] }), now: () => NOW, dev: () => 'me', zone: () => 'UTC',
  toast: t => h.toasts.push(t), confirm: async () => true };
Store.use(Object.assign({ book: () => UI.book(), askSync: () => h.synced++ }, host));
UI.use(host);

const dialog = () => body.children[0];
const text = () => unescape(dialog().html.replace(/<[^>]*>/g, '\n'));
const shows = s => text().includes(s);
const find = (act, match) => parse(dialog()).find(e => e.getAttribute('data-act') === act && (!match || match(e)));
const idle = async () => { for (let i = 0; i < 8; i++){ await UI.settled(); await queue; await new Promise(r => setImmediate(r)); } };
function tap(act, match){
  const el = find(act, match);
  if (!el) throw new Error('no button ' + act + ' in: ' + text().replace(/\n+/g, ' | '));
  dialog().listeners.click({ target: el });
}
const press = async (act, match) => { tap(act, match); await idle(); };
const stored = () => L.parse(disk.data.get('game')).game;
const reopen = async () => { UI.close(); UI.open(); await idle(); };
const local = async patch => { await Store.change(x => { Object.assign(x.local, patch); return x; }); await idle(); };

(async () => {
  UI.open();
  check('loading says the lantern is being lit', shows('The lantern is being lit...'));
  await idle();
  check('no game yet: rules and Begin', shows('Your tasks light this road') && !!find('begin'), text());
  check('one style element', head.children.length === 1);

  h.tasks = [{ id: 't1', type: 'daily', title: 'Read <b> & "rest"', streak: 9, done: true },
    { id: 't2', type: 'habit', title: 'Walk', up: true }, { id: 't3', type: 'habit', title: 'Water', up: true }];
  h.events = ['t1', 't2', 't3'].map(id => ({ uid: id, ts: NOW - 1000, kind: id === 't1' ? 'complete' : 'habitTap', dir: 1,
    taskType: id === 't1' ? 'daily' : 'habit', taskId: id, taskTitle: id, dev: 'me' }));

  tap('begin'); tap('begin');   // a double tap
  await idle();
  check('Begin makes the game and opens the first scene', stored().story.open && stored().story.open.kind === 'prologue' &&
    !!find('choose'), text());
  check('a double tap acts once', stored().story.at === NOW && h.synced === 1, h.synced);
  check('an action is noted and a sync asked', stored().story.dev === 'me' && h.synced >= 1);

  let guard = 0;
  while (guard++ < 30){
    if (find('choose')) await press('choose', e => !e.disabled);
    else if (find('finish')) await press('finish');
    else if (find('open')) await press('open');
    else break;
    if (stored().story.classId === null && find('story')) break;
  }
  check('the prologue ends at the class choice', !!find('story') && shows('Who sets out?'), text());
  await press('story');
  check('class page lists classes', !!find('pick') && !!find('class'), text());
  await press('pick');
  await press('class');
  check('class chosen', stored().story.classId !== null, text());

  guard = 0;
  while (guard++ < 10 && !(stored().story.open && stored().story.open.kind === 'road')){
    if (find('open')) await press('open');
    else if (find('story')) await press('story');
    else if (find('choose')) await press('choose', e => !e.disabled);
    else if (find('finish')) await press('finish');
    else break;
  }
  check('a short play reaches the first road scene', stored().story.open && stored().story.open.kind === 'road', text());
  check('the road scene cost one ember', stored().story.spent === 1);
  await press('choose', e => !e.disabled);
  check('the result is shown', !!find('finish') && shows('You chose: '), text());
  await press('finish');
  check('to the road again, with the Shade and today', stored().story.walked === 1 && shows('Today') &&
    shows('It guards the last scene of this stage.'), text());

  await press('hero');
  check('hero page', shows('Virtues') && shows('Your habits and dailies') && shows('Your tags'), text());
  check('task titles are escaped', dialog().html.includes('Read &lt;b&gt; &amp; &quot;rest&quot;') && !dialog().html.includes('<b>'));
  const played = stored().story.at;
  await press('expand', e => e.getAttribute('data-kind') === 'task');
  await press('linkTask', e => e.getAttribute('data-virtue') === 'wit');
  check('a task is linked to a virtue', stored().taskLinks[0][1] === 'wit' && shows('Feeds Wit'));
  check('a link does not move story.at', stored().story.at === played);
  await press('chronicle');
  check('chronicle page', shows('Chronicle') && shows('You chose: '));
  keys.keydown({ key: 'Escape', preventDefault(){}, stopPropagation(){} });
  check('Escape goes to the road first', UI.isOpen() && shows('Today'));

  // typed text, a ticked box and a redraw, on a scene that asks for a word
  await press('road', e => e.getAttribute('data-from') === 'top') .catch(() => {});
  await Store.change(x => { x.game.story.open = { scene: 's2_want', kind: 'road', seed: '7', answered: false }; return x; });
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
  check('the typed word is stored as typed', stored().story.words.some(w => w[1] === 'A<&"b'), JSON.stringify(stored().story.words));
  check('story text with the word is escaped', !dialog().html.includes('A<&'));
  await press('finish');

  await local({ continued: true });
  check('continued is shown', shows('Your story continued from your other device'), text());
  check('continued is cleared in storage', disk.data.get('local').continued === false);
  await reopen();
  check('continued is shown once', !shows('Your story continued from your other device'));

  await local({ newer: true });
  check('newer asks to update', shows('Update Questa to continue the game here') && !find('open'), text());
  await local({ newer: false });
  const good = disk.data.get('game');
  disk.data.set('game', '{');
  await reopen();
  check('damaged says so', shows('The game on this device could not be read.'), text());
  disk.data.set('game', good);

  // ------------------------------------------------------------ comeback
  const game = async patch => { await Store.change(x => { patch(x.game, x.local); return x; }); await idle(); };
  const last = () => stored().story.choices[stored().story.choices.length - 1];
  await reopen();
  await game((g, l) => { g.story.open = null; g.comeback = [NOW - 500, 0]; });
  check('a fall offers the comeback scene', !!find('open') && shows('Read'), text());
  await press('open');
  check('the comeback opening is noted', stored().story.open.kind === 'comeback' &&
    disk.data.get('local').comebackOpen[1] === NOW - 500, JSON.stringify(disk.data.get('local').comebackOpen));
  await game(g => { g.comeback[0] = NOW - 100; });   // a second fall while the scene is open
  for (let i = 0; i < 3 && find('choose'); i++) await press('choose', e => !e.disabled);
  await press('finish');
  check('a second fall during the scene still waits', stored().comeback[1] === NOW - 500 &&
    disk.data.get('local').comebackOpen === null && !!find('open') && shows('Read'), JSON.stringify(stored().comeback));
  await press('open');
  await press('choose', e => !e.disabled);
  await press('finish');
  check('the comeback ends', stored().comeback[1] === NOW - 100 && stored().story.open === null, JSON.stringify(stored().comeback));

  // ------------------------------------------------------------ vow
  const vowOf = () => stored().story.shades.find(s => s.stage === 1).vow;
  const id = v => e => e.getAttribute('data-id') === v;
  await game(g => { g.story.shades.forEach(s => { s.vow = null; s.fellBy = null; }); });
  await press('vowOpen');
  check('This one waits for a pick', find('vow').disabled, dialog().html);
  await press('vowPick', id('t2'));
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
    g.story.open = { scene: 's1_lamp', kind: 'road', seed: seed, answered: false };
    g.story.skillUsedStage = 0; g.story.allyUsedStage = 0; g.story.shades.forEach(s => { s.vow = null; });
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
    stored().story.skillUsedStage === 1 && stored().story.allyUsedStage === 1 && shows(' stood with you: +1'), JSON.stringify(last()));
  await press('finish');

  await road('4');
  await press('story');
  await setBox('skill', false);
  await setBox('ally', false);
  await press('choose', id('b'));
  check('unticked: no skill, no ally', last().skill === false && last().ally === null && stored().story.allyUsedStage === 0,
    JSON.stringify(last()));
  await press('finish');

  await road('5');
  await press('story');
  await setBox('ally', true);
  const before = stored().story.choices.length;
  h.tasks[0].title = 'Another';   // no redraw in between
  await press('choose', id('b'));
  check('a changed ally rolls nothing', stored().story.choices.length === before && !stored().story.open.answered);
  check('the new ally is shown', shows('Another stands with you'), text());
  await press('choose', id('b'));
  check('then the roll uses the new ally', last().ally === 'Another', JSON.stringify(last()));
  await press('finish');
  await game(g => { g.story.open = null; });

  keys.keydown({ key: 'Escape', preventDefault(){}, stopPropagation(){} });
  check('Escape closes and gives the focus back', !UI.isOpen() && document.activeElement === body && body.children.length === 0);

  disk.db.onversionchange();
  disk.blocked = true;
  UI.open();
  await idle();
  check('a blocked database says so', shows('storage can\'t be opened') && !!find('retry'), text());
  disk.blocked = false;
  await press('retry');
  check('retry reads again', shows('Today'), text());
  UI.close();
  await idle();

  delete require.cache[require.resolve('../lantern-ui.js')];
  const fresh = require('../lantern-ui.js');
  story.fail = true;
  fresh.use(host);
  fresh.open();
  for (let i = 0; i < 8; i++){ await fresh.settled(); await queue; }
  check('a story that does not load offers a retry', shows('The story could not be loaded.') && !!find('retry'), text());

  process.exit(failed ? 1 : 0);
})().catch(e => { console.log('[FAIL] crash -- ' + e.stack); process.exit(1); });
