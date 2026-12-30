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
  // story/LL: the other languages, one text.json each.
  const langs = fs.readdirSync(path.join(root, 'story')).filter(n => /^[a-z]{2}$/.test(n) && n !== 'en');
  const there = ['story/en', 'story/art'].concat(langs.map(l => 'story/' + l))
    .flatMap(d => fs.readdirSync(path.join(root, d)).map(n => d + '/' + n))
    .concat(fs.existsSync(path.join(root, 'story/hero-art.json')) ? ['story/hero-art.json'] : []);
  check('no story file is missing from the list', there.sort().join() === list.map(f => f.path).sort().join());
  const sources = { 'story/': 'app/src/main/assets/saga', 'story/en/': 'app/src/main/assets/saga/en', 'story/art/': 'app/src/main/res/drawable-nodpi' };
  for (const l of langs) sources['story/' + l + '/'] = 'app/src/main/assets/saga/' + l;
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

const LR = L.LANTERN_ROAD;
function vectors(books){
  for (const c of json('tests/fixtures/lantern/story.json').cases){
    // Games of version 1: both go through parse.
    const start = L.parse(c.in.game), want = L.parse(c.out.game), before = JSON.stringify(start.game);
    const input = Object.assign({}, c.in.input, { now: c.in.now });
    const got = S[c.in.step](start.game, books, input).game;
    const ok = start.result === 'ok' && want.result === 'ok' &&
      L.canon(got) === L.canon(want.game) && JSON.stringify(start.game) === before;
    check(c.name, ok);
    if (!ok) console.log('  got  ' + L.canon(got) + '\n  want ' + L.canon(want.game));
  }
}

function views(books){
  const now = 1767600000000;
  let game = L.newGame(now, 'UTC', 'd1', 'g1');
  const tasks = [{ id: 't1', title: 'Run', type: 'daily', streak: 9, done: false },
    { id: 't2', title: 'Note', type: 'habit', difficulty: 'log' }, { id: 't3', title: 'Buy', type: 'todo' }];
  const see = () => S.view(game, books, tasks, [], now);
  let v = see();
  check('view: a new game starts at the prologue with one ember', v.next.type === 'prologue' && v.embers === 1 && v.scene === null);
  check('view: only habits and dailies, a tally cannot strike', v.tasks.length === 2 && v.tasks[1].canStrike === false);
  check('view: today of a new game', v.today.toNextEmber === 1 && v.today.toFind === 3 && v.today.dailiesLeft === 1);
  for (let i = 0; i < 3; i++){
    game = S.openNext(game, books, { now: now, seed: '0', history: [] }).game;
    game = S.choose(game, books, { choiceId: 'b', now: now }).game;
    game = S.finish(game, books, { now: now, history: [] }).game;
  }
  v = see();
  check('view: after the prologue the class is asked, the answers suggest one', v.next.type === 'chooseClass' && v.next.suggested === 'Mage');
  game = S.chooseClass(game, books, { classId: 'Mage' }).game;
  game = S.openNext(game, books, { now: now, seed: '0', history: [] }).game;
  v = see();
  check('view: the first road scene is open', v.scene.scene.id === 's1_lamp' && v.scene.stageTitle === 'Ordinary World' &&
    v.scene.result === null && v.scene.skillReady && v.scene.ally === 'Run' && v.embers === 0);
  check('view: odds of a roll', v.scene.choices[1].bonus === 2 && v.scene.choices[1].odds.triumph + v.scene.choices[1].odds.cost +
    v.scene.choices[1].odds.setback === 100 && v.scene.choices[0].odds === null);
  game = S.choose(game, books, { choiceId: 'a', now: now }).game;
  v = see();
  check('view: the result, the memory, the chronicle', v.scene.result.choiceId === 'a' && v.memories.join() === 'LAMP' &&
    v.chronicle.length === 4 && v.shade.health === 15 && v.shade.damage === 0 && !v.shade.fallen);
  // A new version of the story rolls dice where the picked choice had a plain result.
  const newer = JSON.parse(JSON.stringify(books[LR])), lamp = newer.scenes.find(x => x.id === 's1_lamp').choices.find(c => c.id === 'a');
  Object.assign(lamp, { roll: { virtue: 'wit', target: 7 }, triumph: lamp.result, cost: lamp.result, setback: lamp.result });
  delete lamp.result;
  const kept = S.view(game, { [LR]: newer }, tasks, [], now).scene.result;
  check('view: a result the new version no longer has can still be left', !!kept && kept.outcome.text === '' && kept.tier === null &&
    S.view(S.finish(game, { [LR]: newer }, { now: now, history: [] }).game, { [LR]: newer }, tasks, [], now).scene === null);
  game.strikes = [[20260105, 't1', [[20, '1', 0]]]];
  L.storyOf(game, LR).shades[0].fellBy = 'Run {x}';
  v = S.view(game, books, tasks, [{ day: 20260105, task: 't1', title: 'Ran', bonus: ['streak'] }], now);
  check('view: a fallen Shade and today', v.shade.fallen && v.shade.damage === 15 && v.shade.text.includes('“Run {x}”') &&
    v.fallen.length === 1 && v.today.strikes[0].title === 'Ran' && v.today.strikes[0].notes.join() === 'streak');
}

function makingBooks(){
  let threw = false;
  try { S.makeBook([{ scenes: [], extra: 1 }]); } catch (e) { threw = true; }
  check('an unknown key in a story file is refused', threw);
  check('words are filled in everywhere', S.fill('{a} and {a}', { a: 'x' }) === 'x and x');
}

// Rules of the steps that the shared vectors do not reach, on a small book of its own.
function rules(){
  const now = 1767600000000, none = { text: 'T' };
  const scene = id => ({ id: id, title: id, text: id, choices: [{ id: 'a', text: 'A',
    roll: { virtue: 'wit', target: 8 }, triumph: none, cost: none, setback: none }] });
  const parts = { prologue: [], finds: [], comeback: '', welcomeBack: '', classes: [{ id: 'Mage', virtue: 'heart', line: 'L', fit: 'F', skill: 'K' }], shades: [],
    scenes: ['r1', 'r2', 's1', 'alt'].map(scene), stages: [{ number: 1, title: 'One', scenes: ['r1', 'r2'] }, { number: 2, title: 'Two', scenes: ['s1'] }] };
  const book = S.makeBook([parts]), books = { [LR]: book };
  const fresh = () => {
    const g = L.newGame(now, 'UTC', 'd1', 'g1');
    g.class = ['Mage', 0, 0];
    return g;
  };
  const wit = n => {
    const g = fresh();
    g.days = [[g.startDay, 0, Array.from({ length: n }, (x, i) => ['t' + i, 'wit'])]];
    return S.view(g, books, [], [], now).virtues.wit;
  };
  check('12 tasks give a virtue point', wit(11) === 0 && wit(12) === 1);
  check('a virtue ends at 3', wit(36) === 3 && wit(200) === 3);

  const open = (g, id) => { L.storyOf(g, LR).open = { scene: id, kind: 'road', seed: '1', answered: false }; return g; };
  const daily = streak => [{ id: 'd', title: 'Run', type: 'daily', streak: streak, done: false }];
  check('an ally needs a streak of 7', S.ally(open(fresh(), 'r1'), books, daily(6), now) === null &&
    S.ally(open(fresh(), 'r1'), books, daily(7), now) === 'Run');

  const play = (g, id) => S.choose(open(g, id), books, { choiceId: 'a', useSkill: true, useAlly: true, tasks: daily(9), now: now }).game;
  const last = g => L.storyOf(g, LR).choices[L.storyOf(g, LR).choices.length - 1];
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
  check('a failed condition leads to the stand-in scene', S.nextStep(fresh(), books).sceneId === 'alt');
  const met = fresh();
  L.storyOf(met, LR).memories = ['X'];
  check('a met one to the scene itself', S.nextStep(met, books).sceneId === 'r1');

  book.scenes[1].inputs = [{ key: 'name', maxLength: 5, default: 'Ash' }];
  const word = typed => (S.setWord(fresh(), books, { key: 'name', value: typed }).game.packs[0][1].story.words[0] || [])[1];
  check('a word is cut to its length', word('abcdefgh') === 'abcde' && word('   ') === 'Ash' && word('abcd\u{1F600}') === 'abcd');

  const bare = fresh();
  L.packOf(bare, LR).story = null;
  check('a pack that is on without a story waits for its files', S.canPlay(bare, book, LR) === 'noFiles');
}

// A picture that changed under its old name: the copy kept by an earlier version must not be shown.
async function changedPicture(){
  const kept = new Map([['lantern-art-v1', new Map([['story/art/art_shade_naysayer.webp', 'old']])]]);
  const answer = bytes => ({ ok: true, clone(){ return this; }, blob: async () => bytes });
  const before = [global.caches, global.fetch, URL.createObjectURL];
  let asked = 0;
  global.caches = {
    open: async n => { if (!kept.has(n)) kept.set(n, new Map()); const c = kept.get(n);
      return { match: async u => c.has(u) ? answer(c.get(u)) : undefined, put: async (u, a) => { c.set(u, await a.blob()); } }; },
    delete: async n => kept.delete(n)
  };
  global.fetch = async () => { asked++; return answer('new'); };
  URL.createObjectURL = bytes => bytes;
  check('a changed picture replaces the kept one', await S.art('art_shade_naysayer') === 'new' && asked === 1);
  check('... and the old copies are gone', !kept.has('lantern-art-v1') && kept.size === 1);
  [global.caches, global.fetch, URL.createObjectURL] = before;
}

// The pictures of the stage being played and of the next one are fetched before they are shown.
async function picturesAhead(book){
  const fresh = () => Object.assign(L.newGame(1767600000000, 'UTC', 'd1', 'g1'), { class: ['Mage', 0, 0] });
  const at = (walked, prologue = 3) => {
    const g = fresh();
    Object.assign(L.packOf(g, LR).story, { prologueWalked: prologue, walked: walked });
    return S.picturesAhead(g, { [LR]: book });
  };
  const road = book.stages.flatMap(s => s.scenes), start = n => road.indexOf(book.stages[n - 1].scenes[0]);
  const has = (list, ...names) => names.every(n => list.includes(n));
  const first = at(0, 0), five = at(start(5));
  const prologue = book.scenes.find(s => s.id === book.prologue[0]).picture;
  check('before the road: the prologue, then stage 1', first[0] === prologue && has(first, 'art_map_saga_01', 'art_shade_fogling') &&
    !first.includes('art_map_saga_02'), first);
  check('on the road: this stage first, then the next', five.indexOf('art_map_saga_05') === 0 && has(five, 'art_map_saga_06') &&
    !has(five, 'art_map_saga_04') && !has(five, 'art_map_saga_07'), five);
  const four = at(start(4)), hook = book.scenes.find(s => s.id === 's4_hook');
  check('with the Shades, their fall, and what the scenes give', has(four, hook.picture, 'art_item_ferry_key', book.shades.find(s => s.stage === 4).picture,
    book.shades.find(s => s.stage === 5).fallPicture), four);
  check('each picture once', new Set(four).size === four.length && four.every(Boolean), four);
  check('the last stage has no next, and after it nothing is left', has(at(start(12)), 'art_map_saga_12') && at(road.length).length === 0);
  const other = book.scenes.filter(s => s.otherwise && road.includes(s.id));
  check('also the scene for a hero who does not meet the condition', other.every(s => {
    const to = book.scenes.find(x => x.id === s.otherwise).picture;
    return !to || at(road.indexOf(s.id)).includes(to); }));
  check('no story, no pictures', S.picturesAhead(fresh(), {}).length === 0);

  const kept = new Map([['story/art/art_a.webp', 1]]), asked = [];
  let offline = false;
  const before = [global.caches, global.fetch, URL.createObjectURL];
  global.caches = { delete: async () => false, open: async () => ({ match: async u => kept.has(u) ? {} : undefined, put: async u => { kept.set(u, 1); } }) };
  global.fetch = async u => { asked.push(u); if (offline) throw new Error('offline'); return { ok: true, clone(){ return this; } }; };
  URL.createObjectURL = () => { throw new Error('nothing is shown yet'); };
  check('only what is missing is fetched, and kept', await S.keepArt(['art_a', 'art_b', 'art_c']) === true &&
    asked.join() === 'story/art/art_b.webp,story/art/art_c.webp' && kept.size === 3, asked);
  offline = true; asked.length = 0;
  check('without network it stops at the first one and says so', await S.keepArt(['art_d', 'art_e']) === false && asked.length === 1, asked);
  global.caches = undefined;
  check('without a cache it does nothing', await S.keepArt(['art_d']) === false && asked.length === 1, asked);
  [global.caches, global.fetch, URL.createObjectURL] = before;
}

(async () => {
  files();
  const book = await S.load(async p => json(p));
  await picturesAhead(book);
  check('the book has 3 prologue scenes and 12 stages', book.prologue.length === 3 && book.stages.length === 12);
  makingBooks();
  vectors({ [LR]: Object.assign({}, book, { content: 1 }) });   // the vectors are from content 1; the rise to 2: lantern-saga
  views({ [LR]: book });
  rules();
  await changedPicture();
  process.exit(failed ? 1 : 0);
})();
