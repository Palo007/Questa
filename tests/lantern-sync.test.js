// lantern-sync.test.js -- the sync step of the shared story game: fake devices over one fake Dropbox.
// Real lantern.js, lantern-store.js and sync.js. Run: node tests/lantern-sync.test.js
require('./_words.js'); // tr() for the pieces of the app
const fs = require('fs'), path = require('path'), vm = require('vm');
const L = require('../lantern.js'), Story = require('../lantern-story.js');
const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const makeStore = new Function('Lantern', 'LanternStory', 'indexedDB', 'localStorage', 'addEventListener', source('lantern-store.js') + '\n;return LanternStore;');

let failed = 0;
function check(name, ok, detail){
  if (ok) console.log('[PASS] ' + name);
  else { failed++; console.log('[FAIL] ' + name + (detail === undefined ? '' : ' -- ' + JSON.stringify(detail))); }
}

// ---------------------------------------------------------------- a small IndexedDB
function fakeDatabase(){
  const disk = { data: new Map(), writes: 0 };
  let queue = Promise.resolve();
  const db = { close(){}, transaction(){
    const tx = {}, ops = [];
    let staged, aborted = false;
    const request = fn => { const r = {}; ops.push(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); }); return r; };
    tx.abort = () => { aborted = true; };
    tx.objectStore = () => ({ get: k => request(() => staged.get(k)),
      put: (v, k) => request(() => { staged.set(k, structuredClone(v)); disk.writes++; }),
      delete: k => request(() => { staged.delete(k); disk.writes++; }) });
    queue = queue.then(() => {
      staged = new Map(disk.data);
      while (ops.length && !aborted) ops.shift()();
      if (aborted) tx.onabort(); else { disk.data = staged; tx.oncomplete(); }
    });
    return tx;
  } };
  disk.idb = { open(){ const r = { result: db }; Promise.resolve().then(() => r.onsuccess()); return r; } };
  return disk;
}

// ---------------------------------------------------------------- the world
const START = Date.UTC(2026, 11, 20, 8), HOUR = 3600000, DAY = 24 * HOUR;
const GAME = '/lantern/game.json';
const bookOf = (stages, content) => Story.makeBook([{ finds: ['f1', 'f2', 'f3'].map(id => ({ id: id, text: id })),
  stages: stages.map(([number, scenes]) => ({ number: number, title: 'Stage ' + number, scenes: scenes })),
  shades: stages.map(([number]) => ({ stage: number, name: 'Shade ' + number, arrives: 'a', falls: 'f' })),
  scenes: [].concat(...stages.map(s => s[1])).map(id => ({ id: id, title: id, text: id, choices: [] })) }], content);
const BOOK = bookOf([
  [1, ['a1', 'a2']], [2, ['b1', 'b2']],
  [3, Array.from({ length: 40 }, (x, i) => 'c' + i)]]);
const LR = L.LANTERN_ROAD, lr = game => L.storyOf(game, LR);
class Conflict extends Error {}

function world(){
  const w = { now: START, files: new Map(), rev: 0, uploads: 0, requests: 0, log: new Map() };
  w.put = (name, text) => { w.files.set(name, { text: text, rev: 'r' + (++w.rev) }); };
  w.file = () => JSON.parse(w.files.get(GAME).text);
  w.device = name => device(w, name);
  return w;
}

function device(w, name){
  const disk = fakeDatabase();
  const d = { name, disk, own: [], events: [], offline: false, loseAnswer: false, beforeUpload: null, book: BOOK, enabled: true,
    connected: true, classes: [], asked: 0, eventsFail: false };
  const S = d.store = makeStore(L, Story, disk.idb, { setItem(){}, getItem: () => null }, () => {});
  S.use({ events: async ({ from }) => d.eventsFail ? null : d.events.filter(e => e.ts >= from), tasks: () => [], tags: () => [],
    pause: () => ({ paused: false, pausedDays: [] }), book: () => d.book, now: () => w.now, zone: () => 'UTC', dev: () => name,
    connected: () => d.connected, enabled: () => d.enabled, setClass: c => d.classes.push(c), askSync: () => { d.asked++; } });
  const net = () => { w.requests++; if (d.offline) throw new TypeError('Failed to fetch'); };
  d.dbx = {
    async download(p){ net(); const f = w.files.get(p); return f ? { text: f.text, rev: f.rev } : null; },
    async upload(p, text, rev){
      net();
      if (d.beforeUpload){ const hook = d.beforeUpload; d.beforeUpload = null; await hook(); }
      const f = w.files.get(p);
      if (f ? f.rev !== rev : rev) throw new Conflict('conflict');
      w.put(p, text);
      w.uploads++;
      if (d.loseAnswer){ d.loseAnswer = false; throw new TypeError('Failed to fetch'); }
    },
    async uploadText(p, text){ net(); if (d.failText) throw new Error('no space'); w.put(p, text); },
    isConflict: e => e instanceof Conflict
  };
  d.events_ = () => {
    if (d.offline) return;
    w.log.set(name, d.own.slice());
    d.events = [].concat(...w.log.values());
  };
  d.sync = async () => { if (!d.connected) return; d.events_(); await S.gameStep(d.dbx); };
  d.create = o => S.change(held => { held.game = Object.assign(L.newGame(START, 'UTC', name, 'own-' + name), o); return held; });
  d.start = async () => { await d.create(); await d.act(g => { lr(g).prologueWalked = 1; }); };
  d.act = fn => { w.now += 1000; return S.change(held => {
    if (!held.game) return null;
    fn(held.game); S.noteAction(held, w.now, name); return held; }); };
  d.walk = () => d.act(g => { lr(g).walked++; lr(g).choices.push({ scene: 's' + lr(g).walked, choice: name + w.now, tier: null, dice: null,
    bonus: 0, target: 0, skill: false, ally: null, at: w.now }); });
  d.tap = async task => {
    w.now += 1000;
    const e = { uid: name + w.now, ts: w.now, dev: name, kind: 'habitTap', dir: 1, taskId: task, taskTitle: task, value: 0 };
    d.own.push(e); d.events.push(e);
    await S.countNow({ full: false });
    return e;
  };
  d.disconnect = async () => { d.connected = false; await S.unlink(); };
  d.read = () => S.read();
  d.replace = async copy => { w.now += 1000; return S.change(held => { held.game = L.replaceGame(held.game, copy, w.now);
    if (d.connected) held.local.pending = 'p' + w.now + name; return held; }); };
  return d;
}

const hitsOf = (game, day, task) => [].concat(...game.strikes.filter(r => r[0] === day && r[1] === task).map(r => r[2]));
const taps = (game, day, task) => hitsOf(game, day, task).length;
const strikes = (game, day, task) => hitsOf(game, day, task).reduce((n, h) => n + h[0], 0);
const equal = async (...devices) => {
  const games = await Promise.all(devices.map(async d => (await d.read()).game));
  return games.every(g => L.same(g, games[0]));
};
const local = async d => (await d.read()).local;
const story = async d => lr((await d.read()).game);

// Two devices that have met: same game, walked 0.
async function pair(){
  const w = world(), a = w.device('a'), b = w.device('b');
  await a.start(); await a.sync(); await b.sync();
  return { w, a, b };
}

const cases = {
  async 'a first contact drops pending'(){
    const { w, a, b } = await pair();
    await a.walk(); await a.sync();
    const c = w.device('c');
    await c.start();
    const copy = L.newGame(START, 'UTC', 'c', 'copy');
    L.packOf(copy, LR).story = await story(c);
    await c.replace(copy);
    check('pending is set, no file known', (await local(c)).pending !== null && (await local(c)).known === '');
    await c.tap('t'); await c.sync();
    check('no mark goes into the file', w.file().deviceId === 'c' && w.file().replace === null, [w.file().deviceId, w.file().replace]);
    check('the further story stays', (await story(c)).walked === 1 && lr(w.file().game).walked === 1, (await story(c)).walked);
    check('nothing waits', (await local(c)).pending === null);
  },
  async 'played or replaced during an upload'(){
    const { w, a } = await pair();
    await a.walk();
    a.beforeUpload = () => a.walk();
    await a.sync();
    let l = await local(a);
    check('what was played meanwhile is not sent yet', l.sentSeq < l.playSeq, [l.sentSeq, l.playSeq]);
    const copy = L.newGame(START, 'UTC', 'a', 'copy');
    lr(copy).prologueWalked = 1;
    await a.replace(copy);
    const first = (await local(a)).pending;
    a.beforeUpload = () => a.replace(copy);
    await a.sync();
    const second = (await local(a)).pending;
    check('the newer replace waits', second !== null && second !== first && w.file().replace === first, [first, second]);
  },
  async 'the Shade is fitted only before the first sync'(){
    const { w, a } = await pair();
    const health = (await story(a)).shades[0].health;
    for (const back of [1, 5]) for (let i = 0; i < 9; i++){
      a.own.push({ uid: 'h' + back + i, ts: START - back * DAY, dev: 'a', kind: 'habitTap', dir: 1, taskId: 'h' + i, taskTitle: 'h', value: 0 });
    }
    w.files.delete(GAME);
    await a.sync();
    check('the file is made again, the Shade is as before', lr(w.file().game).shades[0].health === health, [health, lr(w.file().game).shades]);
    const c = w.device('c');
    await c.start();
    c.own.push(...a.own);
    w.files.delete(GAME); w.log.clear();
    await c.sync();
    check('never synced: it is measured on the history', (await story(c)).shades[0].health > health, (await story(c)).shades);
  },
  async 'force pull repairs a broken game never synced'(){
    const { w } = await pair();
    const c = w.device('c');
    await c.create();
    c.disk.data.set('game', '{"v":1}');
    await c.store.gameForcePull(c.dbx);
    const r = await c.read();
    check('the game is the file\'s', r.status === 'ok' && L.same(r.game, w.file().game), [r.status, r.local.lastError]);
  },
  async 'play here, then there'(){
    const { w, a, b } = await pair();
    await a.walk(); await a.tap('t'); await a.sync(); await b.sync();
    check('b has the story of a', (await story(b)).walked === 1);
    await b.walk(); await b.tap('t'); await b.sync(); await a.sync();
    check('a goes on where b was', (await story(a)).walked === 2 && await equal(a, b));
    check('both taps count once', strikes((await a.read()).game, 20261220, 't') === 2);
    check('nothing was dropped', !(await local(a)).continued && !(await local(b)).continued);
    check('the file has the agreed form', Object.keys(w.file()).join() === 'format,savedAt,deviceId,replace,game' &&
      w.file().format === 'lantern-road' && w.file().deviceId === 'b' && w.file().replace === null);
    check('the file holds the canonical text', w.files.get(GAME).text.endsWith('"game":' + L.canon((await b.read()).game) + '}'));
  },
  async 'both offline, then both sync'(){
    const { w, a, b } = await pair();
    a.offline = b.offline = true;
    await a.walk(); await a.walk(); await a.tap('t'); await b.walk(); await b.tap('t'); await b.tap('u');
    await a.sync();
    check('offline: the error is noted, the story stays', (await local(a)).lastError !== '' && (await story(a)).walked === 2);
    a.offline = b.offline = false;
    await a.sync(); await b.sync(); await a.sync(); await b.sync();
    check('the further story wins', (await story(b)).walked === 2 && await equal(a, b));
    check('the dropped one is told, only there', (await local(b)).continued && !(await local(a)).continued);
    const g = (await a.read()).game;
    check('all taps are there', taps(g, 20261220, 't') === 2 && taps(g, 20261220, 'u') === 1, g.strikes);
    check('the error is gone', (await local(a)).lastError === '');
  },
  async 'a dropped story is told once'(){
    const { w, a, b } = await pair();
    await a.walk(); await a.walk(); await a.sync();
    await b.walk(); await b.tap('t');
    const real = b.dbx.upload;
    b.dbx.upload = async () => { throw new TypeError('Failed to fetch'); };
    await b.sync();
    check('told though the upload failed', (await local(b)).continued && (await local(b)).lastError !== '');
    await b.store.change(held => { held.local.continued = false; return held; });
    const copy = L.newGame(START, 'UTC', 'a', 'copy');
    lr(copy).prologueWalked = 1;
    await a.replace(copy); await a.sync();
    b.dbx.upload = real;
    await b.sync();
    check('the story of a replaced by a is no loss of b', (await story(b)).walked === 0 && !(await local(b)).continued && w.uploads > 0);
  },
  async 'first contact of two games'(){
    const w = world(), a = w.device('a'), b = w.device('b');
    await a.start(); await a.walk(); await b.start(); await b.walk(); await b.walk();
    await a.sync();
    const id = w.file().game.gameId;
    check('the first upload gives a new game id', id !== 'own-a' && (await local(a)).known === id && (await a.read()).game.gameId === id);
    await b.sync(); await a.sync();
    check('the further game wins, the id of the file stays', (await story(a)).walked === 2 && w.file().game.gameId === id && await equal(a, b));
    check('b knows it, nothing was dropped at b', (await local(b)).known === id && !(await local(b)).continued);
    check('a had sent its story, so no message', !(await local(a)).continued);
  },
  async 'not started and no game'(){
    const w = world(), a = w.device('a'), b = w.device('b');
    await a.create(); await a.tap('t'); await a.sync();
    check('a game that is not started is counted, not uploaded', w.files.size === 0 && taps((await a.read()).game, 20261220, 't') === 1);
    await b.sync();
    check('no game anywhere: nothing', (await b.read()).status === 'none' && w.files.size === 0);
  },
  async 'conflict while uploading'(){
    const { w, a, b } = await pair();
    await a.walk(); await b.tap('t');
    a.beforeUpload = () => b.sync();
    await a.sync(); await b.sync();
    check('the conflict is merged', (await story(b)).walked === 1 && taps((await a.read()).game, 20261220, 't') === 1 && await equal(a, b));
    await a.walk();
    const before = w.uploads;
    let tries = 0;
    const real = a.dbx.upload;
    a.dbx.upload = async () => { tries++; throw new Conflict('x'); };
    await a.sync();
    check('at most 3 rounds, then an error', tries === 3 && (await local(a)).lastError !== '' && w.uploads === before, tries);
    a.dbx.upload = real;
    await a.sync();
    check('the next step brings it', lr(w.file().game).walked === 2 && (await local(a)).lastError === '');
  },
  async 'answer lost after the upload of a replace'(){
    const { w, a, b } = await pair();
    await a.walk(); await a.sync(); await b.sync();
    const copy = L.newGame(START, 'UTC', 'a', 'copy');
    lr(copy).prologueWalked = 1;
    await a.replace(copy);
    const pending = (await local(a)).pending;
    a.loseAnswer = true;
    await a.sync();
    check('pending stays until the upload is confirmed', (await local(a)).pending === pending && w.file().replace === pending);
    await b.sync(); await b.walk(); await b.sync();
    const epoch = w.file().game.epoch;
    await a.sync();
    check('it is not repeated: what b played since stays', (await story(a)).walked === 1 && w.file().game.epoch === epoch && (await local(a)).pending === null);
    check('both the same', await equal(a, b));
  },
  async 'replace wins once'(){
    const { w, a, b } = await pair();
    for (let i = 0; i < 3; i++) await a.walk();
    await a.tap('t'); await a.sync(); await b.sync();
    const copy = L.newGame(START, 'UTC', 'a', 'copy');
    lr(copy).prologueWalked = 1;
    await a.replace(copy); await a.sync(); await b.sync();
    check('b has the replaced story', (await story(b)).walked === 0 && await equal(a, b));
    check('pending is gone', (await local(a)).pending === null);
    check('the taps from before are not counted again', strikes((await b.read()).game, 20261220, 't') === 0);
    await b.walk(); await b.sync(); await a.sync(); await b.sync();
    check('later play stays', (await story(a)).walked === 1 && await equal(a, b));
  },
  async 'force push'(){
    const { w, a, b } = await pair();
    await b.walk(); await b.walk(); await b.sync();
    await a.tap('t');
    await a.store.gameForcePush(a.dbx);
    check('the story of a is in Dropbox though b was further', lr(w.file().game).walked === 0 && (await local(a)).pending === null);
    await b.sync(); await a.sync();
    check('b takes it', (await story(b)).walked === 0 && await equal(a, b));
    check('days stay', (await b.read()).game.days.length === 1);
    a.offline = true;
    await a.store.gameForcePush(a.dbx);
    check('offline: it waits', (await local(a)).pending !== null);
    a.offline = false;
    await b.walk(); await b.sync(); await a.sync();
    check('and is done by the next step', lr(w.file().game).walked === 0);
    const c = w.device('c');
    await c.start(); await c.tap('t');
    const from = (await c.read()).game.strikeFrom;
    await c.store.gameForcePush(c.dbx);
    check('first contact merges by progress', (await local(c)).known === w.file().game.gameId && (await c.read()).game.strikeFrom <= from);
    const e = world(), f = e.device('f');
    await f.create(); await f.store.gameForcePush(f.dbx);
    check('not started: only the normal step', e.files.size === 0 && (await local(f)).pending === null);
  },
  async 'force pull'(){
    const { w, a, b } = await pair();
    await a.walk(); await a.sync();
    await b.walk(); await b.walk();
    const own = L.canon((await b.read()).game), uploads = w.uploads;
    b.events_();
    await b.store.gameForcePull(b.dbx);
    const r = await b.read();
    check('own is what Dropbox has', lr(r.game).walked === 1 && L.canon(r.game) === L.canon(w.file().game));
    check('nothing is uploaded, a safety copy is kept', w.uploads === uploads && b.disk.data.get('safety') === own);
    check('the story counts as sent', r.local.sentSeq === r.local.playSeq && r.local.pending === null && !r.local.continued);
    await b.walk();
    for (const [name, text] of [['damaged', '{"format":"lantern-road"'], ['newer', JSON.stringify({ format: 'lantern-road', game: { v: 3 } })]]){
      w.put(GAME, text);
      await b.store.gameForcePull(b.dbx);
      check(name + ' file: own stays', (await story(b)).walked === 2 && w.files.get(GAME).text === text);
    }
    w.files.clear();
    await b.store.gameForcePull(b.dbx);
    check('no file: own stays', (await story(b)).walked === 2 && w.files.size === 0);
  },
  async 'disconnect in the middle of the step'(){
    const { w, a, b } = await pair();
    await b.walk(); await b.sync();
    const download = a.dbx.download;
    a.dbx.download = async p => { const f = await download(p); await a.disconnect(); return f; };
    const link = (await local(a)).linkNo;
    await a.sync();
    let r = await a.read();
    check('nothing is written after the download', lr(r.game).walked === 0 && r.local.known === '' && r.local.linkNo === link + 1 && r.local.lastError === '');
    a.dbx.download = download; a.connected = true;
    await a.walk(); await a.walk();
    a.beforeUpload = () => a.disconnect();
    await a.sync();
    r = await a.read();
    check('nor after the upload', r.local.known === '' && r.local.sentSeq < r.local.playSeq, r.local);
    a.connected = true;
    await a.sync(); await b.sync();
    check('connected again: both the same', await equal(a, b) && (await story(b)).walked === 2);
  },
  async 'damaged file'(){
    const { w, a, b } = await pair();
    const copies = () => [...w.files.keys()].filter(k => k.startsWith('/lantern/bad-'));
    w.put(GAME, '{"format":"lantern-road","game":{"v":1}}');
    a.failText = true;
    await a.sync();
    check('no copy, no replacing', (await local(a)).lastError !== '' && copies().length === 0 && w.file().game.v === 1 && !w.file().game.packs);
    a.failText = false;
    const real = a.dbx.upload;
    a.dbx.upload = async () => { throw new TypeError('Failed to fetch'); };
    await a.sync(); w.now += 5; await a.sync();
    check('one copy for one rev', copies().length === 1, copies());
    a.dbx.upload = real;
    await a.sync();
    check('then it is replaced', L.parse(w.file().game).result === 'ok' && copies().length === 1);
    await b.sync(); await a.sync();
    check('b follows', await equal(a, b));
    w.put(GAME, 'nonsense');
    a.beforeUpload = () => { w.put(GAME, 'other nonsense'); };
    await a.sync();
    check('replaced only while it is the same', copies().length >= 2 && L.parse(w.file().game).result === 'ok');
  },
  async 'newer file'(){
    const { w, a } = await pair();
    await a.walk();
    const good = w.files.get(GAME).text;
    for (const [task, change] of [['t2', g => { g.v = 3; }], ['t3', g => { g.v = 1; g.content = 99; }]]){
      const text = JSON.parse(good); change(text.game);
      w.put(GAME, JSON.stringify(text));
      const uploads = w.uploads, now = w.files.get(GAME).text;
      await a.tap('t'); await a.sync();
      const l = await local(a);
      check('nothing is written, it is noted', l.newer && w.uploads === uploads && w.files.get(GAME).text === now && w.files.size === 1);
      await a.store.countNow({ full: true });
      await a.tap(task);
      check('own is not counted while newer', !JSON.parse(a.disk.data.get('game')).strikes.some(r => r[1] === task));
      w.put(GAME, good);
      await a.sync();
      check('a readable file ends it', !(await local(a)).newer && (await story(a)).walked === 1);
    }
    const text = JSON.parse(good); text.game.v = 3; w.put(GAME, JSON.stringify(text));
    await a.sync(); await a.disconnect();
    check('a disconnect ends it too', !(await local(a)).newer);
  },
  async 'no idle uploads'(){
    const { w, a, b } = await pair();
    await a.walk(); await a.tap('t'); await b.tap('u');
    for (let i = 0; i < 3; i++){ await a.sync(); await b.sync(); }
    const uploads = w.uploads, writes = a.disk.writes + b.disk.writes;
    for (let i = 0; i < 20; i++){ w.now += 60000; await a.sync(); await b.sync(); }
    check('no local write either', a.disk.writes + b.disk.writes === writes);
    for (let i = 0; i < 20; i++){ w.now += 3 * HOUR; await a.sync(); await b.sync(); }
    check('same content: no upload in 80 steps, also over days', w.uploads === uploads, w.uploads - uploads);
  },
  async 'off, no story, no events'(){
    const { w, a } = await pair();
    await a.walk();
    const requests = w.requests;
    a.enabled = false; await a.sync(); await a.store.gameForcePush(a.dbx); await a.store.gameForcePull(a.dbx);
    a.enabled = true; a.book = null; await a.sync();
    check('off or without a book: no request', w.requests === requests);
    await makeStore(L, Story, fakeDatabase().idb, {}, () => {}).gameStep(a.dbx);
    check('no host: no request', w.requests === requests);
    a.book = BOOK; a.eventsFail = true;
    await a.sync();
    check('no events: an error and no upload', (await local(a)).lastError !== '' && lr(w.file().game).walked === 0);
  },
  async 'class and hooks'(){
    const { a, b } = await pair();
    await a.act(g => { g.class = ['mage', 0, 0]; }); await a.sync(); await b.sync();
    check('the class goes to the character', b.classes.join() === 'mage', b.classes);
    const before = lr((await b.read()).game).at;
    await b.store.change(held => { b.store.noteAction(held, 5, 'b'); return held; });
    const r = await b.read();
    check('noteAction: number, time after the last one, device', r.local.playSeq === 1 && lr(r.game).at === before + 1 && lr(r.game).dev === 'b');
    b.store.askSync();
    check('askSync reaches the host', b.asked === 1);
  },
  // The game file was deleted and made again: a waiting force push is no first contact.
  async 'force push to a file made again'(){
    for (const offline of [false, true]){
      const { w, a, b } = await pair();
      await a.tap('t'); await a.tap('t');   // not synced yet
      w.now += 60000;
      if (offline){ a.offline = true; await a.store.gameForcePush(a.dbx); a.offline = false; }
      w.files.delete(GAME); await b.sync();
      if (offline) await a.sync(); else await a.store.gameForcePush(a.dbx);
      await b.sync(); await a.sync();
      const g = (await a.read()).game;
      check('the taps count once' + (offline ? ', push made offline' : ''), strikes(g, 20261220, 't') <= 2 && await equal(a, b), g.strikes);
      check('the id of the new file is taken', (await local(a)).known === w.file().game.gameId && (await local(a)).pending === null);
    }
  },
  async 'an older push never undoes a newer one'(){
    const { w, a, b } = await pair();
    await a.walk(); await a.sync(); await b.sync();
    a.loseAnswer = true; await a.store.gameForcePush(a.dbx);
    const first = (await local(a)).pending;
    await b.sync(); await b.walk(); await b.walk(); await b.store.gameForcePush(b.dbx);
    const marks = w.file().replace.split(' ');
    check('the marks, newest first', marks.length === 2 && marks[1] === first, marks);
    await a.sync(); await b.sync();
    check('the newer push stays', lr(w.file().game).walked === 3 && (await story(b)).walked === 3 && (await local(a)).pending === null);
    const kept = w.file().replace;
    await a.walk(); await a.sync();
    check('without pending the marks are passed on', w.file().replace === kept);
    for (let i = 0; i < 12; i++){ await a.walk(); await a.store.gameForcePush(a.dbx); }
    check('10 marks are kept', w.file().replace.split(' ').length === 10);
  },
  async 'force pull before the first sync'(){
    const { w, a, b } = await pair();
    await b.disconnect();
    for (let i = 0; i < 5; i++) await b.walk();
    b.connected = true;
    await b.store.gameForcePull(b.dbx);
    check('only the normal step: the further story stays', (await story(b)).walked === 5 && lr(w.file().game).walked === 5);
  },
  async 'no game anywhere ends the error'(){
    const w = world(), a = w.device('a');
    a.offline = true; await a.sync();
    check('offline: noted', (await local(a)).lastError !== '');
    a.offline = false; await a.sync();
    check('a good step ends it', (await local(a)).lastError === '' && w.files.size === 0 && (await a.read()).status === 'none');
  },
  async 'pending without the game connected'(){
    const { w, a } = await pair();
    const copy = L.newGame(START, 'UTC', 'a', 'copy');
    lr(copy).prologueWalked = 1;
    a.connected = false;   // the game switched off, the file is still known
    w.now += 1000; await a.store.importGame(copy, false);
    check('restore sets pending while the file is known', (await local(a)).pending !== null);
    await a.disconnect();
    check('a disconnect drops pending', (await local(a)).pending === null);
    w.now += 1000; await a.store.importGame(copy, false);
    check('not connected and nothing known: no pending', (await local(a)).pending === null);
    const c = await pair();
    await c.a.tap('t');
    c.a.enabled = false;
    const requests = c.w.requests;
    c.w.now += 1000; await c.a.store.gameForcePush(c.a.dbx);
    check('force push with the game off: pending, no request', (await local(c.a)).pending !== null && c.w.requests === requests);
  },
  async 'force push replaces'(){
    const { w, a } = await pair();
    await a.tap('t'); await a.sync();
    w.now += 1000;
    await a.store.gameForcePush(a.dbx);
    // Changed rule (CONTRACT, final review): the own game is pushed unchanged; only the epoch makes it win.
    check('the push keeps strikeFrom and the taps', w.file().game.strikeFrom < w.now && w.file().game.saved === w.now &&
      taps(w.file().game, 20261220, 't') === 1, [w.file().game.strikeFrom, w.file().game.saved, w.now]);
    a.offline = true; await a.store.gameForcePush(a.dbx); a.offline = false;
    check('it waits', (await local(a)).pending !== null);
    await a.store.gameForcePull(a.dbx);
    check('a force pull drops pending', (await local(a)).pending === null);
  },
  async 'a tap counted elsewhere survives a force push'(){
    const { a, b } = await pair();
    await b.tap('t'); await b.sync();
    await a.disconnect();
    await b.store.gameForcePush(b.dbx);
    a.connected = true; await a.sync(); await b.sync();
    for (const d of [a, b]){
      const rows = (await d.read()).game.strikes.filter(r => r[1] === 't');
      check('one row on ' + d.name, JSON.stringify(rows) === JSON.stringify([[20261220, 't', [[1, '1', 0]]]]), rows);
    }
  },
  async 'a force push does not lift the strike cap'(){
    const { a } = await pair();
    for (let i = 0; i < 3; i++) await a.tap('t');
    await a.sync();
    await a.store.gameForcePush(a.dbx);
    for (let i = 0; i < 2; i++) await a.tap('t');
    await a.sync();
    const g = (await a.read()).game;
    check('3 strikes in total', strikes(g, 20261220, 't') === 3, g.strikes);
  },
  async 'the safety copy comes back'(){
    const { w, a, b } = await pair();
    await a.walk(); await a.walk(); await a.sync(); await b.sync();
    const S = a.store;
    check('no copy at first', S.safetySaved(await a.read()) === 0 && !(await S.restoreSafety()));
    const own = (await a.read()).game;
    w.now += 1000; await S.importGame(Object.assign(L.newGame(START, 'UTC', 'x', 'other'), {}), false); await a.sync(); await b.sync();
    check('replaced everywhere', (await story(a)).walked === 0 && (await story(b)).walked === 0);
    check('the copy is dated by the game', S.safetySaved(await a.read()) === own.saved, [S.safetySaved(await a.read()), own.saved]);
    w.now += 1000;
    check('restored', await S.restoreSafety());
    check('the old story is back', (await story(a)).walked === 2);
    check('pending is set', (await local(a)).pending !== null);
    await a.sync(); await b.sync();
    check('the other device follows', (await story(b)).walked === 2, (await story(b)).walked);
    w.now += 1000; await S.restoreSafety();
    check('twice: back to where you were', (await story(a)).walked === 0);
    w.now += 1000; await S.restoreSafety();
    check('and again', (await story(a)).walked === 2);
  },
  async 'a safety copy that changed after the question is not loaded'(){
    const { w, a } = await pair();
    await a.walk();
    w.now += 1000; await a.store.importGame(Object.assign(L.newGame(START, 'UTC', 'x', 'other'), {}), false);
    const asked = a.store.safetySaved(await a.read());
    w.now += 1000; await a.store.restoreSafety();   // another tab goes back first
    const before = a.disk.data.get('game');
    check('not loaded', !(await a.store.restoreSafety(asked)) && a.disk.data.get('game') === before);
    check('the present copy loads', await a.store.restoreSafety(a.store.safetySaved(await a.read())));
  },
  async 'an unreadable safety copy'(){
    const { a } = await pair();
    for (const bad of ['{broken', '{"v":99}']){
      a.disk.data.set('safety', bad);
      const before = a.disk.data.get('game');
      check(bad + ': no copy offered', a.store.safetySaved(await a.read()) === 0);
      check(bad + ': not restored, nothing touched', !(await a.store.restoreSafety()) &&
        a.disk.data.get('safety') === bad && a.disk.data.get('game') === before && (await local(a)).pending === null);
    }
  },
  async 'a title that is not text'(){
    const w = world(), a = w.device('a');
    await a.start();
    for (const [task, title] of [['t', 5], ['u', null], ['x', { a: 1 }]]){
      w.now += 1000;
      a.events.push({ uid: task, ts: w.now, dev: 'a', kind: 'habitTap', dir: 1, taskId: task, taskTitle: title, value: 0 });
    }
    await a.store.countNow({ full: false });
    const g = (await a.read()).game;
    check('counted', ['t', 'u', 'x'].every(k => taps(g, 20261220, k) === 1), g.strikes);
  },
  async 'the Shade measures again only before the first sync'(){
    const odd = d => d.store.change(held => { lr(held.game).shades = [{ stage: 1, health: 999, carried: 0, fellBy: null, vow: null }]; return held; });
    const health = async d => (await story(d)).shades[0].health;
    const w = world(), a = w.device('a');
    await a.start(); await odd(a); await a.store.countNow({ full: true });
    check('count before the first sync', await health(a) !== 999);
    await odd(a); await a.sync();
    check('first sync without a file', await health(a) !== 999);
    await odd(a); await a.store.countNow({ full: true });
    check('never once the file is known', await health(a) === 999);
    await a.sync();
    check('nor in a later step', await health(a) === 999);
    const b = w.device('b');
    await b.start(); await odd(b); await b.walk(); await b.walk(); await odd(b);
    b.store.change(held => { lr(held.game).walked = 0; return held; });
    w.put(GAME, w.files.get(GAME).text.replace('"health":999', '"health":998'));
    await b.sync();
    check('nor at a first contact with a file', [998, 999].includes(await health(b)), await health(b));
  },
  async 'quick count while newer'(){
    const { w, a } = await pair();
    const text = w.file(); text.game.v = 3; w.put(GAME, JSON.stringify(text));
    await a.sync();
    const before = a.disk.data.get('game');
    await a.tap('z');
    check('nothing is counted', a.disk.data.get('game') === before);
  },
  async 'a file of version 1'(){
    const w = world(), a = w.device('a'), b = w.device('b');
    const v1 = JSON.parse(source('tests/fixtures/lantern/backup-with-game.json')).lantern, walked = lr(L.parseFile(v1).game).walked;
    w.now = v1.saved + DAY;
    const text = JSON.stringify({ format: 'lantern-road', savedAt: 1, deviceId: 'old', replace: null, game: v1 });
    w.put(GAME, text);
    await a.sync();
    check('it is taken with its story', v1.v === 1 && (await story(a)).walked === walked && (await a.read()).game.v === 2);
    await a.act(g => { lr(g).prologueWalked = Math.max(1, lr(g).prologueWalked); });
    await a.tap('t'); await a.sync();
    check('the file is version 2 after the first change', w.file().game.v === 2 && lr(w.file().game).walked === walked);
    // The other device still holds version 1 and has played on under it.
    const own = JSON.parse(JSON.stringify(v1));
    b.disk.data.set('game', JSON.stringify(own));
    b.disk.data.set('local', { known: own.gameId, newer: true });   // 1.11 had met the file of version 2
    await b.tap('u'); await b.sync(); await a.sync();
    check('both go on together', await equal(a, b) && (await story(b)).walked === walked && !(await local(b)).newer);
    const all = (await a.read()).game.strikes.map(s => s[1]);
    check('the strikes of both are there', all.includes('t') && all.includes('u'), all);
    check('the old text is kept on the device that had it', JSON.parse(b.disk.data.get('v1')).v === 1 && !a.disk.data.has('v1'));
  },
  async 'the flag of 1.11 and a file that is really too new'(){
    const { w, a } = await pair();
    const newer = JSON.stringify({ format: 'lantern-road', game: { v: 3 } });
    w.put(GAME, newer);
    a.disk.data.set('local', Object.assign({}, a.disk.data.get('local'), { newer: true, newerThan: 0 }));
    a.offline = true;
    await a.tap('t');
    check('without a connection the game goes on', taps((await a.read()).game, L.dayOf(w.now, 'UTC'), 't') === 1);
    a.offline = false;
    await a.sync();
    check('then it waits, and the file is untouched', (await local(a)).newer && w.files.get(GAME).text === newer && taps((await a.read()).game, L.dayOf(w.now, 'UTC'), 't') === 1);
  },
  async 'a package on two devices'(){
    const { w, a, b } = await pair();
    const moss = bookOf([[1, ['m1', 'm2']]], 1), info = { id: 'moss', version: 1, title: 'Moss', author: 'Ann', content: 1 };
    a.store.usePacks({ books: () => ({ moss: moss }), ready: () => Promise.resolve() });
    const m = async d => L.packOf((await d.read()).game, 'moss');
    const walk = d => d.act(g => { const s = L.storyOf(g, 'moss'); s.prologueWalked = 1; s.walked++;
      s.choices.push({ scene: 'm' + s.walked, choice: d.name, tier: null, dice: null, bonus: 0, target: 0, skill: false, ally: null, at: w.now }); });
    const asked = a.asked;
    await a.store.install(info); await a.store.activate('moss');
    check('each step asks for a sync', a.asked === asked + 2, a.asked - asked);
    await walk(a); await a.sync(); await b.sync();
    check('the other device has it and names the missing files', await equal(a, b) && (await b.store.missingPacks()).map(x => x.id).join() === 'moss');
    check('no "continued" for the device that only received', !(await local(b)).continued);
    await b.tap('t'); await b.sync(); await a.sync();
    const day = L.dayOf(w.now, 'UTC');
    check('without the files it strikes, and nothing is lost', taps((await a.read()).game, day, 't') === 1 && await equal(a, b));
    // Both walk the package offline: one story wins, and the other device is told.
    a.offline = b.offline = true;
    await walk(a); await walk(b); await walk(b);
    a.offline = b.offline = false;
    await b.sync(); await a.sync(); await b.sync();
    check('the further story of the package wins', (await m(a)).story.walked === 3 && await equal(a, b));
    check('and it is told where one was dropped', (await local(a)).continued && !(await local(b)).continued);
    check('The Lantern Road is untouched', (await story(a)).walked === 0 && (await story(a)).prologueWalked === 1);

    await a.store.uninstall('moss'); await a.sync(); await b.sync();
    check('uninstalled on both, the memory stays', (await m(b)).on[0] === 0 && (await m(b)).story.walked === 3 && (await b.store.missingPacks()).length === 0);
    await a.store.install(info); await a.sync(); await b.sync();
    check('installed again it goes on', (await m(b)).on[0] === 1 && (await m(b)).story.walked === 3);

    b.offline = true;
    await a.store.forget('moss'); await a.sync();
    w.files.delete(GAME);   // somebody removed the file: b makes it again, still with the story
    b.offline = false;
    await b.sync();
    check('the file is made again with the old story', L.packOf(w.file().game, 'moss').story !== null);
    await a.sync(); await b.sync();
    check('a forgotten story does not come back', (await m(a)).story === null && (await m(b)).story === null && await equal(a, b));
    await b.store.install(info); await b.sync(); await a.sync(); await b.sync();
    check('a new install starts at the beginning', (await m(a)).story.walked === 0 && await equal(a, b));
    await b.store.gameForcePush(b.dbx); await a.sync(); await b.sync();
    check('a force push brings all packages', await equal(a, b) && (await m(a)).on[0] === 1);
  },
  async 'the files of a package are still being read'(){
    const { w, a, b } = await pair();
    await a.store.install({ id: 'moss', version: 1, title: 'Moss', content: 1 }); await a.store.activate('moss'); await a.sync();
    let shelf = null, asked = 0;
    a.store.usePacks({ books: () => shelf, ready: async () => { asked++; if (asked > 1) shelf = {}; } });
    await b.tap('t'); await b.sync();
    const uploads = w.uploads;
    await a.sync();
    check('the step waits and writes nothing', w.uploads === uploads && taps((await a.read()).game, L.dayOf(w.now, 'UTC'), 't') === 0 && !(await local(a)).lastError);
    await a.sync(); await b.sync();
    check('the next one brings it', taps((await a.read()).game, L.dayOf(w.now, 'UTC'), 't') === 1 && await equal(a, b));
  },
  random: randomRuns, glue: syncGlue
};

// ---------------------------------------------------------------- random histories
async function randomRuns(){
  const bad = { diverged: [], idle: [], lost: [], twice: [], progress: [] };
  let tapsDone = 0, uploads = 0;
  for (let run = 1; run <= 200; run++){
    let s = run * 7919;
    const R = n => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return Math.floor(s / 4294967296 * n); };
    const w = world(), D = ['a', 'b', 'c'].map(n => w.device(n)), online = run % 2 === 0, mayReplace = run % 3 === 0;
    let replaced = false;
    for (const d of D){ await d.start(); d.connected = online; }
    if (online) for (const d of D) await d.sync();
    for (let i = 0; i < 12; i++){
      const d = D[R(3)];
      w.now += R(8) * HOUR;
      switch (R(9)){
        case 0: case 1: case 2: await d.tap('t' + R(2)); break;
        case 3: await d.walk(); break;
        case 4: d.loseAnswer = d.connected && R(2) === 0; await d.sync(); d.loseAnswer = false; break;
        case 5: { const other = D[(D.indexOf(d) + 1) % 3]; d.beforeUpload = () => other.sync(); await d.sync(); d.beforeUpload = null; break; }
        case 6: if (!online && R(2) === 0) await d.disconnect(); break;
        case 7: if (mayReplace && R(2) === 0){ replaced = true; d.events_(); if (d.connected) await d.store.gameForcePush(d.dbx); else await d.replace((await d.read()).game); } break;
        default: d.connected = true; await d.sync();
      }
      if (online) for (let k = 0; k < 2; k++) for (const x of D) await x.sync();
    }
    let best = 0;
    for (const d of D){ best = Math.max(best, (await story(d)).walked); d.connected = true; }
    for (let k = 0; k < 3; k++) for (const d of D) await d.sync();
    const before = w.uploads;
    for (const d of D) await d.sync();
    if (w.uploads !== before) bad.idle.push(run);
    const game = (await D[0].read()).game;
    if (!await equal(...D) || !L.same(game, w.file().game)) bad.diverged.push(run);
    uploads += w.uploads;
    if (replaced) continue;
    if (lr(game).walked < best) bad.progress.push(run);
    const groups = new Map();
    for (const e of D.flatMap(d => d.own)){ const k = L.dayOf(e.ts, 'UTC') + '|' + e.taskId; groups.set(k, (groups.get(k) || 0) + 1); tapsDone++; }
    for (const [key, n] of groups){
      const [day, task] = key.split('|'), want = Math.min(3, n);
      if (taps(game, +day, task) !== want) bad.lost.push(run);
      const most = online ? strikes(game, +day, task) : strikes(game, +day, task);
      if (online ? most !== want : most > want) bad.twice.push(run);
    }
  }
  check('random: all devices and the file end the same', !bad.diverged.length, bad.diverged);
  check('random: then nothing is uploaded any more', !bad.idle.length, bad.idle);
  check('random: no tap is lost', !bad.lost.length && tapsDone > 500, bad.lost);
  check('random: no tap counts twice', !bad.twice.length, bad.twice);
  check('random: no progress is lost', !bad.progress.length && uploads > 200, bad.progress);
}

// ---------------------------------------------------------------- sync.js around it
function page(lantern){
  const text = source('sync.js').replace(/\/\* BEGIN_BOOT_GATE \*\/[\s\S]*?\/\* END_BOOT_GATE \*\//, '');
  const kept = {}, noop = () => {}, order = [];
  const s = { window: { addEventListener: noop }, console: { log: noop, warn: noop, error: noop }, Blob, URLSearchParams, TextEncoder, crypto: globalThis.crypto,
    navigator: { onLine: true, locks: { request: (name, o, f) => { if (name === 'questa-lantern') order.push('lock'); return Promise.resolve().then(f); } } },
    document: { addEventListener: noop, getElementById: () => null }, location: { search: '', origin: 'https://x', pathname: '/' }, history: { replaceState: noop },
    localStorage: { getItem: k => k in kept ? kept[k] : null, setItem: (k, v) => { kept[k] = String(v); }, removeItem: k => { delete kept[k]; } },
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, toast: noop, save: noop, render: noop, uid: () => 'dev0' };
  if (lantern) s.LanternStore = lantern;
  vm.createContext(s);
  vm.runInContext(text, s);
  s.syncCfgSave({ enabled: true, refreshToken: 'x', accountId: 'one', deviceId: 'dev0' });
  s.order = order;
  s.realEventsSync = s.syncEventsSync;
  s._syncNowAttempt = async () => { order.push('state'); };
  s.syncEventsSync = async () => { await new Promise(setImmediate); order.push('events'); };
  s.syncMaybeAutoExport = async () => { order.push('backup'); };
  s.settle = async () => { for (let i = 0; i < 30; i++) await new Promise(setImmediate); };
  return s;
}

async function syncGlue(){
  const calls = [];
  let s;
  const lantern = {};
  for (const name of ['gameStep', 'gameForcePush', 'gameForcePull']) lantern[name] = async dbx => { calls.push(name); lantern.dbx = dbx; s.order.push('game'); };
  lantern.unlink = async () => { calls.push('unlink'); };
  s = page(lantern);
  await s.syncNow(); await s.settle();
  check('events, then the game in its lock, then the backup', s.order.join() === 'state,events,lock,game,backup', s.order);
  s.order.length = 0;
  s.syncEventsSync = async () => { s.order.push('events'); throw new Error('x'); };
  lantern.gameStep = async () => { s.order.push('game'); throw new Error('y'); };
  await s.syncNow(); await s.settle();
  check('a failure does not stop the next', s.order.join() === 'state,events,lock,game,backup', s.order);
  check('the error of the game is not one of the tasks', s.syncCfg().lastError === null, s.syncCfg().lastError);

  calls.length = 0;
  s._syncForcePushAttempt = async () => true; s._syncForcePullAttempt = async () => true;
  await s.syncForcePush(); await s.syncForcePull();
  check('force push and pull reach the game', calls.join() === 'gameForcePush,gameForcePull', calls);
  calls.length = 0;
  s._syncForcePushAttempt = async () => { throw new Error('no'); }; s._syncForcePullAttempt = async () => undefined;
  await s.syncForcePush(); await s.syncForcePull();
  check('not when the task part failed', calls.length === 0, calls);

  const sent = [];
  s.syncToken = async () => 'tok';
  s.fetch = async (url, o) => { sent.push(o); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ rev: 'r9' }) }; };
  await lantern.dbx.upload(GAME, '{"game":1}', 'r1'); await lantern.dbx.upload(GAME, '{}', null);
  const modes = sent.map(o => JSON.parse(o.headers['Dropbox-API-Arg']).mode['.tag']);
  check('the text goes up as it is, checked', sent[0].body === '{"game":1}' && modes.join() === 'update,add', modes);
  check('a conflict is known', lantern.dbx.isConflict(vm.runInContext('new ConflictError("x")', s)) && !lantern.dbx.isConflict(new Error('x')));

  const login = async account => {
    s.fetch = async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ access_token: 'a', refresh_token: 'b', account_id: account }) });
    s.location.search = '?code=c&state=st';
    s.localStorage.setItem(vm.runInContext('PKCE_KEY', s), JSON.stringify({ v: 'v', verifier: 'v', state: 'st', ts: Date.now() }));
    await s.syncHandleRedirect(); await s.settle();
  };
  calls.length = 0;
  await login('one');
  check('the same account: the link stays', s.syncCfg().refreshToken === 'b' && !calls.includes('unlink'), calls);
  await login('two');
  check('another account unlinks the game', s.syncCfg().accountId === 'two' && calls.includes('unlink'), calls);
  calls.length = 0;
  s.syncDisconnect(); await s.settle();
  check('a disconnect unlinks the game', calls.join() === 'unlink', calls);
  check('and leaves no marker', !s.syncCfg().gameUnlink);

  // The app dies between the login change and the unlink: the next run does it first.
  const unlinks = lantern.unlink, step = lantern.gameStep;
  lantern.gameStep = async () => { calls.push('gameStep'); };
  for (const [what, change] of [['a disconnect', async () => s.syncDisconnect()], ['another account', () => login('four')]]){
    lantern.unlink = async () => { throw new Error('the app died'); };
    calls.length = 0;
    await change(); await s.settle();
    check(what + ': the marker stays, the game does not run', !!s.syncCfg().gameUnlink && !calls.some(c => c.startsWith('game')), calls);
    await login(s.syncCfg().accountId || 'three');
    check(what + ': still so after a login', !!s.syncCfg().gameUnlink && !calls.some(c => c.startsWith('game')), calls);
    for (const name of ['gameStep', 'gameForcePush', 'gameForcePull']){
      s.syncCfgSave({ enabled: true, refreshToken: 'x', gameUnlink: 'm' + name });
      lantern.unlink = unlinks;
      calls.length = 0;
      await s._lanternRun(name); await s._lanternRun(name);
      check(what + ': unlink once, then ' + name, calls.join() === ['unlink', name, name].join() && !s.syncCfg().gameUnlink, calls);
    }
  }
  lantern.unlink = unlinks;
  lantern.gameStep = step;
  s.syncDisconnect(); await s.settle();
  calls.length = 0;
  s.order.length = 0;
  await s.syncNow(); await s.settle();
  check('not connected: nothing', s.order.length === 0);

  // A disconnect while the round runs: no backup starts, none stores an error.
  const gone = page(lantern);
  lantern.gameStep = async () => {};
  gone.syncEventsSync = async () => { gone.syncDisconnect(); };
  await gone.syncNow(); await gone.settle();
  check('disconnected in the round: no backup', gone.order.join() === 'state,lock', gone.order);
  const half = page(lantern), fired = [];
  half.S = { prefs: { autoBackupEnabled: { fourHour: true } } };
  half.getEvents = async () => [];
  half.buildBackupFile = async () => { half.syncDisconnect(); return { blob: {} }; };
  half._bkFire = async () => { fired.push(1); return false; };
  await half._bkRunDue();
  check('disconnected while the file is built: not sent', !fired.length && !half.syncCfg().lastBackupError);

  // The real force push and pull report that the task part is done.
  const real = page(lantern);
  Object.assign(real, { S: {}, dbxDownload: async () => ({ state: { tasks: [] }, rev: 'r1' }), syncSubset: () => ({}),
    _syncForcedState: () => ({}), syncUploadPendingAttachments: async () => {}, wrap: x => x, dbxUpload: async () => ({ rev: 'r2' }),
    _syncKeepForced: () => {}, syncBasePut: async () => true, _maxOrderingTs: () => 0, _soundState: x => x, syncApply: () => true,
    writeSnapshot: async () => true, syncEventsPull: async () => {} });
  calls.length = 0;
  for (const name of ['gameForcePush', 'gameForcePull']) lantern[name] = async () => { calls.push(name); };
  await real.syncForcePush(); await real.syncForcePull();
  check('the real force push and pull reach the game', calls.join() === 'gameForcePush,gameForcePull', [calls, real.syncCfg().lastError]);

  // The real event sync is waited for before the game counts.
  const slow = page(lantern);
  let release;
  const gate = new Promise(r => { release = r; });
  Object.assign(slow, { syncEventsSync: slow.realEventsSync, _evtConsumePurge: async () => {},
    syncEventsPush: async () => { await gate; slow.order.push('events'); }, syncEventsPull: async () => {} });
  lantern.gameStep = async () => { slow.order.push('game'); };
  await slow.syncNow(); await slow.settle();
  check('the game waits for the events', slow.order.join() === 'state', slow.order);
  release(); await slow.settle();
  check('then it runs', slow.order.join() === 'state,events,lock,game,backup', slow.order);

  const plain = page(null);
  await plain.syncNow(); await plain.settle(); plain.syncDisconnect();
  check('without lantern-store.js the rest goes on', plain.order.join() === 'state,events,backup', plain.order);
}

(async () => {
  for (const [name, run] of Object.entries(cases)){
    try { await run(); } catch (e) { failed++; console.log('[FAIL] ' + name + ' threw ' + (e && e.stack)); }
  }
  process.exit(failed ? 1 : 0);
})();
