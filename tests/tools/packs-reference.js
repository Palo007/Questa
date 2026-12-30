// packs-reference.js -- reference rules for the packs-*.json vectors (saved game version 2).
// Taken from the prototype of CONTRACT-PACKAGES (v2.js, ops.js). It uses nothing from lantern.js, because that
// is the code the vectors test. There is no count, gear bonus or pick here: those vectors are made by hand.
// Two places follow the contract's text where the prototype is shorter: canon(story) is the canonical text of
// 2.1 (the prototype sorts the keys), and unknown keys are kept (the prototype drops them).
'use strict';
const STEP = 1000000, LR = 'lantern-road';
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const cl = v => JSON.parse(JSON.stringify(v));
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const compareKeys = (a, b) => { for (let i = 0; i < a.length; i++){ const c = cmp(a[i], b[i]); if (c) return c; } return 0; };
const greatest = (key, ...xs) => xs.filter(x => x != null).reduce((a, b) => a === null || compareKeys(key(b), key(a)) > 0 ? b : a, null);
const sum = xs => xs.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- canonical text (2.1)

const PACK_KEYS = ['gen', 'burnt', 'on', 'name', 'gear', 'finds', 'story'];
const STORY_KEYS = ['epoch', 'run', 'content', 'at', 'dev', 'prologueWalked', 'walked', 'spent', 'burnt', 'skillUsedStage',
  'allyUsedStage', 'welcome', 'open', 'choices', 'shades', 'memories', 'items', 'words'];
const GAME_KEYS = ['v', 'gameId', 'epoch', 'saved', 'zone', 'startDay', 'comeback', 'class', 'active', 'days', 'strikeFrom',
  'strikes', 'links', 'taskLinks', 'packs', 'hero'];
const STORY = { keys: STORY_KEYS, child: {
  open: { keys: ['scene', 'kind', 'seed', 'answered'] },
  choices: { each: { keys: ['scene', 'choice', 'tier', 'dice', 'bonus', 'target', 'skill', 'ally', 'at'] } },
  shades: { each: { keys: ['stage', 'health', 'carried', 'vow', 'fellBy'] } } } };
const PACK = { keys: PACK_KEYS, child: { story: STORY } };
const GAME = { keys: GAME_KEYS, child: { packs: { each: { row: [null, PACK] } } } };

function write(v, shape){
  if (Array.isArray(v)) return '[' + v.map((x, i) => write(x, shape && (shape.each || shape.row && shape.row[i]))).join(',') + ']';
  if (!isObject(v)) return JSON.stringify(v);
  const known = shape && shape.keys ? shape.keys.filter(k => has(v, k)) : [];
  const rest = Object.keys(v).filter(k => !known.includes(k)).sort();
  return '{' + known.concat(rest).map(k => JSON.stringify(k) + ':' + write(v[k], shape && shape.child && shape.child[k])).join(',') + '}';
}
const canon = g => { const o = Object.assign({}, g); if (o.hero && !o.hero.length) delete o.hero; return write(o, GAME); };

// ---------------------------------------------------------------- small readers

const ref = (pack, x) => pack === LR ? String(x) : pack + ':' + x;
const split = r => { const i = r.indexOf(':'); return i < 0 ? [LR, r] : [r.slice(0, i), r.slice(i + 1)]; };
const pk = (g, id) => { const r = g.packs.find(x => x[0] === id); return r ? r[1] : null; };
const embersOf = d => d[2].length ? Math.min(3, 1 + (d[2].length >= 4 ? 1 : 0) + (d[2].length >= 7 ? 1 : 0) + d[1]) : 0;
const earned = g => 1 + sum(g.days.filter(d => d[0] >= g.startDay).map(embersOf));
const spent = g => sum(g.packs.map(([, p]) => p.burnt + (p.story ? p.story.burnt + p.story.spent : 0)));
function damage(g, id, stage){
  const s = (pk(g, id) || {}).story;
  if (!s) return 0;
  const shade = s.shades.find(x => x.stage === stage);
  return (shade ? shade.carried : 0) + sum(g.strikes.flatMap(r => r[2]).filter(h => h[1] === ref(id, stage) && h[2] === s.run).map(h => h[0]));
}
const active = g => { const p = pk(g, g.active[0]); return p && p.on[0] && p.story ? g.active[0] : null; };

// ---------------------------------------------------------------- up (2.2)

const rest = (o, known) => Object.fromEntries(Object.entries(o).filter(([k]) => !known.includes(k)));
const V1_GAME = ['v', 'content', 'gameId', 'epoch', 'saved', 'zone', 'startDay', 'comeback', 'story', 'days', 'strikeFrom', 'strikes',
  'finds', 'links', 'taskLinks', 'gear', 'hero'];
const V1_STORY = ['at', 'dev', 'classId', 'reborn', 'prologueWalked', 'walked', 'spent', 'skillUsedStage', 'allyUsedStage', 'welcome',
  'open', 'choices', 'shades', 'memories', 'items', 'words'];

function up(input){
  const g = cl(input), s = g.story, groups = new Map();
  for (const r of g.strikes){
    const k = JSON.stringify([r[0], r[1]]);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const strikes = [...groups.values()].map(rows => {
    rows.sort((a, b) => a[4] - b[4] || a[2] - b[2]);
    const [day, task] = rows[0], hits = [];
    for (const [, , stage, n, taps] of rows){
      const shade = s.shades.find(x => x.stage === stage), free = Math.min(taps, 3) - hits.length;
      if (free <= 0){ if (shade) shade.carried += n; continue; }
      let u = task !== '' && shade && shade.vow && shade.vow[0] === task ? 2 : 1;
      if (n < u * (free - 1)) u = 1;
      if (n < free - 1) u = 0;
      for (let i = 0; i < free; i++) hits.push([i ? u : n - u * (free - 1), String(stage), 0]);
    }
    return [day, task, hits];
  }).sort(compareKeys);
  const story = Object.assign({ epoch: g.epoch, run: 0, content: g.content, at: s.at, dev: s.dev, prologueWalked: s.prologueWalked,
    walked: s.walked, spent: s.spent, burnt: 0, skillUsedStage: s.skillUsedStage, allyUsedStage: s.allyUsedStage, welcome: s.welcome,
    open: s.open, choices: s.choices, shades: s.shades, memories: s.memories, items: s.items, words: s.words }, rest(s, V1_STORY));
  return Object.assign({ v: 2, gameId: g.gameId, epoch: g.epoch, saved: g.saved, zone: g.zone, startDay: g.startDay, comeback: g.comeback,
    class: [s.classId || '', s.reborn ? s.reborn[0] : 0, s.walked], active: [LR, 0], days: g.days,
    strikeFrom: g.strikeFrom, strikes, links: g.links, taskLinks: g.taskLinks,
    packs: [[LR, { gen: 0, burnt: 0, on: [1, 0], name: [1, 'The Lantern Road', ''], gear: g.gear || [], finds: g.finds, story }]],
    hero: g.hero || [] }, rest(g, V1_GAME));
}

// ---------------------------------------------------------------- merge (2.3)

const rank = s => s.open === null ? 1 : s.open.answered ? 0 : 2;
const reached = s => [s.walked, s.shades.filter(x => x.fellBy !== null).length, s.prologueWalked, s.choices.length, rank(s)];
const tail = s => [s.at, s.dev, write(s, STORY)];
const syncKey = s => [s.epoch, s.run, ...reached(s), ...tail(s)];
const sameGameKey = s => [s.run, ...reached(s), s.epoch, ...tail(s)];
const otherGameKey = s => [...reached(s), s.epoch, s.run, ...tail(s)];
// The story with the live damage of its game inside its Shades.
const fold = (g, id, story) => Object.assign(cl(story), { shades: story.shades.map(x => Object.assign({}, x, { carried: damage(g, id, x.stage) })) });

function union(a, b, keyOf, both){
  const rows = new Map();
  for (const r of a.concat(b)){ const k = JSON.stringify(keyOf(r)); rows.set(k, rows.has(k) ? both(rows.get(k), r) : r); }
  return [...rows.values()].sort((x, y) => compareKeys(keyOf(x), keyOf(y)));
}
const later = (x, y) => greatest(r => [r[2], r[1]], x, y);
const joinGear = (x, y) => { const l = greatest(r => [r[3], r[1]], x, y); return [x[0], l[1], Math.max(x[2], y[2]), l[3], Math.max(x[4], y[4])]; };
const joinHits = (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => greatest(h => h, a[i], b[i]));
const joinDay = (x, y) => [x[0], Math.max(x[1], y[1]), union(x[2], y[2], t => [t[0]], (p, q) => p[1] >= q[1] ? p : q)];
function unknown(known, ...objects){
  const out = {};
  for (const o of objects) for (const [k, v] of Object.entries(rest(o, known))) if (!has(out, k) || write(v) > write(out[k])) out[k] = v;
  return out;
}

function mergePack(id, a, b, own, other, mode){
  if (!a || !b) return a || b;
  const sameGame = own.gameId === other.gameId, exact = mode === 'SYNC' || mode === 'FIRST' && sameGame;
  const gen = Math.max(a.gen, b.gen), sides = exact || sameGame ? [a, b].filter(x => x.gen === gen) : [a, b];
  const stories = sides.map(x => x.story).filter(Boolean);
  let story = greatest(exact ? syncKey : sameGame ? sameGameKey : otherGameKey, ...stories);
  if (story && !exact){
    const run = Math.max(gen * STEP, ...stories.map(x => x.run));
    if (!sameGame && story.run < run) story = Object.assign(fold(a.story === story ? own : other, id, story), { run: run + 1 });
    story = Object.assign({}, story, { epoch: Math.max(...stories.map(x => x.epoch)) });
  }
  const lists = k => sides.map(x => x[k]).concat([[]]).slice(0, 2);
  return Object.assign({ gen, burnt: Math.max(...sides.map(x => x.burnt)), on: greatest(x => [x[1], x[0]], ...sides.map(x => x.on)),
    name: greatest(x => x, ...sides.map(x => x.name)), gear: union(...lists('gear'), r => [r[0]], joinGear),
    finds: union(...lists('finds'), r => [r[0]], (x, y) => x[1] <= y[1] ? x : y), story }, unknown(PACK_KEYS, ...sides));
}

function merge(own, other, mode){
  const hi = mode === 'SYNC' && own.epoch !== other.epoch ? (own.epoch > other.epoch ? own : other) : null;
  const start = hi || (compareKeys([own.startDay, own.zone], [other.startDay, other.zone]) <= 0 ? own : other);
  const a = new Map(own.packs), b = new Map(other.packs), ids = [...new Set([...a.keys(), ...b.keys()])].sort();
  return cl(Object.assign({ v: 2, gameId: mode === 'IMPORT' ? own.gameId : other.gameId,
    epoch: mode === 'SYNC' ? Math.max(own.epoch, other.epoch) : mode === 'FIRST' ? other.epoch : own.epoch,
    saved: Math.max(own.saved, other.saved), zone: start.zone, startDay: start.startDay,
    comeback: [0, 1].map(i => Math.max(own.comeback[i], other.comeback[i])),
    class: hi ? hi.class : greatest(x => [x[1], x[2], x[0]], own.class, other.class),
    active: greatest(x => [x[1], x[0]], own.active, other.active), days: union(own.days, other.days, d => [d[0]], joinDay),
    strikeFrom: hi ? hi.strikeFrom : Math.min(own.strikeFrom, other.strikeFrom),
    strikes: hi ? hi.strikes : union(own.strikes, other.strikes, r => [r[0], r[1]], (x, y) => [x[0], x[1], joinHits(x[2], y[2])]),
    links: union(own.links, other.links, l => [l[0]], later), taskLinks: union(own.taskLinks, other.taskLinks, l => [l[0]], later),
    packs: ids.map(id => [id, mergePack(id, a.get(id), b.get(id), own, other, mode)]),
    hero: union(own.hero || [], other.hero || [], l => [l[0]], later) }, unknown(GAME_KEYS, own, other)));
}

// ---------------------------------------------------------------- functions of section 3 (without count, gear, find)

const next = (now, at) => Math.max(now, at + 1);
const blank = (run, epoch, content) => ({ epoch, run, content, at: 0, dev: '', prologueWalked: 0, walked: 0, spent: 0, burnt: 0,
  skillUsedStage: 0, allyUsedStage: 0, welcome: false, open: null, choices: [], shades: [], memories: [], items: [], words: [] });
const epochs = (...gs) => Math.max(...gs.flatMap(g => [g.epoch, ...g.packs.map(([, p]) => p.story ? p.story.epoch : 0)]));

function install(input, id, version, title, author, content, now){
  const g = cl(input);
  let p = pk(g, id);
  if (!p){
    p = { gen: 0, burnt: 0, on: [1, now], name: [version, title, author], gear: [], finds: [], story: null };
    g.packs.push([id, p]);
    g.packs.sort((a, b) => cmp(a[0], b[0]));
  } else if (!p.on[0]) p.on = [1, next(now, p.on[1])];
  p.name = greatest(x => x, p.name, [version, title, author]);
  if (!p.story) p.story = blank(p.gen * STEP, g.epoch, content);
  if (!active(g)) g.active = [id, next(now, g.active[1])];
  return g;
}
function uninstall(input, id, now){
  const g = cl(input), p = pk(g, id);
  if (p && p.on[0]) p.on = [0, next(now, p.on[1])];
  return g;
}
function activate(input, id, now){
  const g = cl(input), p = pk(g, id);
  if (id === '' || p && p.on[0]) g.active = [id, next(now, g.active[1])];
  return g;
}
function forget(input, id, now){
  const g = cl(input), p = pk(g, id);
  if (!p) return g;
  const s = p.story;
  for (const k of Object.keys(p)) if (!PACK_KEYS.includes(k)) delete p[k];
  Object.assign(p, { gen: p.gen + 1, burnt: p.burnt + (s ? s.burnt + s.spent : 0), story: null, gear: [], finds: [], name: [0, '', ''],
    on: [0, next(now, p.on[1])] });
  g.hero = (g.hero || []).map(r => ['hand', 'off', 'head', 'cloak'].includes(r[0]) && r[1] && split(r[1])[0] === id ? [r[0], '', next(now, r[2])] : r);
  return g;
}
function restart(input, id){
  const g = cl(input), p = pk(g, id), s = p && p.story;
  if (s && s.run % STEP !== STEP - 1) p.story = Object.assign(blank(s.run + 1, s.epoch, s.content), { burnt: s.burnt + s.spent });
  return g;
}

function dayOf(time, zone){
  const parts = {};
  for (const p of new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(time)) parts[p.type] = p.value;
  return parts.year * 10000 + parts.month * 100 + Number(parts.day);
}
const dayBefore = d => dayOf(Date.UTC(Math.floor(d / 10000), Math.floor(d / 100) % 100 - 1, d % 100 - 1), 'UTC');

// x with every gen as high as in y: so gear, finds and name are united even if one side forgot the story.
function level(x, y){
  const z = cl(x);
  for (const [id, p] of z.packs){ const q = pk(y, id); if (q && q.gen > p.gen) p.gen = q.gen; }
  return z;
}
function replaceGame(own, copy, now, newId){
  const o = cl(own || copy), c = cl(copy), g = merge(level(o, c), level(c, o), 'IMPORT'), epoch = epochs(o, c);
  if (!own) g.gameId = newId;
  const from = dayBefore(dayOf(now, g.zone));
  g.saved = now;
  g.class = c.class;
  g.active = [c.active[0], next(now, g.active[1])];
  g.strikeFrom = now;
  g.strikes = c.strikes.map(r => [r[0], r[1], r[0] >= from ? [] : r[2]]);
  for (const [id, p] of g.packs){
    const a = pk(o, id), b = pk(c, id), fromCopy = !!b && (!!b.story || !a || !a.story), side = fromCopy ? b : a || b;
    const differ = !!a && !!b && a.gen !== b.gen, gen = Math.max(a ? a.gen : 0, b ? b.gen : 0) + (differ ? 1 : 0);
    const runs = [a, b].filter(x => x && x.story).map(x => x.story.run);
    const run = differ ? gen * STEP : Math.max(...runs) + 1, emptied = Object.assign({}, c, { strikes: c.strikes.filter(r => r[0] >= from) });
    p.story = side.story && Object.assign(fold(fromCopy ? emptied : o, id, side.story), { run, epoch });
    if (side.story && fromCopy) g.strikes = g.strikes.map(r => [r[0], r[1], r[2].map(h => h[2] === side.story.run && split(h[1])[0] === id ? [h[0], h[1], run] : h)]);
    p.gen = gen;
    p.burnt = side.burnt;
    p.on = b ? [b.on[0], next(now, Math.max(a ? a.on[1] : 0, b.on[1]))] : a.on;
  }
  return g;
}
function raise(own, remote){
  const g = cl(own), epoch = epochs(own, remote) + 1;
  g.epoch = epoch;
  for (const [id, r] of remote.packs){
    const p = pk(g, id);
    if (!p || r.gen <= p.gen) continue;
    if (p.story) p.story = Object.assign(fold(own, id, p.story), { run: (r.gen + 1) * STEP });
    p.gen = r.gen + 1;
  }
  for (const [, p] of g.packs) if (p.story) p.story.epoch = epoch;
  return g;
}
// One sync step (2.7) of a device d = {g, known, pending} with the file {game, marks}. Changes d.
function join(d, file){
  const r = file.game, first = d.known === '', remade = !first && d.known !== r.gameId;
  if (first || !remade && file.marks.includes(d.pending)) d.pending = null;
  d.known = r.gameId;
  if (!d.g){ d.g = cl(r); return; }
  let own = cl(d.g);
  if (remade) own.gameId = r.gameId;
  if (d.pending) own = raise(own, r);
  d.g = merge(own, r, first ? 'FIRST' : 'SYNC');
}

// ---------------------------------------------------------------- the offer of GEAR.md, only to check the lists made by hand

const u64 = x => BigInt.asUintN(64, x);
function rankOf(text){
  let z = 0xcbf29ce484222325n;
  for (const byte of Buffer.from(text, 'utf8')) z = u64((z ^ BigInt(byte)) * 0x100000001b3n);
  z = u64((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
  z = u64((z ^ (z >> 27n)) * 0x94d049bb133111ebn);
  return z ^ (z >> 31n);
}
// rareSeed: 'rare' (as GEAR) or ref(pack, 'rare'): the contract does not say which, so no vector may depend on it.
function offer(g, gear, pack, stage, rareSeed){
  const p = pk(g, pack), seed = g.gameId + ':' + stage + ':';
  const left = gear.filter(x => !p.gear.some(r => r[0] === x.id)).map(x => [rankOf(seed + ref(pack, x.id)), x.id, x]).sort(compareKeys).map(x => x[2]);
  const commons = left.filter(x => !x.rare), rares = left.filter(x => x.rare);
  const out = (stage % 4 === 0 || rankOf(seed + rareSeed) % 6n === 0n) && rares.length ? [rares[0]] : [];
  const add = (list, ok) => { for (const x of list) if (out.length < 3 && !out.includes(x) && ok(x)) out.push(x); };
  add(commons, x => !out.some(y => y.slot === x.slot));
  add(commons, () => true);
  add(rares, () => true);
  return out.map(x => x.id);
}

module.exports = { STEP, LR, GAME_KEYS, PACK_KEYS, STORY_KEYS, canon, ref, split, pk, compareKeys, earned, spent, damage, up, merge, blank,
  install, uninstall, activate, forget, restart, replaceGame, raise, join, rankOf, offer };
