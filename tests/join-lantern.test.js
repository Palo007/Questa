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

// -- canon.json: parse, then canonical text
{
  const cases = fixture('canon.json').cases;
  const got = py(`
def one(c):
    r, g = j.lantern_parse(c["text"] if "text" in c else c["game"])
    return {"result": r, "canon": None if g is None else j.lantern_canon(g)}
print(json.dumps([one(c) for c in cases]))`, cases.map(c => c.in));
  cases.forEach((c, i) => ok(got[i] && got[i].result === c.out.result && got[i].canon === c.out.canon, 'canon: ' + c.name));
}

// -- merge.json: every mode, and swapped where the vector says so
{
  const cases = [];
  for(const c of fixture('merge.json').cases){
    cases.push({name: c.name, a: c.in.a, b: c.in.b, mode: c.in.mode, out: c.out});
    if(c.both) cases.push({name: c.name + ' (swapped)', a: c.in.b, b: c.in.a, mode: c.in.mode, out: c.out});
  }
  const got = py('print(json.dumps([j.lantern_canon(j.lantern_merge(c["a"], c["b"], c["mode"])) for c in cases]))', cases);
  cases.forEach((c, i) => ok(got[i] === Lantern.canon(c.out), 'merge ' + c.mode + ': ' + c.name));
}

// -- joining files
function shell(savedAt, game){
  const out = { version:1, __savedAt:savedAt, char:{updatedAt:savedAt}, tasks:[], rewards:[], tags:[],
    devices:[], charHistory:[], deletions:[], prefs:{} };
  if(game !== undefined) out.lantern = game;
  out.events = [{id:savedAt, ts:savedAt, kind:'complete'}];
  return out;
}
function game(gameId, walked, extra){
  const g = Lantern.newGame(Date.UTC(2026, 0, 1, 12), 'Europe/Bratislava', 'dev' + gameId, gameId);
  g.story.walked = walked;
  return Object.assign(g, extra || {});
}
const folded = games => games.map(g => Lantern.parse(g).game).reduce((a, b) => Lantern.merge(a, b, 'IMPORT'));
const beforeEvents = d => { const k = Object.keys(d); return k[k.indexOf('events') - 1] === 'lantern'; };
const walkedOf = r => r.data.lantern && r.data.lantern.story.walked;

{
  // Code point order and UTF-16 order differ for these two characters.
  const high = String.fromCodePoint(0xFF21), pair = String.fromCodePoint(0x1F600);
  const a = game('A', 2, {saved: 5, extra: {[high]: 1, [pair]: 2}, odd: high,
    days: [[20260101, 0, [[high, 'might'], [pair, 'wit']]]], finds: [[20260101, high]],
    gear: [['g1', 'might', 1, 5, 0], ['g2', 'wit', 2, 5, 1]], hero: [['hand', 'g1', 5]]});
  const b = game('B', 7, {saved: 9, odd: pair, strikes: [[20260102, 't1', 1, 3, 1]], finds: [[20260101, pair]]});
  const c = game('C', 4, {saved: 7, strikes: [[20260102, 't1', 1, 1, 4]], links: [['g1', 'grit', 3]], ratio: 1.5e-7,
    gear: [['g1', 'grit', 1, 5, 0], ['g3', 'heart', 1, 6, 0]], hero: [['hand', '', 7], ['skin', '4', 1]]});
  const files = [write('b.json', shell(2000, b)), write('c.json', shell(3000, c)), write('a.json', shell(1000, a))];
  const r = join(files);
  const want = folded([a, b, c]);
  ok(r.data.lantern && Lantern.canon(r.data.lantern) === Lantern.canon(want), 'three files: as lantern.js folds them by __savedAt');
  ok(r.data.lantern && r.data.lantern.gameId === 'A' && beforeEvents(r.data), 'three files: the oldest gameId, game directly before events');
  ok(r.data.lantern && JSON.stringify(r.data.lantern) === Lantern.canon(want), 'three files: written in canonical key order');
  ok(JSON.stringify([r.data.lantern.gear, r.data.lantern.hero]) === JSON.stringify([[['g1', 'might', 1, 5, 0], ['g2', 'wit', 2, 5, 1],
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
  const bad = copy(game('X', 9)); delete bad.story.dev;
  const newer = game('N', 9, {content: 2});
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
  const bads = [g => g.saved = late, g => g.strikeFrom = late, g => g.comeback[1] = late, g => g.story.at = late,
    g => g.story.choices = [{scene:'s', choice:'c', tier:null, dice:null, bonus:0, target:0, skill:false, ally:null, at:late}],
    g => g.links = [['g', 'might', late]], g => g.taskLinks = [['t', 'might', late]]];
  const cases = bads.map(f => { const g = copy(game('L', 1)); f(g); return g; });
  const got = py('print(json.dumps([j.lantern_parse(c)[0] for c in cases]))', cases);
  ok(got.length === 7 && got.every(x => x === 'damaged'), 'a time above the highest is damaged in every place');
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
