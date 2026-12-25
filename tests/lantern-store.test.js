// lantern-store.test.js -- storage of the shared story game and the counting call.
// Run: node tests/lantern-store.test.js   (also run by node tests/run.js)
global.Lantern = require('../lantern.js');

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
global.indexedDB = { open(){
  const r = {};
  setImmediate(() => {
    if (disk.silent) return;
    if (disk.blocked){ r.onblocked(); return; }
    disk.opened++;
    disk.db = r.result = { closed: false, transaction, close(){ this.closed = true; }, objectStoreNames: { contains: () => true } };
    r.onsuccess();
  });
  return r;
} };
const ls = new Map();
global.localStorage = { getItem: k => ls.get(k) || null, setItem: (k, v) => ls.set(k, v) };
const windowListeners = [];
global.addEventListener = (type, f) => { if (type === 'storage') windowListeners.push(f); };

const Store = require('../lantern-store.js');
const L = global.Lantern;

let failed = 0;
function check(name, ok, detail){
  if (ok) console.log('[PASS] ' + name);
  else { failed++; console.log('[FAIL] ' + name + (detail === undefined ? '' : ' -- ' + JSON.stringify(detail))); }
}

// ---------------------------------------------------------------- a host
const NOW = Date.UTC(2026, 11, 25, 12), HOUR = 3600000, DAY = 24 * HOUR;
const event = (id, at, o) => Object.assign({ uid: id, ts: at, kind: 'complete', taskType: 'daily', taskId: id, taskTitle: 'Task ' + id, dev: 'me' }, o);
const h = { events: [], tasks: [], tags: [], pause: { paused: false, pausedDays: [] }, connected: false, fail: null, asked: [] };
const host = {
  events: ({ from }) => { h.asked.push(from); if (h.fail === 'throw') return Promise.reject(new Error('x'));
    return Promise.resolve(h.fail === 'null' ? null : h.events.filter(e => e.ts >= from)); },
  tasks: () => h.tasks, tags: () => h.tags, pause: () => h.pause,
  book: () => ({ stages: [{ number: 1, scenes: ['s1', 's2'], shade: true }], finds: ['f1', 'f2'] }),
  now: () => NOW, zone: () => 'UTC', dev: () => 'me', connected: () => h.connected
};
const fresh = start => L.newGame(start || NOW - 10 * DAY, 'UTC', 'me', 'g1');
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

  for (const [status, text] of [['damaged', '{"v":1}'], ['newer', '{"v":2}']]){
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
    Store.started(Object.assign(fresh(), { story: Object.assign(fresh().story, { prologueWalked: 1 }) })));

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
  check('a Shade appears with the health of an empty history', r.game.story.shades[0].health === 15, r.game.story.shades);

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
  check('the Shade is measured on the history', r.game.story.shades[0].health === 36, r.game.story.shades);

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
}
main().catch(e => { console.log('[FAIL] threw ' + e.stack); process.exit(1); });
