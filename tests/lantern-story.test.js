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
  const there = ['story/en', 'story/art'].flatMap(d => fs.readdirSync(path.join(root, d)).map(n => d + '/' + n))
    .concat(fs.existsSync(path.join(root, 'story/hero-art.json')) ? ['story/hero-art.json'] : []);
  check('no story file is missing from the list', there.sort().join() === list.map(f => f.path).sort().join());
  const sources = { 'story/': 'app/src/main/assets/saga', 'story/en/': 'app/src/main/assets/saga/en', 'story/art/': 'app/src/main/res/drawable-nodpi' };
  if (!fs.existsSync(android)){
    console.log('[SKIP] no Android folder: the copies are not compared with their source');
    return;
  }
  const source = f => path.join(android, sources[f.path.slice(0, f.path.lastIndexOf('/') + 1)], path.basename(f.path));
  check('the copies equal the Android files', list.every(f => fs.existsSync(source(f)) && hash(fs.readFileSync(source(f))) === f.sha256));
  const count = Object.values(sources).flatMap(d => fs.readdirSync(path.join(android, d))
    .filter(n => n.endsWith('.json') || /^art_.*\.webp$/.test(n))).length;   // saga/ itself: only hero-art.json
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

// Rules of the steps that the shared vectors do not reach, on a small book of its own.
function rules(){
  const now = 1767600000000, none = { memories: [], items: [] };
  const scene = id => ({ id: id, requires: null, otherwise: null, inputs: [], choices: [{ id: 'a', requires: null,
    roll: { virtue: 'wit', target: 8 }, triumph: none, cost: none, setback: none }] });
  const book = { prologue: [], finds: [], comeback: '', welcomeBack: '', classes: [{ id: 'Mage', virtue: 'heart' }], shades: [],
    scenes: ['r1', 'r2', 's1', 'alt'].map(scene), stages: [{ number: 1, scenes: ['r1', 'r2'] }, { number: 2, scenes: ['s1'] }] };
  const fresh = () => {
    const g = L.newGame(now, 'UTC', 'd1', 'g1');
    g.story.classId = 'Mage';
    return g;
  };
  const wit = n => {
    const g = fresh();
    g.days = [[g.startDay, 0, Array.from({ length: n }, (x, i) => ['t' + i, 'wit'])]];
    return S.view(g, book, [], [], now).virtues.wit;
  };
  check('12 tasks give a virtue point', wit(11) === 0 && wit(12) === 1);
  check('a virtue ends at 3', wit(36) === 3 && wit(200) === 3);

  const open = (g, id) => { g.story.open = { scene: id, kind: 'road', seed: '1', answered: false }; return g; };
  const daily = streak => [{ id: 'd', title: 'Run', type: 'daily', streak: streak, done: false }];
  check('an ally needs a streak of 7', S.ally(open(fresh(), 'r1'), book, daily(6), now) === null &&
    S.ally(open(fresh(), 'r1'), book, daily(7), now) === 'Run');

  const play = (g, id) => S.choose(open(g, id), book, { choiceId: 'a', useSkill: true, useAlly: true, tasks: daily(9), now: now }).game;
  const last = g => g.story.choices[g.story.choices.length - 1];
  let g = play(fresh(), 'r1');
  check('skill and ally help the roll', last(g).skill && last(g).ally === 'Run' && last(g).bonus === 3);
  g = play(g, 'r2');
  check('once per stage: not again in the same one', !last(g).skill && last(g).ally === null && last(g).bonus === 0);
  g = play(g, 's1');
  check('again in the next stage', last(g).skill && last(g).ally === 'Run');

  const who = { cls: 'Mage', memories: ['LAMP'], items: ['key'], virtues: { wit: 1 } };
  const meets = c => S.meets(Object.assign({ cls: null, memory: null, notMemory: null, item: null, virtue: null, min: 0 }, c), who);
  check('conditions on memories', meets({ memory: 'LAMP' }) && !meets({ memory: 'X' }) && !meets({ notMemory: 'LAMP' }) && meets({ notMemory: 'X' }));
  check('conditions on items, class and virtue', meets({ item: 'key' }) && !meets({ item: 'X' }) && !meets({ cls: 'Warrior' }) &&
    meets({ virtue: 'wit', min: 1 }) && !meets({ virtue: 'wit', min: 2 }));

  book.scenes[0].requires = { cls: null, memory: 'X', notMemory: null, item: null, virtue: null, min: 0 };
  book.scenes[0].otherwise = 'alt';
  check('a failed condition leads to the stand-in scene', S.nextStep(fresh(), book).sceneId === 'alt');
  const met = fresh();
  met.story.memories = ['X'];
  check('a met one to the scene itself', S.nextStep(met, book).sceneId === 'r1');

  book.scenes[1].inputs = [{ key: 'name', maxLength: 5, default: 'Ash' }];
  const word = typed => (S.setWord(fresh(), book, { key: 'name', value: typed }).game.story.words[0] || [])[1];
  check('a word is cut to its length', word('abcdefgh') === 'abcde' && word('   ') === 'Ash' && word('abcd\u{1F600}') === 'abcd');
}

(async () => {
  files();
  const book = await S.load(async p => json(p));
  check('the book has 3 prologue scenes and 5 stages', book.prologue.length === 3 && book.stages.length === 5);
  books();
  vectors(book);
  views(book);
  rules();
  process.exit(failed ? 1 : 0);
})();
