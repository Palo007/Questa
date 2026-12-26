// lantern-store.test.js -- storage of the shared story game and the counting call.
// Run: node tests/lantern-store.test.js   (also run by node tests/run.js)
global.Lantern = require('../lantern.js');
global.LanternStory = require('../lantern-story.js');

// ---------------------------------------------------------------- a small IndexedDB with abort
const disk = { data: new Map(), writes: 0, blocked: false, silent: false, db: null, opened: 0 };
let queue = Promise.resolve();
function transaction(name, mode){
  if (this.closed) throw new Error('InvalidStateError');
  const tx = {}, ops = [];
  let staged = null, aborted = false;
  tx.abort = () => { aborted = true; };
  const request = fn => { const r = {}; ops.push(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); }); return r; };
  tx.objectStore = () => ({
    get: k => request(() => staged.get(k)),
    put: (v, k) => request(() => { staged.set(k, structuredClone(v)); disk.writes++; }),
    delete: k => request(() => { staged.delete(k); disk.writes++; })
  });
  queue = queue.then(() => new Promise(done => setImmediate(() => {
    staged = new Map(disk.data);
    while (ops.length && !aborted) ops.shift()();
    if (aborted){ if (tx.onabort) tx.onabort(); } else { disk.data = staged; if (tx.oncomplete) tx.oncomplete(); }
    done();
  })));
  return tx;
}
global.indexedDB = { open(name, version){
  const r = {};
  setImmediate(() => {
    if (disk.silent) return;
    if (disk.blocked){ r.onblocked(); return; }
    if (disk.late){ disk.late = false; r.onblocked(); }   // the other tab closes at once
    disk.version = version;
    disk.opened++;
    disk.db = r.result = { closed: false, transaction, close(){ this.closed = true; }, objectStoreNames: { contains: () => !disk.bare }, createObjectStore: n => { disk.made = n; } };
    if (disk.bare !== undefined) r.onupgradeneeded();
    r.onsuccess();
  });
  return r;
} };
const ls = new Map();
global.localStorage = { getItem: k => ls.get(k) || null, setItem: (k, v) => ls.set(k, v) };
const windowListeners = [];
global.addEventListener = (type, f) => { if (type === 'storage') windowListeners.push(f); };

const Store = require('../lantern-store.js');
const L = global.Lantern, LR = L.LANTERN_ROAD, lr = game => L.storyOf(game, LR);

let failed = 0;
function check(name, ok, detail){
  if (ok) console.log('[PASS] ' + name);
  else { failed++; console.log('[FAIL] ' + name + (detail === undefined ? '' : ' -- ' + JSON.stringify(detail))); }
}

// ---------------------------------------------------------------- a host
const NOW = Date.UTC(2026, 11, 25, 12), HOUR = 3600000, DAY = 24 * HOUR;
const event = (id, at, o) => Object.assign({ uid: id, ts: at, kind: 'complete', taskType: 'daily', taskId: id, taskTitle: 'Task ' + id, dev: 'me' }, o);
const bookOf = (stages, content) => LanternStory.makeBook([{ finds: ['f1', 'f2'].map(id => ({ id: id, text: id })),
  stages: stages.map(([number, scenes]) => ({ number: number, title: 'Stage ' + number, scenes: scenes })),
  shades: stages.map(([number]) => ({ stage: number, name: 'Shade ' + number, arrives: 'a', falls: 'f' })),
  scenes: [].concat(...stages.map(s => s[1])).map(id => ({ id: id, title: id, text: id, choices: [] })) }], content);
const BOOK = bookOf([[1, ['s1', 's2']]]);
const h = { events: [], tasks: [], tags: [], pause: { paused: false, pausedDays: [] }, connected: false, fail: null, asked: [], book: BOOK, now: NOW };
const host = {
  events: ({ from }) => { h.asked.push(from); if (h.fail === 'throw') return Promise.reject(new Error('x'));
    return Promise.resolve(h.fail === 'null' ? null : h.events.filter(e => e.ts >= from)); },
  tasks: () => h.tasks, tags: () => h.tags, pause: () => h.pause,
  book: () => h.book,
  now: () => h.now, zone: () => 'UTC', dev: () => 'me', connected: () => h.connected
};
const fresh = start => L.newGame(start || NOW - 10 * DAY, 'UTC', 'me', 'g1');
const played = o => { const g = fresh(); Object.assign(lr(g), { prologueWalked: 1 }, o); return g; };
const set = game => Store.change(held => Object.assign(held, { game: game, replaceBroken: true, local: Object.assign(held.local, { pausedFrom: 0, pausedTo: 0 }), notes: [] }));
const daily = (id, o) => Object.assign({ id: id, type: 'daily', title: id, done: true, tags: [] }, o);

async function main(){
  Store.use(host);
  let calls = 0;
  Store.onChange(() => calls++);

  let r = await Store.read();
  check('empty database reads none', r.status === 'none' && r.game === null && r.notes.length === 0 && r.local.pending === null, r);

  r = await Store.change(held => Object.assign(held, { game: fresh() }));
  check('change writes canon text', r.status === 'ok' && disk.data.get('game') === L.canon(fresh()));
  check('a write sets the tick and calls back', calls === 1 && !!ls.get('questa.lantern.tick'), calls);
  windowListeners.forEach(f => f({ key: 'questa.lantern.tick' }));
  windowListeners.forEach(f => f({ key: 'other' }));
  check('the storage event of another tab calls back', calls === 2, calls);

  let writes = disk.writes;
  await Store.change(() => null);
  await Store.change(held => held);
  check('nothing changed means no write and no callback', disk.writes === writes && calls === 2);

  let thrown = false;
  await Store.change(held => { held.game.epoch = 9; throw new Error('boom'); }).catch(e => { thrown = e.message === 'boom'; });
  check('an exception rejects and writes nothing', thrown && disk.writes === writes);

  for (const [status, text] of [['damaged', '{"v":1}'], ['newer', '{"v":3}']]){
    disk.data.set('game', text);
    r = await Store.change(held => Object.assign(held, { game: fresh(), local: Object.assign(held.local, { lastError: status }) }));
    check(status + ' text is kept, local notes are written', r.status === status && disk.data.get('game') === text && r.local.lastError === status, r.status);
    r = await Store.change(held => Object.assign(held, { game: fresh(), replaceBroken: true }));
    check(status + ' text is replaced on request', r.status === 'ok' && disk.data.get('game') === L.canon(fresh()));
  }

  disk.db.onversionchange();
  r = await Store.read();
  check('closed on versionchange and opened again', r.status === 'ok' && disk.opened === 2, disk.opened);

  disk.db.close();   // the browser closed it without a word
  let ran = 0;
  r = await Store.change(() => { ran++; return null; });
  check('a closed connection is opened again for the same action', r.status === 'ok' && ran === 1 && disk.opened === 3, [r.status, ran, disk.opened]);

  disk.db.onversionchange();
  disk.blocked = true;
  r = await Store.read();
  let called = false;
  const c = await Store.change(() => { called = true; return null; });
  check('blocked database', r.status === 'blocked' && c.status === 'blocked' && !called);
  disk.blocked = false;
  const timer = global.setTimeout;
  global.setTimeout = (f, ms) => timer(f, ms === 5000 ? 5 : ms);
  disk.silent = true;
  r = await Store.read();
  check('an open that never answers is blocked', r.status === 'blocked');
  disk.silent = false;
  global.setTimeout = timer;
  check('opens again after that', (await Store.read()).status === 'ok');

  check('started', !Store.started(null) && !Store.started(fresh()) &&
    Store.started(played()));

  const vm = require('vm');
  for (const [file, name] of [['lantern.js', 'Lantern'], ['lantern-store.js', 'LanternStore'], ['lantern-story.js', 'LanternStory']]){
    const page = vm.createContext({ console });
    const code = require('fs').readFileSync(require('path').join(__dirname, '..', file), 'utf8');
    try { vm.runInContext(code.replace('(function(){', '(function(){ throw new Error("half loaded");'), page); } catch (e) { /* as in a page */ }
    let kind; try { kind = vm.runInContext('typeof ' + name, page); } catch (e) { kind = 'throws'; }
    check(name + ' that failed to load is only undefined', kind === 'undefined', kind);
  }

  await counting();
  process.exit(failed ? 1 : 0);
}

async function counting(){
  disk.data.clear();
  h.events = [event('a', NOW - HOUR)];
  h.asked = [];
  let writes = disk.writes;
  check('no game: nothing happens', await Store.countNow({ full: true }) === null && disk.writes === writes && h.asked.length === 0);

  await set(fresh());
  h.tasks = [daily('a', { tags: ['Sport'] }), daily('b', { tags: ['t2'] })];
  h.tags = [{ id: 't1', name: 'Sport' }, { id: 't2', name: 'x' }];
  await Store.change(held => { held.game.links = [['t1', 'vigor', 1], ['t2', 'mind', 1]]; held.game.taskLinks = [['b', 'craft', 1]]; return held; });

  writes = disk.writes;
  h.fail = 'null';
  const n = await Store.countNow({ full: true });
  h.fail = 'throw';
  const t = await Store.countNow({ full: true });
  h.fail = null;
  check('a failed event read writes nothing', n === null && t === null && disk.writes === writes);

  h.events = [event('a', NOW - 2 * HOUR, { streak: 8, value: -1 }), event('b', NOW - HOUR)];
  let report = await Store.countNow({ full: false });
  let r = await Store.read();
  const today = 20261225;
  check('counts days with the virtue of the task or its tag',
    JSON.stringify(r.game.days) === JSON.stringify([[today, 0, [['a', 'vigor'], ['b', 'craft']]]]), r.game.days);
  // daily 2 + streak + neglected = 4, b = 2, every daily = 3
  check('strikes and full lantern', report.strikes === 9 && report.fullLantern === true, report);
  check('strike notes of today', JSON.stringify(r.notes) === JSON.stringify([
    { day: today, task: '', title: 'Every daily of the day', bonus: [] },
    { day: today, task: 'a', title: 'Task a', bonus: ['streak', 'neglected'] },
    { day: today, task: 'b', title: 'Task b', bonus: [] }]), r.notes);
  check('a Shade appears with the health of an empty history', lr(r.game).shades[0].health === 15, lr(r.game).shades);

  writes = disk.writes;
  await Store.countNow({ full: true });
  check('counting twice writes nothing', disk.writes === writes, disk.writes - writes);

  await Store.change(held => { held.notes.push({ day: 20261224, task: 'z', title: 'old', bonus: [] }); return held; });
  await Store.countNow({ full: false });
  check('older strike notes are removed', (await Store.read()).notes.every(x => x.day === today));

  await set(fresh());
  h.tasks = [daily('a'), daily('b', { done: false })];
  h.events = [event('a', NOW - 3 * DAY), event('b', NOW - DAY), event('h', NOW, { kind: 'habitTap', taskType: null, dir: 1, log: true }),
    event('l', NOW, { kind: 'habitReps', taskType: null, dir: 1 })];
  h.tasks.push({ id: 'l', type: 'habit', difficulty: 'log', tags: [] });
  report = await Store.countNow({ full: false });
  r = await Store.read();
  check('quick count starts the day before yesterday', r.game.days.map(d => d[0]).join() === '20261224,20261225', r.game.days);
  check('log-only habits do not strike', r.game.strikes.every(x => x[1] !== 'h' && x[1] !== 'l'), r.game.strikes);
  await Store.countNow({ full: true });
  r = await Store.read();
  check('full count starts at startDay', r.game.days[0][0] === 20261222, r.game.days);

  await set(fresh());
  h.tasks = [];
  h.events = [event('a', NOW, { dev: 'other' }), event('b', NOW, { dev: '' }), event('c', NOW)];
  h.connected = true;
  await Store.countNow({ full: false });
  check('connected: events of other devices wait', (await Store.read()).game.days[0][2].map(x => x[0]).join() === 'b,c');
  await Store.countNow({ full: true, step: true });
  check('the sync step counts all events', (await Store.read()).game.days[0][2].length === 3);
  h.connected = false;

  // 14 days before today: 2 active days with 12 strikes each, so 3 usual days = 36.
  await set(fresh(NOW));
  h.events = [];
  for (const back of [1, 5]){
    for (let i = 0; i < 6; i++) h.events.push(event('p' + back + i, NOW - back * DAY));
  }
  await Store.countNow({ full: false });
  r = await Store.read();
  check('the Shade is measured on the history', lr(r.game).shades[0].health === 36, lr(r.game).shades);

  await set(fresh());
  h.events = [];
  h.pause = { paused: true, pausedDays: [], pausedAt: NOW - 2 * DAY };
  await Store.countNow({ full: false });
  h.pause = { paused: false, pausedDays: [] };
  await Store.countNow({ full: false });
  r = await Store.read();
  check('the pause span is kept', r.local.pausedFrom === 20261223 && r.local.pausedTo === 20261225, r.local);
  await Store.change(held => { held.game.days = [[20261222, 0, [['q', '']]]]; return held; });
  h.events = [event('a', NOW)];
  await Store.countNow({ full: false });
  r = await Store.read();
  check('paused days are not missed days', r.game.days[1][1] === 0, r.game.days);

  // -------------------------------------------------------------- the step up from version 1
  const reopen = async () => { if (disk.db) disk.db.onversionchange(); return Store.read(); };
  const v1Text = JSON.stringify(JSON.parse(require('fs').readFileSync(__dirname + '/fixtures/lantern/backup-with-game.json', 'utf8')).lantern);
  check('the fixture is a game of version 1', JSON.parse(v1Text).v === 1);
  disk.bare = true; disk.made = null;
  await reopen();
  check('the database is version 2, and a new one gets its store', disk.version === 2 && disk.made === 'kv', [disk.version, disk.made]);
  disk.bare = false; disk.made = null;
  await reopen();
  check('the store of version 1 stays', disk.made === null);
  disk.bare = undefined; disk.late = true;
  check('a tab that closes late does not lock the game out', (await reopen()).status !== 'blocked');
  await Store.reset();
  disk.data.set('game', v1Text); disk.data.set('safety', 'mine');
  h.book = null;
  r = await Store.read();
  check('a game of version 1 is read, and nothing is written for it', r.status === 'ok' && r.game.v === 2 && disk.data.get('game') === v1Text && !disk.data.has('v1'));
  await Store.change(held => { held.game.saved++; return held; });
  check('the first write keeps its text apart from the safety copy', disk.data.get('v1') === v1Text && disk.data.get('safety') === 'mine' &&
    JSON.parse(disk.data.get('game')).v === 2);
  await Store.change(held => { held.game.saved++; return held; });
  check('and only once', disk.data.get('v1') === v1Text);
  disk.data.set('safety', v1Text);
  check('a safety copy of version 1 can be loaded', await Store.restoreSafety() &&
    lr((await Store.read()).game).walked === lr(L.parseFile(v1Text).game).walked);
  await Store.reset();
  check('reset removes the kept text too', !disk.data.has('v1') && !disk.data.has('safety') && !disk.data.has('game'));

  // -------------------------------------------------------------- the "newer" flag of 1.11
  h.book = BOOK; h.now = NOW; h.connected = false;
  const flag = async o => { const local = Object.assign({}, disk.data.get('local'), { newer: true }, o); if (!('newerThan' in o)) delete local.newerThan; disk.data.set('local', local); };
  await set(played());
  await flag({});
  check('the flag of an older build does not block', !(await Store.read()).local.newer);
  h.events = [event('old', NOW - 5 * DAY), event('new', NOW)];
  await Store.countNow({ full: false });
  r = await Store.read();
  check('what was not counted meanwhile is counted', r.game.strikes.some(s => s[1] === 'old') && r.game.strikes.some(s => s[1] === 'new'), r.game.strikes);
  check('and the flag is gone for good', disk.data.get('local').newer === false);
  await flag({ newerThan: 2 });
  h.events.push(event('later', NOW));
  check('a flag of this build still blocks', (await Store.read()).local.newer && await Store.countNow({ full: false }) === null &&
    !(await Store.install({ id: 'moss', version: 1, title: 'Moss', content: 1 })));
  await Store.unlink();

  // -------------------------------------------------------------- a second package
  const moss = bookOf([[1, ['m1', 'm2']], [2, ['m3']]], 1);
  const files = { moss: moss };
  let shelf = files;
  Store.usePacks({ books: () => shelf, ready: () => Promise.resolve() });
  await set(played());
  h.events = [event('t1', NOW - 1000)];
  await Store.countNow({ full: false });
  const info = { id: 'moss', version: 1, title: 'Moss', author: 'Ann', content: 1 };
  const active = async () => L.activePack((await Store.read()).game), pack = async id => L.packOf((await Store.read()).game, id);
  check('install', await Store.install(info) && (await pack('moss')).on[0] === 1 && (await pack('moss')).name.join() === '1,Moss,Ann');
  const before = L.canon((await Store.read()).game);
  check('a wrong value from a package can not damage the game', !(await Store.install(Object.assign({}, info, { id: 'fen', version: '1.0' }))) && L.canon((await Store.read()).game) === before);
  check('activate', await Store.activate('moss') && await active() === 'moss');
  check('a story that is not here can not be activated', !(await Store.activate('fen')) && await active() === 'moss');
  await Store.change(held => { L.storyOf(held.game, 'moss').prologueWalked = 1; Store.noteAction(held, NOW, 'me'); return held; });
  h.events.push(event('t2', NOW));
  await Store.countNow({ full: false });
  r = await Store.read();
  const refs = game => game.strikes.map(s => s[1] + '>' + s[2].map(x => x[1]).join('+')).sort().join();
  check('strikes go to the Shade of the active story, the old ones stay', refs(r.game) === 't1>1,t2>moss:1', refs(r.game));
  shelf = {};
  h.events.push(event('t3', NOW + 1));
  await Store.countNow({ full: false });
  r = await Store.read();
  check('without its files the strikes still count', refs(r.game) === 't1>1,t2>moss:1,t3>moss:1', refs(r.game));
  check('the missing files are named', JSON.stringify(await Store.missingPacks()) === JSON.stringify([{ id: 'moss', version: 1, title: 'Moss', author: 'Ann' }]));
  shelf = null;
  h.events.push(event('t4', NOW + 2));
  check('while the files are being read nothing is counted, and nothing is lost', await Store.countNow({ full: false }) === null && refs((await Store.read()).game) === refs(r.game));
  check('and nothing is called missing', (await Store.missingPacks()).length === 0);
  shelf = files;
  await Store.countNow({ full: false });
  check('it is counted after that', refs((await Store.read()).game).includes('t4>moss:1'));
  const walked = await pack('moss');
  check('uninstall: off, the memory stays', await Store.uninstall('moss') && (await pack('moss')).on[0] === 0 && (await pack('moss')).story.prologueWalked === 1 && await active() !== 'moss');
  check('it does not come back by activate', !(await Store.activate('moss')));
  check('installed again it goes on', await Store.install(info) && L.same({ s: (await pack('moss')).story }, { s: walked.story }));
  const run = (await pack('moss')).story.run;
  check('restart: a new run', await Store.restart('moss') && (await pack('moss')).story.run === run + 1 && (await pack('moss')).story.prologueWalked === 0, run);
  const whole = L.canon((await Store.read()).game);
  check('forget: with the whole game as safety copy', await Store.forget('moss') && disk.data.get('safety') === whole && (await pack('moss')).story === null);
  check('a second tap does not replace the safety copy', !(await Store.forget('moss')) && disk.data.get('safety') === whole);
  await Store.install(Object.assign({}, info, { id: 'constructor' }));
  check('a missing package with an inherited name is named too', (await Store.missingPacks()).map(p => p.id).join() === 'constructor');
  await Store.uninstall('constructor');
  check('no story at all', await Store.activate('') && await active() === '');
  h.events.push(event('t5', NOW + 3));
  await Store.countNow({ full: false });
  check('the day still counts without a story', (await Store.read()).status === 'ok' && (await Store.read()).game.days.length > 0);
  await Store.reset();
  check('install begins a game when there is none', await Store.install(info) && (await pack('moss')).on[0] === 1);
  disk.data.set('game', '{"v":3}');
  check('a game of a newer build is never touched', !(await Store.install(info)) && !(await Store.forget('moss')) && disk.data.get('game') === '{"v":3}');

  // -------------------------------------------------------------- where the stories stand
  const g = JSON.parse(L.canon(L.newGame(NOW, 'UTC', 'me', 'g1')));
  const put = (id, walked, prologue) => { const n = L.install(L.parse(L.canon(g)).game, id, 1, 'T ' + id, '', 1, NOW); Object.assign(g, JSON.parse(L.canon(n)));
    const s = L.storyOf(g, id); if (s) Object.assign(s, { walked: walked, prologueWalked: prologue }); };
  put('fen', 2, 1); put('moss', 4, 1); put('new', 0, 0); put('off', 3, 1);
  Object.assign(lr(g), { walked: 5, prologueWalked: 1 });
  L.packOf(g, 'off').on = [0, NOW];
  g.active = ['moss', NOW];
  const steps = n => Array(n).fill('x');
  const shape = (...n) => ({ stages: n.map((k, i) => ({ number: i + 1, scenes: steps(k) })) });
  const rows = L.progress(g, { fen: shape(2, 3), [LR]: shape(3, 2) }).map(x => [x[0], x[2], x[3], x[4]].join());
  check('progress: the active story first, no book = 0, after the end the last stage', rows.join(' ') === 'moss,0,4,0 fen,2,2,5 lantern-road,2,5,5', rows);
}
main().catch(e => { console.log('[FAIL] threw ' + e.stack); process.exit(1); });
