// ============================================================================
// lantern-store.js - where the shared story game is kept, and the counting call
// build: v2026.12.28-2033   (the version stamp; sw.js refuses another one)
// ============================================================================
// The app gives everything it knows through use(host); no app globals here.
//   events({from}) -> promise of log records, null when the read failed
//   tasks(), tags(), pause() -> {paused, pausedDays, pausedAt?}
//   book() -> the book of The Lantern Road (LanternStory.load), or null while it is not loaded or the game is off
//   now(), zone(), dev()
//   connected() (optional) -> true while Dropbox is connected with the game on
//   enabled() (optional) -> false when the game is off
//   setClass(classId, rebornAt) (optional), called after each good sync step; writes only a new class
//   reborn() (optional) -> [time, class] of the character's last rebirth, or null
//   askSync() (optional), asks for a sync round with the usual delay
// The books of story packages come from usePacks({books, ready}):
//   books() -> {packId: LanternStory.makeBook([book], manifest.content)} of the packages whose files are here,
//     or null while they are still being read; a package whose files are gone is left out
//   ready() -> promise that settles when books() is not null any more
var LanternStore = (function(){   // var: after a failed load typeof LanternStore is still safe
  const L = typeof Lantern !== "undefined" ? Lantern : require('./lantern.js');
  const storyModule = () => typeof LanternStory !== "undefined" ? LanternStory : require('./lantern-story.js');   // loads after this file
  const DB_NAME = 'questa-lantern';
  const DB_VERSION = 2;       // 1.11 asks for 1 and gets nothing, so an old tab can't write over a game of version 2
  const READS = 2;            // the version of the saved game this build can read
  const STORE = 'kv';
  const TICK = 'questa.lantern.tick';
  const OPEN_MS = 5000;
  const BLOCKED_MS = 1000;
  const DAY_MS = 86400000;
  const PACE_DAYS = 14;
  const GAME_PATH = '/lantern/game.json';
  const FORMAT = 'lantern-road';
  const ROUNDS = 3;
  const MARKS = 10;

  let host = null;
  let packs = { books: () => ({}), ready: () => Promise.resolve() };
  let opened = null;          // promise of the connection, null when there is none
  const listeners = [];

  // ---------------------------------------------------------------- database

  function open(){
    if (!opened) opened = connect().then(db => { if (!db) opened = null; return db; });
    return opened;
  }

  // Resolves null when the database is blocked or broken.
  function connect(){
    return new Promise(resolve => {
      let done = false;
      const finish = db => { if (!done){ done = true; clearTimeout(timer); resolve(db); } };
      const timer = setTimeout(() => finish(null), OPEN_MS);
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
        };
        request.onblocked = () => { setTimeout(() => finish(null), BLOCKED_MS); };   // another tab may just be closing it
        request.onerror = () => finish(null);
        request.onsuccess = () => {
          const db = request.result;
          if (done){ db.close(); return; }
          db.onversionchange = () => { db.close(); opened = null; };
          finish(db);
        };
      } catch (e) { finish(null); }
    });
  }

  // ---------------------------------------------------------------- held values

  // newer: the file in Dropbox is too new for a build that reads game version newerThan.
  const emptyLocal = () => ({ known: '', pending: null, linkNo: 0, playSeq: 0, sentSeq: 0, continued: false,
    newer: false, newerThan: 0, lastError: '', badRev: '', deathNoted: false, comebackOpen: null, pausedFrom: 0, pausedTo: 0 });

  const blocked = () => ({ status: 'blocked', game: null, local: emptyLocal(), notes: [] });

  // A fresh copy of what is stored, safe for the caller to change.
  function unpack(got){
    const parsed = got.game === undefined ? { result: 'none', game: null } : L.parse(got.game);
    const local = Object.assign(emptyLocal(), structuredClone(got.local));
    // Set by an older build: this one may be able to read the file. The next sync step looks again.
    const wasNewer = local.newer && local.newerThan < READS;
    if (wasNewer) local.newer = false;
    return { status: parsed.result, game: parsed.game, local: local, wasNewer: wasNewer,
      notes: structuredClone(got.notes || []), copy: got.safety };
  }

  // Puts what differs; true when something was written.
  function save(store, got, next){
    const old = unpack(got);
    const broken = old.status === 'newer' || old.status === 'damaged';
    let wrote = false;
    const set = (key, value) => {
      if (value === null) store.delete(key); else store.put(value, key);
      got[key] = value === null ? undefined : value;
      wrote = true;
    };
    if (next.keepSafety && got.game !== undefined) set('safety', got.game);
    if (next.dropSafety) for (const key of ['safety', 'v1']) set(key, null);
    if (!broken || next.replaceBroken){
      const text = next.game ? L.canon(next.game) : null;
      const before = broken ? got.game : old.game && L.canon(old.game);
      if (text !== before){
        // The step up from version 1: its text is kept once, apart from the user's safety copy.
        if (!broken && old.game && text !== null && got.v1 === undefined && JSON.parse(got.game).v === 1) set('v1', got.game);
        set('game', text);
      }
    }
    for (const key of ['local', 'notes']){
      const stale = key === 'local' && old.wasNewer;
      if (next[key] && (stale || JSON.stringify(next[key]) !== JSON.stringify(old[key]))) set(key, next[key]);
    }
    return wrote;
  }

  // One transaction: get the keys, then fn(held) without waiting, then put.
  function transact(db, mode, fn){
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(STORE, mode); }
      catch (e) { opened = null; resolve(null); return; }   // the browser closed the connection
      const store = tx.objectStore(STORE);
      const got = {};
      let wrote = false, failure = null;
      const apply = () => {
        try {
          const next = fn && fn(unpack(got));
          if (next) wrote = save(store, got, next);
        } catch (e) {
          failure = e;
          tx.abort();
        }
      };
      for (const key of ['game', 'local', 'safety', 'v1', 'notes']){
        const request = store.get(key);
        request.onsuccess = () => {
          got[key] = request.result;
          if (key === 'notes') apply();
        };
      }
      tx.oncomplete = () => {
        if (wrote) announce();
        resolve(unpack(got));
      };
      tx.onabort = () => failure ? reject(failure) : resolve(blocked());
    });
  }

  // Once more with a new connection when the old one was closed.
  async function run(mode, fn){
    for (let i = 0; i < 2; i++){
      const db = await open();
      const out = db && await transact(db, mode, fn);
      if (out) return out;
    }
    return blocked();
  }
  const read = () => run('readonly', null);
  const change = fn => run('readwrite', fn);

  // ---------------------------------------------------------------- change notice

  function tell(){
    for (const cb of listeners){
      try { cb(); } catch (e) { console.warn('lantern listener', e); }
    }
  }

  function announce(){
    try { localStorage.setItem(TICK, Date.now() + ':' + Math.random()); } catch (e) { /* other tabs read later */ }
    tell();
  }

  if (typeof addEventListener === 'function') addEventListener('storage', e => { if (e.key === TICK) tell(); });

  const onChange = cb => { listeners.push(cb); };
  const use = h => { host = h; };
  const started = game => !!game && L.started(game);

  // ---------------------------------------------------------------- books

  const usePacks = p => { packs = p; };

  // The books on this device, {packId: book}.
  function books(){
    const road = host && host.book();
    return Object.assign({}, packs.books(), road ? { [L.LANTERN_ROAD]: road } : {});
  }

  // Waits for the packages, but not for ever.
  async function packsReady(){
    if (packs.books() !== null) return;
    let timer;
    const late = new Promise(resolve => { timer = setTimeout(resolve, OPEN_MS); });
    try { await Promise.race([packs.ready(), late]); }
    catch (e) { console.warn('lantern packages', e); }
    finally { clearTimeout(timer); }
  }

  // What Lantern.count needs of the active story's book; stages and finds are null without its files.
  // Null while that book is still being loaded: a count now would send the strikes past the Shade.
  function countParts(game){
    const id = L.activePack(game);
    if (id !== '' && !(id === L.LANTERN_ROAD ? host.book() : packs.books())) return null;
    return storyModule().countParts(game, books());
  }

  const isOff = () => !host || !!host.enabled && !host.enabled();

  // The packages that are on in the game but have no files here: [{id, version, title, author}].
  async function missingPacks(){
    await packsReady();
    const held = await read();
    if (held.status !== 'ok' || packs.books() === null) return [];
    const here = books();
    return held.game.packs.filter(([id, p]) => id !== L.LANTERN_ROAD && p.on[0] === 1 && !Object.prototype.hasOwnProperty.call(here, id))
      .map(([id, p]) => ({ id: id, version: p.name[0], title: p.name[1], author: p.name[2] }));
  }

  // ---------------------------------------------------------------- days

  const dayNumberToUtc = day => Date.UTC(Math.floor(day / 10000), Math.floor(day / 100) % 100 - 1, day % 100);
  const shift = (day, n) => L.dayStamp(Math.floor(day / 10000), Math.floor(day / 100) % 100, day % 100 + n);

  // ---------------------------------------------------------------- what the app knows

  const isTally = t => t.type === 'habit' && String(t.difficulty).toLowerCase() === 'log';

  function toEvent(record, tallies){
    const number = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
    return { uid: record.uid || '', at: record.ts, kind: record.kind, task: record.taskId || '',
      dir: number(record.dir), type: record.taskType || null, title: record.taskTitle == null ? '' : String(record.taskTitle),
      streak: number(record.streak), value: number(record.value),
      logOnly: record.log === true || tallies.has(record.taskId),
      late: record.late === true && record.kind === 'complete' };
  }

  // The task's own link, else the first of its tags that has one.
  function virtueByTask(game, tasks, tags){
    const linked = rows => new Map(rows.filter(r => r[1] !== '').map(r => [r[0], r[1]]));
    const out = linked(game.taskLinks), byTag = linked(game.links);
    // A task may still hold a tag name instead of its id.
    const idByName = new Map(tags.map(t => [t.name, t.id]));
    for (const task of tasks){
      if (out.has(task.id)) continue;
      const tag = (task.tags || []).map(t => idByName.has(t) ? idByName.get(t) : t).find(id => byTag.has(id));
      if (tag !== undefined) out.set(task.id, byTag.get(tag));
    }
    return Object.fromEntries(out);
  }

  // Time of the last tick once every daily due today is done today, or null.
  function fullLantern(events, tasks, now, device){
    const today = L.dayOf(now, device);
    const ticked = new Map();
    for (const e of events){
      if (e.kind !== 'complete' || e.late || L.dayOf(e.at, device) !== today) continue;
      ticked.set(e.task, Math.max(e.at, ticked.get(e.task) || 0));
    }
    const weekday = new Date(dayNumberToUtc(today)).getUTCDay();
    const due = tasks.filter(t => t.type === 'daily' && (!t.repeat || !!t.repeat[weekday]));
    if (!due.length || due.some(t => !t.done || !ticked.has(t.id))) return null;
    return Math.max(...due.map(t => ticked.get(t.id)));
  }

  // Keeps the last pause from its first to its last day.
  function trackPause(local, pause, now, zone){
    const day = L.dayOf(Math.max(0, Math.min(pause.pausedAt || now, now)), zone, host.zone());
    const running = local.pausedFrom !== 0 && local.pausedTo === 0;
    if (pause.paused && !running){
      local.pausedFrom = day;
      local.pausedTo = 0;
    } else if (!pause.paused && running){
      local.pausedTo = Math.max(day, local.pausedFrom);
    }
  }

  function pausedDays(local, listed, today){
    const days = new Set(listed || []);
    if (local.pausedFrom){
      const end = local.pausedTo || today;
      for (let d = local.pausedFrom; d <= end; d = shift(d, 1)) days.add(d);
    }
    return [...days];
  }

  const randomTexts = () => Array.from(crypto.getRandomValues(new BigInt64Array(64)), String);

  // ---------------------------------------------------------------- strike notes

  // The events that struck as taps from..to of a task on a day, chosen as Lantern.count does.
  function struckBy(events, game, day, task, from, to){
    const seen = new Set();
    const strikes = e => e.kind === 'complete' || (e.kind === 'habitTap' || e.kind === 'habitReps') && e.dir > 0;
    const strikeDay = e => shift(L.dayOf(e.at, game.zone, host.zone()), e.late ? -1 : 0);
    const order = (a, b) => a.at - b.at || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);
    return events
      .filter(e => e.task === task && !e.logOnly && e.at >= game.strikeFrom && strikes(e) && strikeDay(e) === day)
      .sort(order)
      .filter(e => {
        const id = JSON.stringify([e.at, e.kind, Math.sign(e.dir || 0)]);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .slice(from, to);
  }

  function bonusNames(e, index, vow){
    const daily = e.kind === 'complete' && e.type !== 'todo';
    const names = [];
    if (daily && (e.streak || 0) >= 7) names.push('streak');
    if (index === 0 && (e.value || 0) < 0) names.push('neglected');
    if (e.task === vow) names.push('vow');
    return names;
  }

  // The older notes of today, plus what struck now.
  function strikeNotes(notes, before, after, events, today){
    const out = notes.filter(n => n.day >= today);
    const id = L.activePack(after), shades = id ? L.storyOf(after, id).shades : [];
    for (const [day, task, hits] of after.strikes){
      const old = before.strikes.find(r => r[0] === day && r[1] === task);
      const from = old ? old[2].length : 0;
      if (day !== today || hits.length <= from) continue;
      let note = out.find(n => n.day === day && n.task === task);
      if (!note){
        note = { day: day, task: task, title: task === '' ? 'Every daily of the day' : 'A task', bonus: [] };
        out.push(note);
      }
      if (task === '') continue;
      const shade = shades.find(s => L.ref(id, s.stage) === hits[from][1]);
      const vow = shade && shade.vow ? shade.vow[0] : null;
      struckBy(events, after, day, task, from, hits.length).forEach((e, i) => {
        if (e.title.trim()) note.title = e.title;
        note.bonus = [...new Set(note.bonus.concat(bonusNames(e, from + i, vow)))];
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- counting

  // The log records from the time on; null when they could not be read.
  async function readEvents(from){
    try { return await host.events({ from: from }); }
    catch (e) { return null; }
  }

  // Far enough back for the history; what is too much is filtered by day.
  const historyFrom = () => host.now() - (PACE_DAYS + 2) * DAY_MS;
  const fullFrom = startDay => Math.min(historyFrom(), dayNumberToUtc(startDay) - 2 * DAY_MS);

  // Counts into held; returns the report of Lantern.count, or null (nothing changed) while the book is not loaded.
  function countInto(held, records, opts){
    const { full, step, fitShade } = opts;
    const parts = countParts(held.game);
    if (!parts) return null;
    const born = host.reborn && host.reborn();
    if (born) held.game = L.rebirth(held.game, born[1], born[0]);   // it may have been on another device
    const game = held.game, local = held.local;
    const now = host.now(), device = host.zone(), tasks = host.tasks(), pause = host.pause();
    const dayAt = time => L.dayOf(time, game.zone, device);
    const today = dayAt(now);
    const tallies = new Set(tasks.filter(isTally).map(t => t.id));
    const logged = records.filter(r => Number.isFinite(r.ts));
    // Connected: what other devices did is counted in the sync step, after the merge.
    const ownOnly = !step && !!host.connected && host.connected();
    const events = logged.filter(r => !ownOnly || !r.dev || r.dev === host.dev())
      .map(r => toEvent(r, tallies))
      .filter(e => full || dayAt(e.at) >= shift(today, -2));
    const history = logged.map(r => toEvent(r, tallies))
      .filter(e => { const d = dayAt(e.at); return d < today && d >= shift(today, -PACE_DAYS); });
    trackPause(local, pause, now, game.zone);
    const out = L.count(game, {
      events: events, history: history, now: now, zone: device,
      pausedDays: pausedDays(local, pause.pausedDays, today), pausedNow: !!pause.paused,
      virtueOf: virtueByTask(game, tasks, host.tags()), stages: parts.stages, finds: parts.finds,
      random: randomTexts(), fullLantern: fullLantern(events, tasks, now, device), fitShade: fitShade });
    held.notes = strikeNotes(held.notes, game, out.game, events, today);
    held.game = out.game;
    return out.report;
  }

  // full: from startDay, else from the day before yesterday. step: called by the sync step.
  // Returns the report, or null when nothing was counted.
  async function countNow(opts){
    if (isOff()) return null;
    await packsReady();
    const seen = await read();
    // After a time in which nothing was counted, everything is.
    const full = !!(opts && opts.full) || seen.wasNewer, step = !!(opts && opts.step);
    if (seen.status !== 'ok' || seen.local.newer || !countParts(seen.game)) return null;
    const records = await readEvents(full ? fullFrom(seen.game.startDay) : historyFrom());
    if (!records) return null;
    let report = null;
    const after = await change(held => {
      if (held.status !== 'ok' || held.local.newer) return null;
      report = countInto(held, records, { full: full, step: step, fitShade: !held.local.known });
      return report && held;
    });
    return after.status === 'ok' ? report : null;
  }

  // ---------------------------------------------------------------- actions of the user

  // Every step of the active story calls this inside its change(), and askSync() after it. Not for gear,
  // looks and links, which only set saved, and not for the steps of packages below.
  function noteAction(held, now, dev){
    const id = L.activePack(held.game);
    if (!id) return;
    const story = L.storyOf(held.game, id);
    held.local.playSeq++;
    story.at = Math.max(now, story.at + 1);
    story.dev = dev;
  }

  function askSync(){ if (host && host.askSync) host.askSync(); }

  // One step with a package: make(game, now) gives the new game, or null to refuse. False when nothing was stored.
  async function packStep(make, opts){
    let done = false;
    const after = await change(held => {
      done = false;
      if (held.local.newer) return null;
      const empty = held.status === 'none' && !!opts && !!opts.create;
      if (held.status !== 'ok' && !empty) return null;
      const next = make(empty ? L.newGame(host.now(), host.zone(), host.dev(), newId()) : held.game, host.now());
      // A wrong value from the caller would make the whole game unreadable.
      if (!next || L.parse(L.canon(next)).result !== 'ok') return null;
      held.game = next;
      if (opts && opts.keepSafety) held.keepSafety = true;
      done = true;
      return held;
    });
    if (!done || after.status !== 'ok') return false;
    askSync();
    return true;
  }

  // Call after the files are stored; also for an update and for the files on a second device.
  // info: {id, version, title, author, content} from the manifest. Begins a game when there is none.
  const install = info => packStep((game, now) =>
    L.install(game, info.id, info.version, info.title, info.author || '', info.content, now), { create: true });

  // The memory stays. The caller deletes the files after it.
  const uninstall = id => packStep((game, now) => L.packOf(game, id) && L.uninstall(game, id, now));

  // id '' = no story.
  const activate = id => packStep((game, now) => {
    const pack = L.packOf(game, id);
    return id === '' || pack && pack.on[0] === 1 ? L.activate(game, id, now) : null;
  });

  // The whole game becomes the safety copy first. Refused when there is nothing to forget,
  // so a second tap does not replace that copy.
  const forget = id => packStep((game, now) => {
    const pack = L.packOf(game, id);
    return pack && (pack.on[0] === 1 || pack.story || pack.gear.length || pack.finds.length) ? L.forget(game, id, now) : null;
  }, { keepSafety: true });

  // Refused without a story, and at the last run.
  const restart = id => packStep((game, now) => {
    const next = L.restartStory(game, id, now);
    return L.same(game, next) ? null : next;
  });

  // ---------------------------------------------------------------- sync step
  // dbx: download(path) -> null or {text, rev}; upload(path, text, rev) replaces that rev, without
  // a rev it only adds; uploadText(path, text) always writes; isConflict(error); errorText(error) (optional).

  class Stop extends Error {}   // the connection changed or the storage is blocked: end, write nothing

  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

  // change(), but only while the connection is still the one of the start.
  async function changeLinked(linkNo, fn){
    const after = await change(held => {
      if (held.local.linkNo !== linkNo) throw new Stop();
      return fn(held);
    });
    if (after.status === 'blocked') throw new Stop();
    return after;
  }

  // Runs work({linkNo}). Nothing happens while the game is off; an error goes to local.lastError.
  async function guarded(dbx, work){
    let linkNo = null;
    try {
      if (isOff()) return;
      await packsReady();
      const seen = await read();
      if (seen.status === 'blocked' || !(seen.game ? countParts(seen.game) : host.book())) return;
      linkNo = seen.local.linkNo;
      await work({ linkNo: linkNo });
    } catch (e) {
      if (e instanceof Stop || linkNo === null) return;
      const text = dbx.errorText ? dbx.errorText(e) : String(e && e.message || e);
      await changeLinked(linkNo, held => { held.local.lastError = text; return held; }).catch(() => {});
    }
  }

  // The game file: status none, ok, newer or damaged.
  async function fetchRemote(dbx){
    const file = await dbx.download(GAME_PATH);
    if (!file) return { status: 'none', game: null, rev: null, replace: null };
    let wrapper = null;
    try { wrapper = JSON.parse(file.text); } catch (e) { /* damaged */ }
    const known = !!wrapper && wrapper.format === FORMAT;
    const parsed = known ? L.parse(wrapper.game) : { result: 'damaged', game: null };
    return { status: parsed.result, game: parsed.game, rev: file.rev, text: file.text,
      replace: parsed.game && typeof wrapper.replace === 'string' ? wrapper.replace : null };
  }

  const setNewer = (job, value) => changeLinked(job.linkNo, held => {
    Object.assign(held.local, { newer: value, newerThan: value ? READS : 0 });
    return held;
  });

  // A copy in Dropbox before a damaged file is replaced, once per rev.
  async function keepDamaged(dbx, job, remote){
    if ((await read()).local.badRev === remote.rev) return;
    await dbx.uploadText('/lantern/bad-' + host.now() + '.json', remote.text);
    await changeLinked(job.linkNo, held => { held.local.badRev = remote.rev; return held; });
  }

  async function eventsFor(remote){
    const own = (await read()).game;
    const days = [own, remote.game].filter(g => g).map(g => g.startDay);
    if (!days.length) return [];
    const records = await readEvents(fullFrom(Math.min(...days)));
    if (!records) throw new Error('The activity history could not be read.');
    return records;
  }

  const isPrefix = (part, whole) => JSON.stringify(part) === JSON.stringify(whole.slice(0, part.length));

  // The wrapper's "replace": the marks of the last pushes, newest first.
  const marksOf = text => (text || '').split(' ').filter(m => m);

  // Merges the remote game into held.
  function join(held, remote){
    const local = held.local;
    let own = held.game;
    // First contact only while no file is known. With another gameId the file was deleted and made again:
    // a normal merge, or a forgotten story would come back.
    const first = local.known === '';
    // Its mark is in the file: that upload had arrived, only its answer was lost.
    if (first || marksOf(remote.replace).includes(local.pending)) local.pending = null;
    local.known = remote.gameId;
    if (!own){ held.game = remote.game; return; }
    if (!first) own.gameId = remote.gameId;
    if (local.pending) own = L.raise(own, remote.game);
    held.game = L.merge(own, remote.game, first ? 'FIRST' : 'SYNC');
    const storyAfter = id => L.storyOf(held.game, id);
    const dropped = own.packs.some(([id, p]) => p.story && !isPrefix(p.story.choices, (storyAfter(id) || { choices: [] }).choices));
    if (local.playSeq > local.sentSeq && dropped) local.continued = true;
    const stories = own.packs.map(([id, p]) => [id, Object.assign({}, p, { story: storyAfter(id) })]);
    if (!L.same(own, Object.assign({}, own, { packs: stories }))) local.sentSeq = local.playSeq;
  }

  // Merge, count and store in one transaction. Returns what to upload, or null.
  async function mergeStep(job, remote){
    const records = await eventsFor(remote);
    let out = null;
    await changeLinked(job.linkNo, held => {
      out = null;
      if (held.status === 'newer' || held.status === 'damaged') throw new Error('The game on this device could not be read.');
      if (!held.game && !remote.game){ held.local.lastError = ''; return held; }
      const local = held.local, fitShade = !local.known && remote.status === 'none';
      const send = !!remote.game || started(held.game);
      if (remote.game) join(held, { game: remote.game, gameId: remote.game.gameId, replace: remote.replace });
      else if (send) local.known = held.game.gameId = newId();
      else local.lastError = '';
      if (!countInto(held, records, { full: true, step: true, fitShade: fitShade })) throw new Stop();   // the next step does it
      if (send) out = { game: held.game, pending: local.pending, playSeq: local.playSeq };
      return held;
    });
    return out;
  }

  function fileText(out, remote){
    const replace = out.pending
      ? [out.pending, ...marksOf(remote.replace).filter(m => m !== out.pending)].slice(0, MARKS).join(' ') : remote.replace;
    const head = JSON.stringify({ format: FORMAT, savedAt: host.now(), deviceId: host.dev(), replace: replace });
    return head.slice(0, -1) + ',"game":' + L.canon(out.game) + '}';
  }

  // False when another device was faster.
  async function send(dbx, out, remote){
    if (remote.game && L.same(out.game, remote.game)) return true;
    try { await dbx.upload(GAME_PATH, fileText(out, remote), remote.rev); }
    catch (e) {
      if (dbx.isConflict(e)) return false;
      throw e;
    }
    return true;
  }

  async function confirmSent(job, out){
    let cls = out.game.class;
    await changeLinked(job.linkNo, held => {
      const local = held.local;
      if (held.game) cls = held.game.class;   // it may have gone on during the upload
      local.sentSeq = out.playSeq;
      if (local.pending === out.pending) local.pending = null;
      local.lastError = '';
      local.newer = false;
      return held;
    });
    if (cls[0] !== '' && host.setClass) host.setClass(cls[0], cls[1]);
  }

  async function syncRounds(dbx, job){
    for (let round = 0; round < ROUNDS; round++){
      const remote = await fetchRemote(dbx);
      if (remote.status !== 'damaged') await setNewer(job, remote.status === 'newer');
      if (remote.status === 'newer') return;
      if (remote.status === 'damaged') await keepDamaged(dbx, job, remote);
      const out = await mergeStep(job, remote);
      if (!out) return;
      if (await send(dbx, out, remote)) return confirmSent(job, out);
    }
    throw new Error('Another device was saving the game at the same time. The next sync tries again.');
  }

  const gameStep = dbx => guarded(dbx, job => syncRounds(dbx, job));

  // Pending is set also with the game off; the next step that runs brings it.
  // The first contact and a game that is not started take only the normal step.
  const gameForcePush = async dbx => {
    if (host) await change(held => {
      if (!held.local.known || held.local.newer || !started(held.game)) return null;
      held.game.saved = host.now();   // unchanged otherwise: the raised epoch alone makes it win
      held.local.pending = newId();
      return held;
    });
    await guarded(dbx, job => syncRounds(dbx, job));
  };

  // Own becomes what Dropbox has. Without a readable file own stays.
  const gameForcePull = dbx => guarded(dbx, async job => {
    const seen = await read();
    // Never synced: only the normal step. A damaged or newer stored game is still replaced.
    if (!seen.local.known && (seen.status === 'ok' || seen.status === 'none')) return syncRounds(dbx, job);
    const remote = await fetchRemote(dbx);
    if (remote.status !== 'damaged') await setNewer(job, remote.status === 'newer');
    if (!remote.game) return;
    const records = await eventsFor(remote);
    await changeLinked(job.linkNo, held => {
      const local = held.local;
      Object.assign(held, { game: remote.game, keepSafety: true, replaceBroken: true });
      Object.assign(local, { known: remote.game.gameId, pending: null, sentSeq: local.playSeq, lastError: '' });
      if (!countInto(held, records, { full: true, step: true, fitShade: false })) throw new Stop();
      return held;
    });
  });

  // Disconnect, another account or app key, reset.
  const unlink = () => change(held => {
    Object.assign(held.local, { linkNo: held.local.linkNo + 1, known: '', pending: null, newer: false });
    return held;
  });

  // ---------------------------------------------------------------- backups, snapshots, reset

  // The own game for a backup or a snapshot: null when there is none. Throws when it can't be read.
  async function exportGame(){
    const held = await read();
    if (held.status === 'blocked') throw new Error('its storage can\'t be opened');
    if (held.status === 'damaged') throw new Error('it is damaged');
    if (held.status === 'newer') throw new Error('it is from a newer Questa');
    return held.status === 'ok' && started(held.game) ? JSON.parse(L.canon(held.game)) : null;
  }

  // A snapshot does not wait long for a database that does not answer.
  async function snapshotText(){
    let timer;
    const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('its storage does not answer')), 1000); });
    try {
      const game = await Promise.race([exportGame(), late]);
      return game && L.canon(game);
    } finally { clearTimeout(timer); }
  }

  // The Replace rule: the other devices follow, and the present game becomes the safety copy.
  function replaceOwn(held, file){
    held.game = L.replaceGame(held.status === 'ok' ? held.game : null, file, host.now(), newId());
    if (held.local.known || host.connected && host.connected()) held.local.pending = newId();
    held.keepSafety = held.status !== 'none';   // also the raw text of a game we can't read
    held.replaceBroken = true;
  }

  const safetyGame = held => {
    const parsed = held.copy === undefined ? null : L.parseFile(held.copy);
    return parsed && parsed.result === 'ok' ? parsed.game : null;
  };
  // When the game in the safety copy was last saved; 0 without a readable copy.
  const safetySaved = held => { const game = safetyGame(held); return game ? game.saved : 0; };

  // Like a Replace import of the safety copy. False when there is no readable copy,
  // or when it is not the one saved at "at" (another tab swapped it after the question).
  async function restoreSafety(at){
    let done = false;
    const after = await change(held => {
      done = false;
      const copy = safetyGame(held);
      if (!copy || at !== undefined && copy.saved !== at) return null;
      replaceOwn(held, copy);
      done = true;
      return held;
    });
    return done && after.status === 'ok';
  }

  // Merge or Replace with a parsed game from a file. False when nothing was stored.
  async function importGame(file, merge){
    let done = false;
    const after = await change(held => {
      done = false;
      const own = held.status === 'ok' ? held.game : null;
      if (own && merge) held.game = L.merge(own, file, 'IMPORT');
      else if (merge){   // no readable own game: take the file, without pending
        held.game = L.replaceGame(null, file, host.now(), newId());
        held.keepSafety = held.status !== 'none';   // also the raw text of a game we can't read
      } else replaceOwn(held, file);
      held.replaceBroken = true;
      done = true;
      return held;
    });
    return done && after.status === 'ok';
  }

  // The hero of this device fell: the next scene can be the comeback.
  const noteFall = () => change(held => {
    if (held.status !== 'ok' || held.game.class[0] === '') return null;
    // Past the last played fall, so that a slow clock does not swallow it (LanternStory.noteDeath).
    held.game.comeback = [Math.max(host.now(), held.game.comeback[0] + 1, held.game.comeback[1] + 1), held.game.comeback[1]];
    held.game.saved = Math.max(held.game.saved, host.now());
    return held;
  });

  // Removes the game, the local notes, the safety copy and the kept text of version 1. linkNo still counts up.
  const reset = () => change(held => {
    const linkNo = held.local.linkNo + 1;
    return { game: null, local: Object.assign(emptyLocal(), { linkNo: linkNo }), notes: [],
      replaceBroken: true, dropSafety: true };
  });

  return { use, usePacks, books, packsReady, missingPacks, install, uninstall, activate, forget, restart,
    read, change, onChange, countNow, started, noteAction, askSync, gameStep, gameForcePush, gameForcePull, unlink,
    exportGame, snapshotText, importGame, safetySaved, restoreSafety, noteFall, reset, newId };
})();
if(typeof module!=="undefined") module.exports=LanternStore;
