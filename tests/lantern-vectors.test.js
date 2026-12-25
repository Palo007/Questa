// lantern-vectors.test.js -- the shared vectors of the story game (tests/fixtures/lantern).
// Run: node tests/lantern-vectors.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path');
const L = require('../lantern.js');

const dir = path.join(__dirname, 'fixtures/lantern');
const android = '/workspace/Questa-Android/app/src/test/resources/lantern';
const load = name => JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8')).cases;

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
  return 'differs at ' + i + '\n    got  ' + got.slice(Math.max(0, i - 60), i + 120) + '\n    want ' + want.slice(Math.max(0, i - 60), i + 120);
}
function game(object){
  const out = L.parse(object);
  if (out.result !== 'ok') throw new Error('vector game parses as ' + out.result);
  return out.game;
}
const unsaved = g => L.canon(Object.assign({}, g, { saved: 0 }));
function each(file, run){ for (const c of load(file)) check(file + ': ' + c.name, () => run(c.in, c.out, c)); }

each('canon', (i, o) => {
  const out = L.parse('text' in i ? i.text : i.game);
  return differ(out.result, o.result) || differ(String(out.game && L.canon(out.game)), String(o.canon));
});
each('merge', (i, o, c) => {
  const a = game(i.a), b = game(i.b), want = L.canon(game(o));
  return differ(L.canon(L.merge(a, b, i.mode)), want) || (c.both ? differ(L.canon(L.merge(b, a, i.mode)), want) : '');
});
each('replace', (i, o) => {
  const out = L.replaceWith(i.own && game(i.own), game(i.copy), i.now);
  if (!i.own){
    if (out.gameId === i.copy.gameId) return 'gameId is the copy\'s';
    out.gameId = 'NEW';
  }
  return differ(L.canon(out), L.canon(game(o)));
});
for (const file of ['count', 'count-shades']){
  each(file, (i, o) => {
    const start = game(i.game), first = L.count(start, i.ctx);
    let problem = differ(unsaved(first.game), unsaved(game(o.game)));
    for (const k of Object.keys(o.report)) problem = problem || differ('' + k + first.report[k], '' + k + o.report[k]);
    const second = L.count(first.game, i.ctx);
    return problem || differ(L.canon(second.game), L.canon(first.game));
  });
}
each('legacy', (i, o) => {
  const out = L.legacyToGame(i.save, i.zone, i.now, i.dev, i.gameId);
  return out ? differ(L.canon(out), L.canon(game(o))) : 'no game';
});
each('embers', (i, o) => {
  const g = game(i.game), v = L.virtues(g);
  const sorted = x => JSON.stringify(Object.keys(x).sort().map(k => [k, x[k]]));
  return differ('' + L.balance(g), '' + o.balance) || differ(sorted(v), sorted(o.virtues));
});
each('dice', (i, o) => {
  const d = L.dice(i.seed);
  return differ(JSON.stringify([d, L.tier(d[0] + d[1] + i.bonus, i.target)]), JSON.stringify([o.dice, o.tier]));
});
each('progress', (i, o) => differ('' + L.progress(game(i.a), game(i.b)), '' + o));

check('backup-with-game: its game parses', () => {
  const backup = JSON.parse(fs.readFileSync(path.join(dir, 'backup-with-game.json'), 'utf8'));
  const lantern = backup.lantern;
  return differ(L.parse(lantern).result, 'ok');
});
check('every vector file has its test', () => {
  const tested = ['backup-with-game', 'canon', 'count', 'count-shades', 'dice', 'embers', 'gear', 'legacy', 'merge', 'progress', 'replace', 'story'];
  return differ(fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().join(), tested.map(n => n + '.json').sort().join());
});
if (fs.existsSync(android)){
  check('the fixture folder equals the Android one', () => {
    const names = d => fs.readdirSync(d).sort().join();
    if (names(dir) !== names(android)) return 'other file names';
    return fs.readdirSync(dir).filter(f => !fs.readFileSync(path.join(dir, f)).equals(fs.readFileSync(path.join(android, f)))).join();
  });
}
process.exit(failed ? 1 : 0);
