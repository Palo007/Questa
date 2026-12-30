// lantern-gear.test.js -- hero and gear: the shared vectors (fixtures/lantern/gear.json) and the drawing.
// Run: node tests/lantern-gear.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path');
const L = require('../lantern.js');
const S = require('../lantern-story.js');
const R = require('./tools/packs-reference.js');   // only for the text of version 2

const root = path.join(__dirname, '..');
const json = p => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const vectors = json('tests/fixtures/lantern/gear.json');
const book = S.makeBook([json('story/en/gear.json'), json('story/en/shades.json')]);
const LR = L.LANTERN_ROAD, books = { [LR]: book };

let failed = 0;
function check(name, run){
  let problem = '';
  try { problem = run() || ''; } catch (e) { problem = e.stack; }
  if (problem) failed++;
  console.log((problem ? 'FAIL ' : 'PASS ') + name + (problem ? '\n    ' + problem : ''));
}
const same = (got, want) => JSON.stringify(got) === JSON.stringify(want) ? ''
  : 'got  ' + JSON.stringify(got) + '\n    want ' + JSON.stringify(want);
const each = (part, run) => { for (const c of vectors[part]) check(part + ': ' + (c.name === undefined ? c.text : c.name), () => run(c)); };
function parsed(object){
  const out = L.parse(object);
  if (out.result !== 'ok') throw new Error('vector game parses as ' + out.result);
  return out.game;
}
const rowsOf = shades => shades.map(([stage, fell]) =>
  ({ stage: stage, health: 10, carried: 0, vow: null, fellBy: fell ? 'x' : null }));
// The vectors are of version 1: their gear is that of The Lantern Road.
function gameOf(c){
  const game = L.newGame(0, 'UTC', 'dev', c.gameId || 'g1');
  game.saved = 0;
  game.hero = c.hero || [];
  L.packOf(game, LR).gear = c.gear || [];
  L.storyOf(game, LR).shades = rowsOf(c.shades || []);
  return game;
}

each('rank', c => same(L.rank(c.text).toString(16).padStart(16, '0'), c.hex));
each('offer', c => same(S.offer(gameOf({ gameId: c.gameId, gear: c.owned.map(id => [id, 'wit', 1, 0, 0]) }), book, LR, c.stage), c.expect));
each('bonus', c => same(S.gearBonus(gameOf(c), books, c.virtue), c.expect));
each('waiting', c => {
  const next = S.waitingPick(gameOf(c), books);
  return next && next.pack !== LR ? 'pack ' + next.pack : same(next && { stage: next.stage, offer: next.offer }, c.expect);
});

const STEPS = { pick: ['pick', 'itemId'], buy: ['buy', 'itemId'], attune: ['attune', 'itemId', 'virtue'],
  temper: ['temper', 'itemId'], wear: ['wear', 'slot', 'itemId'], look: ['setLook', 'key', 'value'] };
each('act', c => {
  const [step, ...names] = STEPS[c.op];
  const game = gameOf(c), before = JSON.stringify(game);
  const input = Object.assign({ now: c.now }, Object.fromEntries(names.map((n, i) => [n, c.args[i]])));
  const out = S[step](game, books, input).game;
  if (JSON.stringify(game) !== before) return 'the input game was changed';
  if (c.expect === null) return same(out, game);
  return same({ gear: L.packOf(out, LR).gear, hero: out.hero }, c.expect) || same(out.saved, c.now);
});

each('merge', c => same(L.canon(L.merge(parsed(c.own), parsed(c.other), c.mode)), L.canon(parsed(c.expect))));
each('replace', c => {
  // New in version 2: a new run, the time in on and active, the greatest epoch in the story.
  const want = parsed(c.expect);
  want.active[1] = L.packOf(want, LR).on[1] = c.now;
  Object.assign(L.storyOf(want, LR), { run: 1, epoch: Math.max(c.own.epoch, c.copy.epoch) });
  return same(L.canon(L.replaceGame(parsed(c.own), parsed(c.copy), c.now)), L.canon(want));
});
each('canon', c => same(L.canon(parsed(c.game)), R.canon(R.up(JSON.parse(c.text)))));
each('damaged', c => same(L.parse(c.game).result, 'damaged'));

check('a new game has no gear', () => {
  const game = L.newGame(0, 'UTC', 'dev', 'g1');
  return same([L.packOf(game, LR).gear, game.hero, S.worn(game, books), S.look(game)],
    [[], [], { hand: null, off: null, head: null, cloak: null }, { skin: 2, hair: 1, haircolor: 2, face: 1 }]);
});
check('prices', () => same(['buy', 'attune', 'temper', 'pick'].map(op => S.price(op)), [40, 20, 80, 0]));
check('the catalogue has 16 common items, one per slot and virtue, and 4 rare', () => {
  const common = book.gear.filter(x => !x.rare);
  return same([common.length, new Set(common.map(x => x.slot + '/' + x.virtue)).size, book.gear.length - common.length,
    new Set(book.gear.map(x => x.id)).size], [16, 16, 4, 20]);
});

// ---------------------------------------------------------------- a roll with gear

check('gear is inside the odds and the stored bonus', () => {
  const full = S.makeBook(json('story/files.json').files.map(f => f.path).filter(p => p.startsWith('story/en/'))
    .concat('story/en/gear.json').filter((p, i, a) => a.indexOf(p) === i).map(json));
  const scene = full.scenes.find(s => s.choices.some(c => c.roll));
  const choice = scene.choices.find(c => c.roll && !c.requires);
  const item = full.gear.find(x => !x.rare && x.virtue === choice.roll.virtue);
  const game = L.newGame(0, 'UTC', 'dev', 'g1');
  L.storyOf(game, LR).open = { scene: scene.id, kind: 'road', seed: '5', answered: false };
  const worn = JSON.parse(JSON.stringify(game)), all = { [LR]: full };
  L.packOf(worn, LR).gear = [[item.id, item.virtue, 1, 1, 0]];
  worn.hero = [[item.slot, item.id, 1]];
  const bare = S.odds(game, all, choice), with_ = S.odds(worn, all, choice);
  const out = S.choose(worn, all, { choiceId: choice.id, tasks: [], now: 2, device: 'UTC' }).game;
  return same([bare.gear, with_.gear, with_.bonus, L.storyOf(out, LR).choices[0].bonus], [0, 1, bare.bonus + 1, bare.bonus + 1]);
});

// ---------------------------------------------------------------- the drawing

const three = ['#111111', '#222222', '#333333'];
const table = keys => Object.fromEntries(keys.map(k => [k, three]));
const shape = (mark, fill) => ({ d: 'M' + mark + ' 0L1 1Z', f: fill || '#444444' });
const layer = n => ({ back: [shape(n)], front: [shape(n + 1)], trim: [shape(n + 2)], box: [1, 2, 3, 4] });
const art = () => ({ v: 1, size: [200, 250],
  colors: { skin: table(['1', '2', '3', '4', '5', '6']), haircolor: table(['1', '2', '3', '4', '5', '6']),
    virtue: Object.assign(table(['might', 'wit', 'grit', 'heart']), { grit: ['#aa0000', '#bb0000', '#cc0000'] }) },
  layers: { body: { front: [shape(1, 'skin0')] }, face1: { front: [shape(2)] }, face2: { front: [shape(3)] },
    hair1: { back: [shape(4, 'hair1')], front: [shape(5, 'hair0')] },
    hand_l_open: { front: [shape(50)] }, hand_l_fist: { front: [shape(51)] }, hand_r_open: { front: [shape(52)] },
    hand_r_fist: { front: [shape(53)] }, outfit_none: { front: [shape(6)] }, outfit_Mage: { front: [shape(7)] },
    margin_book: layer(60), hand_l_margin_book: { front: [shape(54)] },
    kettle_hammer: layer(10), barn_door_shield: layer(20), star_hat: layer(30),
    dusk_cloak: { back: [shape(40, 'v0')], front: [shape(41, 'v2')], trim: [{ d: 'M42 0', s: 'gold', w: 3, o: 0.5 }], box: [0, 0, 10, 10] } } });

const marks = svg => [...svg.matchAll(/ d="M(\d+) /g)].map(m => Number(m[1]));
const item = (id, level, virtue) => ({ id: id, level: level, virtue: virtue || 'might' });
const who = (worn, cls, look) => ({ cls: cls, worn: worn,
  look: Object.assign({ skin: 2, hair: 1, haircolor: 2, face: 1 }, look) });

check('the drawing has the order of section 5, each trim after its own front', () => {
  const worn = { cloak: item('dusk_cloak', 2, 'grit'), hand: item('kettle_hammer', 1), off: item('barn_door_shield', 2),
    head: item('star_hat', 1), };
  const svg = S.heroSvg(S.checkHeroArt(art()), who(worn, 'Mage'), 'Hero "<x>"', 'lt-hero');
  return same(marks(svg), [40, 4, 20, 10, 30, 1, 51, 53, 7, 41, 42, 2, 5, 31, 21, 22, 11]) ||
    (svg.startsWith('<svg class="lt-hero" viewBox="0 0 200 250" role="img" aria-label="Hero &quot;&lt;x&gt;&quot;"')
      ? '' : svg.slice(0, 200)) ||
    (svg.includes('fill="#aa0000"') && svg.includes('fill="#cc0000"') && svg.includes('stroke="gold" stroke-width="3"') &&
      svg.includes('opacity="0.5"') && !svg.includes('v0') && !svg.includes('skin0') && !svg.includes('hair0') ? '' : svg);
});
check('no class and no hair', () => same(marks(S.heroSvg(S.checkHeroArt(art()), who({}, null, { hair: 0, face: 2 }), 'a', 'c')),
  [1, 50, 52, 6, 3]));
check('a hand closes only round what is drawn in it', () => same(
  [{ hand: item('kettle_hammer', 1) }, { off: item('barn_door_shield', 1) }, { hand: item('moon_mirror', 1) }]
    .map(worn => marks(S.heroSvg(S.checkHeroArt(art()), who(worn, null), 'a', 'c')).filter(m => m >= 50)), [[50, 53], [51, 52], [50, 52]]));
check('an item with its own grip is held with it', () => same(
  marks(S.heroSvg(S.checkHeroArt(art()), who({ off: item('margin_book', 1) }, null), 'a', 'c')).filter(m => m >= 50 && m < 60), [54, 52]));
check('the head alone is cut out for the header', () => {
  const svg = S.heroSvg(S.checkHeroArt(art()), who({}, null), '', 'c', S.FACE_BOX);
  return svg.startsWith('<svg class="c" viewBox="44 6 112 112" aria-hidden="true"') ? '' : svg.slice(0, 200);
});
check('an item alone is cut to its box and hidden from a screen reader', () => {
  const svg = S.itemSvg(S.checkHeroArt(art()), item('kettle_hammer', 2), 'lt-item');
  return same(marks(svg), [10, 11, 12]) || (svg.includes('viewBox="1 2 3 4" aria-hidden="true"') ? '' : svg);
});
check('without the art there is no picture', () => same([S.heroSvg(null, who({}, null), 'a', 'c'),
  S.itemSvg(null, item('star_hat', 1), 'c'), S.itemSvg(S.checkHeroArt(art()), item('moon_mirror', 1), 'c')], ['', '', '']));
check('art with a bad path, colour, number or table is not used', () => {
  const bad = [a => { a.layers.body.front[0].d = 'M0 0"/><script>'; }, a => { a.layers.body.front[0].f = 'red" onload="x'; },
    a => { a.layers.body.front[0].o = '1"'; }, a => { a.colors.skin['2'] = ['#111111', '#222222', 'url(x)']; },
    a => { a.layers.star_hat.box = [0, 0, '1', 2]; }, a => { delete a.colors.virtue.wit; }, a => { a.v = 2; },
    a => { a.layers.body.front = {}; }, a => { delete a.layers.body.front[0].f; }];
  return same(bad.map(change => { const a = art(); change(a); return S.checkHeroArt(a); }), bad.map(() => null));
});

(async () => {
  const none = await S.loadHeroArt(async () => { throw new Error('not there'); });
  const there = await S.loadHeroArt(async p => p === 'story/hero-art.json' ? art() : null);
  check('the art file may be missing', () => same([none, there !== null], [null, true]));
  if (fs.existsSync(path.join(root, 'story/hero-art.json'))){
    check('the real hero-art.json is accepted', () => S.checkHeroArt(json('story/hero-art.json')) ? '' : 'refused');
    check('it has every face and hand', () => same([1, 2, 3, 4, 5, 6].map(n => 'face' + n).concat(['hand_l_open', 'hand_l_fist',
      'hand_r_open', 'hand_r_fist', 'hand_l_margin_book', 'hand_l_ferry_rope', 'hand_l_window_lantern', 'hand_l_moon_mirror',
      'hand_r_kettle_hammer', 'hand_r_question_staff', 'hand_r_first_promise', 'hand_r_porch_lute']).filter(n => !json('story/hero-art.json').layers[n]).concat(S.LOOKS.face.max), [6]));
  }
  console.log(failed ? failed + ' FAILED' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
