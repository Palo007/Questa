// lantern-vectors.test.js -- the shared vectors of the story game (tests/fixtures/lantern).
// Run: node tests/lantern-vectors.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path');
const L = require('../lantern.js');
const R = require('./tools/packs-reference.js');

// These files hold games of version 1: input and expected output are compared after both went through parse, so in version 2.

// Files that need count on version 2: lane W3 takes them out of this list. packs-count waits in lantern-packs.test.js.
const WAITS_FOR_W3 = ['count', 'count-shades'];

// Cases whose answer is another one by the rules of version 2 (CONTRACT-PACKAGES 2.1 and 2.3).
const RETIRED = {
  'canon: v 2 is newer': 'version 2 is known now; packs-small asks for version 3',
  'canon: v 2 that is otherwise damaged is newer': 'the same',
  'merge: story order, step 4: class chosen decides alone': 'the class is not in the story any more'
};
// Here only these values have another rule; all others are compared.
const CLASS = 'the class goes by rebirth, steps, id, whichever story wins', EPOCH = 'the story keeps the greater epoch of the two';
const OTHER_RULE = {
  'merge: story order, step 2: fallen Shades decides alone': { class: CLASS },
  'merge: story order, step 3: prologueWalked decides alone': { class: CLASS },
  'merge: a rebirth gives its class to the story that got further on another device': { class: CLASS },
  'merge: two rebirths: the later one, also when its story is behind': { class: CLASS },
  'merge: two rebirths at the same time: the later class in the alphabet': { class: CLASS },
  'merge: FIRST: a rebirth counts whatever the epochs': { class: CLASS },
  'merge: IMPORT: a rebirth counts whatever the epochs': { class: CLASS, epoch: EPOCH },
  'merge: FIRST ignores epochs: progress, earlier start, strikes united, epoch and gameId of the other': { epoch: EPOCH },
  'merge: IMPORT ignores epochs and keeps own epoch and gameId': { epoch: EPOCH },
  'merge: same day, task and stage: the higher strikes and the higher taps, each on its own': { strikes: 'each tap alone, not each row' }
};

const dir = path.join(__dirname, 'fixtures/lantern');
// The Android checkout to compare with: QUESTA_ANDROID, else the worktree beside this one, else the main one.
const checkout = process.env.QUESTA_ANDROID ||
  (path.basename(path.join(__dirname, '..')) === 'wt-packs-web' ? '/workspace/wt-packs-android' : '/workspace/Questa-Android');
const android = path.join(checkout, 'app/src/test/resources/lantern');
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
const skipped = { waiting: {}, retired: [], partly: [] };
function each(file, run){
  for (const c of load(file)){
    const name = file + ': ' + c.name;
    if (WAITS_FOR_W3.includes(file)) skipped.waiting[file] = (skipped.waiting[file] || 0) + 1;
    else if (RETIRED[name]) skipped.retired.push(name + ' (' + RETIRED[name] + ')');
    else check(name, () => run(c.in, c.out, c, name));
  }
}
// The canonical text without the values that have another rule in this case; the epoch is the one of the story.
function compared(g, name){
  const other = OTHER_RULE[name];
  if (!other) return L.canon(g);
  const out = JSON.parse(L.canon(g));
  for (const k of Object.keys(other)) (k === 'epoch' ? out.packs[0][1].story : out)[k] = null;
  return JSON.stringify(out);
}

each('canon', (i, o) => {
  const out = L.parse('text' in i ? i.text : i.game);
  if (out.result !== 'ok') return differ(out.result, o.result);
  return differ(out.result, o.result) || differ(L.canon(out.game), R.canon(R.up(JSON.parse(o.canon))));
});
each('merge', (i, o, c, name) => {
  const a = game(i.a), b = game(i.b), want = compared(game(o), name), got = L.merge(a, b, i.mode);
  if (OTHER_RULE[name]){
    skipped.partly.push(name + ' (' + Object.entries(OTHER_RULE[name]).map(x => x.join(': ')).join('; ') + ')');
    if (L.canon(got) === L.canon(game(o))) return 'the same now: take it out of OTHER_RULE';
  }
  return differ(compared(got, name), want) || (c.both ? differ(compared(L.merge(b, a, i.mode), name), want) : '');
});
each('replace', (i, o) => {
  const out = L.replaceGame(i.own && game(i.own), game(i.copy), i.now), want = game(o);
  if (!i.own){
    if (out.gameId === i.copy.gameId) return 'gameId is the copy\'s';
    out.gameId = 'NEW';
  }
  // New in version 2: a new run, the time in on and active, the greatest epoch in the story.
  want.active[1] = L.packOf(want, L.LANTERN_ROAD).on[1] = i.now;
  Object.assign(L.storyOf(want, L.LANTERN_ROAD), { run: 1, epoch: Math.max(i.own ? i.own.epoch : 0, i.copy.epoch) });
  return differ(L.canon(out), L.canon(want));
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
each('progress', (i, o) => differ('' + L.compareProgress(game(i.a), game(i.b)), '' + o));

check('backup-with-game: its game parses', () => {
  const backup = JSON.parse(fs.readFileSync(path.join(dir, 'backup-with-game.json'), 'utf8'));
  const lantern = backup.lantern;
  return differ(L.parse(lantern).result, 'ok');
});
check('every vector file has its test', () => {
  const tested = ['backup-with-game', 'canon', 'count', 'count-shades', 'dice', 'embers', 'gear', 'legacy', 'merge',
    'packs-count', 'packs-gear', 'packs-laws', 'packs-small', 'packs-steps', 'packs-up', 'progress', 'replace', 'story'];
  return differ(fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().join(), tested.map(n => n + '.json').sort().join());
});
if (fs.existsSync(android)){
  check('the fixture folder equals the Android one', () => {
    const names = d => fs.readdirSync(d).filter(f => f !== 'samples').sort().concat(fs.readdirSync(path.join(d, 'samples')).sort().map(f => 'samples/' + f));
    if (names(dir).join() !== names(android).join()) return 'other file names';
    return names(dir).filter(f => !fs.readFileSync(path.join(dir, f)).equals(fs.readFileSync(path.join(android, f)))).join();
  });
} else console.log('NOT COMPARED with Android, no folder ' + android);
console.log('WAITS FOR W3 (count): ' + Object.entries(skipped.waiting).map(([k, n]) => k + ' ' + n + ' cases').join(', '));
console.log('RETIRED by version 2:\n    ' + skipped.retired.join('\n    '));
console.log('COMPARED WITHOUT ONE VALUE, it has another rule in version 2:\n    ' + skipped.partly.join('\n    '));
process.exit(failed ? 1 : 0);
