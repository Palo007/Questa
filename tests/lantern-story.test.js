// The story steps of The Lantern Road: copied files, the book, shared step vectors and the view.
// Run: node tests/lantern-story.test.js   (also run by node tests/run.js)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('../lantern.js');
const S = require('../lantern-story.js');

const root = path.join(__dirname, '..');
const android = path.join(root, '..', 'Questa-Android');
const text = p => fs.readFileSync(path.join(root, p), 'utf8');
const json = p => JSON.parse(text(p));
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
let failed = 0;
function check(name, ok){
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name);
  if (!ok) failed++;
}

function files(){
  const list = json('story/files.json').files;
  check('every listed story file has its size and hash', list.length > 0 && list.every(f => {
    const data = fs.readFileSync(path.join(root, f.path));
    return data.length === f.size && hash(data) === f.sha256;
  }));
  const there = ['story/en', 'story/art'].flatMap(d => fs.readdirSync(path.join(root, d)).map(n => d + '/' + n));
  check('no story file is missing from the list', there.sort().join() === list.map(f => f.path).sort().join());
  const sources = { 'story/en/': 'app/src/main/assets/saga/en', 'story/art/': 'app/src/main/res/drawable-nodpi' };
  if (!fs.existsSync(android)){
    console.log('[SKIP] no Android folder: the copies are not compared with their source');
    return;
  }
  const source = f => path.join(android, sources[f.path.slice(0, f.path.lastIndexOf('/') + 1)], path.basename(f.path));
  check('the copies equal the Android files', list.every(f => fs.existsSync(source(f)) && hash(fs.readFileSync(source(f))) === f.sha256));
  const count = Object.values(sources).flatMap(d => fs.readdirSync(path.join(android, d))
    .filter(n => n.endsWith('.json') || /^art_.*\.webp$/.test(n))).length;
  check('every Android story file is copied', count === list.length);
}

function vectors(book){
  for (const c of json('tests/fixtures/lantern/story.json').cases){
    const before = JSON.stringify(c.in.game);
    const input = Object.assign({}, c.in.input, { now: c.in.now });
    const got = S[c.in.step](c.in.game, book, input).game;
    const ok = L.parse(c.in.game).result === 'ok' && L.parse(c.out.game).result === 'ok' &&
      L.canon(got) === L.canon(c.out.game) && JSON.stringify(c.in.game) === before;
    check(c.name, ok);
    if (!ok) console.log('  got  ' + L.canon(got) + '\n  want ' + L.canon(c.out.game));
  }
}

function views(book){
  const now = 1767600000000;
  let game = L.newGame(now, 'UTC', 'd1', 'g1');
  const tasks = [{ id: 't1', title: 'Run', type: 'daily', streak: 9, done: false },
    { id: 't2', title: 'Note', type: 'habit', difficulty: 'log' }, { id: 't3', title: 'Buy', type: 'todo' }];
  const see = () => S.view(game, book, tasks, [], now);
  let v = see();
  check('view: a new game starts at the prologue with one ember', v.next.type === 'prologue' && v.embers === 1 && v.scene === null);
  check('view: only habits and dailies, a tally cannot strike', v.tasks.length === 2 && v.tasks[1].canStrike === false);
  check('view: today of a new game', v.today.toNextEmber === 1 && v.today.toFind === 3 && v.today.dailiesLeft === 1);
  for (let i = 0; i < 3; i++){
    game = S.openNext(game, book, { now: now, seed: '0', history: [] }).game;
    game = S.choose(game, book, { choiceId: 'b', now: now }).game;
    game = S.finish(game, book, { now: now, history: [] }).game;
  }
  v = see();
  check('view: after the prologue the class is asked, the answers suggest one', v.next.type === 'chooseClass' && v.next.suggested === 'Mage');
  game = S.chooseClass(game, book, { classId: 'Mage' }).game;
  game = S.openNext(game, book, { now: now, seed: '0', history: [] }).game;
  v = see();
  check('view: the first road scene is open', v.scene.scene.id === 's1_lamp' && v.scene.stageTitle === 'Ordinary World' &&
    v.scene.result === null && v.scene.skillReady && v.scene.ally === 'Run' && v.embers === 0);
  check('view: odds of a roll', v.scene.choices[1].bonus === 2 && v.scene.choices[1].odds.triumph + v.scene.choices[1].odds.cost +
    v.scene.choices[1].odds.setback === 100 && v.scene.choices[0].odds === null);
  game = S.choose(game, book, { choiceId: 'a', now: now }).game;
  v = see();
  check('view: the result, the memory, the chronicle', v.scene.result.choiceId === 'a' && v.memories.join() === 'LAMP' &&
    v.chronicle.length === 4 && v.shade.health === 15 && v.shade.damage === 0 && !v.shade.fallen);
  game.strikes = [[20260105, 't1', 1, 20, 1]];
  game.story.shades[0].fellBy = 'Run {x}';
  v = S.view(game, book, tasks, [{ day: 20260105, task: 't1', title: 'Ran', bonus: ['streak'] }], now);
  check('view: a fallen Shade and today', v.shade.fallen && v.shade.damage === 15 && v.shade.text.includes('“Run {x}”') &&
    v.fallen.length === 1 && v.today.strikes[0].title === 'Ran' && v.today.strikes[0].notes.join() === 'streak');
}

function books(){
  let threw = false;
  try { S.makeBook([{ scenes: [], extra: 1 }]); } catch (e) { threw = true; }
  check('an unknown key in a story file is refused', threw);
  check('words are filled in everywhere', S.fill('{a} and {a}', { a: 'x' }) === 'x and x');
}

(async () => {
  files();
  const book = await S.load(async p => json(p));
  check('the book has 3 prologue scenes and 5 stages', book.prologue.length === 3 && book.stages.length === 5);
  books();
  vectors(book);
  views(book);
  process.exit(failed ? 1 : 0);
})();
