// tools/join_exports.py joins the shared story game. The oracle is lantern.js and its vectors.
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const TOOL = path.join(ROOT, 'tools', 'join_exports.py');
let PY = null;
for(const cand of ['python', 'python3', 'py']){
  try{ cp.execFileSync(cand, ['-c', 'import sys'], {stdio:'ignore'}); PY = cand; break; }catch(e){}
}
if(!PY){ console.log('[SKIP] no python interpreter on PATH - joiner tests not run'); process.exit(0); }

const Lantern = new Function(fs.readFileSync(path.join(ROOT, 'lantern.js'), 'utf8') + ';return Lantern;')();
const fixture = name => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'lantern', name), 'utf8'));
const copy = v => JSON.parse(JSON.stringify(v));
const R = require('./tools/packs-reference.js');   // only to step old vector texts up

let pass = 0, fail = 0;
function ok(cond, msg){ if(cond){ console.log('[PASS] ' + msg); pass++; } else { console.log('[FAIL] ' + msg); fail++; } }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'questa-join-lantern-'));
function write(name, obj){ const p = path.join(dir, name); fs.writeFileSync(p, JSON.stringify(obj)); return p; }

let runs = 0;
function join(ins, tool){
  const out = path.join(dir, 'out' + (runs++) + '.json');
  const res = cp.spawnSync(PY, [tool || TOOL, out, ...ins], {encoding:'utf8'});
  if(res.status !== 0) return { log: res.stdout + res.stderr, text: '', data: {} };
  const text = fs.readFileSync(out, 'utf8');
  return { log: res.stdout + res.stderr, text: text, data: JSON.parse(text) };
}

// Calls functions of the tool for every case, in one Python process.
function py(code, input){
  const script = ['import json, sys', 'sys.path.insert(0, sys.argv[1])', 'import join_exports as j',
    'cases = json.load(sys.stdin)', code].join(String.fromCharCode(10));
  const res = cp.spawnSync(PY, ['-I', '-B', '-c', script, path.dirname(TOOL)],
    {input: JSON.stringify(input), encoding:'utf8', maxBuffer: 1 << 26});
  if(res.status !== 0){ console.log(res.stderr.split(String.fromCharCode(10)).slice(-4).join(' ')); return []; }
  return JSON.parse(res.stdout);
}

// Cases whose answer is another one by the rules of version 2; the same lists as in lantern-vectors.test.js.
const RETIRED = ['canon: v 2 is newer', 'canon: v 2 that is otherwise damaged is newer',
  'merge: story order, step 4: class chosen decides alone'];
const OTHER_RULE = {   // only these values have another rule; all others are compared with the vector
  'merge: story order, step 2: fallen Shades decides alone': ['class'],
  'merge: story order, step 3: prologueWalked decides alone': ['class'],
  'merge: a rebirth gives its class to the story that got further on another device': ['class'],
  'merge: two rebirths: the later one, also when its story is behind': ['class'],
  'merge: two rebirths at the same time: the later class in the alphabet': ['class'],
  'merge: FIRST: a rebirth counts whatever the epochs': ['class'],
  'merge: IMPORT: a rebirth counts whatever the epochs': ['class', 'epoch'],
  'merge: FIRST ignores epochs: progress, earlier start, strikes united, epoch and gameId of the other': ['epoch'],
  'merge: IMPORT ignores epochs and keeps own epoch and gameId': ['epoch'],
  'merge: same day, task and stage: the higher strikes and the higher taps, each on its own': ['strikes']
};
function compared(text, name){
  if(!OTHER_RULE[name]) return text;
  const out = JSON.parse(text);
  for(const k of OTHER_RULE[name]) (k === 'epoch' ? out.packs[0][1].story : out)[k] = null;
  return JSON.stringify(out);
}
const read = g => Lantern.parse(g).game;
const canonOf = g => Lantern.canon(read(g));
const PARSE = `
def one(c):
    r, g = j.lantern_parse(c)
    return {"result": r, "canon": None if g is None else j.lantern_canon(g)}
print(json.dumps([one(c) for c in cases]))`;
const MERGE = 'print(json.dumps([j.lantern_canon(j.lantern_merge(j.lantern_parse(c[0])[1], j.lantern_parse(c[1])[1], c[2])) for c in cases]))';

// -- canon.json: parse, then canonical text
{
  const cases = fixture('canon.json').cases;
  const got = py(PARSE, cases.map(c => 'text' in c.in ? c.in.text : c.in.game));
  cases.forEach((c, i) => {
    const want = Lantern.parse('text' in c.in ? c.in.text : c.in.game);
    let good = got[i] && got[i].result === want.result && got[i].canon === (want.game && Lantern.canon(want.game));
    if(!RETIRED.includes('canon: ' + c.name))
      good = good && got[i].result === c.out.result && (c.out.result !== 'ok' || got[i].canon === R.canon(R.up(JSON.parse(c.out.canon))));
    ok(good, 'canon: ' + c.name);
  });
}

// -- merge.json: every mode, and swapped where the vector says so (version 1 games, stepped up)
{
  const cases = [];
  for(const c of fixture('merge.json').cases){
    cases.push({name: c.name, label: c.name, a: c.in.a, b: c.in.b, mode: c.in.mode, out: c.out});
    if(c.both) cases.push({name: c.name, label: c.name + ' (swapped)', a: c.in.b, b: c.in.a, mode: c.in.mode, out: c.out});
  }
  const got = py(MERGE, cases.map(c => [c.a, c.b, c.mode]));
  cases.forEach((c, i) => {
    const name = 'merge: ' + c.name;
    let good = got[i] === Lantern.canon(Lantern.merge(read(c.a), read(c.b), c.mode));
    if(!RETIRED.includes(name)) good = good && compared(got[i], name) === compared(canonOf(c.out), name);
    ok(good, 'merge ' + c.mode + ': ' + c.label);
  });
}

// -- packs-*.json: every up and merge case
{
  const ups = fixture('packs-up.json').cases;
  const games = ups.map(c => { const g = c.at.reduce((x, k) => x[k], fixture(c.file)); return typeof g === 'string' ? JSON.parse(g) : g; });
  const got = py(PARSE, games);
  const wrong = ups.filter((c, i) => !(got[i] && got[i].result === 'ok' && got[i].canon === canonOf(games[i])));
  ok(ups.length > 500 && wrong.length === 0, 'packs-up: ' + ups.length + ' old games stepped up as lantern.js does ' + wrong.slice(0, 3).map(c => c.name));

  const todo = [];
  for(const file of ['packs-steps.json', 'packs-count.json', 'packs-gear.json']){
    for(const c of fixture(file).cases){
      const all = Object.assign({}, c.games);
      for(const s of c.steps){
        const name = file + ' ' + c.row + ': ' + c.name + ' ' + s.to, want = canonOf(c.out[s.to]);
        if(s.op === 'up') todo.push({name, game: all[s.game], want});
        if(s.op === 'merge'){
          todo.push({name, merge: [all[s.own], all[s.other], s.mode], want});
          if(s.both) todo.push({name: name + ' (swapped)', merge: [all[s.other], all[s.own], s.mode], want});
        }
        all[s.to] = c.out[s.to];
      }
    }
  }
  const upSteps = todo.filter(t => t.game), merges = todo.filter(t => t.merge);
  const gotUp = py(PARSE, upSteps.map(t => t.game)), gotMerge = py(MERGE, merges.map(t => t.merge));
  ok(upSteps.length > 0 && merges.length > 0, 'packs steps: ' + upSteps.length + ' up and ' + merges.length + ' merge steps found');
  upSteps.forEach((t, i) => ok(gotUp[i] && gotUp[i].canon === t.want, t.name));
  merges.forEach((t, i) => ok(gotMerge[i] === t.want, t.name));

  const laws = fixture('packs-laws.json').cases, pairs = [];
  for(const c of laws){
    const {a, b, c: d} = c.in;
    pairs.push([a, b, 'SYNC'], [b, a, 'SYNC'], [c.out.ab, d, 'SYNC'], [a, a, 'SYNC']);
  }
  const gotLaws = py(MERGE, pairs);
  laws.forEach((c, i) => {
    const [ab, ba, abc, aa] = gotLaws.slice(4 * i, 4 * i + 4);
    ok(ab === canonOf(c.out.ab) && ba === ab && abc === canonOf(c.out.abc) && aa === canonOf(c.in.a), 'packs-laws: ' + c.name);
  });

  const small = fixture('packs-small.json').cases;
  const gotSmall = py(PARSE, small.map(c => c.do === 'parse' ? c.in.game : c.out.canon));
  small.forEach((c, i) => ok(gotSmall[i] && (c.do === 'parse' ? gotSmall[i].result === c.out.result : gotSmall[i].canon === c.out.canon), 'packs-small: ' + c.name));
}

// -- joining files
function shell(savedAt, game){
  const out = { version:1, __savedAt:savedAt, char:{updatedAt:savedAt}, tasks:[], rewards:[], tags:[],
    devices:[], charHistory:[], deletions:[], prefs:{} };
  if(game !== undefined) out.lantern = game;
  out.events = [{id:savedAt, ts:savedAt, kind:'complete'}];
  return out;
}
const NOW = Date.UTC(2026, 0, 1, 12);
const storyIn = (g, id) => g.packs.find(p => p[0] === (id || 'lantern-road'))[1].story;
function game(gameId, walked, extra){
  const g = Lantern.newGame(NOW, 'Europe/Bratislava', 'dev' + gameId, gameId);
  storyIn(g).walked = walked;
  return Object.assign(g, extra || {});
}
function oldGame(gameId, walked, extra){
  return Object.assign({ v: 1, content: 1, gameId: gameId, epoch: 0, saved: 0, zone: 'Europe/Bratislava', startDay: 20260101,
    comeback: [0, 0], story: { at: 0, dev: 'dev' + gameId, classId: null, prologueWalked: 0, walked: walked, spent: 0,
      skillUsedStage: 0, allyUsedStage: 0, welcome: false, open: null, choices: [], shades: [], memories: [], items: [], words: [] },
    days: [], strikeFrom: NOW, strikes: [], finds: [], links: [], taskLinks: [] }, extra || {});
}
const folded = games => games.map(g => Lantern.parse(g).game).reduce((a, b) => Lantern.merge(a, b, 'IMPORT'));
const beforeEvents = d => { const k = Object.keys(d); return k[k.indexOf('events') - 1] === 'lantern'; };
const walkedOf = r => r.data.lantern && storyIn(r.data.lantern).walked;

{
  // Code point order and UTF-16 order differ for these two characters.
  const high = String.fromCodePoint(0xFF21), pair = String.fromCodePoint(0x1F600);
  const a = game('A', 2, {saved: 5, extra: {[high]: 1, [pair]: 2}, odd: high,
    days: [[20260101, 0, [[high, 'might'], [pair, 'wit']]]], hero: [['hand', 'g1', 5]]});
  Object.assign(a.packs[0][1], {finds: [[20260101, high]], gear: [['g1', 'might', 1, 5, 0], ['g2', 'wit', 2, 5, 1]]});
  const b = game('B', 7, {saved: 9, odd: pair, strikes: [[20260102, 't1', [[3, '1', 0]]]]});
  b.packs[0][1].finds = [[20260101, pair]];
  const c = game('C', 4, {saved: 7, strikes: [[20260102, 't1', [[1, '1', 0], [1, '1', 0]]]], links: [['g1', 'grit', 3]], ratio: 1.5e-7,
    hero: [['hand', '', 7], ['skin', '4', 1]]});
  c.packs[0][1].gear = [['g1', 'grit', 1, 5, 0], ['g3', 'heart', 1, 6, 0]];
  const files = [write('b.json', shell(2000, b)), write('c.json', shell(3000, c)), write('a.json', shell(1000, a))];
  const r = join(files);
  const want = folded([a, b, c]);
  ok(r.data.lantern && Lantern.canon(r.data.lantern) === Lantern.canon(want), 'three files: as lantern.js folds them by __savedAt');
  ok(r.data.lantern && r.data.lantern.gameId === 'A' && beforeEvents(r.data), 'three files: the oldest gameId, game directly before events');
  ok(r.data.lantern && JSON.stringify(r.data.lantern) === Lantern.canon(want), 'three files: written in canonical key order');
  ok(JSON.stringify([r.data.lantern.packs[0][1].gear, r.data.lantern.hero]) === JSON.stringify([[['g1', 'might', 1, 5, 0], ['g2', 'wit', 2, 5, 1],
    ['g3', 'heart', 1, 6, 0]], [['hand', '', 7], ['skin', '4', 1]]]), 'three files: gear and looks of all of them');
}
{
  const text = JSON.stringify(shell(1000, game('A', 3))).replace('"walked":3', '"walked":3.0').replace('"epoch":0', '"epoch":-0.0');
  const p = path.join(dir, 'float.json'); fs.writeFileSync(p, text);
  const r = join([p]);
  ok(r.text.includes('"walked": 3,') && r.text.includes('"epoch": 0,'), 'numbers stay whole');
}
{
  const only = { version:1, __savedAt:2000, lantern: game('P', 8), events:[],
    _backup:{ partial:true, sections:['lantern'] } };
  const r = join([write('full.json', shell(1000, game('A', 1))), write('only.json', only)]);
  ok(walkedOf(r) === 8 && r.data.lantern.gameId === 'A', 'partial file with only the game joins');
  ok((r.data.events || []).length === 1 && (r.data.char || {}).updatedAt === 1000, '...and leaves the other sections alone');
}
{
  // The tokenized envelope: the game may lie in S or beside it.
  const g = game('T', 6);
  const inS = { _backup:{schema:2}, FM:{walked:'wk'},
    S:{version:1, lantern:JSON.parse(JSON.stringify(g).replace('"walked"', '"wk"'))}, E:[] };
  const beside = { _backup:{schema:2}, FM:{}, S:{version:1}, lantern:g, E:[] };
  for(const [name, env] of [['inside S', inS], ['beside S', beside]]){
    ok(walkedOf(join([write('t.json', env)])) === 6, 'tokenized export, game ' + name);
  }
}
{
  const bad = copy(game('X', 9)); delete storyIn(bad).dev;
  const newer = game('N', 9, {v: 3});
  const good = write('good.json', shell(1000, game('A', 1)));
  const files = [write('bad.json', shell(2000, bad)), write('newer.json', shell(3000, newer))];
  const r = join([good, ...files]);
  ok(walkedOf(r) === 1, 'damaged and newer games are left out, the rest is joined');
  ok(r.log.includes('bad.json: The Lantern Road in this file is damaged and was skipped.'), 'damaged: message names the file');
  ok(r.log.includes('newer.json: The Lantern Road in this file needs a newer Questa and was skipped.'), 'newer: message names the file');
  ok((r.data.events || []).length === 3, '...their other data is joined');
  const none = join(files);
  ok(none.text !== '' && !('lantern' in none.data), 'all games unreadable: no lantern key');
}
// -- times: nothing above the highest in any place
{
  const late = 8640000000000001;
  const bads = [g => g.saved = late, g => g.strikeFrom = late, g => g.comeback[1] = late, g => storyIn(g).at = late,
    g => g.class[1] = late, g => g.active[1] = late, g => g.packs[0][1].on[1] = late, g => g.hero = [['hand', '', late]],
    g => storyIn(g).choices = [{scene:'s', choice:'c', tier:null, dice:null, bonus:0, target:0, skill:false, ally:null, at:late}],
    g => g.links = [['g', 'might', late]], g => g.taskLinks = [['t', 'might', late]]];
  const cases = bads.map(f => { const g = copy(game('L', 1)); f(g); return g; });
  const got = py('print(json.dumps([j.lantern_parse(c)[0] for c in cases]))', cases);
  ok(got.length === bads.length && got.every(x => x === 'damaged'), 'a time above the highest is damaged in every place');
}

// -- version 1 and 2 together, packages
const joinGames = games => join(games.map(([at, g], i) => write('v' + (runs++) + '-' + i + '.json', shell(at, g))));
const textOf = r => r.data.lantern ? JSON.stringify(r.data.lantern) : '';
// The join of the games by __savedAt is what lantern.js folds, in any order of the arguments, and joining again changes nothing.
function joins(name, games){
  const r = joinGames(games), sorted = games.slice().sort((x, y) => x[0] - y[0]).map(x => x[1]);
  const want = Lantern.canon(folded(sorted));
  ok(textOf(r) === want, name + ': version 2, as lantern.js folds them');
  ok(textOf(joinGames(games.slice().reverse())) === want, name + ': the order of the files does not matter');
  const out = write('again' + (runs++) + '.json', r.data);
  ok(textOf(join([out])) === want && textOf(join([out, out])) === want, name + ': the result joined with itself is the same');
  const last = sorted.length - 1;
  ok(textOf(join([out, write('last' + (runs++) + '.json', shell(1e12, sorted[last]))])) === want, name + ': one input joined again changes nothing');
  return r;
}
{
  const one = oldGame('A', 2, {strikes: [[20260102, 't1', 1, 3, 2]], finds: [[20260101, 'f1']], gear: [['g1', 'might', 1, 5, 0]]});
  const two = oldGame('A', 5, {strikes: [[20260102, 't1', 1, 4, 3]], hero: [['hand', 'g1', 5]]});
  const single = joinGames([[1000, one]]);
  ok(single.data.lantern && single.data.lantern.v === 2 && textOf(single) === canonOf(one), 'one version 1 export: written as version 2');
  const r = joins('v1+v1', [[1000, one], [2000, two]]);
  ok(r.data.lantern && r.data.lantern.v === 2 && walkedOf(r) === 5, 'v1+v1: the further story');

  const next = game('A', 3, {saved: 4});
  const m = joins('v1+v2', [[1000, two], [2000, next]]);
  ok(walkedOf(m) === 5 && m.data.lantern.saved === 4, 'v1+v2: progress of the old one, time of the new one');
  joins('v2+v1 of two games', [[1000, game('B', 6)], [2000, one]]);
}
{
  const install = (g, id, title, now) => Lantern.install(g, id, 1, title, 'Ann', 1, now);
  const a = install(game('A', 2), 'moss', 'The Moss King', 10);
  Object.assign(storyIn(a, 'moss'), {walked: 3, at: 11, dev: 'devA'});
  const b = install(game('A', 4), 'reed', 'The Reed Queen', 20);
  Object.assign(storyIn(b, 'reed'), {walked: 1, at: 21, dev: 'devB'});
  const r = joins('v2+v2 with two packages', [[1000, a], [2000, b]]);
  const ids = r.data.lantern && r.data.lantern.packs.map(p => p[0]);
  ok(JSON.stringify(ids) === '["lantern-road","moss","reed"]' && storyIn(r.data.lantern, 'moss').walked === 3 &&
    storyIn(r.data.lantern, 'reed').walked === 1 && walkedOf(r) === 4, 'two packages: both stories are there');
  const other = install(game('Z', 1), 'moss', 'The Moss King', 30);
  Object.assign(storyIn(other, 'moss'), {walked: 9, at: 31, dev: 'devZ'});
  joins('two games with one package', [[1000, a], [2000, other]]);
}

// -- damaged and newer versions of both kinds
{
  const good = write('v-good.json', shell(1000, game('A', 1)));
  const pushed = copy(game('X', 9, {epoch: 900001}));
  const oldBad = oldGame('O', 9); delete oldBad.story.walked;
  for(const [name, g, why] of [['version 1 with a newer story text', oldGame('N', 9, {content: 2}), 'needs a newer Questa'],
      ['version 1 damaged', oldBad, 'is damaged'], ['a counter too near its end', pushed, 'is damaged'],
      ['version 1 with an epoch too near its end', oldGame('E', 9, {epoch: 900001}), 'is damaged'],
      ['pack id twice', Object.assign(game('T', 9), {packs: [game('T', 9).packs[0], game('T', 9).packs[0]]}), 'is damaged'],
      ['version true', game('B', 9, {v: true}), 'is damaged']]){
    const r = join([good, write('v-other.json', shell(2000, g))]);
    ok(walkedOf(r) === 1 && r.log.includes('v-other.json: The Lantern Road in this file ' + why + ' and was skipped.'), name + ': skipped with a message');
  }
  const got = py('print(json.dumps([j.lantern_parse(c)[0] for c in cases]))', [pushed]);
  ok(got[0] === 'ok', 'the same counter in a game that is not from a file is fine');
}

// -- odd unknown values never stop the join
{
  const good = write('odd-good.json', shell(1000, game('A', 1)));
  const raw = (name, value) => { const p = path.join(dir, name);
    fs.writeFileSync(p, JSON.stringify(shell(2000, game('B', 5, {odd: 'HERE'}))).replace('"HERE"', () => value)); return p; };
  const nest = n => '['.repeat(n) + ']'.repeat(n);
  const all = r => (r.data.events || []).length === 2;
  for(const [name, value] of [['10^400', '1' + '0'.repeat(400)], ['-10^400', '-1' + '0'.repeat(400)], ['1e400', '1e400'],
      ['5000 digits', '7'.repeat(5000)], ['600 nested lists', nest(600)]]){
    const r = join([good, raw('odd.json', value)]);
    const odd = r.data.lantern && JSON.stringify(r.data.lantern.odd);
    ok(all(r) && walkedOf(r) === 5 && odd === JSON.stringify(JSON.parse(value)), 'unknown ' + name + ': joined, written as lantern.js does');
  }
  for(const n of [5000, 200000]){
    const r = join([good, raw('deep.json', nest(n))]);
    ok(all(r) && walkedOf(r) === 1 && r.log.includes('deep.json: The Lantern Road in this file is damaged and was skipped.'),
      n + ' nested lists: the game is skipped with a message, the rest is joined');
  }
}

// -- the output file
{
  const a = write('arg-a.json', shell(1000)), b = write('arg-b.json', shell(2000));
  const taken = write('arg-taken.json', {keep: 1});
  const run = args => cp.spawnSync(PY, [TOOL, ...args], {encoding:'utf8'});
  const same = fs.readFileSync(a, 'utf8');
  for(const [name, args] of [['first input', [a, a, b]], ['other spelling', [path.join(dir, '.', 'x', '..', 'arg-a.json'), a, b]],
      ['with --force', ['--force', a, a, b]]]){
    fs.mkdirSync(path.join(dir, 'x'), {recursive: true});
    const r = run(args);
    ok(r.status === 2 && fs.readFileSync(a, 'utf8') === same, 'output is an input (' + name + '): refused, file untouched');
  }
  const r = run([taken, a, b]);
  ok(r.status === 2 && r.stderr.includes('--force') && fs.readFileSync(taken, 'utf8') === '{"keep":1}', 'output exists: refused');
  ok(run([taken, a, b, '--force']).status === 0 && fs.readFileSync(taken, 'utf8').includes('"_joinedFrom"'), 'output exists: --force writes it');
}

// -- one event id with two contents
{
  const one = shell(1000), two = shell(2000);
  two.events = [{id:1000, ts:5000, kind:'complete'}];
  const three = shell(3000); three.events = [{id:1000, ts:6000, kind:'complete'}];
  const r = join([write('ev1.json', one), write('ev2.json', two), write('ev3.json', three)]);
  const c = (r.data._joinConflicts || []).filter(x => x.collection === 'events');
  ok(c.length === 2 && c[0].exports[0].file === 'ev1.json' && c[1].exports[0].file === 'ev2.json' && r.data.events.length === 1,
    'same event id, other content: conflict recorded, join goes on');
}

{
  let old = null;
  try{ old = cp.execFileSync('git', ['show', '2e87b3f:tools/join_exports.py'], {cwd: ROOT, stdio:['ignore','pipe','ignore']}); }catch(e){}
  if(!old) console.log('[SKIP] no git: old script not compared');
  else {
    const oldTool = path.join(dir, 'join_exports_old.py'); fs.writeFileSync(oldTool, old);
    const files = [write('n1.json', shell(1000)), write('n2.json', shell(2000))];
    const stamp = r => r.text.replace(/"_joinedAt": [0-9]+/, '"_joinedAt": 0');
    const summary = r => r.log.replace(/out[0-9]+[.]json/, '');
    const before = join(files, oldTool), after = join(files);
    ok(after.text !== '' && stamp(after) === stamp(before), 'no game: the output file is byte for byte as before');
    ok(summary(after) === summary(before), 'no game: the printed summary is as before');
  }
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
