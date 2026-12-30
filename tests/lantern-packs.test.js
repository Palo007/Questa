// lantern-packs.test.js -- story packages: the shared vectors packs-*.json (saved game version 2) and damaged games.
// Run: node tests/lantern-packs.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path');
const L = require('../lantern.js');
const S = require('../lantern-story.js');
const P = require('../lantern-pack.js');
const R = require('./tools/packs-reference.js');   // only to compare; the vectors decide

const dir = path.join(__dirname, 'fixtures/lantern');
const load = name => JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'));
const LR = L.LANTERN_ROAD;
const text = JSON.stringify;

let failed = 0;
function check(name, run){
  let problem = '';
  try { problem = run() || ''; } catch (e) { problem = e.stack; }
  if (problem) failed++;
  console.log((problem ? 'FAIL ' : 'PASS ') + name + (problem ? '\n    ' + problem : ''));
}
function differ(got, want){
  if (got === want) return '';
  let i = 0;
  while (got[i] === want[i]) i++;
  return 'differs at ' + i + '\n    got  ' + got.slice(Math.max(0, i - 80), i + 120) + '\n    want ' + want.slice(Math.max(0, i - 80), i + 120);
}

// ---------------------------------------------------------------- games

function parsed(object){
  const out = L.parse(object);
  if (out.result !== 'ok') throw new Error('vector game parses as ' + out.result);
  return out.game;
}
// A game of the files stands there in canonical order.
function canonical(name, g){
  const problem = g.v === 1 ? '' : differ(L.canon(parsed(g)), text(g));
  return problem && name + ' is not canonical: ' + problem;
}
const KEEPS_SAVED = ['up', 'merge', 'join', 'replace'];
const canonOf = (g, op) => L.canon(KEEPS_SAVED.includes(op) ? g : Object.assign({}, g, { saved: 0 }));

// ---------------------------------------------------------------- packs-up, packs-laws, packs-small

const covered = (g, day, task) => { const r = g.strikes.find(x => x[0] === day && x[1] === task); return r ? r[2].length : 0; };
const files = new Map();
for (const c of load('packs-up').cases) check('packs-up: ' + c.name, () => {
  if (!files.has(c.file)) files.set(c.file, JSON.parse(fs.readFileSync(path.join(dir, c.file), 'utf8')));
  let old = c.at.reduce((x, k) => x[k], files.get(c.file));
  if (typeof old === 'string') old = JSON.parse(old);
  const g = parsed(old);
  const got = { earned: L.earned(g), spent: L.spent(g), damage: L.storyOf(g, LR).shades.map(x => [x.stage, L.damage(g, LR, x.stage)]),
    covered: g.strikes.map(r => [r[0], r[1], r[2].length]) };
  return differ(text(got), text(c.out)) || differ(L.canon(parsed(text(g))), L.canon(g)) || differ(L.canon(g), L.canon(parsed(R.up(old))));
});
for (const c of load('packs-laws').cases) check('packs-laws: ' + c.name, () => {
  for (const g of [c.in.a, c.in.b, c.in.c, c.out.ab, c.out.abc]){ const p = canonical('a game', g); if (p) return p; }
  const a = parsed(c.in.a), b = parsed(c.in.b), d = parsed(c.in.c), before = text([a, b, d]);
  const M = (x, y) => L.merge(x, y, 'SYNC'), C = L.canon, ab = text(c.out.ab), abc = text(c.out.abc);
  return differ(C(M(a, b)), ab) || differ(C(M(b, a)), ab) || differ(C(M(M(a, b), d)), abc) || differ(C(M(a, M(b, d))), abc) ||
    differ(C(M(a, a)), C(a)) || (text([a, b, d]) === before ? '' : 'an input was changed');
});
const SMALL = {
  parse: (i, o) => differ(L.parse(i.game).result, o.result),
  newGame: (i, o) => { const g = L.newGame(i.now, i.zone, i.dev, i.gameId); return differ(L.canon(g), o.canon) || differ(text(L.started(g)), text(o.started)); }
};
for (const c of load('packs-small').cases) check('packs-small: ' + c.name, () => SMALL[c.do](c.in, c.out));

// ---------------------------------------------------------------- steps and questions

// The sync step of 2.7 without the network. Returns [game, known, pending].
function join(own, known, pending, remote, marks){
  const first = known === '', remade = !first && known !== remote.gameId;
  if (first || !remade && marks.includes(pending)) pending = null;
  let mine = remade ? Object.assign({}, own, { gameId: remote.gameId }) : own;
  if (pending) mine = L.raise(mine, remote);
  return [L.merge(mine, remote, first ? 'FIRST' : 'SYNC'), remote.gameId, pending];
}
// The books on the device: a list of pack ids. Every book here is of content 1.
const story = path.join(__dirname, '../story/en');
const BOOKS = Object.fromEntries(Object.entries(load('packs-gear').books).map(([id, b]) => [id, S.makeBook([b], 1)]));
BOOKS[LR] = S.makeBook(fs.readdirSync(story).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(story, f), 'utf8'))));
const booksOf = ids => Object.fromEntries(ids.map(id => {
  if (!Object.prototype.hasOwnProperty.call(BOOKS, id)) throw new Error('no book ' + id);
  return [id, BOOKS[id]];
}));
const OPS = {
  count: (g, s) => {
    const before = text(s.ctx), out = L.count(g(s.game), s.ctx), again = L.count(out.game, s.ctx);
    const problem = differ(text(out.report), text(s.report)) || differ(canonOf(again.game, 'count'), canonOf(out.game, 'count')) ||
      differ(text(s.ctx), before);
    if (problem) throw new Error('report, second count or ctx: ' + problem);
    return out.game;
  },
  pick: (g, s) => {
    const own = g(s.game), books = booksOf(s.books), next = S.waitingPick(own, books);
    return S.pick(own, books, { itemId: next ? L.ref(next.pack, s.item) : s.item, now: s.now }).game;
  },
  up: (g, s) => L.parse(g(s.game)).game,
  merge: (g, s) => {
    const out = L.merge(g(s.own), g(s.other), s.mode);
    if (s.both && L.canon(L.merge(g(s.other), g(s.own), s.mode)) !== L.canon(out)) throw new Error('swapped gives another game');
    return out;
  },
  install: (g, s) => L.install(g(s.game), s.id, s.version, s.title, s.author, s.content, s.now),
  uninstall: (g, s) => L.uninstall(g(s.game), s.id, s.now),
  activate: (g, s) => L.activate(g(s.game), s.id, s.now),
  forget: (g, s) => L.forget(g(s.game), s.id, s.now),
  restart: (g, s) => L.restartStory(g(s.game), s.id, s.now),
  replace: (g, s) => L.replaceGame(s.own && g(s.own), g(s.copy), s.now, s.newId),
  raise: (g, s) => L.raise(g(s.own), g(s.remote)),
  join: (g, s) => {
    const [out, known, pending] = join(g(s.own), s.known, s.pending, g(s.remote), s.marks);
    if (known !== s.knownAfter || pending !== s.pendingAfter) throw new Error('known or pending: ' + text([known, pending]));
    return out;
  }
};
// Both games are the same but for the value at the path.
function sameBut(g, h, where){
  const [a, b] = [g, h].map(x => {
    const o = JSON.parse(L.canon(x)), last = where.length - 1;
    where.slice(0, last).reduce((y, k) => y[k], o)[where[last]] = 0;
    o.saved = 0;
    return text(o);
  });
  return a === b;
}
const ASK_BOOKS = {
  canPlay: (g, books, id) => S.canPlay(g, books[id] || null, id),
  waitingPick: (g, books) => { const w = S.waitingPick(g, books); return w && [w.pack, w.stage, w.offer]; },
  gearBonus: S.gearBonus,
  worn: (g, books) => ['hand', 'off', 'head', 'cloak'].map(slot => S.worn(g, books)[slot] || ''),
  offer: (g, books, id, stage) => S.offer(g, books[id], id, stage)
};
const ASK = {
  earned: L.earned, spent: L.spent, balance: L.balance, damage: L.damage, covered: covered, activeNow: L.activePack,
  hits: (g, day, task) => (g.strikes.find(r => r[0] === day && r[1] === task) || [0, '', []])[2],
  top: (g, key) => g[key], pack: (g, id, key) => L.packOf(g, id)[key], story: (g, id, key) => L.storyOf(g, id)[key]
};

for (const file of ['packs-steps', 'packs-count', 'packs-gear']){
  for (const c of load(file).cases){
    const name = file + ': ' + c.row + ', ' + c.name;
    const source = Object.assign({}, c.games, c.out);
    check(name + ', games', () => Object.keys(source).map(k => canonical(k, source[k])).find(Boolean));
    for (const s of c.steps){
      check(name + ', ' + s.op + ' -> ' + s.to, () => {
        const used = [];
        const take = k => { const g = s.op === 'up' ? source[k] : parsed(source[k]); used.push([g, text(g)]); return g; };
        const got = OPS[s.op](take, s);
        return differ(canonOf(got, s.op), canonOf(parsed(c.out[s.to]), s.op)) || differ(L.parse(L.canon(got)).result, 'ok') ||
          (used.every(([g, before]) => text(g) === before) ? '' : 'the input was changed');
      });
    }
    c.ask.forEach((q, i) => {
      const what = name + ', ask ' + (i + 1) + ' ' + q.fn;
      const run = ASK_BOOKS[q.fn] ? (g, ...args) => ASK_BOOKS[q.fn](g, booksOf(q.books), ...args) : q.fn === 'sameBut' ? (g, other, where) => sameBut(g, parsed(source[other]), where) : ASK[q.fn];
      check(what, () => {
        const g = parsed(source[q.game]), before = text(g);
        return run ? differ(text(run(g, ...q.args)), text(q.is)) || differ(text(g), before) : 'no test for "' + q.fn + '"';
      });
    });
  }
}

// ---------------------------------------------------------------- damaged games (2.1)

const D = 20270120;
function good(){
  let g = L.newGame(1800446400000, 'UTC', 'devA', 'g');
  g = L.install(g, 'moss', 1, 'The Moss King', 'Ann', 1, 5);
  const moss = L.packOf(g, 'moss');
  moss.gear = [['helm', 'might', 1, 20, 1], ['staff', 'wit', 1, 21, 2]];
  moss.finds = [[D, 'button'], [D + 1, 'leaf']];
  moss.story.shades = [{ stage: 1, health: 20, carried: 0, vow: null, fellBy: null }, { stage: 2, health: 20, carried: 0, vow: null, fellBy: null }];
  g.class = ['Mage', 0, 0];
  g.strikes = [[D, 'a', [[1, 'moss:1', 0]]], [D, 'b', []], [D + 1, 'a', [[1, '0', -1]]]];
  g.hero = [['hand', 'moss:staff', 3], ['skin', '2', 1]];
  return JSON.parse(L.canon(g));
}
const moss = g => g.packs[1][1];
function changed(change){ const g = good(); change(g); return g; }
const at = (g, keys, v) => { const o = keys.slice(0, -1).reduce((x, k) => x[k], g); o[keys[keys.length - 1]] = v; };
const damagedBy = (rule, change) => check('damaged: ' + rule, () => differ(L.parse(changed(change)).result, 'damaged'));
const fineWith = (rule, change) => check('no damage: ' + rule, () => differ(L.parse(changed(change)).result, 'ok'));

fineWith('the game of these cases', () => {});
for (const k of R.GAME_KEYS) if (k !== 'hero') damagedBy('no key ' + k, g => { delete g[k]; });
for (const k of R.PACK_KEYS) damagedBy('no key ' + k + ' in a pack', g => { delete moss(g)[k]; });
for (const k of R.STORY_KEYS) damagedBy('no key ' + k + ' in a story', g => { delete moss(g).story[k]; });
for (const k of R.GAME_KEYS) damagedBy('wrong type of ' + k, g => { g[k] = false; });
for (const k of R.PACK_KEYS) damagedBy('wrong type of ' + k + ' in a pack', g => { moss(g)[k] = false; });
for (const k of R.STORY_KEYS) damagedBy('wrong type of ' + k + ' in a story', g => { moss(g).story[k] = 1.5; });
for (const [rule, keys, v] of [
  ['v 0', ['v'], 0], ['v as text', ['v'], '2'], ['epoch below 0', ['epoch'], -1], ['a day that does not exist', ['startDay'], 20270231],
  ['class with two values', ['class'], ['Mage', 0]], ['class with steps below 0', ['class'], ['Mage', 0, -1]], ['class null', ['class'], [null, 0, 0]],
  ['active with a time below 0', ['active'], ['moss', -1]], ['active null', ['active'], [null, 0]],
  ['gen below 0', ['packs', 1, 1, 'gen'], -1], ['burnt below 0', ['packs', 1, 1, 'burnt'], -1],
  ['on[0] is 2', ['packs', 1, 1, 'on'], [2, 5]], ['on[0] is true', ['packs', 1, 1, 'on'], [true, 5]], ['a name without author', ['packs', 1, 1, 'name'], [1, 'x']],
  ['run above its gen', ['packs', 1, 1, 'story', 'run'], 1000000], ['a pack that is null', ['packs', 1, 1], null], ['a pack row of one', ['packs', 1], ['moss']],
  ['four hits', ['strikes', 0, 2], [1, 2, 3, 4].map(n => [n, '1', 0])], ['a hit with run -2', ['strikes', 0, 2, 0, 2], -2],
  ['a hit with strikes below 0', ['strikes', 0, 2, 0, 0], -1], ['a hit with a number as stage', ['strikes', 0, 2, 0, 1], 1], ['a hit of two values', ['strikes', 0, 2, 0], [1, '1']],
  ['the strike row of version 1', ['strikes', 0], [D, 'a', 1, 1, 1]], ['gear of level 0', ['packs', 1, 1, 'gear', 0, 2], 0]
]) damagedBy(rule, g => at(g, keys, v));
damagedBy('run below its gen', g => { moss(g).gen = 1; });
damagedBy('gen above 1,000,000', g => { moss(g).gen = 1000001; moss(g).story = null; });
for (const id of ['', 'ab', 'Moss', '-moss', 'moss-', 'mo_ss', 'mo:ss', 'moss\n', 'a'.repeat(41), 7]) damagedBy('pack id ' + text(id), g => { g.packs[1][0] = id; });
for (const [rule, find] of [['pack', g => g.packs], ['strike row', g => g.strikes], ['hero row', g => g.hero], ['item', g => moss(g).gear],
  ['find day', g => moss(g).finds], ['Shade', g => moss(g).story.shades]]) damagedBy('the same ' + rule + ' twice', g => { const l = find(g); l.push(l[0]); });

fineWith('an unknown pack, active and named like a part of every object', g => { g.packs[1][0] = 'constructor'; g.active[0] = 'constructor'; });
fineWith('gen 1,000,000 and the last run', g => { moss(g).gen = 1000000; moss(g).story.run = 1000000999999; });
fineWith('active is a pack that is not there', g => { g.active[0] = 'fen'; });
check('no damage: on without a story is not active, an install fills it', () => {
  const g = parsed(changed(x => { moss(x).story = null; x.active = ['moss', 9]; })), h = L.install(g, 'moss', 1, 'The Moss King', 'Ann', 1, 70);
  return differ(L.activePack(g), '') || differ(L.activePack(h), 'moss') || differ(text(L.packOf(h, 'moss').on), text(L.packOf(g, 'moss').on));
});
check('no damage: lists in another order are sorted', () => differ(L.canon(parsed(changed(g => {
  for (const l of [g.packs, g.strikes, g.hero, moss(g).gear, moss(g).finds, moss(g).story.shades]) l.reverse(); }))), text(good())));
check('newer: only version 1 looks at the top key content', () => differ(L.parse(changed(g => { g.content = 2; })).result, 'ok'));

// A game from a file: the counters may not be near their end.
for (const [rule, change] of [
  ['gen', (g, n) => { moss(g).gen = n; moss(g).story.run = n * 1000000; }], ['epoch', (g, n) => { g.epoch = n; }],
  ['epoch of a story', (g, n) => { moss(g).story.epoch = n; }],
  ['last digits of a run', (g, n) => { moss(g).gen = 2; moss(g).story.run = 2000000 + n; }]
]) check('from a file: ' + rule + ' over 900,000 is damaged', () => {
  const [low, high] = [900000, 900001].map(n => changed(g => change(g, n)));
  return differ([L.parseFile(low), L.parseFile(high), L.parse(high)].map(x => x.result).join(), 'ok,damaged,ok');
});
check('from a file: version 1 with a high epoch is damaged', () => {
  const old = load('merge').cases[0].in.a;
  return differ([900000, 900001].map(n => L.parseFile(Object.assign({}, old, { epoch: n })).result).join(), 'ok,damaged');
});

// ---------------------------------------------------------------- unknown keys and names

check('unknown keys are kept in game, pack, story, scene, choice and Shade, in UTF-16 order, also in a merge', () => {
  const g = changed(x => {
    const s = moss(x).story;
    s.open = { scene: 's', kind: 'road', seed: '1', answered: false };
    s.choices = [{ scene: 's', choice: 'c', tier: null, dice: null, bonus: 0, target: 0, skill: false, ally: null, at: 1 }];
    for (const o of [x, moss(x), s, s.open, s.choices[0], s.shades[0]]) for (const k of ['zz', '10', '9', '\uff5e', '\u{1f600}']) o[k] = k;
  });
  const p = parsed(text(g)), out = L.canon(p), tail = '"10":"10","9":"9","zz":"zz","\u{1f600}":"\u{1f600}","\uff5e":"\uff5e"}';
  return differ('' + (out.split(tail).length - 1), '6') || differ(L.canon(L.merge(p, parsed(good()), 'SYNC')), out) || differ(out, R.canon(p));
});
check('unknown keys of version 1 stay, but none can stand in for a key of version 2', () => {
  const old = JSON.parse(text(load('merge').cases[0].in.a));
  const plain = parsed(old);
  Object.assign(old, { packs: [], class: 1, later: 1 });
  Object.assign(old.story, { run: 7, burnt: 'x', epoch: 9, later: 2 });
  const g = parsed(old);
  const kept = [g.later, L.storyOf(g, LR).later];
  delete g.later;
  delete L.storyOf(g, LR).later;
  return differ(text(kept), '[1,2]') || differ(L.canon(g), L.canon(plain));
});
check('a key named __proto__ stays a plain key', () => {
  const t = text(good()).replace('"gen":0', '"gen":0,"__proto__":{"on":[0,1]}');
  const out = L.canon(L.merge(parsed(t), parsed(good()), 'IMPORT'));
  return out.includes('"__proto__":{"on":[0,1]}') ? '' : 'it is gone';
});

// ---------------------------------------------------------------- functions without a vector

check('nothing to do gives the same game, also the same time', () => {
  const g = parsed(good()), off = L.uninstall(g, 'moss', 50);
  g.saved = off.saved = 1;
  const calls = [L.uninstall(g, 'fen', 90), L.activate(g, 'fen', 90), L.forget(g, 'fen', 90), L.restartStory(g, 'fen', 90),
    L.install(g, 'moss', 1, 'The Moss King', 'Ann', 1, 90)];
  return calls.map(x => differ(L.canon(x), L.canon(g))).find(Boolean) ||
    [L.uninstall(off, 'moss', 90), L.activate(off, 'moss', 90)].map(x => differ(L.canon(x), L.canon(off))).find(Boolean);
});
check('Replace unites gear, finds, name and unknown keys of a pack, whichever side has forgotten it', () => {
  const g = parsed(changed(x => { moss(x).later = 1; })), gone = L.forget(g, 'moss', 90);
  const things = x => { const p = L.packOf(x, 'moss'); return text([p.gen, p.gear, p.finds, p.name, p.later]); };
  const want = text([2, moss(good()).gear, moss(good()).finds, moss(good()).name, 1]);
  return differ(things(L.replaceGame(gone, g, 100)), want) || differ(things(L.replaceGame(g, gone, 100)), want);
});
check('Replace and restore keep what was finished in the story, but for the last two days', () => {
  const g = L.newGame(0, 'UTC', 'd', 'g'), day = 864e5, now = Date.UTC(2027, 0, 20, 12);
  g.strikes = [[20270105, 'a', [[1, '1', 0]]], [20270106, 'a', [[2, '1', 0]]], [20270106, 'b', [[1, '0', 0]]], [20270119, 'b', [[1, '1', 0]]]];
  const new_ = L.replaceGame(null, g, now, 'n'), over = L.replaceGame(g, g, now), twice = L.replaceGame(over, over, now + 9 * day);
  return [new_, over, twice].map(x => differ(text(L.played(x, LR)), text({ days: 2, tasks: 3 }))).find(Boolean) ||
    differ(text(L.played(L.restartStory(over, LR, now + 1), LR)), text({ days: 0, tasks: 0 }));
});
check('a restart is refused at the last run', () => {
  const g = parsed(changed(x => { moss(x).story.run = 999999; }));
  return differ(L.canon(L.restartStory(g, 'moss', 90)), L.canon(g));
});
check('rebirth: only later than the class, and only with one', () => {
  const g = parsed(good()), b = L.rebirth(g, 'Bard', 9);
  return differ(text(b.class), '["Bard",9,0]') || (L.rebirth(b, 'Mage', 9) === b && L.rebirth(L.newGame(0, 'UTC', 'd', 'g'), 'Mage', 9).class[0] === '' ? '' : 'changed');
});
check('started', () => {
  const fresh = () => L.newGame(0, 'UTC', 'd', 'g'), lr = g => L.packOf(g, LR);
  const start = [g => { lr(g).story.prologueWalked = 1; }, g => { lr(g).story.open = {}; }, g => { lr(g).gear = [['x', 'wit', 1, 0, 0]]; },
    g => { lr(g).gen = 1; }, g => { lr(g).on = [1, 1]; }, g => { g.hero = [['skin', '2', 1]]; }, g => { g.packs.push(['moss', {}]); }];
  return differ(start.map(f => { const g = fresh(); f(g); return L.started(g); }).join(), start.map(() => true).join());
});
check('refs', () => differ(text([L.ref(LR, 1), L.ref('moss', 'a:b'), L.splitRef('moss:a:b'), L.splitRef('x')]), '["1","moss:a:b",["moss","a:b"],["lantern-road","x"]]'));


// ---------------------------------------------------------------- the story steps with books of packages

const NOW = 1800446400000, INPUT = { now: NOW, seed: '7', history: [], zone: 'UTC', fitShade: false, tasks: [], device: 'UTC' };
async function read(name){
  const out = await P.check(new Uint8Array(fs.readFileSync(path.join(dir, 'samples', name + '.questapack'))), 1, null, async () => true);
  return { id: out.manifest.id, content: out.manifest.content, raw: out.book, book: S.makeBook([out.book], out.manifest.content) };
}
// A new game with this story active and embers for all of it.
function begin(pack){
  let g = L.activate(L.install(L.newGame(NOW, 'UTC', 'd', 'g'), pack.id, 1, 'T', 'A', pack.content, NOW), pack.id, NOW + 1);
  g.startDay = 20270101;   // 19 days with an ember
  g.days = Array.from({ length: 19 }, (x, i) => [20270101 + i, 1, [['t', 'wit']]]);
  return parsed(L.canon(g));
}
// Counts three taps of nine tasks today, enough for a Shade. turn: the same taps strike only once.
function strike(g, books, turn){
  const events = Array.from({ length: 27 }, (x, i) => ({ uid: 'u' + i, at: NOW + i, kind: 'habitTap', task: 't' + turn + i % 9, dir: 1, type: null, title: 'Run',
    streak: null, value: null, logOnly: false, late: false }));
  return L.count(g, Object.assign({ events: events, history: [], now: NOW + 60000, zone: 'UTC', pausedDays: [], pausedNow: false, virtueOf: {},
    random: ['0'], fullLantern: null, fitShade: false }, S.countParts(g, books))).game;
}
function playAll(g, books){
  const seen = [];
  for (let i = 0; i < 60; i++){
    const next = S.nextStep(g, books), before = L.canon(g);
    if (next.type === 'roadGoesOn') return { g, seen };
    seen.push(next.guarded ? 'guarded' : next.sceneId || next.type);
    S.view(g, books, [], [], NOW);
    if (next.type === 'chooseClass' && next.suggested !== 'Ranger') throw new Error('a virtue does not lead to its class: ' + next.suggested);
    if (next.type === 'chooseClass') g = S.chooseClass(g, books, { classId: 'Bard' }).game;
    else if (next.guarded) g = strike(g, books, i);
    else {
      g = S.openNext(g, books, INPUT).game;
      const choice = S.view(g, books, [], [], NOW).scene.choices.find(c => !c.locked).choice.id;
      g = S.choose(g, books, Object.assign({ choiceId: choice }, INPUT)).game;
      g = S.finish(g, books, INPUT).game;
    }
    g = parsed(L.canon(g));
    if (L.canon(g) === before) throw new Error('stuck at ' + text(next));
  }
  throw new Error('no end');
}

(async () => {
  const [old, later, odd] = await Promise.all(['good-moss', 'good-moss-v2', 'good-odd-ids'].map(read));
  for (const pack of [old, later, odd]) check('a package without classes, finds, comeback and roadGoesOn plays to its end: ' + pack.id + ' ' + pack.content, () => {
    const books = { [LR]: BOOKS[LR], [pack.id]: pack.book }, { g, seen } = playAll(begin(pack), books);
    const story = L.storyOf(g, pack.id), road = [].concat(...pack.raw.stages.map(s => s.scenes)), v = S.view(g, books, [], [], NOW);
    const lr = L.storyOf(g, LR);
    return differ(text([story.walked, story.spent, g.class, L.spent(g), story.content]), text([road.length, road.length, ['Bard', 0, road.length], road.length, pack.content])) ||
      differ(text([lr.walked, lr.spent, lr.shades.length, lr.choices.length]), '[0,0,0,0]') ||
      differ(text([v.pack, v.next.type, v.fallen.length, v.virtues.heart > 0, v.today.toFind]), text([pack.id, 'roadGoesOn', pack.raw.shades.length, true, null])) ||
      (seen.includes('guarded') && seen.includes('chooseClass') ? '' : text(seen));
  });
  check('a fallen Shade of a package leaves its items, by their refs; two stories share the hero and +2', () => {
    const books = { [LR]: BOOKS[LR], constructor: odd.book };
    let g = playAll(begin(odd), books).g;
    const next = S.waitingPick(g, books), v = S.gearView(g, books);
    if (next.pack !== 'constructor' || !v.pick.items.every(x => x.id.startsWith('constructor:'))) return text(v.pick);
    if (S.pick(g, books, { itemId: 'hat', now: NOW }).game.packs.some(([, p]) => p.gear.length)) return 'picked by a bare id';
    g = S.buy(g, books, { itemId: 'constructor:constructor', now: NOW }).game;
    g = S.temper(g, books, { itemId: 'constructor:constructor', now: NOW + 1 }).game;
    g = S.buy(g, books, { itemId: 'barn_door_shield', now: NOW }).game;
    g = S.attune(g, books, { itemId: 'barn_door_shield', virtue: 'might', now: NOW + 1 }).game;
    const off = L.uninstall(g, 'constructor', NOW + 5);
    return differ(text([S.worn(g, books), S.gearBonus(g, books, 'might'), S.worn(off, books).hand, S.gearBonus(off, books, 'might')]),
      text([{ hand: 'constructor:constructor', off: 'barn_door_shield', head: null, cloak: null }, 2, null, 1])) ||
      differ(text(S.owned(g, books).map(([id, x]) => [id, x.id])), '[["constructor","constructor"],["lantern-road","barn_door_shield"]]');
  });
  check('off, no files, a book that is too old: no step changes the game and the view is empty', () => {
    const g = playAll(begin(later), { moss: later.book }).g, lost = begin(later);
    L.storyOf(lost, 'moss').open = { scene: 'gone', kind: 'road', seed: '1', answered: true };
    const all = { moss: later.book };
    for (const [game, books, why] of [[g, {}, 'noFiles'], [g, { moss: old.book }, 'update'], [lost, all, 'update'],
      [L.uninstall(L.uninstall(g, LR, NOW + 4), 'moss', NOW + 5), all, 'off']]){
      const before = L.canon(game), v = S.view(game, books, [{ id: 't', title: 'T', type: 'daily', streak: 9 }], [], NOW);
      if (why !== S.nextStep(game, books).why || v.next.type !== 'none' || v.scene || v.shade || v.classId !== (game.class[0] || null)) return why + ' ' + text(v.next);
      if (v.embers !== L.balance(game)) return 'embers';
      for (const step of ['openNext', 'choose', 'finish', 'chooseClass', 'setVow', 'setWord', 'startShade']){
        const input = Object.assign({ choiceId: 'a', classId: 'Mage', taskId: 't', key: 'x', value: 'y' }, INPUT, { tasks: [{ id: 't', title: 'T', type: 'daily' }] });
        if (L.canon(S[step](game, books, input).game) !== before) return why + ': ' + step + ' changed the game';
      }
      if (text(S.countParts(game, books)) !== '{"stages":null,"finds":null}') return why + ': parts for the count';
    }
  });
  check('a book that did not go through makeBook is refused', () => {
    try { S.nextStep(begin(old), { moss: old.raw }); } catch (e) { return e.message.includes('makeBook') ? '' : e.stack; }
    return 'taken';
  });
  check('welcome back: only the active story, only with a class', () => {
    const g = begin(old), books = { [LR]: BOOKS[LR], moss: old.book };
    const back = game => L.count(game, Object.assign({ events: [{ uid: 'u', at: NOW + 6 * 86400000, kind: 'habitTap', task: 't', dir: 1, type: null, title: 'T',
      streak: null, value: null, logOnly: false, late: false }], history: [], now: NOW + 6 * 86400000 + 1, zone: 'UTC', pausedDays: [], pausedNow: false,
      virtueOf: {}, random: ['0'], fullLantern: null, fitShade: false }, S.countParts(game, books))).game;
    const marks = x => [LR, 'moss'].map(id => L.storyOf(x, id).welcome);
    const none = back(g);
    g.class = ['Mage', 0, 0];
    return differ(text([marks(none), marks(back(g))]), '[[false,false],[false,true]]');
  });
  process.exit(failed ? 1 : 0);
})();
