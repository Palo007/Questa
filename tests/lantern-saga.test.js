// The full saga, content 2 (CONTRACT-SAGA.md): the shared vectors, the ward in a stored roll, an old finished game
// that goes on, the closed package check, the texts of other languages and a play of the real book to its end.
// Run: node tests/lantern-saga.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os'), cp = require('child_process');
const L = require('../lantern.js'), S = require('../lantern-story.js'), P = require('../lantern-pack.js');

const root = path.join(__dirname, '..');
const json = p => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const LR = L.LANTERN_ROAD, NOW = 1800446400000, DAY = 86400000;
let failed = 0;
async function check(name, fn){
  let problem;
  try { problem = await fn(); } catch (e) { problem = e.stack; }
  if (problem) failed++;
  console.log((problem ? '[FAIL] ' : '[PASS] ') + name + (problem ? ' -- ' + problem : ''));
}
const text = JSON.stringify;
const differ = (got, want) => text(got) === text(want) ? '' : 'got ' + text(got) + ' want ' + text(want);
const without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const tale = g => L.storyOf(g, LR);
const reread = g => {
  const got = L.parse(L.canon(g));
  if (got.result !== 'ok') throw new Error('the game does not parse: ' + got.result);
  return got.game;
};

const SAGA = json('tests/fixtures/lantern/story-saga.json');
const FN = {
  ward: (book, i) => S.ward(book, i.scene, i.words),
  also: (book, i) => S.also(book.scenes.find(s => s.id === i.scene), { cls: null, virtues: {}, memories: i.memories, items: i.items }),
  helpers: (book, i) => S.helpers(i.rows, i.titles),
  progress: (book, i) => S.progress(book, i.done),
  played: (book, i) => L.played({ packs: [[i.pack, { story: { run: i.run } }]], strikes: i.strikes }, i.pack),
  finder: (book, i) => S.finder(book, i.memories, i.stage),
  title: (book, i) => S.title(book, i.choices.map(([scene, choice]) => ({ scene, choice }))),
};

async function vectors(){
  await check('the vectors are there', () => SAGA.cases.length >= 32 ? '' : 'only ' + SAGA.cases.length);
  for (const c of SAGA.cases) await check(c.fn + ': ' + c.name, () => differ(FN[c.fn](S.makeBook([SAGA.book], 2), c.in), c.out));
}

async function wardRolls(){
  const raw = structuredClone(SAGA.book), out = { text: 'R' };
  for (const s of raw.scenes) s.choices = [{ id: 'a', text: 'A', roll: { virtue: 'wit', target: 8 }, triumph: out, cost: out, setback: out }];
  const books = { [LR]: S.makeBook([raw], 2) };
  const roll = (scene, kind, words) => {
    const g = L.newGame(NOW, 'UTC', 'd1', 'g1');
    g.class = ['Mage', 0, 0];
    Object.assign(tale(g), { open: { scene, kind, seed: '1', answered: false }, words });
    const shown = S.odds(g, books, books[LR].scenes.find(s => s.id === scene).choices[0]);
    const after = tale(S.choose(g, books, { choiceId: 'a', now: NOW }).game).choices[0];
    return { shown, record: after };
  };
  const said = [['wardThen', 'I start']];
  await check('with the ward: +1 in the bonus, in both odds and in the stored roll', () => {
    const a = roll('b2', 'road', said), b = roll('b2', 'road', []);
    return differ([a.shown.ward, a.shown.bonus, a.record.bonus], [1, b.shown.bonus + 1, b.record.bonus + 1]) ||
      differ([a.shown.odds, a.shown.oddsWithSkill], [L.odds(8, b.shown.bonus + 1), L.odds(8, b.shown.bonus + 3)]) ||
      differ([a.record.tier, b.shown.ward], [L.tier(a.record.dice[0] + a.record.dice[1] + a.record.bonus, 8), 0]);
  });
  await check('also in the scene that stands in, not in another stage, prologue or extra', () => differ(
    [['b1x', 'road'], ['a1', 'road'], ['c1', 'road'], ['p1', 'prologue'], ['x1', 'comeback']]
      .map(([s, k]) => { const r = roll(s, k, said), plain = roll(s, k, []); return [r.shown.ward, r.record.bonus - plain.record.bonus]; }),
    [[1, 1], [0, 0], [0, 0], [0, 0], [0, 0]]));
}

// ---------------------------------------------------------------- a random play

function random(seed){
  let x = seed;
  return n => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return Math.floor(x / 65536) % n; };
}
const TASKS = Array.from({ length: 9 }, (x, i) => ({ id: 't' + i, title: 'Task ' + i, type: i % 2 ? 'habit' : 'daily', streak: i, done: false }));

// A day of nine tasks, three taps each: sparks and enough strikes.
function workDay(p){
  p.now += DAY;
  const events = Array.from({ length: 27 }, (x, i) => ({ uid: 'u' + p.now + '-' + i, at: p.now + i, kind: 'habitTap', task: 't' + i % 9, dir: 1,
    type: null, title: 'Task ' + i % 9, streak: null, value: null, logOnly: false, late: false }));
  p.game = L.count(p.game, Object.assign({ events, history: [], now: p.now + 60000, zone: 'UTC', pausedDays: [], pausedNow: false,
    virtueOf: { t0: 'might', t1: 'wit', t2: 'grit', t3: 'heart' }, random: [String(p.now)], fullLantern: null, fitShade: false },
    S.countParts(p.game, p.books))).game;
}

const texts = v => [v.scene && [v.scene.scene.title, v.scene.scene.text, v.scene.also, v.scene.choices.map(c => c.choice.text),
  v.scene.result && v.scene.result.outcome.text], v.shade && [v.shade.name, v.shade.text], v.chronicle, v.fallen, v.finds.map(f => f.text), v.summary];

function playToEnd(p, pick, screen){
  const seen = [];
  const see = () => {
    const v = S.view(p.game, p.books, TASKS, [], p.now, 'UTC', screen), said = text(texts(v));
    if (/\{\w+\}|undefined/.test(said)) throw new Error('an open brace: ' + /.{0,60}(\{\w+\}|undefined)/.exec(said)[0]);
    return v;
  };
  for (let i = 0; i < 600; i++){
    const next = S.nextStep(p.game, p.books), input = { now: p.now, seed: String(pick(1e6)), history: [], zone: 'UTC', fitShade: false, tasks: TASKS, device: 'UTC' };
    if (next.type === 'roadGoesOn') return seen;
    if (next.type === 'none') throw new Error('cannot be played: ' + next.why);
    if (next.type === 'chooseClass'){ p.game = S.chooseClass(p.game, p.books, { classId: ['Warrior', 'Mage', 'Ranger', 'Bard'][pick(4)] }).game; continue; }
    if (next.guarded || L.balance(p.game) < 1){ workDay(p); continue; }
    p.game = reread(S.openNext(p.game, p.books, input).game);
    const free = see().scene.choices.filter(c => !c.locked);
    if (!free.length) throw new Error('dead end in ' + next.sceneId);
    const choice = free[pick(free.length)].choice;
    const inputs = Object.fromEntries(p.books[LR].scenes.find(s => s.id === next.sceneId).inputs.map(f => [f.key, pick(2) ? 'My word' : '']));
    p.game = S.choose(p.game, p.books, Object.assign({}, input, { choiceId: choice.id, inputs, useSkill: !!pick(2), useAlly: false })).game;
    seen.push(next.sceneId);
    see();
    p.game = reread(S.finish(p.game, p.books, input).game);
    const waiting = S.waitingPick(p.game, p.books);
    if (waiting) p.game = S.pick(p.game, p.books, { itemId: waiting.offer[pick(waiting.offer.length)], now: p.now }).game;
  }
  throw new Error('no end');
}

// The book as content 1 had it: the first five stages.
const oldBook = book => Object.assign({}, book, { content: 1, stages: book.stages.slice(0, 5) });
function oldGame(book, seed){
  const p = { game: L.newGame(NOW, 'UTC', 'd1', 'g' + seed), books: { [LR]: oldBook(book) }, now: NOW }, pick = random(seed);
  playToEnd(p, pick, null);
  p.game = reread(p.game);
  return { p, pick };
}

async function goesOn(book){
  const { p } = oldGame(book, 5);
  const before = p.game, was = tale(before), length = book.stages.slice(0, 5).flatMap(s => s.scenes).length;
  await check('an old game has walked all scenes of stages 1 to 5, content 1', () =>
    differ([was.walked, was.content, S.nextStep(before, p.books).type, before.v], [length, 1, 'roadGoesOn', 2]) ||
    (was.memories.length && L.packOf(before, LR).gear.length === 5 && L.packOf(before, LR).finds.length && before.strikes.length ? '' : 'too little to keep'));
  const books = { [LR]: book };
  await check('it goes on with s6_inn; looking at it changes nothing', () => {
    const kept = L.canon(before), v = S.view(before, books, TASKS, [], p.now, 'UTC');
    return differ([v.next.type, v.next.sceneId, v.next.stage.number, v.next.numberInStage, v.next.guarded], ['road', 's6_inn', 6, 1, false]) ||
      differ(L.canon(before), kept);
  });
  const KEPT = ['memories', 'items', 'words', 'choices', 'walked', 'prologueWalked', 'run', 'epoch'];
  const same = after => differ(KEPT.map(k => tale(after)[k]), KEPT.map(k => was[k])) ||
    differ(tale(after).shades.filter(s => s.stage < 6), was.shades) ||
    differ(without(L.packOf(after, LR), ['story']), without(L.packOf(before, LR), ['story'])) ||
    differ(without(after, ['packs', 'saved']), without(before, ['packs', 'saved']));
  const input = { now: p.now, seed: '7', history: [], zone: 'UTC', fitShade: false };
  await check('the Shade of stage 6 stands, and nothing else changes; the content stays 1 until a scene is opened', () => {
    const after = reread(S.startShade(before, books, input).game);
    return same(after) || differ([tale(after).shades.map(s => s.stage), tale(after).content, L.balance(after)], [[1, 2, 3, 4, 5, 6], 1, L.balance(before)]);
  });
  await check('opening it costs one spark and raises the content to 2', () => {
    const p2 = { game: before, books, now: p.now };
    if (L.balance(before) < 1) workDay(p2);
    const start = p2.game, after = reread(S.openNext(start, books, input).game);
    return differ([tale(after).content, tale(after).open.scene, L.balance(after)], [2, 's6_inn', L.balance(start) - 1]) ||
      differ(KEPT.map(k => tale(after)[k]), KEPT.map(k => was[k])) || differ(L.packOf(after, LR).gear, L.packOf(before, LR).gear) ||
      differ(after.strikes, start.strikes) || differ(S.canPlay(after, oldBook(book), LR), 'update');
  });
}

async function versionOne(){
  const fixture = json('tests/fixtures/lantern/canon.json').cases.map(c => c.in.game).find(g => g && g.v === 1 && g.content === 1);
  await check('a game of version 1 knows content 1 only, whatever the story has', () =>
    differ([L.CONTENT, L.parse(text(fixture)).result, L.parse(text(Object.assign({}, fixture, { content: 2 }))).result], [2, 'ok', 'newer']));
}

// ---------------------------------------------------------------- packages stay as they are

async function packages(){
  const sample = new Uint8Array(fs.readFileSync(path.join(root, 'tests/fixtures/lantern/samples/good-moss.questapack')));
  const tryWith = async patch => {
    const files = new Map(P.readZip(sample)), read = p => JSON.parse(new TextDecoder().decode(files.get(p)));
    const put = (p, v) => files.set(p, new TextEncoder().encode(text(v)));
    const book = read('en/book.json'), manifest = read('manifest.json');
    patch(book);
    put('en/book.json', book);
    const row = manifest.files.find(f => f.path === 'en/book.json'), data = files.get('en/book.json');
    Object.assign(row, { size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') });
    put('manifest.json', manifest);
    try { await P.check(new Uint8Array(Buffer.concat(P.writeZip([...files]))), 1, null, async () => true); return 'ok'; } catch (e) { return e.code; }
  };
  await check('a package without the new fields is taken', async () => differ(await tryWith(() => {}), 'ok'));
  const memory = { id: 'M', line: 'L' }, find = { id: 'f', text: 'T' };
  await check('... also with a memory and a find', async () => differ(await tryWith(b => { b.memories = [memory]; b.finds = [find]; }), 'ok'));
  const cond = { memory: 'x' }, field = { key: 'k', prompt: 'P', default: 'D' };
  for (const [name, patch] of Object.entries({
    fallPicture: b => { b.shades[0].fallPicture = 'moss_king'; }, fallPictureAlt: b => { b.shades[0].fallPictureAlt = 'A'; },
    'memory picture': b => { b.memories = [Object.assign({ picture: 'moss_king' }, memory)]; },
    'find picture': b => { b.finds = [Object.assign({ picture: 'moss_king' }, find)]; },
    opening: b => { b.stages[0].opening = 'moss_gate'; }, openingAlt: b => { b.stages[0].openingAlt = 'A'; },
    ward: b => { b.stages[0].ward = 'k'; }, pick: b => { b.scenes[0].inputs = [Object.assign({ pick: 'habits' }, field)]; },
    also: b => { b.scenes[0].also = [{ requires: cond, text: 'T' }]; }, show: b => { b.scenes[0].show = 'items'; },
    progress: b => { b.progress = [{ at: 0, picture: 'moss_gate', pictureAlt: 'A' }]; },
    finder: b => { b.finder = { memory: 'M', stage: 1, picture: 'moss_gate', pictureAlt: 'A', line: 'L' }; },
    titles: b => { b.titles = [{ scene: 'p1', choice: 'brush', title: 'T' }]; },
  })) await check('a package with ' + name + ' is refused', async () => differ(await tryWith(patch), 'E_SHAPE'));
}

// ---------------------------------------------------------------- texts and the real book

async function languages(book){
  const slovak = P.checkTexts(json('story/sk/text.json'), book);
  await check('the Slovak file has every new text and is laid over the book', () => {
    if (!slovak) return 'does not fit';
    const laid = P.lay(book, slovak), said = k => slovak.get(k);
    const inn = b => b.scenes.find(s => s.id === 's6_inn').also[0].text;
    return differ([laid.stages[5].openingAlt, inn(laid), laid.shades.find(s => s.stage === 6).fallPictureAlt, laid.progress[1].pictureAlt,
      laid.finder.line, laid.finder.pictureAlt, laid.titles[3].title],
    ['stages/6/openingAlt', 'scenes/s6_inn/also/0/text', 'shades/6/fallPictureAlt', 'progress/1/pictureAlt', 'finder/line', 'finder/pictureAlt', 'titles/3/title'].map(said)) ||
      (inn(laid) !== inn(book) && laid.titles[3].title !== book.titles[3].title && laid.finder.line !== book.finder.line ? '' : 'still English');
  });
  await check('one new text less or too long: the file is not taken', () => {
    const tree = json('story/sk/text.json');
    const bad = [['openingAlt', 'stages/6/openingAlt', 300], ['also', 'scenes/s6_inn/also/0/text', 600], ['line', 'finder/line', 300], ['title', 'titles/0/title', 80]];
    return bad.flatMap(([name, key, max]) => {
      const less = structuredClone(tree), long = structuredClone(tree), full = structuredClone(tree);
      delete less.texts[key];
      long.texts[key] = 'x'.repeat(max + 1);
      full.texts[key] = 'x'.repeat(max);
      return [P.checkTexts(less, book) === null, P.checkTexts(long, book) === null, P.checkTexts(full, book) !== null].every(Boolean) ? [] : [name];
    }).join();
  });
  const py = ['python3', 'python', 'py'].find(p => cp.spawnSync(p, ['-c', 'import sys']).status === 0);
  if (!py) console.log('[SKIP] no python interpreter: storytext.py not run');
  else await check('storytext.py lists the same keys', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'questa-saga-')), file = path.join(dir, 'w.json');
    try {
      const r = cp.spawnSync(py, ['-B', path.join(root, 'tools/storytext.py'), 'out', path.join(root, 'story'), 'sk', file], { encoding: 'utf8' });
      if (r.status !== 0) return r.stdout + r.stderr;
      return differ(JSON.parse(fs.readFileSync(file, 'utf8')).rows.map(x => x.key).sort(), [...slovak.keys()].sort());
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  return slovak;
}

async function realBook(book){
  const twice = list => list.filter((x, i) => list.indexOf(x) !== i);
  const road = book.stages.flatMap(s => s.scenes), byId = new Map(book.scenes.map(s => [s.id, s]));
  await check('every id once', () => ['scenes', 'items', 'memories', 'finds', 'gear', 'classes'].flatMap(k => twice(book[k].map(x => x.id))).concat(twice(road),
    book.scenes.flatMap(s => twice(s.choices.map(c => c.id)).concat(twice(s.inputs.map(i => i.key))))).join());
  await check('every scene can be reached, every named one exists', () => {
    const start = [...book.prologue, ...road, book.comeback, book.welcomeBack, book.roadGoesOn];
    const all = start.concat(road.map(id => byId.get(id) && byId.get(id).otherwise).filter(Boolean));
    return differ([...new Set(all)].sort(), book.scenes.map(s => s.id).sort());
  });
  await check('exactly one Shade a stage, stages 1 to 12 in order', () => differ([book.stages.map(s => s.number), book.shades.map(s => s.stage).sort((a, b) => a - b)],
    [1, 2].map(() => Array.from({ length: 12 }, (x, i) => i + 1))));
  await check('every named picture is there, and is in the list', () => {
    const names = [...book.scenes, ...book.items, ...book.memories, ...book.shades, ...book.finds, ...book.progress, book.finder].map(x => x.picture)
      .concat(book.shades.map(s => s.fallPicture), book.stages.map(s => s.opening)).filter(Boolean);
    const listed = new Set(json('story/files.json').files.map(f => f.path));
    return names.filter(n => !fs.existsSync(path.join(root, 'story/art', n + '.webp')) || !listed.has('story/art/' + n + '.webp')).join() ||
      (book.stages.every(s => s.opening && s.openingAlt) && book.shades.every(s => s.fallPicture && s.fallPictureAlt) &&
       book.memories.every(m => m.picture) && book.finds.every(f => f.picture) ? '' : 'a picture is not named');
  });
  await check('memories, items, words and title scenes that are named exist', () => {
    const memories = new Set(book.memories.map(m => m.id)), items = new Set(book.items.map(i => i.id)), out = [];
    const outcomes = c => [c.result, c.triumph, c.cost, c.setback].filter(Boolean);
    for (const s of book.scenes){
      for (const c of [s.requires, ...s.choices.map(x => x.requires), ...s.also.map(a => a.requires)].filter(Boolean)){
        for (const m of [c.memory, c.notMemory]) if (m !== null && !memories.has(m)) out.push(s.id + ' ' + m);
        if (c.item !== null && !items.has(c.item)) out.push(s.id + ' ' + c.item);
      }
      for (const o of s.choices.flatMap(outcomes)) out.push(...o.memories.filter(m => !memories.has(m)), ...o.items.filter(i => !items.has(i)));
      if (![null, 'items', 'helpers', 'chronicle'].includes(s.show)) out.push(s.id + ' ' + s.show);
      for (const i of s.inputs) if (![null, 'habits', 'rewards'].includes(i.pick)) out.push(s.id + ' ' + i.pick);
    }
    const keys = new Set(book.scenes.flatMap(s => s.inputs.map(i => i.key)));
    out.push(...book.stages.map(s => s.ward).filter(w => w !== null && !keys.has(w)));
    out.push(...book.titles.filter(t => !byId.has(t.scene) || !byId.get(t.scene).choices.some(c => c.id === t.choice)).map(t => t.title));
    if (!memories.has(book.finder.memory)) out.push('finder');
    return out.concat(book.progress[0].at === 0 && book.progress.every((p, i, all) => !i || p.at > all[i - 1].at) ? [] : ['progress']).join();
  });
  // Two scenes of content 1 offer rolls and one choice with a condition. A roll is always free to take: no dead end there.
  const OLD = ['s3_later', 's5_rope'];
  await check('no roll without a free choice beside it', () => differ(book.scenes.filter(s => s.choices.some(c => c.roll) &&
    !s.choices.some(c => !c.roll && !c.requires)).map(s => s.id), OLD));
  await check('no addition depends on what a choice of its own scene gives', () => book.scenes.filter(s => {
    const given = s.choices.flatMap(c => [c.result, c.triumph, c.cost, c.setback]).filter(Boolean).flatMap(o => o.memories.concat(o.items));
    return s.also.some(a => given.some(x => [a.requires.memory, a.requires.notMemory, a.requires.item].includes(x)));
  }).map(s => s.id).join());
}

async function wholeRoad(book, slovak){
  for (const [lang, screen] of [['English', null], ['Slovak', { books: { [LR]: P.lay(book, slovak) }, lang: 'sk' }]]){
    for (const seed of [1, 2, 3, 4, 5]){
      await check('from an old finished game to the end, ' + lang + ' ' + seed, () => {
        const { p, pick } = oldGame(book, seed);
        p.books = { [LR]: book };
        const seen = playToEnd(p, pick, screen), story = tale(p.game), v = S.view(p.game, p.books, TASKS, [], p.now, 'UTC', screen);
        const titles = (screen ? screen.books[LR] : book).titles.map(t => t.title);
        return differ([seen[0], story.walked, story.content, v.fallen.length, v.summary.fallen, v.next.type],
          ['s6_inn', book.stages.flatMap(s => s.scenes).length, 2, 12, 12, 'roadGoesOn']) ||
          (titles.includes(v.summary.title) ? '' : 'title ' + v.summary.title) ||
          differ(v.summary.kept.map(row => row.words.length), [1, 3, 1]) ||
          differ(v.summary.kept.map(row => row.label), (screen ? screen.books[LR] : book).kept.map(row => row.label)) ||
          (v.village && v.fallen.every(f => f.picture && f.pictureAlt) ? '' : 'no pictures');
      });
    }
  }
}

(async () => {
  await vectors();
  await wardRolls();
  const book = await S.load(async p => json(p));
  await goesOn(book);
  await versionOne();
  await packages();
  const slovak = await languages(book);
  await realBook(book);
  if (slovak) await wholeRoad(book, slovak);
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
