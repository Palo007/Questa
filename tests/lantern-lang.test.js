// Stories in other languages (CONTRACT-PACKAGES.md 1.6): the shared vectors, The Lantern Road's text files and
// the shown words and views. Run: node tests/lantern-lang.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path');
const L = require('../lantern.js'), S = require('../lantern-story.js'), P = require('../lantern-pack.js');

const root = path.join(__dirname, '..');
const bytes = p => new Uint8Array(fs.readFileSync(path.join(root, p)));
const json = p => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
let failed = 0;
function check(name, ok, detail){
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (ok || detail === undefined ? '' : ' -- ' + JSON.stringify(detail)));
  if (!ok) failed++;
}
const sample = name => P.check(bytes('tests/fixtures/lantern/samples/' + name), 1, null, async () => true);

async function vectors(){
  const v = json('tests/fixtures/lantern/packs-lang.json');
  check('the vectors have every part', ['pick', 'words', 'tasks', 'lay'].every(k => v[k].length > 0));
  for (const c of v.pick) check('pick: ' + c.name, P.pick(c.choice, c.device, c.has) === c.out);
  for (const c of v.words) check('words: ' + c.name, same(S.shownWords(c.saved, c.en, c.shown), c.out));
  for (const c of v.tasks) check('task title: ' + c.lang + ' ' + c.title, S.taskTitle(c.title, c.lang) === c.out);
  for (const c of v.lay){
    const got = await sample(c.file), texts = got.langs.get(c.lang), before = JSON.stringify(got.book);
    check('lay: ' + c.file, texts.get('manifest/title') === c.title && texts.get('manifest/summary') === c.summary &&
      same(P.lay(got.book, texts), c.book) && JSON.stringify(got.book) === before);
  }
}

// ---------------------------------------------------------------- The Lantern Road

// Every text of the story files under its key, written again here so that the app is not its own judge.
function english(){
  const parts = json('story/files.json').files.filter(f => f.path.startsWith('story/en/')).map(f => json(f.path));
  const all = k => [].concat(...parts.map(p => p[k] || []));
  const out = {};
  const put = (at, row, fields) => { for (const f of fields) if (row && row[f]) out[at + f] = row[f]; };
  put('book/', { title: (parts.find(p => p.title) || {}).title }, ['title']);
  for (const s of all('stages')) put('stages/' + s.number + '/', s, ['title', 'openingAlt']);
  for (const s of all('scenes')){
    const at = 'scenes/' + s.id + '/';
    put(at, s, ['title', 'text', 'pictureAlt']);
    for (const i of s.inputs || []) put(at + 'inputs/' + i.key + '/', i, ['prompt', 'default']);
    for (const c of s.choices){
      put(at + 'choices/' + c.id + '/', c, ['text', 'lockedHint']);
      for (const o of ['result', 'triumph', 'cost', 'setback']) put(at + 'choices/' + c.id + '/' + o + '/', c[o], ['text']);
    }
  }
  for (const [name, fields] of [['classes', ['line', 'fit', 'skill']], ['items', ['name', 'text']], ['memories', ['line']],
    ['finds', ['text']], ['gear', ['name', 'text']]]) for (const x of all(name)) put(name + '/' + x.id + '/', x, fields);
  for (const s of all('shades')) put('shades/' + s.stage + '/', s, ['name', 'pictureAlt', 'arrives', 'falls', 'fallPictureAlt']);
  for (const s of all('scenes')) (s.also || []).forEach((a, i) => put('scenes/' + s.id + '/also/' + i + '/', a, ['text']));
  parts.flatMap(p => p.progress || []).forEach((p, i) => put('progress/' + i + '/', p, ['pictureAlt']));
  put('finder/', (parts.find(p => p.finder) || {}).finder, ['pictureAlt', 'line']);
  all('titles').forEach((t, i) => put('titles/' + i + '/', t, ['title']));
  all('kept').forEach((k, i) => put('kept/' + i + '/', k, ['label']));
  return out;
}

async function road(){
  const files = json('story/files.json').files.map(f => f.path);
  const book = await S.load(json);
  const langFiles = files.filter(p => /^story\/(?!en\/)[a-z]{2}\/text\.json$/.test(p));
  // A damaged or incomplete file must not be released: the app would just stay English.
  for (const p of langFiles){
    const tree = P.parseJson(bytes(p));
    check(p + ' fits The Lantern Road', tree !== undefined && P.checkTexts(tree, book) !== null);
  }
  const list = fs.readFileSync(path.join(root, 'sw.js'), 'utf8').match(/const LANGS = \[(.*?)\];[\s\S]*?\[("files".*?)\]/);
  const cached = JSON.parse('[' + list[2] + ']').concat(JSON.parse('[' + list[1] + ']').map(l => l + '/text'))
    .map(n => 'story/' + n + '.json');
  const listed = files.filter(p => p.endsWith('.json')).concat('story/files.json');
  check('sw.js caches the listed story files', same(cached.sort(), listed.sort()), { cached: cached, listed: listed });

  const texts = english();
  for (const k of Object.keys(texts)) texts[k] = 'SK ' + texts[k];
  const good = { v: 1, texts: texts };
  const map = P.checkTexts(good, book);
  check('a full translation of The Lantern Road fits', map !== null && map.size === Object.keys(texts).length);
  const laid = map && P.lay(book, map);
  check('... and is laid over every scene and class', !!laid && laid.scenes.every(s => s.text.startsWith('SK ')) &&
    laid.classes.every(c => c.line.startsWith('SK ')) && !book.scenes[0].text.startsWith('SK '));
  const short = Object.assign({}, texts);
  delete short[Object.keys(short)[5]];
  check('one text less, one more, another version: no', [{ v: 1, texts: short }, { v: 1, texts: Object.assign({ 'manifest/title': 'x' }, texts) },
    { v: 2, texts: texts }].every(t => P.checkTexts(t, book) === null));

  const fetch = more => p => p === 'story/files.json' ? { files: [{ path: 'story/sk/text.json' }, { path: 'story/cs/text.json' },
    { path: 'story/de/text.json' }] } : more(p);
  const warn = console.warn;
  console.warn = () => {};
  const loaded = await S.loadTexts(fetch(p => {
    if (p === 'story/de/text.json') throw new Error('not there');
    return p === 'story/sk/text.json' ? good : { v: 1, texts: short };
  }), book);
  console.warn = warn;
  check('loadTexts: the good one only', [...loaded.keys()].join() === 'sk');
  check('no language file, no languages', (await S.loadTexts(json, book)).size === langFiles.length);
}

// ---------------------------------------------------------------- words and views

async function play(){
  const got = await sample('good-moss-sk.questapack');
  const english = S.makeBook([got.book], 2), laid = P.lay(english, got.langs.get('sk'));
  const books = { moss: english }, screen = { books: { moss: laid }, lang: 'sk' };
  const now = Date.UTC(2026, 11, 26, 12);
  const game = L.activate(L.install(L.newGame(now, 'UTC', 'd1', 'g1'), 'moss', 1, 'Moss Stairs', 'A', 2, now), 'moss', now);
  check('the game has the story', L.activePack(game) === 'moss' && !!L.storyOf(game, 'moss'));
  const field = [].concat(...english.scenes.map(s => s.inputs))[0];
  const said = [].concat(...laid.scenes.map(s => s.inputs))[0];
  check('the sample has a word with another default', !!field && !!said && said.default !== field.default);
  const see = (g, s) => S.view(g, books, [], [], now, 'd1', s);
  const sk = see(game, screen), en = see(game);
  check('view: the default word of the language', sk.words[field.key] === said.default && en.words[field.key] === field.default, sk.words);
  check('view: an English screen is as without one', same(see(game, { books: books, lang: 'en' }), en));

  const saved = (input, s) => L.storyOf(S.setWord(game, books, { key: field.key, value: input }, s).game, 'moss').words;
  for (const [name, input, want] of [['empty', '', field.default], ['the shown default', ' ' + said.default + ' ', field.default],
    ['an own word', 'Spoon', 'Spoon']]){
    check('setWord: ' + name, same(saved(input, screen), [[field.key, want]]), saved(input, screen));
  }
  {
    // Two scenes ask for the same word, each with its own default.
    const twice = structuredClone(english), saidTwice = structuredClone(laid);
    const add = (book, word) => { const s = book.scenes.find(x => !x.inputs.length); s.inputs = [Object.assign({}, field, { default: word })]; };
    add(twice, 'a tin spoon'); add(saidTwice, 'plechová lyžička');
    const g = structuredClone(game);
    L.storyOf(g, 'moss').words = [[field.key, 'a tin spoon']];
    const v = S.view(g, { moss: twice }, [], [], now, 'd1', { books: { moss: saidTwice }, lang: 'sk' });
    check('words: the default of the second scene is shown in Slovak', v.words[field.key] === 'plechová lyžička', v.words);
  }
  check('setWord without a screen keeps what was typed', same(saved(said.default), [[field.key, said.default]]));

  // Through the first scene that asks for a word.
  const at = structuredClone(game), story = L.storyOf(at, 'moss');
  const scene = english.scenes.find(s => s.inputs.length), shownScene = laid.scenes.find(s => s.id === scene.id);
  story.open = { scene: scene.id, kind: 'prologue', seed: '1', answered: false };
  const open = see(at, screen).scene;
  check('view: the open scene is shown in Slovak', open.scene.id === scene.id && open.scene.title !== scene.title &&
    open.choices[0].choice.text !== scene.choices[0].text);
  const choice = scene.choices.find(c => !c.requires);
  const done = S.choose(at, books, { choiceId: choice.id, inputs: { [field.key]: said.default }, tasks: [], now: now }, screen).game;
  check('choose: the shown default is saved as the English one', L.storyOf(done, 'moss').words.some(w => w[0] === field.key && w[1] === field.default));
  const result = see(done, screen);
  check('view: result and chronicle in Slovak', result.scene.result.choiceText !== see(done).scene.result.choiceText &&
    result.chronicle[0].title !== see(done).chronicle[0].title && shownScene.title !== scene.title);

  const won = structuredClone(game), kept = L.storyOf(won, 'moss'), pack = L.packOf(won, 'moss');
  kept.prologueWalked = english.prologue.length;
  won.class = [english.classes[0].id, 0, 0];
  kept.shades = [{ stage: 1, health: 5, fellBy: 'A task', vow: null }];
  pack.gear = [[english.gear[0].id, english.gear[0].virtue, 1, now, 0]];
  if (english.finds.length) pack.finds = [[L.dayOf(now, 'UTC', 'd1'), english.finds[0].id]];
  const w = see(won, screen), e = see(won);
  check('view: stage, Shade, fallen, gear and shop in Slovak', w.next.stage.title !== e.next.stage.title &&
    w.shade.name !== e.shade.name && w.shade.text.includes('„Úloha“') === e.shade.text.includes('“A task”') &&
    w.fallen[0].name !== e.fallen[0].name && w.gear.owned[0].name !== e.gear.owned[0].name &&
    w.gear.shop.length > 0 && w.gear.shop[0].text !== e.gear.shop[0].text, [w.shade, w.fallen, w.gear.owned]);
  check('view: finds in Slovak', !english.finds.length || w.finds[0].text !== e.finds[0].text && w.today.find !== e.today.find, w.finds);
  check('view: the game and the numbers are the same', same([w.embers, w.virtues, w.next.sceneId, w.shade.health],
    [e.embers, e.virtues, e.next.sceneId, e.shade.health]));

  const struck = structuredClone(game), day = L.dayOf(now, 'UTC', 'd1');
  struck.strikes = [[day, '', [[1, 'd1', 0]]], [day, 'gone', [[1, 'd1', 0]]]];
  const titles = s => see(struck, s).today.strikes.map(x => x.title).sort();
  check('the fixed task titles', same(titles(screen), ['Úloha', 'Všetky denné úlohy dňa'].sort()) &&
    same(titles(), ['A task', 'Every daily of the day'].sort()), [titles(screen), titles()]);
  check('... in the language of the screens, not of the story', same(titles({ books: screen.books, lang: 'en', wording: 'sk' }), titles(screen)));
  const mine = S.view(struck, books, [{ id: 'gone', title: 'A task', type: 'todo' }], [], now, 'd1', screen).today.strikes;
  check('a task the user typed is not changed', mine.some(x => x.task === 'gone' && x.title === 'A task'), mine);
}

(async () => {
  await vectors();
  await road();
  await play();
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log('[FAIL] threw ' + e.stack); process.exit(1); });
