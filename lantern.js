// ============================================================================
// lantern.js - the rules of the shared story game (no DOM, no storage, no clock)
// build: v2026.12.30-1213   (the version stamp; sw.js refuses another one)
// ============================================================================
// The Android app has the same rules in Kotlin; tests/fixtures/lantern keeps both equal.
var Lantern = (function(){   // var: after a failed load typeof Lantern is still safe
  const VERSION = 2;          // of the object
  const CONTENT = 2;          // of The Lantern Road's text this app knows
  const V1_CONTENT = 1;       // the last content a game of version 1 can have
  const LANTERN_ROAD = 'lantern-road';   // the pack that is built in
  const STEP = 1000000;       // the runs of a story start at gen * STEP
  const FILE_LIMIT = 900000;  // of the counters in a game from a file
  const PACE_DAYS = 14;
  const DAY_MS = 86400000;
  const VIRTUES = ['might', 'wit', 'grit', 'heart'];

  // ---------------------------------------------------------------- small helpers

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;   // UTF-16 order for strings
  const sum = list => list.reduce((a, b) => a + b, 0);

  // A key named __proto__ must stay a plain key.
  function put(o, k, v){
    Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  }

  function clone(v){
    if (Array.isArray(v)) return v.map(clone);
    if (!isObject(v)) return v;
    const out = {};
    for (const k of Object.keys(v)) put(out, k, clone(v[k]));
    return out;
  }

  function compareKeys(a, b){
    for (let i = 0; i < a.length; i++){
      const c = cmp(a[i], b[i]);
      if (c) return c;
    }
    return 0;
  }

  // The value with the greatest key, null for none; of equal ones the first.
  const greatest = (keyOf, values) => values.reduce((a, b) => a === null || compareKeys(keyOf(b), keyOf(a)) > 0 ? b : a, null);
  const itself = x => x;

  function without(o, keys){
    const out = {};
    for (const k of Object.keys(o)) if (!keys.includes(k)) put(out, k, o[k]);
    return out;
  }

  // ---------------------------------------------------------------- shape of the object

  const GAME_KEYS = ['v','gameId','epoch','saved','zone','startDay','comeback','class','active','days','strikeFrom','strikes','links','taskLinks','packs','hero'];
  const PACK_KEYS = ['gen','burnt','on','name','gear','finds','story'];
  const STORY_KEYS = ['epoch','run','content','at','dev','prologueWalked','walked','spent','burnt','skillUsedStage','allyUsedStage','welcome','open','choices','shades','memories','items','words'];
  // Version 1 had one story, and no packs.
  const OLD_GAME_KEYS = ['v','content','gameId','epoch','saved','zone','startDay','comeback','story','days','strikeFrom','strikes','finds','links','taskLinks','gear','hero'];
  const OLD_STORY_KEYS = ['at','dev','classId','reborn','prologueWalked','walked','spent','skillUsedStage','allyUsedStage','welcome','open','choices','shades','memories','items','words'];
  const OPEN_KEYS = ['scene','kind','seed','answered'];
  const CHOICE_KEYS = ['scene','choice','tier','dice','bonus','target','skill','ally','at'];
  const SHADE_KEYS = ['stage','health','carried','vow','fellBy'];

  const SHADE_SHAPE = { keys: SHADE_KEYS };
  const STORY_SHAPE = { keys: STORY_KEYS, child: {
    open: { keys: OPEN_KEYS },
    choices: { each: { keys: CHOICE_KEYS } },
    shades: { each: SHADE_SHAPE } } };
  const PACK_SHAPE = { keys: PACK_KEYS, child: { story: STORY_SHAPE } };
  const GAME_SHAPE = { keys: GAME_KEYS, child: { packs: { each: { row: [null, PACK_SHAPE] } } } };

  // ---------------------------------------------------------------- canonical text

  // An own writer: a JS object would move number-like keys to the front.
  function write(v, shape){
    if (Array.isArray(v)) return '[' + v.map((x, i) => write(x, shape && (shape.each || shape.row && shape.row[i]))).join(',') + ']';
    if (!isObject(v)) return JSON.stringify(v);
    const known = shape && shape.keys ? shape.keys.filter(k => has(v, k)) : [];
    const rest = Object.keys(v).filter(k => !known.includes(k)).sort();
    const parts = known.concat(rest).filter(k => v[k] !== undefined).map(k => {
      const child = shape && shape.child && has(shape.child, k) ? shape.child[k] : null;
      return JSON.stringify(k) + ':' + write(v[k], child);
    });
    return '{' + parts.join(',') + '}';
  }

  // An empty "hero" is left out of the text.
  const canon = game => write(has(game, 'hero') && !game.hero.length ? without(game, ['hero']) : game, GAME_SHAPE);
  const same = (a, b) => canon(Object.assign(clone(a), { saved: 0 })) === canon(Object.assign(clone(b), { saved: 0 }));

  // ---------------------------------------------------------------- days and zones

  const formatters = new Map();

  function formatter(zone){
    const key = zone || '';
    if (!formatters.has(key)){
      let f = null;
      try {
        f = new Intl.DateTimeFormat('en-US', { timeZone: zone || undefined, year: 'numeric', month: 'numeric', day: 'numeric' });
      } catch (e) { /* unknown zone name */ }
      formatters.set(key, f);
    }
    return formatters.get(key);
  }

  const ZONE_NAME = /^[A-Z][A-Za-z_]+(\/[A-Z][A-Za-z0-9_+-]*)+$/;

  // "UTC" or an Area/Place name the system knows, not only in other letter case.
  function knownZone(name){
    if (name === 'UTC') return true;
    const f = ZONE_NAME.test(name) && formatter(name);
    if (!f) return false;
    const real = f.resolvedOptions().timeZone;
    return real === name || real.toLowerCase() !== name.toLowerCase();
  }

  // The game's zone if it is known, else the device's zone, else the system's.
  function usableZone(zone, device){
    if (zone && knownZone(zone)) return zone;
    if (device && formatter(device)) return device;
    return '';
  }

  function dayStamp(year, month, day){
    const d = new Date(Date.UTC(year, month - 1, day));
    return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  }

  function dayOf(time, zone, device){
    const parts = {};
    for (const p of formatter(usableZone(zone, device)).formatToParts(time)) parts[p.type] = p.value;
    return Number(parts.year) * 10000 + Number(parts.month) * 100 + Number(parts.day);
  }

  const utcOf = day => Date.UTC(Math.floor(day / 10000), Math.floor(day / 100) % 100 - 1, day % 100);

  function addDays(day, n){
    const d = new Date(utcOf(day) + n * DAY_MS);
    return dayStamp(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  const isDay = v => Number.isSafeInteger(v) && v >= 10000101 && v <= 99991231 &&
    dayStamp(Math.floor(v / 10000), Math.floor(v / 100) % 100, v % 100) === v;

  // The first minute that belongs to the day: right also when the clock changes at midnight.
  function startOfDay(day, zone, device){
    let low = (utcOf(day) - 36 * 3600000) / 60000;
    let high = (utcOf(day) + 36 * 3600000) / 60000;
    while (low < high){
      const mid = Math.floor((low + high) / 2);
      if (dayOf(mid * 60000, zone, device) >= day) high = mid; else low = mid + 1;
    }
    return low * 60000;
  }

  // Days strictly between two active days that were not paused, counted up to 3.
  function missedDays(previous, day, paused){
    const skip = new Set(paused || []);
    let missed = 0;
    for (let d = addDays(previous, 1); d < day && missed < 3; d = addDays(d, 1)){
      if (!skip.has(d)) missed++;
    }
    return missed;
  }

  // ---------------------------------------------------------------- dice

  const u64 = x => BigInt.asUintN(64, x);

  // Where a text stands in a shuffle that both apps share: FNV-1a 64, then the mix of SplitMix64.
  // An unsigned 64-bit BigInt.
  function rank(value){
    let z = 0xcbf29ce484222325n;
    for (const byte of new TextEncoder().encode(value)) z = u64((z ^ BigInt(byte)) * 0x100000001b3n);
    z = u64((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = u64((z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return z ^ (z >> 31n);
  }

  function dice(seed){
    let state = u64(BigInt(seed));
    const max = (1n << 63n) - 1n;
    const limit = max - max % 6n;
    function next(){
      state = u64(state + 0x9E3779B97F4A7C15n);
      let z = state;
      z = u64((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n);
      z = u64((z ^ (z >> 27n)) * 0x94D049BB133111EBn);
      return z ^ (z >> 31n);
    }
    function die(){
      // Reject the top of the range so all six faces are equally likely.
      for (;;){
        const v = next() >> 1n;
        if (v < limit) return Number(v % 6n) + 1;
      }
    }
    return [die(), die()];
  }

  const tier = (total, target) => total >= target ? 'triumph' : target - total <= 3 ? 'cost' : 'setback';

  // Whole percentages that add up to 100.
  function odds(target, bonus){
    const ways = { triumph: 0, cost: 0, setback: 0 };
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) ways[tier(a + b + bonus, target)]++;
    const names = Object.keys(ways);
    const out = {};
    for (const n of names) out[n] = Math.floor(ways[n] * 100 / 36);
    const byRemainder = names.slice().sort((x, y) => (ways[y] * 100 % 36) - (ways[x] * 100 % 36));
    const left = 100 - sum(names.map(n => out[n]));
    for (let i = 0; i < left; i++) out[byRemainder[i]]++;
    return out;
  }

  // ---------------------------------------------------------------- parse

  class Damaged extends Error {}

  function need(ok){ if (!ok) throw new Damaged(); }

  const int = v => Number.isSafeInteger(v) && v >= 0;
  const time = v => int(v) && v <= 8640000000000000;
  const text = v => typeof v === 'string';
  const textOrNull = v => v === null || text(v);
  const bool = v => typeof v === 'boolean';
  const day = isDay;

  function seedText(v){
    if (!text(v) || !/^(0|-?[1-9][0-9]{0,18})$/.test(v)) return false;
    return BigInt.asIntN(64, BigInt(v)).toString() === v;
  }

  function record(v, checks){
    need(isObject(v));
    for (const k of Object.keys(checks)) need(has(v, k) && checks[k](v[k]));
    return true;
  }

  function list(v, each){
    need(Array.isArray(v));
    v.forEach(x => need(each(x)));
    return true;
  }

  const tuple = (...checks) => v => Array.isArray(v) && v.length === checks.length && checks.every((c, i) => c(v[i]));
  const listOf = each => v => list(v, each);

  // Sorts in place; the same key twice is damage.
  function sortUnique(rows, keyOf){
    rows.sort((a, b) => compareKeys(keyOf(a), keyOf(b)));
    for (let i = 1; i < rows.length; i++) need(compareKeys(keyOf(rows[i - 1]), keyOf(rows[i])) !== 0);
  }

  const openOk = v => v === null || record(v, { scene: text, kind: text, seed: seedText, answered: bool });
  const choiceOk = v => record(v, { scene: text, choice: text, tier: textOrNull,
    dice: d => d === null || tuple(int, int)(d), bonus: int, target: int, skill: bool, ally: textOrNull, at: time });
  const shadeOk = v => record(v, { stage: int, health: int, carried: int,
    vow: w => w === null || tuple(text, text)(w), fellBy: textOrNull });

  // What both versions check in a story.
  function checkStory(s, more){
    record(s, Object.assign({ at: time, dev: text, prologueWalked: int, walked: int, spent: int,
      skillUsedStage: int, allyUsedStage: int, welcome: bool, open: openOk, choices: listOf(choiceOk),
      shades: listOf(shadeOk), memories: listOf(text), items: listOf(text), words: listOf(tuple(text, text)) }, more));
    sortUnique(s.shades, x => [x.stage]);
    sortUnique(s.words, x => [x[0]]);
    s.memories = [...new Set(s.memories)];
    s.items = [...new Set(s.items)];
    return true;
  }

  function oldStoryOk(s){
    checkStory(s, { classId: textOrNull });
    if (has(s, 'reborn')) need(tuple(time, text)(s.reborn));   // only there after a rebirth
    return true;
  }

  const dayRow = tuple(day, v => v === 0 || v === 1, listOf(tuple(text, text)));
  const linkRow = tuple(text, text, time);
  const gearRow = tuple(text, text, v => int(v) && v >= 1, time, int);   // item, virtue, level, at, stage

  const findRow = tuple(day, text);
  const hit = tuple(int, text, v => v === -1 || int(v));   // strikes, ref(pack, stage), run

  // What both versions check in a game.
  function checkCommon(g, more){
    record(g, Object.assign({ gameId: text, epoch: int, saved: time, zone: text, startDay: day, comeback: tuple(time, time),
      days: listOf(dayRow), strikeFrom: time, links: listOf(linkRow), taskLinks: listOf(linkRow) }, more));
    sortUnique(g.days, x => [x[0]]);
    g.days.forEach(d => sortUnique(d[2], x => [x[0]]));
    sortUnique(g.links, x => [x[0]]);
    sortUnique(g.taskLinks, x => [x[0]]);
  }

  // Version 1. A list that may be missing is there afterwards.
  function checkOldGame(g){
    for (const k of ['gear', 'hero']) if (!has(g, k)) g[k] = [];
    checkCommon(g, { content: int, story: oldStoryOk, strikes: listOf(tuple(day, text, int, int, int)),
      finds: listOf(findRow), gear: listOf(gearRow), hero: listOf(linkRow) });
    sortUnique(g.strikes, x => [x[0], x[1], x[2]]);
    for (const k of ['finds', 'gear', 'hero']) sortUnique(g[k], x => [x[0]]);
  }

  const PACK_ID = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

  function packOk(p){
    record(p, { gen: v => int(v) && v <= STEP, burnt: int, on: tuple(v => v === 0 || v === 1, time), name: tuple(int, text, text),
      gear: listOf(gearRow), finds: listOf(findRow),
      story: s => s === null || checkStory(s, { epoch: int, run: int, content: int, burnt: int }) });
    sortUnique(p.gear, x => [x[0]]);
    sortUnique(p.finds, x => [x[0]]);
    return p.story === null || Math.floor(p.story.run / STEP) === p.gen;
  }

  function checkGame(g){
    if (!has(g, 'hero')) g.hero = [];
    checkCommon(g, { v: x => x === VERSION, class: tuple(text, time, int), active: tuple(text, time),
      strikes: listOf(tuple(day, text, v => listOf(hit)(v) && v.length <= 3)),
      packs: listOf(tuple(v => text(v) && PACK_ID.test(v), packOk)), hero: listOf(linkRow) });
    sortUnique(g.strikes, x => [x[0], x[1]]);
    sortUnique(g.packs, x => [x[0]]);
    sortUnique(g.hero, x => [x[0]]);
  }

  // A made-up file must not push the counters to their end.
  function checkCounters(g){
    need(g.epoch <= FILE_LIMIT);
    for (const [, p] of g.packs){
      need(p.gen <= FILE_LIMIT);
      if (p.story) need(p.story.epoch <= FILE_LIMIT && p.story.run % STEP <= FILE_LIMIT);
    }
  }

  // Takes the text or an object of version 1 or 2. Returns {result: 'ok' | 'newer' | 'damaged', game}, the game in version 2.
  const parse = input => read(input, false);

  // The same for a game from a file: a backup, a save, a safety copy, a snapshot.
  const parseFile = input => read(input, true);

  function read(input, fromFile){
    const damaged = { result: 'damaged', game: null };
    let game;
    try {
      game = typeof input === 'string' ? JSON.parse(input) : clone(input);
    } catch (e) { return damaged; }
    if (!isObject(game)) return damaged;
    const above = (v, known) => typeof v === 'number' && v > known;
    if (above(game.v, VERSION) || game.v === 1 && above(game.content, V1_CONTENT)) return { result: 'newer', game: null };
    try {
      if (game.v === 1){
        checkOldGame(game);
        game = up(game);
      }
      checkGame(game);   // after up too: added numbers can get too large
      if (fromFile) checkCounters(game);
    } catch (e) {
      if (e instanceof Damaged) return damaged;
      throw e;
    }
    return { result: 'ok', game: game };
  }

  // ---------------------------------------------------------------- version 1 to 2

  // A checked game of version 1 as version 2: no clock, the same result on every device.
  function up(old){
    const g = clone(old), s = g.story;
    const strikes = hitsFromRows(g.strikes, s.shades);
    const story = { epoch: g.epoch, run: 0, content: g.content, burnt: 0 };
    for (const k of STORY_KEYS) if (!has(story, k)) story[k] = s[k];
    const out = { v: VERSION, class: [s.classId || '', has(s, 'reborn') ? s.reborn[0] : 0, s.walked], active: [LANTERN_ROAD, 0], strikes: strikes,
      packs: [[LANTERN_ROAD, { gen: 0, burnt: 0, on: [1, 0], name: [1, 'The Lantern Road', ''], gear: g.gear, finds: g.finds, story: story }]] };
    for (const k of GAME_KEYS) if (!has(out, k)) out[k] = g[k];
    // Unknown keys stay where they are; one with a name that version 2 uses itself is dropped.
    mergeUnknown(story, OLD_STORY_KEYS.concat(STORY_KEYS), [s]);
    mergeUnknown(out, OLD_GAME_KEYS.concat(GAME_KEYS), [g]);
    return out;
  }

  // Rows [day, task, stage, strikes, taps] to [day, task, hits]. What finds no free tap goes to the Shade's carried.
  function hitsFromRows(rows, shades){
    const groups = new Map();
    for (const r of rows){
      const key = JSON.stringify([r[0], r[1]]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    return [...groups.values()].map(group => {
      const task = group[0][1], hits = [];
      for (const [, , stage, strikes, taps] of group.sort((a, b) => compareKeys([a[4], a[2]], [b[4], b[2]]))){
        const shade = shades.find(x => x.stage === stage), free = Math.min(taps, 3) - hits.length;
        if (free <= 0){
          if (shade) shade.carried += strikes;
          continue;
        }
        let each = task !== '' && shade && shade.vow && shade.vow[0] === task ? 2 : 1;
        if (strikes < each * (free - 1)) each = 1;
        if (strikes < free - 1) each = 0;
        hits.push([strikes - each * (free - 1), String(stage), 0]);
        for (let i = 1; i < free; i++) hits.push([each, String(stage), 0]);
      }
      return [group[0][0], task, hits];
    });
  }

  // ---------------------------------------------------------------- new game, old saves

  const newGame = (now, zone, dev, gameId) => up(newOldGame(now, zone, dev, gameId));

  function newOldGame(now, zone, dev, gameId){
    const startDay = dayOf(now, zone, zone);
    return { v: 1, content: V1_CONTENT, gameId: gameId, epoch: 0, saved: 0, zone: zone, startDay: startDay,
      comeback: [0, 0],
      story: { at: 0, dev: dev, classId: null, prologueWalked: 0, walked: 0, spent: 0, skillUsedStage: 0,
        allyUsedStage: 0, welcome: false, open: null, choices: [], shades: [], memories: [], items: [], words: [] },
      days: [], strikeFrom: startOfDay(startDay, zone, zone), strikes: [], finds: [], links: [], taskLinks: [], gear: [], hero: [] };
  }

  const packStarted = p => p.gen > 0 || p.gear.length > 0 || p.story !== null && (p.story.prologueWalked > 0 || p.story.open !== null);

  // Not started: no key in a backup and no file in Dropbox.
  const started = game => game.hero.length > 0 || game.packs.some(([id, p]) => id !== LANTERN_ROAD || p.on[0] !== 1 || p.on[1] !== 0 ||
    packStarted(p));

  // The text of an old "lantern-road-save" file to a game; null when it is not one or is damaged.
  function legacyToGame(saveText, zone, now, dev, gameId){
    try {
      // The seed is a 64-bit number: quote it before JSON.parse rounds it.
      const save = JSON.parse(saveText.replace(/"openSeed"(\s*):(\s*)(-?\d+)/g, '"openSeed"$1:$2"$3"'));
      if (save.format !== 'lantern-road-save' || (save.version !== 1 && save.version !== 2)) return null;
      const out = parse(fromSave(save, zone, now, dev, gameId));
      return out.game;
    } catch (e) {
      return null;
    }
  }

  function fromSave(save, zone, now, dev, gameId){
    const s = save.state;
    const bySeq = rows => rows.slice().sort((a, b) => a.seq - b.seq);
    const byKey = rows => rows.sort((a, b) => cmp(a[0], b[0]));
    // Anything but an object of texts counts as none.
    const pairs = json => {
      let map = null;
      try { map = JSON.parse(json || '{}'); } catch (e) { /* unreadable */ }
      return isObject(map) && Object.values(map).every(text) ? byKey(Object.entries(map)) : [];
    };
    // Words for virtues this app does not know are left out.
    const links = json => pairs(json).filter(p => VIRTUES.includes(p[1])).map(p => [p[0], p[1], 0]);
    const choices = bySeq(save.choices).map(c => ({ scene: c.sceneId, choice: c.choiceId, tier: c.tier,
      dice: c.die1 > 0 ? [c.die1, c.die2] : null, bonus: c.bonus, target: c.target, skill: c.skillUsed,
      ally: c.allyTitle || null, at: c.at }));
    const game = newOldGame(now, zone, dev, gameId);
    game.saved = now;
    game.startDay = s.startDay;
    game.strikeFrom = startOfDay(s.strikeDay || dayOf(now, zone, zone), zone, zone);
    game.comeback = [s.comebackPending ? now : 0, 0];
    Object.assign(game.story, {
      at: choices.length ? choices[choices.length - 1].at : 0, classId: s.classId, prologueWalked: s.prologueWalked,
      walked: s.walked, spent: s.embersSpent, skillUsedStage: s.skillUsedStage,
      allyUsedStage: s.allyUsedStage || 0, welcome: s.welcomePending,
      open: s.openSceneId === null ? null :
        { scene: s.openSceneId, kind: s.openKind, seed: String(s.openSeed), answered: s.openResultId !== null },
      choices: choices,
      shades: (save.shades || []).map(x => ({ stage: x.stage, health: x.health, carried: x.carried,
        vow: x.vowTaskId === null ? null : [x.vowTaskId, x.vowTitle || ''], fellBy: x.fellBy })),
      memories: bySeq(save.memories).map(x => x.memoryId),
      items: bySeq(save.items).map(x => x.itemId),
      words: pairs(s.wordsJson) });
    game.days = daysFromCredits(save.credits);
    game.strikes = rowsFromStrikes(save.strikes || [], save.shades || [], zone);
    game.finds = (save.finds || []).map(f => [f.localDay, f.findId]);
    game.links = links(s.tagLinksJson);
    game.taskLinks = links(s.taskLinksJson);
    return game;
  }

  function daysFromCredits(credits){
    const days = new Map();
    for (const c of credits){
      if (!days.has(c.localDay)) days.set(c.localDay, [c.localDay, 0, []]);
      const row = days.get(c.localDay);
      if (c.embers === 2) row[1] = 1;
      row[2].push([c.taskId, VIRTUES.includes(c.virtue) ? c.virtue : '']);
    }
    return [...days.values()];
  }

  // Old rows booked a late habit tap (base 1) a day early: it goes to the day of its time.
  function movedLate(x, vows, zone){
    const base = vows.get(x.stage) === x.taskId ? x.strikes / 2 : x.strikes;
    const next = addDays(x.localDay, 1);
    return base === 1 && dayOf(x.at, zone, zone) === next ? Object.assign({}, x, { localDay: next }) : x;
  }

  // One row per day, task and stage; taps count on over the stages in order of time.
  function rowsFromStrikes(strikes, shades, zone){
    const rows = new Map(), taps = new Map();
    const vows = new Map(shades.map(x => [x.stage, x.vowTaskId]));
    for (const x of strikes.map(x => movedLate(x, vows, zone)).sort((a, b) => a.at - b.at)){
      const task = JSON.stringify([x.localDay, x.taskId]);
      taps.set(task, (taps.get(task) || 0) + 1);
      const key = JSON.stringify([x.localDay, x.taskId, x.stage]);
      if (!rows.has(key)) rows.set(key, [x.localDay, x.taskId, x.stage, 0, 0]);
      const row = rows.get(key);
      row[3] += x.strikes;
      row[4] = taps.get(task);
    }
    return [...rows.values()];
  }

  // ---------------------------------------------------------------- merge

  const sceneRank = s => s.open === null ? 1 : s.open.answered ? 0 : 2;

  // How far a story is, up to the scene rank.
  const reached = s => [s.walked, s.shades.filter(x => x.fellBy !== null).length, s.prologueWalked, s.choices.length, sceneRank(s)];
  const tail = s => [s.at, s.dev, write(s, STORY_SHAPE)];

  // Which of two games is further in the story of a pack: -1, 0 or 1. No story is behind any story.
  function compareProgress(a, b, id = LANTERN_ROAD){
    const x = storyOf(a, id), y = storyOf(b, id);
    return x && y ? compareKeys(reached(x), reached(y)) : (x ? 1 : 0) - (y ? 1 : 0);
  }

  // Rows [packId, title, stage, scenes walked, scenes in all] of the packs that are on and started, the active one
  // first. books = {packId: book}; without its book the stage and the scenes in all are 0. After the last scene: the last stage.
  function progress(game, books){
    const active = activePack(game);
    return game.packs.filter(([, p]) => p.on[0] === 1 && packStarted(p))
      .sort((a, b) => (b[0] === active) - (a[0] === active) || cmp(a[0], b[0]))
      .map(([id, p]) => {
        const walked = p.story ? p.story.walked : 0, stages = has(books, id) && books[id] ? books[id].stages : [];
        let end = 0;
        const stage = stages.find(s => walked < (end += s.scenes.length)) || stages[stages.length - 1];
        return [id, p.name[1], stage ? stage.number : 0, walked, sum(stages.map(s => s.scenes.length))];
      });
  }

  // The class of the character's rebirth at that time, when the game does not know of it yet; else
  // the same game. The stories go on. Without a class it is chosen at the end of the prologue.
  function rebirth(game, classId, at){
    if (game.class[0] === '' || game.class[1] >= at) return game;
    return Object.assign(clone(game), { class: [classId, at, 0] });
  }

  // Union of two row lists, sorted by key; two rows with one key are combined.
  function union(a, b, keyOf, both){
    const rows = new Map();
    for (const row of a.concat(b)){
      const key = JSON.stringify(keyOf(row));
      rows.set(key, rows.has(key) ? both(rows.get(key), row) : row);
    }
    return [...rows.values()].sort((x, y) => compareKeys(keyOf(x), keyOf(y)));
  }

  const later = (x, y) => greatest(r => [r[2], r[1]], [x, y]);

  // The later row's virtue; the greater level (it was paid for) and stage (that Shade's pick is taken) stay.
  const joinGear = (x, y) => {
    const last = greatest(r => [r[3], r[1]], [x, y]);
    return [x[0], last[1], Math.max(x[2], y[2]), last[3], Math.max(x[4], y[4])];
  };

  const mergeDay = (x, y) => [x[0], Math.max(x[1], y[1]),
    union(x[2], y[2], t => [t[0]], (p, q) => p[1] >= q[1] ? p : q)];

  // Each tap alone: the greater [strikes, ref, run].
  const joinHits = (a, b) => (a.length >= b.length ? a : b).map((h, i) => greatest(itself, [a, b].filter(x => i < x.length).map(x => x[i])));

  // The keys of the objects that are not in known; in two of them: the greater text.
  function mergeUnknown(out, known, objects){
    for (const o of objects){
      for (const k of Object.keys(o)){
        if (known.includes(k)) continue;
        if (!has(out, k) || write(o[k]) > write(out[k])) put(out, k, o[k]);
      }
    }
  }

  // The story with the live damage of its game inside its Shades, for a new run.
  const fold = (game, id, story) => Object.assign(clone(story),
    { shades: story.shades.map(x => Object.assign(clone(x), { carried: liveDamage(game, id, x.stage) })) });

  // a and b are the pack in own and in other.
  function mergePack(id, a, b, own, other, mode){
    const sameGame = own.gameId === other.gameId;
    const sync = mode === 'SYNC' || mode === 'FIRST' && sameGame, related = sync || sameGame;
    const gen = Math.max(a.gen, b.gen);
    // Of one game: what was forgotten on one side does not count on the other.
    const sides = [a, b].filter(p => !related || p.gen === gen);
    const both = (name, combine) => sides.map(p => p[name]).reduce((x, y) => union(x, y, r => [r[0]], combine));
    const out = {
      gen: gen,
      burnt: Math.max(...sides.map(p => p.burnt)),
      on: greatest(x => [x[1], x[0]], sides.map(p => p.on)),
      name: greatest(itself, sides.map(p => p.name)),
      gear: both('gear', joinGear),
      finds: both('finds', (x, y) => x[1] <= y[1] ? x : y),
      story: mergeStory(id, sides, gen, own, other, sync, related, a)
    };
    mergeUnknown(out, PACK_KEYS, sides);
    return out;
  }

  function mergeStory(id, sides, gen, own, other, sync, related, ownPack){
    const having = sides.filter(p => p.story !== null), stories = having.map(p => p.story);
    if (!stories.length) return null;
    const key = sync ? s => [s.epoch, s.run].concat(reached(s), tail(s))
      : related ? s => [s.run].concat(reached(s), s.epoch, tail(s))
      : s => reached(s).concat(s.epoch, s.run, tail(s));
    const winner = greatest(p => key(p.story), having);
    if (sync) return winner.story;
    let story = winner.story;
    const run = Math.max(gen * STEP, ...stories.map(s => s.run));
    if (!related && story.run < run) story = Object.assign(fold(winner === ownPack ? own : other, id, story), { run: run + 1 });
    return Object.assign(clone(story), { epoch: Math.max(...stories.map(s => s.epoch)) });
  }

  function mergePacks(own, other, mode){
    const a = new Map(own.packs), b = new Map(other.packs);
    return [...new Set([...a.keys(), ...b.keys()])].sort().map(id =>
      [id, a.has(id) && b.has(id) ? mergePack(id, a.get(id), b.get(id), own, other, mode) : a.get(id) || b.get(id)]);
  }

  function merge(own, other, mode){
    let higher = null;
    if (mode === 'SYNC' && own.epoch !== other.epoch) higher = own.epoch > other.epoch ? own : other;
    const early = compareKeys([own.startDay, own.zone], [other.startDay, other.zone]) <= 0 ? own : other;
    const start = higher || early;
    const out = {
      v: VERSION,
      gameId: mode === 'IMPORT' ? own.gameId : other.gameId,
      epoch: mode === 'SYNC' ? Math.max(own.epoch, other.epoch) : mode === 'FIRST' ? other.epoch : own.epoch,
      saved: Math.max(own.saved, other.saved),
      zone: start.zone,
      startDay: start.startDay,
      comeback: [Math.max(own.comeback[0], other.comeback[0]), Math.max(own.comeback[1], other.comeback[1])],
      class: higher ? higher.class : greatest(x => [x[1], x[2], x[0]], [own.class, other.class]),
      active: greatest(x => [x[1], x[0]], [own.active, other.active]),
      days: union(own.days, other.days, d => [d[0]], mergeDay),
      strikeFrom: higher ? higher.strikeFrom : Math.min(own.strikeFrom, other.strikeFrom),
      strikes: higher ? higher.strikes : union(own.strikes, other.strikes, r => [r[0], r[1]],
        (x, y) => [x[0], x[1], joinHits(x[2], y[2])]),
      links: union(own.links, other.links, l => [l[0]], later),
      taskLinks: union(own.taskLinks, other.taskLinks, l => [l[0]], later),
      packs: mergePacks(own, other, mode),
      hero: union(own.hero, other.hero, r => [r[0]], later)
    };
    mergeUnknown(out, GAME_KEYS, [own, other]);
    return clone(out);
  }

  // ---------------------------------------------------------------- packs

  function packOf(game, id){
    const row = game.packs.find(x => x[0] === id);
    return row ? row[1] : null;
  }

  function storyOf(game, id){
    const p = packOf(game, id);
    return p && p.story;
  }

  // The text for an item or a stage of a pack, and back to [pack, x].
  const ref = (id, x) => id === LANTERN_ROAD ? String(x) : id + ':' + x;
  function splitRef(r){
    const i = r.indexOf(':');
    return i < 0 ? [LANTERN_ROAD, r] : [r.slice(0, i), r.slice(i + 1)];
  }

  // The id of the story that is played, '' for none.
  function activePack(game){
    const p = packOf(game, game.active[0]);
    return p && p.on[0] === 1 && p.story ? game.active[0] : '';
  }

  // Carried damage and the hits of this run; other hits only cover their tap.
  function liveDamage(game, id, stage){
    const story = storyOf(game, id);
    if (!story) return 0;
    const shade = story.shades.find(x => x.stage === stage), name = ref(id, stage);
    let total = shade ? shade.carried : 0;
    for (const row of game.strikes) for (const h of row[2]) if (h[1] === name && h[2] === story.run) total += h[0];
    return total;
  }

  // Every new time is later than the old one, so whoever saw the other's change wins.
  const nextAt = (now, old) => Math.max(now, old + 1);

  function stamped(before, after, now){
    if (!same(before, after)) after.saved = now;
    return after;
  }

  const blankStory = (run, epoch, content) => ({ epoch: epoch, run: run, content: content, at: 0, dev: '', prologueWalked: 0, walked: 0,
    spent: 0, burnt: 0, skillUsedStage: 0, allyUsedStage: 0, welcome: false, open: null, choices: [], shades: [], memories: [], items: [], words: [] });

  // A new install, an install after uninstall or forget, an update, or the files for a second device.
  function install(input, id, version, title, author, content, now){
    const game = clone(input), name = [version, title, author];
    let p = packOf(game, id);
    if (!p){
      p = { gen: 0, burnt: 0, on: [1, now], name: name, gear: [], finds: [], story: null };
      game.packs.push([id, p]);
      game.packs.sort((a, b) => cmp(a[0], b[0]));
    }
    if (p.on[0] === 0) p.on = [1, nextAt(now, p.on[1])];
    p.name = greatest(itself, [p.name, name]);
    if (!p.story) p.story = blankStory(p.gen * STEP, game.epoch, content);
    if (activePack(game) === '') game.active = [id, nextAt(now, game.active[1])];
    return stamped(input, game, now);
  }

  // Everything stays, so a new install goes on where the story was.
  function uninstall(input, id, now){
    const game = clone(input), p = packOf(game, id);
    if (p && p.on[0] === 1) p.on = [0, nextAt(now, p.on[1])];
    return stamped(input, game, now);
  }

  // id '' = no story.
  function activate(input, id, now){
    const game = clone(input), p = packOf(game, id);
    if (id === '' || p && p.on[0] === 1) game.active = [id, nextAt(now, game.active[1])];
    return stamped(input, game, now);
  }

  const SLOTS = ['hand', 'off', 'head', 'cloak'];

  // The small row that is left has a greater gen, so nothing an old device still has of the pack counts.
  function forget(input, id, now){
    const game = clone(input), row = game.packs.find(x => x[0] === id);
    if (!row) return game;
    const p = row[1], s = p.story;
    row[1] = { gen: p.gen + 1, burnt: p.burnt + (s ? s.burnt + s.spent : 0), on: [0, nextAt(now, p.on[1])], name: [0, '', ''],
      gear: [], finds: [], story: null };
    game.hero = game.hero.map(r => SLOTS.includes(r[0]) && r[1] !== '' && splitRef(r[1])[0] === id ? [r[0], '', nextAt(now, r[2])] : r);
    return stamped(input, game, now);
  }

  // The embers stay spent. Refused at the last run of a gen.
  function restartStory(input, id, now){
    const game = clone(input), p = packOf(game, id), s = p && p.story;
    if (!s || s.run % STEP === STEP - 1) return game;
    p.story = blankStory(s.run + 1, s.epoch, s.content);
    p.story.burnt = s.burnt + s.spent;
    return stamped(input, game, now);
  }

  // A story can have a greater epoch than its game, after an Import Merge.
  const highestEpoch = games => Math.max(...games.map(g => Math.max(g.epoch, ...g.packs.map(([, p]) => p.story ? p.story.epoch : 0))));

  // The own game for a push that must win over the remote one.
  function raise(own, remote){
    const game = clone(own), epoch = highestEpoch([own, remote]) + 1;
    game.epoch = epoch;
    for (const [id, p] of game.packs){
      const theirs = packOf(remote, id);
      if (theirs && theirs.gen > p.gen){
        p.gen = theirs.gen + 1;
        if (p.story) p.story = Object.assign(fold(own, id, p.story), { run: p.gen * STEP });
      }
      if (p.story) p.story.epoch = epoch;
    }
    return game;
  }

  // ---------------------------------------------------------------- replace

  function randomId(){
    const bytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }

  // The game with the gens of the other one where those are greater, so a merge unites also what one side has forgotten.
  function lifted(game, other){
    return Object.assign(clone(game), { packs: game.packs.map(([id, p]) => {
      const theirs = packOf(other, id);
      return [id, theirs && theirs.gen > p.gen ? Object.assign(clone(p), { gen: theirs.gen }) : p];
    }) });
  }

  // own may be null. The stories and their strikes start again from the copy; one that only own has stays.
  function replaceGame(own, copy, now, newId){
    const mine = own || copy, out = merge(lifted(mine, copy), lifted(copy, mine), 'IMPORT');
    if (!own) out.gameId = newId || randomId();
    const from = addDays(dayOf(now, out.zone), -1), epoch = highestEpoch([mine, copy]);
    out.saved = now;
    out.class = copy.class.slice();
    out.active = [copy.active[0], nextAt(now, out.active[1])];
    out.strikeFrom = now;
    const again = r => r[0] >= from;   // these two days may strike again
    out.strikes = copy.strikes.map(r => [r[0], r[1], again(r) ? [] : clone(r[2])]);
    const gone = Object.assign({}, copy, { strikes: copy.strikes.filter(again) });
    for (const [id, p] of out.packs){
      const a = packOf(mine, id), b = packOf(copy, id);
      const source = b && (b.story || !a || !a.story) ? b : a;
      const differ = a !== null && b !== null && a.gen !== b.gen;
      p.gen = Math.max(...[a, b].filter(Boolean).map(x => x.gen)) + (differ ? 1 : 0);
      p.burnt = source.burnt;
      p.on = b ? [b.on[0], nextAt(now, Math.max(b.on[1], a ? a.on[1] : 0))] : a.on.slice();
      p.story = null;
      if (source.story){
        const old = source.story.run;
        const run = differ ? p.gen * STEP : Math.max(...[a, b].filter(x => x && x.story).map(x => x.story.run)) + 1;
        p.story = Object.assign(clone(fold(source === b ? gone : mine, id, source.story)), { run: run, epoch: epoch });
        // The strikes that stay go over into the new run, so what was finished in this story still counts.
        if (source === b) for (const [, , hits] of out.strikes) for (const h of hits) if (h[2] === old && splitRef(h[1])[0] === id) h[2] = run;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- embers

  function embersOf(row){
    if (!row || !row[2].length) return 0;
    const n = row[2].length;
    return Math.min(3, 1 + (n >= 4 ? 1 : 0) + (n >= 7 ? 1 : 0) + row[1]);
  }

  const countedDays = game => game.days.filter(d => d[0] >= game.startDay);
  const earned = game => 1 + sum(countedDays(game).map(embersOf));
  const spent = game => sum(game.packs.map(([, p]) => p.burnt + (p.story ? p.story.burnt + p.story.spent : 0)));   // also in packs that are off
  const balance = game => Math.max(0, earned(game) - spent(game));

  // Tasks per virtue id; the key "" feeds the class virtue.
  function virtues(game){
    const out = {};
    for (const d of countedDays(game)){
      for (const t of d[2]) put(out, t[1], (has(out, t[1]) ? out[t[1]] : 0) + 1);
    }
    return out;
  }

  // ---------------------------------------------------------------- counting

  function counts(e){
    if (!e.task) return false;
    if (e.kind === 'complete') return true;
    return (e.kind === 'habitTap' || e.kind === 'habitReps') && e.dir > 0;
  }

  // The events that count, in order, doubled ones once.
  function ordered(events){
    const key = e => [e.at, e.kind, e.task, e.uid || ''];
    const seen = new Set();
    return events.filter(counts).sort((a, b) => compareKeys(key(a), key(b))).filter(e => {
      const id = JSON.stringify([e.at, e.kind, e.task, Math.sign(e.dir || 0)]);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }

  // The same characters count as blank in the Android app.
  const BLANK = /^[\t-\r \u{a0}\u{feff}\u{2028}\u{2029}\p{Zs}]*$/u;
  const titleOf = e => e.title && !BLANK.test(e.title) ? e.title : 'A task';

  function strikePower(e, index, vow){
    const habit = e.kind !== 'complete';
    const todo = !habit && e.type === 'todo';
    let n = habit ? 1 : todo ? 3 : 2;
    if (!habit && !todo && (e.streak || 0) >= 7) n++;
    if (index === 0 && (e.value || 0) < 0) n++;
    return e.task === vow ? n * 2 : n;
  }

  // Adds a hit [strikes, ref, run] for each new tap to the rows; opts.target = [ref, run].
  // Returns the new strikes in order of day, task, index.
  function addStrikes(rows, events, opts){
    const groups = new Map();
    for (const e of events){
      if (e.logOnly) continue;
      const booked = dayOf(e.at, opts.zone, opts.zone);
      const strikeDay = e.late && e.kind === 'complete' ? addDays(booked, -1) : booked;
      if (opts.fromDay && strikeDay < opts.fromDay) continue;
      const key = JSON.stringify([strikeDay, e.task]);
      if (!groups.has(key)) groups.set(key, { day: strikeDay, task: e.task, events: [] });
      groups.get(key).events.push(e);
    }
    // Maps, not a search through all rows for each task and day.
    const byKey = new Map(rows.map(r => [JSON.stringify([r[0], r[1]]), r])), tasks = new Set(rows.map(r => r[1]));
    const added = [], size = rows.length;
    const order = [...groups.values()].sort((a, b) => compareKeys([a.day, a.task], [b.day, b.task]));
    for (const g of order){
      const first = g.events[0];
      if (first.kind === 'complete' && first.type === 'todo' && tasks.has(g.task)) continue;
      const want = Math.min(g.events.length, first.kind === 'complete' ? 1 : 3);
      const key = JSON.stringify([g.day, g.task]);
      let row = byKey.get(key);
      if (row && want <= row[2].length) continue;
      if (!row){
        row = [g.day, g.task, []];
        rows.push(row);
        byKey.set(key, row);
        tasks.add(g.task);
      }
      for (let i = row[2].length; i < want; i++){
        const e = g.events[i], n = strikePower(e, i, opts.vow);
        row[2].push([n].concat(opts.target));
        added.push({ day: g.day, task: g.task, strikes: n, title: titleOf(e), at: e.at });
      }
    }
    if (rows.length > size) rows.sort(rowOrder);
    return added;
  }

  const rowOrder = (a, b) => compareKeys([a[0], a[1]], [b[0], b[1]]);

  // Three usual days, from the active days of the history: [{day, strikes}].
  function shadeHealth(history){
    if (!history.length) return 15;
    const days = new Set(history.map(x => x.day)).size;
    const health = Math.round(sum(history.map(x => x.strikes)) * 3 / days);
    return Math.max(12, Math.min(60, health));
  }

  const DEAD = ['0', -1];   // the target of strikes without a story: they only cover their tap

  function usualHealth(ctx, zone){
    const fromDay = addDays(dayOf(ctx.now, zone, zone), -PACE_DAYS);
    return shadeHealth(addStrikes([], ordered(ctx.history), { zone: zone, fromDay: fromDay, target: DEAD, vow: null }));
  }

  function countDays(game, story, events, ctx, zone, used){
    for (const e of events){
      const d = dayOf(e.at, zone, zone);
      if (d < game.startDay) continue;
      let row = game.days.find(x => x[0] === d);
      if (row && row[2].some(t => t[0] === e.task)) continue;
      if (!row || !row[2].length){
        const previous = Math.max(0, ...countedDays(game).filter(x => x[0] < d && x[2].length).map(x => x[0]));
        const missed = previous && !ctx.pausedNow ? missedDays(previous, d, ctx.pausedDays) : 0;
        const returned = !game.days.some(x => x[0] > d && x[2].length);
        // The class of a game without one is ''.
        if (missed >= 3 && returned && story && game.class[0] !== '') story.welcome = true;
        if (!row){
          row = [d, 0, []];
          game.days.push(row);
          game.days.sort((a, b) => a[0] - b[0]);
        }
        if (missed > 0) row[1] = 1;
      }
      row[2].push([e.task, has(ctx.virtueOf, e.task) ? ctx.virtueOf[e.task] : '']);
      row[2].sort((a, b) => cmp(a[0], b[0]));
      used.push(e.at);
    }
  }

  // Is there a live hit of this stage?
  const wasHit = (game, id, stage) => {
    const name = ref(id, stage), run = storyOf(game, id).run;
    return game.strikes.some(r => r[2].some(h => h[1] === name && h[2] === run));
  };

  // What the strikes hit in the active story: {shade: its row or null, stage: 0 for none}.
  // With the book: the Shade of the stage the hero is in, made on first sight. Without: the last one that is known.
  function targetOf(game, id, ctx, zone){
    const story = storyOf(game, id), none = { shade: null, stage: 0 };
    if (!ctx.stages){
      const last = greatest(x => [x.stage], story.shades);
      return last ? { shade: last, stage: last.stage } : none;
    }
    const road = [].concat(...ctx.stages.map(s => s.scenes));
    const scene = road[story.walked];
    const stage = ctx.stages.find(s => s.scenes.includes(scene));
    if (!stage || !stage.shade) return none;
    const known = story.shades.find(x => x.stage === stage.number);
    if (known){
      const untouched = known.fellBy === null && known.carried === 0 && !wasHit(game, id, known.stage);
      if (ctx.fitShade && untouched) known.health = usualHealth(ctx, zone);
      return { shade: known, stage: stage.number };
    }
    const open = story.open;
    const lastOpen = open !== null && open.kind === 'road' && scene === stage.scenes[stage.scenes.length - 1];
    if (lastOpen) return none;
    const health = usualHealth(ctx, zone);
    const before = story.shades.filter(x => x.stage < stage.number).pop();
    const excess = before ? liveDamage(game, id, before.stage) - before.health : 0;
    const carried = Math.max(0, Math.min(excess, Math.floor(health / 2)));
    const shade = { stage: stage.number, health: health, carried: carried, vow: null, fellBy: null };
    story.shades.push(shade);
    story.shades.sort((a, b) => a.stage - b.stage);
    return { shade: shade, stage: stage.number };
  }

  function fullLantern(game, ctx, zone, target){
    const at = ctx.fullLantern;
    if (at === null || at === undefined || at < game.strikeFrom) return null;
    const d = dayOf(at, zone, zone);
    let row = game.strikes.find(r => r[0] === d && r[1] === '');
    if (row && row[2].length) return null;
    if (!row){
      row = [d, '', []];
      game.strikes.push(row);
      game.strikes.sort(rowOrder);
    }
    row[2].push([3].concat(target));
    return { day: d, task: '', strikes: 3, title: 'Every daily of the day' };
  }

  // One find a day over all packs; it goes to the active one, from the day it became active.
  function newFinds(game, id, ctx, zone){
    if (!id || !ctx.finds || !ctx.finds.length) return false;
    const first = Math.max(dayOf(game.strikeFrom, zone, zone), dayOf(game.active[1], zone, zone));
    const finds = packOf(game, id).finds, found = new Set([].concat(...game.packs.map(([, p]) => p.finds.map(f => f[0]))));
    let used = 0;
    for (const row of countedDays(game)){
      const d = row[0];
      if (d < first || row[2].length < 3 || found.has(d)) continue;
      const times = ctx.finds.map(x => finds.filter(f => f[1] === x).length);
      const least = Math.min(...times);
      const pool = ctx.finds.filter((x, i) => times[i] === least);
      const n = BigInt(pool.length);
      // A short list of random numbers is used again from its start.
      const random = BigInt(ctx.random[used++ % ctx.random.length]);
      finds.push([d, pool[Number((random % n + n) % n)]]);
      finds.sort((a, b) => a[0] - b[0]);
    }
    return used > 0;
  }

  // What was finished while this story was the active one, in its present run: {days, tasks}, a task once a day.
  function played(game, id){
    const story = storyOf(game, id);
    const rows = story ? game.strikes.filter(r => r[1] !== '' && r[2].some(h => h[2] === story.run && splitRef(h[1])[0] === id)) : [];
    return { days: new Set(rows.map(r => r[0])).size, tasks: rows.length };
  }

  // The title of what felled the Shade.
  function felledBy(game, id, shade, events, added){
    let total = liveDamage(game, id, shade.stage) - sum(added.map(x => x.strikes));
    if (total < shade.health){
      for (const x of added){
        total += x.strikes;
        if (total >= shade.health) return x.title;
      }
    }
    const name = ref(id, shade.stage), run = storyOf(game, id).run;
    const tasks = new Set(game.strikes.filter(r => r[2].some(h => h[1] === name && h[2] === run)).map(r => r[1]));
    const last = events.filter(e => tasks.has(e.task)).pop();
    if (last) return titleOf(last);
    return tasks.has('') ? 'Every daily of the day' : 'A task';
  }

  // ctx as in tests/fixtures/lantern/README.md; its stages and finds are those of the active story's book, both null
  // without a story or a book. Only the active story takes strikes. Counting the same input twice changes nothing.
  function count(input, ctx){
    const game = clone(input);
    const zone = usableZone(game.zone, ctx.zone);
    const events = ordered(ctx.events);
    const before = earned(game);
    const used = [];   // times of the events that added something
    const id = activePack(game), story = id ? storyOf(game, id) : null;

    countDays(game, story, events, ctx, zone, used);
    const current = story ? targetOf(game, id, ctx, zone) : null, shade = current && current.shade;
    const target = current ? [ref(id, current.stage), story.run] : DEAD;
    const vow = shade && shade.vow ? shade.vow[0] : null;
    const added = addStrikes(game.strikes, events.filter(e => e.at >= game.strikeFrom),
      { zone: zone, fromDay: 0, target: target, vow: vow });
    added.forEach(x => used.push(x.at));
    const lantern = fullLantern(game, ctx, zone, target);
    if (lantern) added.push(lantern);
    const find = newFinds(game, id, ctx, zone);
    let fell = false;
    if (shade && shade.fellBy === null && liveDamage(game, id, shade.stage) >= shade.health){
      shade.fellBy = felledBy(game, id, shade, events, added);
      fell = true;
    }
    if (!same(input, game)) game.saved = ctx.now;
    return { game: game, report: { embers: earned(game) - before, strikes: sum(added.map(x => x.strikes)),
      fell: fell, find: find, fullLantern: lantern !== null, newestAt: Math.max(0, ...used) } };
  }

  return { LANTERN_ROAD, CONTENT, SLOTS, parse, parseFile, canon, same, newGame, started, merge, compareProgress, progress, rebirth, replaceGame, raise,
    packOf, storyOf, activePack, ref, splitRef, damage: liveDamage, played, install, uninstall, activate, forget, restartStory,
    count, embersOf, earned, spent, balance, virtues,
    dice, rank, tier, odds, dayOf, dayStamp, missedDays, shadeHealth, legacyToGame };
})();
if(typeof module!=="undefined") module.exports=Lantern;
