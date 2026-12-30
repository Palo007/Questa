// check-packs-vectors.js -- checks the packs-*.json vectors.
//   node tests/tools/check-packs-vectors.js [PROTOTYPE_FOLDER] [OTHER_VECTOR_FOLDER]
// 1. The files are what make-packs-vectors.js makes, twice the same; the same bytes in OTHER_VECTOR_FOLDER.
// 2. up, merge and install to raise give the games in the files: with packs-reference.js, or with v2.js and ops.js
//    of PROTOTYPE_FOLDER ("-" = the reference).
// 3. The answers typed by hand ("ask") fit the games.
// 4. Every game is canonical and valid by 2.1; games made by hand fit their report.
'use strict';
const fs = require('fs'), path = require('path');
const R = require('./packs-reference.js'), M = require('./make-packs-vectors.js');
const folder = process.argv[2] && process.argv[2] !== '-' ? path.resolve(process.argv[2]) : null, otherDir = process.argv[3];
const X = folder ? Object.assign({}, require(path.join(folder, 'v2.js')), require(path.join(folder, 'ops.js'))) : R;
const S = v => JSON.stringify(v), LR = R.LR;

let bad = 0;
const passed = {};
function check(what, name, run){
  let problem;
  try { problem = run(); } catch (e) { problem = e.stack; }
  if (problem){ bad++; console.log('FAIL', what, '|', name, '|', String(problem).slice(0, 900)); }
  else passed[what] = (passed[what] || 0) + 1;
}
const same = (got, want) => got === want ? '' : 'got  ' + got + '\n     want ' + want;
const need = (ok, what) => { if (!ok) throw new Error('not valid: ' + what); };

// ---------------------------------------------------------------- 2.1

const int = v => Number.isSafeInteger(v) && v >= 0, text = v => typeof v === 'string', time = v => int(v) && v <= 8640000000000000;
const isDay = v => int(v) && String(v).length === 8 && new Date(Date.UTC(Math.floor(v / 10000), Math.floor(v / 100) % 100 - 1, v % 100)).toISOString().slice(0, 10).replace(/-/g, '') === String(v);
const row = (...f) => v => Array.isArray(v) && v.length === f.length && f.every((x, i) => x(v[i]));
const PACK_ID = /^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$/;
function rows(list, ok, key, what){
  need(Array.isArray(list) && list.every(ok), what);
  for (let i = 1; i < list.length; i++) need(R.compareKeys(list[i - 1].slice(0, key), list[i].slice(0, key)) < 0, what + ' sorted, no key twice');
}
function valid(g){
  need(S(g) === R.canon(g), 'canonical key order');
  for (const k of R.GAME_KEYS) need(k in g || k === 'hero', 'key ' + k);
  need(!('hero' in g) || g.hero.length, 'empty hero is left out');
  need(g.v === 2 && text(g.gameId) && int(g.epoch) && time(g.saved) && text(g.zone) && isDay(g.startDay) && row(time, time)(g.comeback) && time(g.strikeFrom), 'head');
  need(row(text, time, int)(g.class) && row(text, time)(g.active), 'class, active');
  rows(g.days, row(isDay, v => v === 0 || v === 1, Array.isArray), 1, 'days');
  g.days.forEach(d => rows(d[2], row(text, text), 1, 'tasks'));
  rows(g.strikes, row(isDay, text, h => h.length <= 3 && h.every(row(int, text, v => v === -1 || int(v)))), 2, 'strikes');
  for (const k of ['links', 'taskLinks', 'hero']) rows(g[k] || [], row(text, text, time), 1, k);
  rows(g.packs, row(v => PACK_ID.test(v), v => !!v), 1, 'packs');
  for (const [id, p] of g.packs){
    for (const k of R.PACK_KEYS) need(k in p, id + ' key ' + k);
    need(int(p.gen) && p.gen <= 1000000 && int(p.burnt) && row(v => v === 0 || v === 1, time)(p.on) && row(int, text, text)(p.name), id + ' fields');
    rows(p.gear, row(text, text, v => int(v) && v > 0, time, int), 1, id + ' gear');
    rows(p.finds, row(isDay, text), 1, id + ' finds');
    const s = p.story;
    if (s === null) continue;
    for (const k of R.STORY_KEYS) need(k in s, id + ' story key ' + k);
    for (const k of ['epoch', 'run', 'content', 'at', 'prologueWalked', 'walked', 'spent', 'burnt', 'skillUsedStage', 'allyUsedStage']) need(int(s[k]), id + ' ' + k);
    need(Math.floor(s.run / R.STEP) === p.gen, id + ' run fits gen');
    rows(s.shades.map(x => [x.stage, x.health, x.carried]), row(int, int, int), 1, id + ' shades');
    need(new Set(s.items).size === s.items.length && new Set(s.memories).size === s.memories.length, id + ' items');
  }
}

// ---------------------------------------------------------------- run

const OPS = Object.assign({}, M.OPS);
if (folder) Object.assign(OPS, {   // the same steps with the functions of the prototype
  up: (g, s) => X.up(g[s.game]), merge: (g, s) => X.merge(g[s.own], g[s.other], s.mode),
  install: (g, s) => X.install(g[s.game], s.id, s.version, s.title, s.author, s.content, s.now), uninstall: (g, s) => X.uninstall(g[s.game], s.id, s.now),
  activate: (g, s) => X.activate(g[s.game], s.id, s.now), forget: (g, s) => X.forget(g[s.game], s.id, s.now), restart: (g, s) => X.restart(g[s.game], s.id),
  replace: (g, s) => X.replaceGame(s.own && g[s.own], g[s.copy], s.now, s.newId), raise: (g, s) => X.raise(g[s.own], g[s.remote]) });
// The prototype reads "hero" without asking whether it is there; an absent list is an empty one.
const loose = g => g && g.v === 2 && !g.hero ? Object.assign({}, g, { hero: [] }) : g;
const looseAll = games => Object.fromEntries(Object.entries(games).map(([k, g]) => [k, loose(g)]));

const at = (o, p) => p.reduce((x, k) => x[k], o);
const covered = (g, d, t) => { const r = g.strikes.find(x => x[0] === d && x[1] === t); return r ? r[2].length : 0; };
const hero = (g, slot) => ((g.hero || []).find(r => r[0] === slot) || [])[1] || '';
let books = {};
function gearOf(g, a){   // only used to check the lists and numbers typed by hand
  const catalogue = Object.assign({ [LR]: LR_GEAR }, Object.fromEntries(Object.entries(books).map(([k, b]) => [k, b.gear || []])));
  const has = id => a.books.includes(id) && R.pk(g, id) && R.pk(g, id).on[0];
  const worn = ['hand', 'off', 'head', 'cloak'].map(slot => {
    const [p, id] = R.split(hero(g, slot));
    return has(p) && catalogue[p].some(x => x.id === id && x.slot === slot) && R.pk(g, p).gear.some(r => r[0] === id) ? hero(g, slot) : '';
  });
  const offers = (p, stage) => {
    const [x, y] = ['rare', R.ref(p, 'rare')].map(seed => R.offer(g, catalogue[p], p, stage, seed));
    if (S(x) !== S(y)) throw new Error('the offer depends on the open question about the seed of the rare');
    return x;
  };
  const row = ref => { const [p, id] = R.split(ref); return R.pk(g, p).gear.find(r => r[0] === id); };
  return {
    worn: () => worn,
    gearBonus: v => Math.min(2, worn.filter(Boolean).map(row).filter(r => r[1] === v).reduce((n, r) => n + r[2], 0)),
    offer: offers,
    waitingPick: () => {
      const ids = g.packs.map(r => r[0]).filter(has).sort((x, y) => (y === g.active[0]) - (x === g.active[0]) || (x < y ? -1 : 1));
      for (const id of ids) for (const s of (R.pk(g, id).story || { shades: [] }).shades){
        if (s.fellBy === null || R.pk(g, id).gear.some(r => r[4] === s.stage)) continue;
        if (offers(id, s.stage).length) return [id, s.stage, offers(id, s.stage)];
      }
      return null;
    },
    canPlay: id => !R.pk(g, id).on[0] ? 'off' : !a.books.includes(id) ? 'noFiles' : 'ok'
  };
}
const LR_GEAR = JSON.parse(fs.readFileSync(path.join(__dirname, '../../story/en/gear.json'), 'utf8')).gear;
function answer(a, games){
  const g = games[a.game], args = a.args;
  const own = {
    top: k => k in g ? g[k] : null, pack: (id, k) => R.pk(g, id)[k], story: (id, k) => R.pk(g, id).story[k],
    hits: (d, t) => (g.strikes.find(r => r[0] === d && r[1] === t) || [0, 0, null])[2], covered: (d, t) => covered(g, d, t),
    earned: () => X.earned(g), spent: () => X.spent(g), balance: () => Math.max(0, X.earned(g) - X.spent(g)),
    damage: (id, stage) => X.damage(g, id, stage),
    activeNow: () => { const p = R.pk(g, g.active[0]); return p && p.on[0] && p.story ? g.active[0] : ''; },
    sameBut: (other, where) => { const x = JSON.parse(S(games[other])); at(x, where.slice(0, -1))[where[where.length - 1]] = at(g, where); return S(x) === S(g); }
  };
  return (own[a.fn] || gearOf(g, a)[a.fn])(...args);
}

const HAND = ['count', 'pick'];
// The prototype drops unknown keys (contract: they are kept), so it is compared without them.
const UNKNOWN = ['extra', 'future', 'later'];
const known = folder ? v => JSON.parse(S(v), function (k, x){ return UNKNOWN.includes(k) ? undefined : x; }) : v => v;
// The prototype compares the story's text with sorted keys (contract: canonical text).
const NOT_PROTOTYPE = ['ties: two stories equal up to dev'];
function stepCase(file, c){
  const games = Object.assign({}, c.games), name = c.row + ': ' + c.name;
  for (const [k, g] of Object.entries(c.games)) if (g.v === 2) check('valid games', name + ' ' + k, () => valid(g));
  for (const s of c.steps){
    const want = c.out[s.to];
    check('valid games', name + ' ' + s.to, () => valid(want));
    if (HAND.includes(s.op)){
      const g = games[s.game];
      check('games by hand fit', name + ' ' + s.to, () => {
        if (s.op === 'pick') return c.why && s.books ? '' : 'no why';
        const strikes = x => x.strikes.flatMap(r => r[2]).reduce((n, h) => n + h[0], 0), finds = x => x.packs.reduce((n, p) => n + p[1].finds.length, 0);
        const falls = x => x.packs.flatMap(p => p[1].story ? p[1].story.shades : []).filter(z => z.fellBy !== null).length;
        const a = R.pk(want, want.active[0]);
        const standing = a && a.on[0] && a.story ? a.story.shades.filter(z => z.fellBy === null && R.damage(want, want.active[0], z.stage) >= z.health).length : 0;
        return (c.why ? '' : 'no why ') + (standing ? 'a Shade should have fallen ' : '') + same(S([s.report.embers, s.report.strikes, s.report.find, s.report.fell]),
          S([R.earned(want) - R.earned(g), strikes(want) - strikes(g), finds(want) > finds(g), falls(want) > falls(g)]));
      });
    } else if (folder && NOT_PROTOTYPE.includes(name)) console.log('left out, the prototype differs:', name);
    else {
      check('steps by the ' + (folder ? 'prototype' : 'reference'), name + ' ' + s.to, () => {
        const mine = looseAll(games), before = S(mine);
        const swapped = s.both ? same(R.canon(X.merge(mine[s.other], mine[s.own], s.mode)), R.canon(want)) : '';
        let out;
        if (s.op === 'join'){
          const d = { g: mine[s.own], known: s.known, pending: s.pending };
          X.join(d, { game: mine[s.remote], marks: s.marks });
          out = d.g;
          if (S([d.known, d.pending]) !== S([s.knownAfter, s.pendingAfter])) return 'known or pending';
        } else out = OPS[s.op](mine, s);
        return same(R.canon(known(out)), R.canon(known(want))) || swapped || (S(mine) === before ? '' : 'the input was changed');
      });
    }
    games[s.to] = want;
  }
  c.ask.forEach((a, i) => check('answers by hand', name + ' ask ' + i + ' ' + a.fn + ' ' + a.game + ' ' + S(a.args), () => same(S(answer(a, games)), S(a.is))));
}

const started = Date.now(), made = M.build();
const load = name => { const t = fs.readFileSync(path.join(M.fixtures, name), 'utf8'); return t; };
check('files', 'same names', () => same(fs.readdirSync(M.fixtures).filter(f => /^packs-(?!lang).*\.json$/.test(f)).sort().join(), Object.keys(made).sort().join()));
for (const [name, t] of Object.entries(made)){
  check('files', name + ' as generated', () => load(name) === t && M.build()[name] === t ? '' : 'other bytes');
  if (otherDir) check('files', name + ' in the other folder', () => fs.readFileSync(path.join(otherDir, name), 'utf8') === t ? '' : 'other bytes');
}
const files = Object.fromEntries(Object.keys(made).map(n => [n, JSON.parse(load(n))])), perRow = {};
for (const [name, f] of Object.entries(files)) for (const c of f.cases){ const k = c.row + ' (' + name.slice(6, -5) + ')'; perRow[k] = (perRow[k] || 0) + 1; }
books = files['packs-gear.json'].books;
for (const n of ['packs-steps.json', 'packs-count.json', 'packs-gear.json']) for (const c of files[n].cases) stepCase(n, c);

const sources = {};
for (const c of files['packs-up.json'].cases) check('up of the version 1 games', c.name, () => {
  sources[c.file] = sources[c.file] || JSON.parse(load(c.file));
  let g = at(sources[c.file], c.at);
  if (typeof g === 'string') g = JSON.parse(g);
  const u = X.up(g);
  return same(S([X.earned(u), X.spent(u), g.story.shades.map(s => s.stage).sort((a, b) => a - b).map(n => [n, X.damage(u, LR, n)]), u.strikes.map(r => [r[0], r[1], r[2].length])]),
    S([c.out.earned, c.out.spent, c.out.damage, c.out.covered]));
});
for (const c of files['packs-laws.json'].cases) check('laws', c.name, () => {
  [c.in.a, c.in.b, c.in.c, c.out.ab, c.out.abc].forEach(valid);
  const { a, b, c: d } = looseAll(known(c.in)), m = (x, y) => X.merge(loose(x), loose(y), 'SYNC'), t = g => R.canon(known(g));
  return same(t(m(a, b)), t(c.out.ab)) || same(t(m(b, a)), t(c.out.ab)) || same(t(m(m(a, b), d)), t(c.out.abc)) || same(t(m(a, m(b, d))), t(c.out.abc)) || same(t(m(a, a)), t(a));
});
for (const c of files['packs-small.json'].cases) check('small', c.name, () => {
  if (c.do === 'parse') return c.out.result === 'newer' && (c.in.game.v > 2 || c.in.game.content > 1) ? '' : 'not newer';
  const g = JSON.parse(c.out.canon);
  valid(g);
  return same(R.canon(g), c.out.canon) || same(R.canon(Object.assign(R.up({ v: 1, content: 1, gameId: 'g', epoch: 0, saved: 0, zone: 'UTC', startDay: 20270120, comeback: [0, 0], story: { at: 0, dev: 'devA', classId: null,
    prologueWalked: 0, walked: 0, spent: 0, skillUsedStage: 0, allyUsedStage: 0, welcome: false, open: null, choices: [], shades: [], memories: [], items: [], words: [] }, days: [], strikeFrom: Date.UTC(2027, 0, 20),
    strikes: [], finds: [], links: [], taskLinks: [] }))), c.out.canon);
});
console.log('cases:', Object.entries(perRow).map(([k, n]) => k + ' ' + n).join(', '));
console.log('passed:', Object.entries(passed).map(([k, n]) => k + ' ' + n).join(', '));
console.log(bad ? bad + ' FAILED' : 'all right', '|', folder ? 'prototype ' + folder : 'reference', '|', Date.now() - started, 'ms');
process.exit(bad ? 1 : 0);
