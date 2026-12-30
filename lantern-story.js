// lantern-story.js - the story steps of The Lantern Road and of story packages (no DOM, no storage)
// build: v2026.12.30-1213   (the version stamp; sw.js refuses another one)
var LanternStory = (function(){   // var: after a failed load typeof LanternStory is still safe
  const L = typeof Lantern !== 'undefined' ? Lantern : require('./lantern.js');

  const VIRTUES = ['might', 'wit', 'grit', 'heart'];
  const TIERS = ['triumph', 'cost', 'setback'];
  const SKILL_BONUS = 2, ALLY_BONUS = 1, STREAK_DAYS = 7, VIRTUE_MAX = 3, PER_POINT = 12, CLASS_START = 2;
  const EMBER_AT = [1, 4, 7], DAILY_CAP = 3, FIND_AT = 3, FED_BY_SHOWN = 3;
  const LANTERN_TITLE = 'Every daily of the day';
  // Pictures are kept by name. When one changes under its name: raise the number here and add the old name to OLD_ART.
  const ART_CACHE = 'lantern-art-v2', OLD_ART = ['lantern-art-v1'];
  // The titles the game itself writes into a saved game, as another language shows them (1.6).
  const FIXED_TITLES = new Map([['sk', new Map([[LANTERN_TITLE, 'Všetky denné úlohy dňa'], ['A task', 'Úloha']])]]);

  const clone = v => JSON.parse(JSON.stringify(v));
  const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const sum = list => list.reduce((a, b) => a + b, 0);

  // ---------------------------------------------------------------- the book

  // [type, default]; no default = the field must be there.
  const str = ['string'], optStr = ['string?', null], int = ['int'];
  const listOf = (type, def) => [[type], def];
  const SHAPES = {
    Condition: { cls: optStr, memory: optStr, notMemory: optStr, item: optStr, virtue: optStr, min: ['int', 0] },
    Outcome: { text: str, memories: listOf('string', []), items: listOf('string', []) },
    Roll: { virtue: str, target: int },
    Choice: { id: str, text: str, requires: ['Condition?', null], lockedHint: optStr, roll: ['Roll?', null],
      result: ['Outcome?', null], triumph: ['Outcome?', null], cost: ['Outcome?', null], setback: ['Outcome?', null],
      leans: optStr },
    NameInput: { key: str, prompt: str, default: str, maxLength: ['int', 40], pick: optStr },
    Also: { requires: ['Condition'], text: str },
    Scene: { id: str, title: str, text: str, picture: optStr, pictureAlt: optStr, inputs: listOf('NameInput', []),
      requires: ['Condition?', null], otherwise: optStr, choices: listOf('Choice'), also: listOf('Also', []), show: optStr },
    Stage: { number: int, title: str, scenes: listOf('string'), opening: optStr, openingAlt: optStr, ward: optStr },
    ClassInfo: { id: str, virtue: str, line: str, fit: str, skill: str },
    Item: { id: str, name: str, text: str, picture: optStr },
    MemoryInfo: { id: str, line: str, picture: optStr },
    ShadeInfo: { stage: int, name: str, picture: optStr, pictureAlt: optStr, arrives: str, falls: str, fallPicture: optStr,
      fallPictureAlt: optStr },
    FindInfo: { id: str, text: str, picture: optStr },
    Village: { at: int, picture: str, pictureAlt: optStr },
    Finder: { memory: str, stage: int, picture: optStr, pictureAlt: optStr, line: str },
    Kept: { label: str, words: listOf('string') },
    SagaTitle: { scene: str, choice: str, title: str },
    GearInfo: { id: str, slot: str, virtue: str, rare: ['bool', false], name: str, text: str },
    Book: { title: ['string', ''], prologue: listOf('string', []), stages: listOf('Stage', []), comeback: ['string', ''],
      welcomeBack: ['string', ''], roadGoesOn: ['string', ''], classes: listOf('ClassInfo', []), items: listOf('Item', []),
      memories: listOf('MemoryInfo', []), scenes: listOf('Scene', []), shades: listOf('ShadeInfo', []),
      finds: listOf('FindInfo', []), gear: listOf('GearInfo', []), progress: listOf('Village', []),
      finder: ['Finder?', null], titles: listOf('SagaTitle', []), kept: listOf('Kept', []) },
  };

  // For a book without classes: the texts of The Lantern Road.
  const CLASSES = [
    { id: 'Warrior', virtue: 'might', line: 'Does the hard thing first.', fit: 'You like challenge, training and effort you can see.',
      skill: 'Stand Firm' },
    { id: 'Mage', virtue: 'wit', line: 'Looks twice, then acts once.', fit: 'You like learning, planning and quiet focus.',
      skill: 'Foresight' },
    { id: 'Ranger', virtue: 'grit', line: 'Keeps walking, in any weather.', fit: 'You like routine, open air and steady progress.',
      skill: 'Pathfinding' },
    { id: 'Bard', virtue: 'heart', line: 'Nobody walks alone.', fit: 'You like people, making things and looking after others.',
      skill: 'Rally' }
  ];

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  function read(value, type, where){
    const bad = () => { throw new Error('story: ' + where + ' is not ' + type); };
    if (Array.isArray(type)){
      if (!Array.isArray(value)) bad();
      return value.map((v, i) => read(v, type[0], where + '[' + i + ']'));
    }
    if (type.endsWith('?')) return value === null ? null : read(value, type.slice(0, -1), where);
    if (type === 'string'){ if (typeof value !== 'string') bad(); return value; }
    if (type === 'int'){ if (!Number.isInteger(value)) bad(); return value; }
    if (type === 'bool'){ if (typeof value !== 'boolean') bad(); return value; }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) bad();
    const shape = SHAPES[type];
    for (const k of Object.keys(value)) if (!has(shape, k)) throw new Error('story: unknown ' + where + '.' + k);
    const out = {};
    for (const [k, [t, ...def]] of Object.entries(shape)){
      if (has(value, k)) out[k] = read(value[k], t, where + '.' + k);
      else if (def.length) out[k] = clone(def[0]);
      else throw new Error('story: missing ' + where + '.' + k);
    }
    return out;
  }

  // Parts of the book (parsed json) to one book: lists are joined, single values come from the part that sets them.
  // Every optional part gets its default. The book of a package: makeBook([book], manifest.content).
  function makeBook(parts, content = L.CONTENT){
    const all = parts.map(p => read(p, 'Book', 'book'));
    const book = { content: content };
    for (const [k, [type, none]] of Object.entries(SHAPES.Book)){
      book[k] = Array.isArray(type) ? [].concat(...all.map(p => p[k])) : (all.find(p => p[k] !== none) || { [k]: none })[k];
    }
    if (!book.classes.length) book.classes = clone(CLASSES);
    book.stages.sort((a, b) => a.number - b.number);
    return book;
  }

  // fetchJson(path) gives the parsed file (or a promise of it).
  async function load(fetchJson){
    const list = await fetchJson('story/files.json');
    const paths = list.files.map(f => f.path).filter(p => p.startsWith('story/en/') && p.endsWith('.json')).sort();
    if (!paths.length) throw new Error('story: no story files');
    return makeBook(await Promise.all(paths.map(p => fetchJson(p))));
  }

  // The other languages of The Lantern Road: Map code -> Map key -> text, for LanternPack.lay over the book of
  // load(). A file that is damaged or incomplete is left out, so that story stays English.
  async function loadTexts(fetchJson, book){
    const P = typeof LanternPack !== 'undefined' ? LanternPack : require('./lantern-pack.js');
    const list = await fetchJson('story/files.json');
    const out = new Map();
    for (const { path } of list.files){
      const code = (/^story\/([a-z]{2})\/text\.json$/.exec(path) || [])[1];
      if (!code || code === 'en') continue;
      try {
        const texts = P.checkTexts(await fetchJson(path), book);
        if (texts) out.set(code, texts);
        else console.warn('story: ' + path + ' does not fit the story');
      } catch (e) { console.warn('story: ' + path, e); }
    }
    return out;
  }

  const quoted = (text, lang) => lang === 'sk' || lang === 'cs' ? '„' + text + '“' : '“' + text + '”';
  const taskTitle = (title, lang) => (FIXED_TITLES.has(lang) && FIXED_TITLES.get(lang).get(title)) || title;

  const shown = new Map();

  // A URL of a story picture, kept for use without network; null for no picture.
  function art(name){
    if (!/^art_[a-z0-9_]+$/.test(name || '')) return Promise.resolve(null);
    if (!shown.has(name)) shown.set(name, fetchArt(artUrl(name), name));
    return shown.get(name);
  }

  const artUrl = name => 'story/art/' + name + '.webp';

  async function artAnswer(url){
    await Promise.all(OLD_ART.map(name => caches.delete(name)));
    const cache = await caches.open(ART_CACHE);
    const kept = await cache.match(url);
    if (kept) return kept;
    const answer = await fetch(url, { cache: 'no-cache' });   // the browser's own copy could be the old one
    if (!answer.ok) throw new Error('no picture');
    await cache.put(url, answer.clone());
    return answer;
  }

  // Keeps pictures for later, one after the other. False when one could not be had: then the rest waits too.
  async function keepArt(names){
    try { for (const name of names) await artAnswer(artUrl(name)); }
    catch (e) { return false; }
    return true;
  }

  async function fetchArt(url, name){
    try {
      return URL.createObjectURL(await (await artAnswer(url)).blob());
    } catch (e) {
      shown.delete(name);   // asked again next time
      return url;
    }
  }

  // ---------------------------------------------------------------- the hero's drawing

  const COLOR = /^(#[0-9a-fA-F]{6}|[a-z]+[0-2]?)$/;
  const PATH = /^[MLHVCSQTAZmlhvcsqtaz0-9 ,.+\-eE]+$/;
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const colorRows = (table, keys) => isObject(table) && keys.every(k => Array.isArray(table[k]) && table[k].length === 3 &&
    table[k].every(c => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)));

  const shapeOk = s => isObject(s) && typeof s.d === 'string' && PATH.test(s.d) &&
    ['f', 's'].every(k => s[k] === undefined || typeof s[k] === 'string' && COLOR.test(s[k])) &&
    ['o', 'w'].every(k => s[k] === undefined || finite(s[k]) && s[k] >= 0) && (s.f !== undefined || s.s !== undefined);

  const layerOk = l => isObject(l) && (l.box === undefined || Array.isArray(l.box) && l.box.length === 4 && l.box.every(finite)) &&
    ['back', 'front', 'trim'].every(k => l[k] === undefined || Array.isArray(l[k]) && l[k].every(shapeOk));

  // hero-art.json goes into markup, so it is taken only when every part of it is as expected; else null.
  function checkHeroArt(art){
    const six = ['1', '2', '3', '4', '5', '6'];
    return isObject(art) && art.v === 1 && Array.isArray(art.size) && art.size.length === 2 && art.size.every(finite) &&
      isObject(art.colors) && colorRows(art.colors.skin, six) && colorRows(art.colors.haircolor, six) &&
      colorRows(art.colors.virtue, VIRTUES) && isObject(art.layers) && Object.values(art.layers).every(layerOk) ? art : null;
  }

  // null when the file is missing or bad: then there is simply no picture.
  async function loadHeroArt(fetchJson){
    try { return checkHeroArt(await fetchJson('story/hero-art.json')); }
    catch (e) { return null; }
  }

  const layerOf = (art, name) => name && has(art.layers, name) ? art.layers[name] : null;

  function shapes(list, colors){
    return (list || []).map(shape => {
      const paint = c => {
        if (c === undefined) return 'none';
        const word = /^(skin|hair|v)([0-2])$/.exec(c);
        return word ? (colors[word[1]] || colors.none)[+word[2]] : c;
      };
      return '<path d="' + shape.d + '" fill="' + paint(shape.f) + '"' +
        (shape.s === undefined ? '' : ' stroke="' + paint(shape.s) + '" stroke-width="' + (shape.w === undefined ? 1 : shape.w) +
          '" stroke-linecap="round" stroke-linejoin="round"') +
        (shape.o === undefined ? '' : ' opacity="' + shape.o + '"') + '/>';
    }).join('');
  }

  const paints = (art, skin, haircolor, virtue) => ({ skin: art.colors.skin[skin], hair: art.colors.haircolor[haircolor],
    v: art.colors.virtue[VIRTUES.includes(virtue) ? virtue : 'might'], none: ['none', 'none', 'none'] });

  const xml = v => String(v).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const svgOpen = (box, cls, label) => '<svg class="' + cls + '" viewBox="' + box.join(' ') + '" ' +
    (label ? 'role="img" aria-label="' + xml(label) + '"' : 'aria-hidden="true"') + ' focusable="false">';

  // Head and shoulders in the drawing, for the header. The Android app cuts out the same part.
  const FACE_BOX = [44, 6, 112, 112];

  // The hero with what is worn, as one inline svg; '' without the art. look: {skin, hair, haircolor, face},
  // cls: a class id or null, worn: {slot: {id, virtue, level}}.
  // box: only this part of it.
  function heroSvg(art, who, label, cssClass, box){
    if (!art) return '';
    const look = who.look, out = [];
    const colorsOf = item => paints(art, look.skin, look.haircolor, item && item.virtue);
    const part = (name, list, item) => {
      const layer = layerOf(art, name);
      if (layer) out.push(shapes(layer[list], colorsOf(item)));
    };
    const worn = (slot, list) => {
      const item = who.worn[slot];
      if (!item) return;
      part(item.id, list, item);
      if (list === 'front' && item.level >= 2) part(item.id, 'trim', item);
    };
    const hair = look.hair ? 'hair' + look.hair : null;
    worn('cloak', 'back');
    part(hair, 'back');
    worn('off', 'back');
    worn('hand', 'back');
    worn('head', 'back');
    part('body', 'front');
    // A hand closes round what is drawn in it: with the grip made for that item, else as a fist.
    const hand = (side, slot) => {
      const name = 'hand_' + side + '_', held = who.worn[slot] && layerOf(art, who.worn[slot].id) ? who.worn[slot].id : null;
      part(name + (held === null ? 'open' : layerOf(art, name + held) ? held : 'fist'), 'front');
    };
    hand('l', 'off');
    hand('r', 'hand');
    part(who.cls !== null && layerOf(art, 'outfit_' + who.cls) ? 'outfit_' + who.cls : 'outfit_none', 'front');
    worn('cloak', 'front');
    part('face' + look.face, 'front');
    part(hair, 'front');
    worn('head', 'front');
    worn('off', 'front');
    worn('hand', 'front');
    return svgOpen(box || [0, 0, art.size[0], art.size[1]], cssClass, label) + out.join('') + '</svg>';
  }

  // An item alone, cut to its box; '' when there is no drawing of it.
  function itemSvg(art, item, cssClass){
    const layer = art && layerOf(art, item.id);
    if (!layer || !layer.box) return '';
    const colors = paints(art, LOOKS.skin.def, LOOKS.haircolor.def, item.virtue);
    colors.skin = undefined; // an item alone has no hand holding it, as in the Android app
    return svgOpen(layer.box, cssClass, '') + shapes(layer.back, colors) + shapes(layer.front, colors) +
      (item.level >= 2 ? shapes(layer.trim, colors) : '') + '</svg>';
  }

  // ---------------------------------------------------------------- the book's questions

  const sceneOf = (book, id) => book.scenes.find(s => s.id === id) || null;
  // The class may come from another story, so a book does not have to know it.
  const classOf = (book, id) => (book ? book.classes : []).concat(CLASSES).find(c => c.id === id) || null;
  const shadeInfo = (book, stage) => book.shades.find(s => s.stage === stage) || null;
  const road = book => [].concat(...book.stages.map(s => s.scenes));
  const stageOf = (book, id) => book.stages.find(st => st.scenes.includes(id) ||
    st.scenes.some(s => (sceneOf(book, s) || {}).otherwise === id)) || null;
  const moreShades = (book, stage) => book.stages.some(s => s.number > stage && shadeInfo(book, s.number) !== null);
  const roadStage = (story, book) => {
    const id = road(book)[story.walked];
    return id === undefined ? null : stageOf(book, id);
  };
  const shadeRow = (story, stage) => story.shades.find(s => s.stage === stage) || null;

  // ---------------------------------------------------------------- the saga (CONTRACT-SAGA.md)

  // 1 on every roll of a stage whose ward is saved, else 0. words = the saved ones {key: word}, never defaults.
  function ward(book, sceneId, words){
    const stage = stageOf(book, sceneId);
    return stage && stage.ward !== null && has(words, stage.ward) ? 1 : 0;
  }

  // The texts added to a scene for this hero; said = the same scene in the shown book.
  const also = (scene, who, said = scene) => scene.also.map((a, i) => meets(a.requires, who) ? said.also[i].text : null)
    .filter(text => text !== null);

  // The three tasks with most strikes. rows = [taskId, strikes], titles = {taskId: title} of the tasks known here.
  function helpers(rows, titles){
    const totals = new Map();
    for (const [task, strikes] of rows) if (task !== '' && has(titles, task)) totals.set(task, (totals.get(task) || 0) + strikes);
    return [...totals].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1] || compare(a[0], b[0])).slice(0, 3).map(x => titles[x[0]]);
  }

  // Which picture of book.progress stands for so many finished tasks; -1 without one.
  const progress = (book, done) => book.progress.reduce((found, p, i) => p.at <= done ? i : found, -1);

  const finder = (book, memories, stageNumber) => book.finder !== null && memories.includes(book.finder.memory) &&
    stageNumber >= book.finder.stage;

  // The title of the saga, from the last choice recorded in its scene; null without one. said = the shown book.
  function title(book, choices, said = book){
    const last = choices.filter(c => book.titles.some(t => t.scene === c.scene)).pop();
    const at = last ? book.titles.findIndex(t => t.scene === last.scene && t.choice === last.choice) : -1;
    return at < 0 ? null : said.titles[at].title;
  }

  // ---------------------------------------------------------------- the active story

  // books = {packId: book from makeBook}, the books on this device.
  function bookOf(books, id){
    const book = has(books, id) ? books[id] : null;
    if (book && !has(book, 'content')) throw new Error('story: the book of ' + id + ' is not from makeBook');
    return book || null;
  }

  /* What only goes to the screen may come from other books: screen = {books: {packId: shown book}, lang}, the
     English books with the texts of a language laid over a copy, and that language for the fixed task titles.
     Without it, or without the story in it, the English book is shown. Everything decided stays on books. */
  const showOf = (screen, books, id) => screen && has(screen.books, id) && screen.books[id] || bookOf(books, id);

  // 'ok', 'off', 'noFiles', or 'update' when the story was played with a later book than this one.
  function canPlay(game, book, id){
    const pack = L.packOf(game, id);
    if (!pack || pack.on[0] !== 1) return 'off';
    if (!book || !pack.story) return 'noFiles';   // on without a story: the install of its files gives it one
    const story = pack.story;
    return book.content < story.content || story.walked > road(book).length ||
      story.open !== null && !sceneOf(book, story.open.scene) ? 'update' : 'ok';
  }

  // {id, story, book, why}: why = canPlay, 'off' without an active story. book only when it can be played.
  function active(game, books){
    const id = L.activePack(game);
    const why = canPlay(game, bookOf(books, id), id);
    return { id: id, story: id ? L.storyOf(game, id) : null, book: why === 'ok' ? bookOf(books, id) : null, why: why };
  }

  // The pictures of the part being played, then of the next one. The prologue comes before stage 1.
  // Not in it: finds, the village and the finder, which are not of one stage.
  function picturesAhead(game, books){
    const { story, book } = active(game, books);
    if (!book) return [];
    const parts = [{ scenes: book.prologue }, ...book.stages];
    const stage = roadStage(story, book);
    const now = story.prologueWalked < book.prologue.length ? 0 : stage ? parts.indexOf(stage) : parts.length;
    return [...new Set(parts.slice(now, now + 2).flatMap(part => partPictures(book, part)))];
  }

  function partPictures(book, part){
    const scenes = part.scenes.map(id => sceneOf(book, id)).flatMap(s => s ? [s, sceneOf(book, s.otherwise)] : []).filter(Boolean);
    const gifts = scenes.flatMap(s => s.choices).flatMap(c => [c.result, c.triumph, c.cost, c.setback]).filter(Boolean);
    const shade = shadeInfo(book, part.number);
    return [part.opening, ...scenes.map(s => s.picture), shade && shade.picture, shade && shade.fallPicture,
      ...book.memories.filter(m => gifts.some(g => g.memories.includes(m.id))).map(m => m.picture),
      ...book.items.filter(i => gifts.some(g => g.items.includes(i.id))).map(i => i.picture)].filter(Boolean);
  }

  // stages and finds for ctx of Lantern.count; both null without an active story or a book that fits it.
  function countParts(game, books){
    const book = active(game, books).book;
    if (!book) return { stages: null, finds: null };
    return { stages: book.stages.map(s => ({ number: s.number, scenes: s.scenes, shade: shadeInfo(book, s.number) !== null })),
      finds: book.finds.map(f => f.id) };
  }

  // ---------------------------------------------------------------- hero

  const chosenClass = game => game.class[0] || null;

  function virtueValues(game, book){
    const counted = new Map(Object.entries(L.virtues(game)));
    const own = (classOf(book, chosenClass(game)) || {}).virtue;
    return Object.fromEntries(VIRTUES.map(v => {
      const count = (counted.get(v) || 0) + (v === own ? counted.get('') || 0 : 0);
      return [v, Math.min(VIRTUE_MAX, (v === own ? CLASS_START : 0) + Math.floor(count / PER_POINT))];
    }));
  }

  const hero = (game, story, book) => ({ cls: chosenClass(game), virtues: virtueValues(game, book),
    memories: story.memories, items: story.items });

  function meets(c, who){
    if (!c) return true;
    if (c.cls !== null && c.cls !== who.cls) return false;
    if (c.memory !== null && !who.memories.includes(c.memory)) return false;
    if (c.notMemory !== null && who.memories.includes(c.notMemory)) return false;
    if (c.item !== null && !who.items.includes(c.item)) return false;
    return !(VIRTUES.includes(c.virtue) && who.virtues[c.virtue] < c.min);
  }

  // The scene really played at road position id: its stand-in when the condition fails.
  function resolve(book, id, who){
    const s = sceneOf(book, id);
    if (!s) return null;
    return meets(s.requires, who) ? s : sceneOf(book, s.otherwise);
  }

  // The class the prologue answers speak for most; a tie goes to the later answer.
  // An answer leans to a class (The Lantern Road) or to a virtue (packages), which stands for its class.
  function suggestClass(story, book){
    const leans = story.choices.filter(c => book.prologue.includes(c.scene))
      .map(c => ((sceneOf(book, c.scene) || { choices: [] }).choices.find(x => x.id === c.choice) || {}).leans)
      .filter(Boolean).map(x => VIRTUES.includes(x) ? (book.classes.find(c => c.virtue === x) || {}).id : x).filter(Boolean);
    const count = id => leans.filter(x => x === id).length;
    const best = Math.max(0, ...leans.map(count));
    return leans.filter(id => count(id) === best).pop() || null;
  }

  // {type: 'none', why} without a story that can be played here; why = 'off', 'noFiles' or 'update'.
  function nextStep(game, books){
    const { story, book, why } = active(game, books);
    if (!book) return { type: 'none', why: why };
    const first = book.prologue[story.prologueWalked];
    if (first !== undefined) return { type: 'prologue', sceneId: first };
    if (chosenClass(game) === null) return { type: 'chooseClass', suggested: suggestClass(story, book) };
    if (game.comeback[0] > game.comeback[1] && sceneOf(book, book.comeback)){
      return { type: 'extra', sceneId: book.comeback, kind: 'comeback' };
    }
    if (story.welcome && sceneOf(book, book.welcomeBack)) return { type: 'extra', sceneId: book.welcomeBack, kind: 'welcomeBack' };
    const roadId = road(book)[story.walked];
    const scene = roadId === undefined ? null : resolve(book, roadId, hero(game, story, book));
    const stage = scene && stageOf(book, roadId);
    if (!stage) return { type: 'roadGoesOn' };
    const shade = shadeRow(story, stage.number);
    const guarded = roadId === stage.scenes[stage.scenes.length - 1] && shade !== null && shade.fellBy === null;
    return { type: 'road', sceneId: scene.id, stage: stage, numberInStage: stage.scenes.indexOf(roadId) + 1, guarded: guarded };
  }

  // ---------------------------------------------------------------- the Shade, ally, skill, odds

  // All steps below play the active story, take (game, books, input) and give {game}. Without a story that can be
  // played here they change nothing.

  // Adds the Shade of the stage the hero is in, on first sight. input: {now, history, zone, fitShade}.
  // Lantern.count with no events does the measuring; only the Shades are taken from it.
  function startShade(game, books, input){
    const out = clone(game), { id, story, book } = active(out, books);
    if (!book) return { game: out };
    const counted = L.count(out, { events: [], history: input.history || [], now: input.now, zone: input.zone,
      pausedDays: [], pausedNow: false, virtueOf: {}, stages: countParts(out, books).stages, finds: null, random: ['0'],
      fullLantern: null, fitShade: !!input.fitShade }).game;
    story.shades = L.storyOf(counted, id).shades;
    return { game: out };
  }

  const canStrike = t => t.type === 'daily' ||
    (t.type === 'habit' && String(t.difficulty || '').toLowerCase() !== 'log' && t.up !== false);
  const vowStands = (shade, tasks) => shade.vow !== null && tasks.some(t => t.id === shade.vow[0] && canStrike(t));

  function canVow(game, books, tasks){
    const { story, book } = active(game, books);
    const stage = book && roadStage(story, book);
    const shade = stage && shadeRow(story, stage.number);
    return !!shade && shade.fellBy === null && !vowStands(shade, tasks);
  }

  // One vow per stage, while its Shade stands. A new one only when the chosen task can no longer strike.
  // input: {taskId, tasks, now, history, zone, fitShade}
  function setVow(game, books, input){
    const out = startShade(game, books, input).game;
    const task = input.tasks.find(t => t.id === input.taskId && canStrike(t));
    if (!task || !canVow(out, books, input.tasks)) return { game: out };
    const { story, book } = active(out, books);
    shadeRow(story, roadStage(story, book).number).vow = [task.id, task.title];
    return { game: out };
  }

  const openScene = (story, book) => story.open === null ? null : sceneOf(book, story.open.scene);
  // The stage of the road scene that is open, else null.
  const openStage = (story, book) => book && story.open !== null && story.open.kind === 'road' ? stageOf(book, story.open.scene) : null;

  // Who can stand with the hero on a roll now: the vowed task if done today, or the longest streak.
  function ally(game, books, tasks, now, device){
    const { story, book } = active(game, books);
    const stage = openStage(story, book);
    if (!stage || story.allyUsedStage === stage.number) return null;
    const shade = shadeRow(story, stage.number);
    const today = L.dayOf(now, game.zone, device);
    if (shade && shade.vow && game.strikes.some(r => r[0] === today && r[1] === shade.vow[0])) return shade.vow[1];
    let best = null;
    for (const t of tasks){
      if (t.type === 'daily' && (t.streak || 0) >= STREAK_DAYS && (!best || t.streak > best.streak)) best = t;
    }
    return best ? best.title : null;
  }

  // The class skill: once per stage, on the road.
  function skillReady(game, books){
    const { story, book } = active(game, books);
    const stage = openStage(story, book);
    return !!stage && chosenClass(game) !== null && story.skillUsedStage !== stage.number;
  }

  // ---------------------------------------------------------------- gear

  // An item is named by its ref everywhere here: the bare id in The Lantern Road, else 'pack:id'.
  const SLOTS = L.SLOTS;
  const GEAR_MAX = 2, PRICE = 40, ATTUNE = 20, TEMPER = 80;
  const LOOKS = { skin: { min: 1, max: 6, def: 2 }, hair: { min: 0, max: 5, def: 1 }, haircolor: { min: 1, max: 6, def: 2 },
    face: { min: 1, max: 6, def: 1 } };
  const PRICES = { buy: PRICE, attune: ATTUNE, temper: TEMPER };
  const price = op => PRICES[op] || 0;

  const itemOf = (book, id) => (book && book.gear.find(x => x.id === id)) || null;
  const gearRow = (pack, id) => pack.gear.find(r => r[0] === id) || null;
  const heroRow = (game, key) => game.hero.find(r => r[0] === key) || null;

  // The packs that are on and have their book here, by id: [{id, pack, book}].
  const usable = (game, books) => game.packs.filter(([id, p]) => p.on[0] === 1 && bookOf(books, id))
    .map(([id, p]) => ({ id: id, pack: p, book: bookOf(books, id) }));

  // Every item of these packs: {ref, item, row: null when not owned}.
  const catalogue = (game, books) => [].concat(...usable(game, books).map(({ id, pack, book }) =>
    book.gear.map(item => ({ ref: L.ref(id, item.id), item: item, row: gearRow(pack, item.id) }))));

  // What a ref names, also an item the book does not know: {id, pack, item, row}; null when the pack is not usable.
  function find(game, books, itemRef){
    const [id, itemId] = L.splitRef(itemRef);
    // One item has one ref: "lantern-road:cap" is not "cap".
    const at = L.ref(id, itemId) === itemRef && usable(game, books).find(x => x.id === id);
    return at ? { id: id, pack: at.pack, item: itemOf(at.book, itemId), row: gearRow(at.pack, itemId) } : null;
  }

  // The items owned of packs that are on and have their book here: [packId, item, row].
  const owned = (game, books) => [].concat(...usable(game, books).map(({ id, pack, book }) =>
    book.gear.filter(x => gearRow(pack, x.id)).map(x => [id, x, gearRow(pack, x.id)])));

  // Per slot the ref of the item worn: of that slot and owned; else null.
  function worn(game, books){
    return Object.fromEntries(SLOTS.map(slot => {
      const row = heroRow(game, slot), found = row && find(game, books, row[1]);
      return [slot, found && found.item && found.item.slot === slot && found.row ? row[1] : null];
    }));
  }

  // At most +2 over all packs.
  function gearBonus(game, books, virtue){
    if (!VIRTUES.includes(virtue)) return 0;
    const rows = Object.values(worn(game, books)).filter(Boolean).map(itemRef => find(game, books, itemRef).row);
    return Math.min(GEAR_MAX, sum(rows.filter(r => r[1] === virtue).map(r => r[2])));
  }

  function look(game){
    return Object.fromEntries(Object.entries(LOOKS).map(([key, range]) => {
      const row = heroRow(game, key);
      return [key, row && lookValue(key, row[1]) ? Number(row[1]) : range.def];
    }));
  }

  const lookValue = (key, value) => has(LOOKS, key) && /^(0|[1-9])$/.test(value) &&
    Number(value) >= LOOKS[key].min && Number(value) <= LOOKS[key].max;

  // The bare ids of the items not owned that the Shade of a stage of this pack leaves to pick from, in the order shown.
  function offer(game, book, packId, stage){
    const seed = game.gameId + ':' + stage + ':', pack = L.packOf(game, packId);
    const ranked = book.gear.filter(x => !gearRow(pack, x.id)).map(x => ({ item: x, rank: L.rank(seed + L.ref(packId, x.id)) }))
      .sort((a, b) => a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : compare(a.item.id, b.item.id)).map(x => x.item);
    const commons = ranked.filter(x => !x.rare), rares = ranked.filter(x => x.rare);
    const withRare = stage % 4 === 0 || L.rank(seed + L.ref(packId, 'rare')) % 6n === 0n;
    const out = withRare && rares.length ? [rares[0]] : [];
    const add = (list, ok) => {
      for (const x of list) if (out.length < 3 && !out.includes(x) && ok(x)) out.push(x);
    };
    add(commons, x => !out.some(y => y.slot === x.slot));
    add(commons, () => true);
    add(rares, () => true);
    return out.map(x => x.id);
  }

  // The first fallen Shade whose pick still waits, {pack, stage, offer: bare ids}; null when there is none.
  // The active story first, then by id. A pack with nothing left to offer does not block the others.
  function waitingPick(game, books){
    const now = L.activePack(game), all = usable(game, books).filter(x => x.pack.story);
    for (const { id, pack, book } of all.filter(x => x.id === now).concat(all.filter(x => x.id !== now))){
      const stages = pack.story.shades.filter(s => s.fellBy !== null && !pack.gear.some(r => r[4] === s.stage)).map(s => s.stage);
      const ids = stages.length ? offer(game, book, id, Math.min(...stages)) : [];
      if (ids.length) return { pack: id, stage: Math.min(...stages), offer: ids };
    }
    return null;
  }

  // A list with the row of one key written; "at" grows past the old row's.
  function written(rows, key, now, make){
    const old = rows.find(r => r[0] === key);
    const row = make(old ? Math.max(now, old[at(old)] + 1) : now);
    return rows.filter(r => r[0] !== key).concat([row]).sort((a, b) => compare(a[0], b[0]));
  }
  const at = row => row.length === 5 ? 3 : 2;

  const putGear = (out, pack, id, now, make) => { pack.gear = written(pack.gear, id, now, make); out.saved = now; };
  const putHero = (out, key, value, now) => {
    out.hero = written(out.hero, key, now, t => [key, value, t]);
    out.saved = now;
  };

  // A new item, put on at once when its slot is empty.
  function gain(out, books, found, level, stage, now){
    const { id, pack, item } = found, free = worn(out, books)[item.slot] === null;
    putGear(out, pack, item.id, now, t => [item.id, item.virtue, level, t, stage]);
    if (free && SLOTS.includes(item.slot)) putHero(out, item.slot, L.ref(id, item.id), now);
  }

  // The gear steps give {game}; a step that is not allowed gives the game unchanged. itemId = the item's ref.
  // input: {itemId, now}
  function pick(game, books, input){
    const out = clone(game);
    const next = waitingPick(out, books);
    if (next && next.offer.some(id => L.ref(next.pack, id) === input.itemId)){
      const found = find(out, books, input.itemId);
      gain(out, books, found, found.item.rare ? 2 : 1, next.stage, input.now);
    }
    return { game: out };
  }

  // input: {itemId, now}
  function buy(game, books, input){
    const out = clone(game);
    const found = find(out, books, input.itemId);
    if (found && found.item && !found.item.rare && !found.row) gain(out, books, found, 1, 0, input.now);
    return { game: out };
  }

  // input: {itemId, virtue, now}
  function attune(game, books, input){
    const out = clone(game);
    const { pack, row: old } = find(out, books, input.itemId) || {};
    if (old && VIRTUES.includes(input.virtue) && old[1] !== input.virtue){
      putGear(out, pack, old[0], input.now, t => [old[0], input.virtue, old[2], t, old[4]]);
    }
    return { game: out };
  }

  // input: {itemId, now}
  function temper(game, books, input){
    const out = clone(game);
    const { pack, row: old } = find(out, books, input.itemId) || {};
    if (old && old[2] === 1) putGear(out, pack, old[0], input.now, t => [old[0], old[1], 2, t, old[4]]);
    return { game: out };
  }

  // input: {slot, itemId, now}; itemId "" takes off.
  function wear(game, books, input){
    const out = clone(game);
    const found = input.itemId === '' ? null : find(out, books, input.itemId);
    if (SLOTS.includes(input.slot) && (input.itemId === '' ||
        found && found.item && found.item.slot === input.slot && found.row)) putHero(out, input.slot, input.itemId, input.now);
    return { game: out };
  }

  // input: {key, value, now}
  function setLook(game, books, input){
    const out = clone(game);
    if (lookValue(input.key, input.value)) putHero(out, input.key, input.value, input.now);
    return { game: out };
  }

  // What the screens show of the gear. The id of an item is its ref; the shop holds every pack that is on.
  function gearView(game, books, f, screen){
    const on = worn(game, books), all = catalogue(game, books).filter(x => SLOTS.includes(x.item.slot));
    const one = ({ ref, item, row }) => {
      const [packId, itemId] = L.splitRef(ref), said = itemOf(showOf(screen, books, packId), itemId) || item;
      return { id: ref, slot: item.slot, name: said.name, text: said.text, rare: item.rare,
        virtue: row ? row[1] : item.virtue, level: row ? row[2] : item.rare ? 2 : 1, worn: on[item.slot] === ref };
    };
    const mine = all.filter(x => x.row).map(one);
    const next = waitingPick(game, books);
    const shade = next && shadeInfo(showOf(screen, books, next.pack), next.stage);
    // f holds the words of the active story only; another one takes its own.
    const fillName = name => f && next.pack === L.activePack(game) ? f(name)
      : fill(name, words(L.storyOf(game, next.pack), bookOf(books, next.pack), showOf(screen, books, next.pack)));
    return { owned: mine, look: look(game),
      worn: Object.fromEntries(SLOTS.map(slot => [slot, mine.find(x => x.worn && x.slot === slot) || null])),
      bonus: Object.fromEntries(VIRTUES.map(v => [v, gearBonus(game, books, v)])),
      shop: all.filter(x => !x.item.rare && !x.row).map(one),
      pick: next ? { pack: next.pack, stage: next.stage, name: shade ? fillName(shade.name) : 'The Shade',
        items: next.offer.map(id => { const ref = L.ref(next.pack, id); return one(Object.assign({ ref: ref }, find(game, books, ref))); }) } : null };
  }

  // What heroSvg draws, without the rest of the view.
  function heroOf(game, books){
    const gear = gearView(game, books, null);
    return { look: gear.look, cls: chosenClass(game), worn: gear.worn };
  }

  // The dice bonus without the skill and the chances of a choice; null odds without a roll.
  function odds(game, books, choice){
    if (!choice.roll) return { bonus: 0, gear: 0, ward: 0, odds: null, oddsWithSkill: null };
    const gear = gearBonus(game, books, choice.roll.virtue);
    const { story, book } = active(game, books);
    const warded = book && story.open !== null ? ward(book, story.open.scene, Object.fromEntries(story.words)) : 0;
    const bonus = (virtueValues(game, book)[choice.roll.virtue] || 0) + gear + warded;
    return { bonus: bonus, gear: gear, ward: warded, odds: L.odds(choice.roll.target, bonus),
      oddsWithSkill: L.odds(choice.roll.target, bonus + SKILL_BONUS) };
  }

  // ---------------------------------------------------------------- play

  // Opens what nextStep says; a road scene costs 1 ember. input: {now, seed, history, zone, fitShade}.
  function openNext(game, books, input){
    const now = active(game, books);
    if (!now.book || openScene(now.story, now.book)) return { game: clone(game) };
    const out = startShade(game, books, input).game;
    const { story, book } = active(out, books);
    const next = nextStep(out, books);
    if (next.type === 'chooseClass' || next.type === 'roadGoesOn' || next.guarded) return { game: out };
    const kind = next.type === 'extra' ? next.kind : next.type;
    if (kind === 'road'){
      if (L.balance(out) < 1) return { game: out };
      story.spent += 1;
    }
    story.open = { scene: next.sceneId, kind: kind, seed: String(input.seed), answered: false };
    story.content = Math.max(story.content, book.content);
    const result = { game: out };
    if (kind === 'comeback') result.comebackOpen = [story.open.seed, out.comeback[0]];
    return result;
  }

  // Cut to so many UTF-16 units, never inside a character of two.
  function cut(text, max){
    const word = text.slice(0, Math.max(0, max)), last = word.charCodeAt(word.length - 1);
    return last >= 0xD800 && last <= 0xDBFF ? word.slice(0, -1) : word;
  }

  // What the user typed, cut to the length of its field; empty = the default. So is the default as it was shown,
  // so that a prefilled field never puts a translation into the game.
  function wordOf(field, typed, said){
    const word = cut(String(typed).trim(), field.maxLength).trim();
    const isDefault = !word || said && said.default !== field.default && word === said.default.trim();
    return isDefault ? field.default : word;
  }

  // The same input in the shown book.
  const saidInput = (book, sceneId, key) => ((book && sceneOf(book, sceneId) || {}).inputs || []).find(i => i.key === key);

  function putWord(story, key, value){
    story.words = story.words.filter(w => w[0] !== key).concat([[key, value]]).sort((a, b) => compare(a[0], b[0]));
  }

  // input: {key, value}; only keys that a scene of the book asks for.
  function setWord(game, books, input, screen){
    const out = clone(game), { id, story, book } = active(out, books);
    const scene = book && book.scenes.find(s => s.inputs.some(i => i.key === input.key));
    if (scene){
      const field = scene.inputs.find(i => i.key === input.key);
      putWord(story, field.key, wordOf(field, input.value, saidInput(showOf(screen, books, id), scene.id, field.key)));
    }
    return { game: out };
  }

  // Rolls for the choice into record; false when the ally is not the one the user saw.
  function rollChoice(game, books, choice, input, record){
    const { story, book } = active(game, books);
    const stage = stageOf(book, story.open.scene);
    const skill = !!(input.useSkill && stage && skillReady(game, books));
    const helper = input.useAlly && stage ? ally(game, books, input.tasks || [], input.now, input.device) : null;
    if (input.useAlly && input.shownAlly != null && helper !== input.shownAlly) return false;
    const dice = L.dice(story.open.seed);
    const bonus = odds(game, books, choice).bonus + (skill ? SKILL_BONUS : 0) + (helper !== null ? ALLY_BONUS : 0);
    Object.assign(record, { tier: L.tier(dice[0] + dice[1] + bonus, choice.roll.target), dice: dice, bonus: bonus,
      target: choice.roll.target, skill: skill, ally: helper });
    if (skill) story.skillUsedStage = stage.number;
    if (helper !== null) story.allyUsedStage = stage.number;
    return true;
  }

  const outcomeOf = (choice, tier) => tier === null ? choice.result : TIERS.includes(tier) ? choice[tier] : null;

  // input: {choiceId, useSkill, useAlly, shownAlly, inputs: {key: text}, tasks, now, device}.
  // allyChanged: another ally stands there than the one the user saw, so nothing was rolled.
  function choose(game, books, input, screen){
    const out = clone(game), { id, story, book } = active(out, books);
    const scene = book && openScene(story, book);
    if (!scene || story.open.answered) return { game: out };
    const choice = scene.choices.find(c => c.id === input.choiceId);
    if (!choice || !meets(choice.requires, hero(out, story, book))) return { game: out };
    const record = { scene: scene.id, choice: choice.id, tier: null, dice: null, bonus: 0, target: 0, skill: false,
      ally: null, at: input.now };
    if (choice.roll && !rollChoice(out, books, choice, input, record)) return { game: out, allyChanged: true };
    const typed = new Map(Object.entries(input.inputs || {}));
    for (const field of scene.inputs){
      if (typed.has(field.key)) putWord(story, field.key,
        wordOf(field, typed.get(field.key), saidInput(showOf(screen, books, id), scene.id, field.key)));
    }
    const outcome = outcomeOf(choice, record.tier) || { memories: [], items: [] };
    story.choices.push(record);
    story.memories = [...new Set(story.memories.concat(outcome.memories))];
    story.items = [...new Set(story.items.concat(outcome.items))];
    story.open.answered = true;
    return { game: out };
  }

  // "Continue" after a result. input: {comebackOpen: [seed, time] | null, now, history, zone, fitShade}.
  function finish(game, books, input){
    const out = clone(game), { story, book } = active(out, books);
    const open = book && story.open;
    if (!open || !open.answered) return { game: out };
    story.open = null;
    if (open.kind === 'prologue') story.prologueWalked += 1;
    else if (open.kind === 'welcomeBack') story.welcome = false;
    else if (open.kind === 'comeback'){
      const noted = input.comebackOpen;
      out.comeback[1] = Math.max(out.comeback[1], noted && noted[0] === open.seed ? noted[1] : out.comeback[0]);
    } else {
      story.walked += 1;
      out.class[2] += 1;   // steps since the class was taken, over all stories
    }
    return startShade(out, books, input);
  }

  // The first class, for all stories. input: {classId}. The character's class is written by the caller.
  function chooseClass(game, books, input){
    const out = clone(game), { story, book } = active(out, books);
    if (book && chosenClass(out) === null && story.prologueWalked >= book.prologue.length && story.open === null &&
        book.classes.some(c => c.id === input.classId)) out.class = [input.classId, 0, 0];
    return { game: out };
  }

  // A link row [key, virtue, time]; virtue "" = unlinked.
  function link(rows, key, virtue, now){
    const value = VIRTUES.includes(virtue) ? virtue : '';
    const old = rows.find(r => r[0] === key);
    if (!old && value === '') return rows;
    const row = [key, value, old ? Math.max(now, old[2] + 1) : now];
    return rows.filter(r => r[0] !== key).concat([row]).sort((a, b) => compare(a[0], b[0]));
  }

  // input: {tagId, virtue, now}
  function linkTag(game, books, input){
    const out = clone(game);
    out.links = link(out.links, input.tagId, input.virtue, input.now);
    return { game: out };
  }

  // input: {taskId, virtue, now}. A task's own link wins over its tags.
  function linkTask(game, books, input){
    const out = clone(game);
    out.taskLinks = link(out.taskLinks, input.taskId, input.virtue, input.now);
    return { game: out };
  }

  // A fall to 0 HP on this device. input: {now}
  function noteDeath(game, books, input){
    const out = clone(game);
    // Past the last played fall, so that a slow clock does not swallow it.
    if (chosenClass(out) !== null) out.comeback[0] = Math.max(input.now, out.comeback[0] + 1, out.comeback[1] + 1);
    return { game: out };
  }

  // ---------------------------------------------------------------- view

  // The saved words as they are shown: one that is the English default of its input is the shown default.
  // saved, en and said = {key: word}.
  function shownWords(saved, en, said){
    return Object.fromEntries(Object.entries(saved)
      .map(([k, v]) => [k, has(en, k) && en[k] === v && has(said, k) ? said[k] : v]));
  }

  // Every declared word at its default, overlaid with what the user wrote; in the language of the shown book.
  // Two scenes may ask for the same word with other defaults: the one that was saved counts, else the first.
  function words(story, book, said = book){
    const saved = new Map(story.words), en = new Map(), now = new Map();
    book.scenes.forEach((s, at) => s.inputs.forEach((i, n) => {
      if (en.has(i.key) && (en.get(i.key) === saved.get(i.key) || i.default !== saved.get(i.key))) return;
      en.set(i.key, i.default);
      now.set(i.key, said.scenes[at].inputs[n].default);
    }));
    const shown = Object.fromEntries(now);
    return Object.assign({}, shown, shownWords(Object.fromEntries(saved), Object.fromEntries(en), shown));
  }

  // {nemesis} and friends replaced by the user's words.
  const fill = (text, map) => Object.entries(map).reduce((acc, [k, v]) => acc.split('{' + k + '}').join(v), text);

  function fillChoice(c, f){
    const outcome = o => o && Object.assign({}, o, { text: f(o.text) });
    return Object.assign({}, c, { text: f(c.text), lockedHint: c.lockedHint === null ? null : f(c.lockedHint),
      result: outcome(c.result), triumph: outcome(c.triumph), cost: outcome(c.cost), setback: outcome(c.setback) });
  }

  function lastResult(story, scene){
    const r = story.choices.filter(c => c.scene === scene.id).pop();
    const choice = r && scene.choices.find(c => c.id === r.choice);
    // Another version of the story may not have this result any more: an empty one, so the player can go on.
    const outcome = choice && outcomeOf(choice, r.tier) || { text: '', memories: [], items: [] };
    if (!r) return { choiceId: '', choiceText: '', outcome: outcome, tier: null,
      die1: 0, die2: 0, bonus: 0, target: 0, skillUsed: false, ally: null };
    return { choiceId: r.choice, choiceText: choice ? choice.text : '', outcome: outcome, tier: r.tier,
      die1: r.dice ? r.dice[0] : 0, die2: r.dice ? r.dice[1] : 0, bonus: r.bonus, target: r.target,
      skillUsed: r.skill, ally: r.ally };
  }

  function openView(game, books, tasks, now, device, f, said){
    const { story, book } = active(game, books);
    const english = openScene(story, book);
    if (!english) return null;
    const raw = sceneOf(said, english.id) || english;
    const scene = Object.assign({}, raw, { title: f(raw.title), text: f(raw.text), choices: raw.choices.map(c => fillChoice(c, f)) });
    const answered = story.open.answered;
    const who = hero(game, story, book);
    const stage = openStage(story, book);
    return { scene: scene, also: also(english, who, raw).map(f), helpers: scene.show === 'helpers' ? helpersOf(game, tasks) : [],
      choices: scene.choices.map(c => Object.assign({ choice: c, locked: !meets(c.requires, who) }, odds(game, books, c))),
      result: answered ? lastResult(story, scene) : null,
      skillReady: !answered && skillReady(game, books),
      stageTitle: stage ? saidStage(said, stage).title : null,
      ally: answered ? null : ally(game, books, tasks, now, device) };
  }

  const saidStage = (said, stage) => said.stages.find(s => s.number === stage.number) || stage;

  function chronicle(story, book, f){
    return story.choices.map(r => {
      const scene = sceneOf(book, r.scene);
      const choice = scene && scene.choices.find(c => c.id === r.choice);
      const outcome = choice && outcomeOf(choice, r.tier);
      return outcome ? { sceneId: scene.id, title: f(scene.title), choiceText: f(choice.text),
        resultText: f(outcome.text), tier: r.tier } : null;
    }).filter(Boolean);
  }

  // The hits of a run that is over do not count (run -1).
  const helpersOf = (game, tasks) => helpers(game.strikes.map(r => [r[1], sum(r[2].filter(h => h[2] !== -1).map(h => h[0]))]),
    Object.fromEntries(tasks.map(t => [t.id, t.title])));

  // The road so far in a few lines. words: only those the user saved, as they are shown.
  function summary(id, game, story, book, said, map){
    const saved = new Map(story.words);
    return Object.assign(L.played(game, id), {
      fallen: story.shades.filter(s => s.fellBy !== null && shadeInfo(book, s.stage)).length, title: title(book, story.choices, said),
      kept: said.kept.map(row => ({ label: row.label, words: row.words.filter(k => saved.has(k)).map(k => map[k]) }))
        .filter(row => row.words.length > 0) });
  }

  // The stage of the road scene the hero stands before; after the last one, the last stage.
  function stageNumber(story, book){
    const stage = roadStage(story, book) || book.stages[book.stages.length - 1];
    return stage ? stage.number : 0;
  }

  // How it arrives, or how it fell. The task's title goes in last, so braces in it are left alone.
  const shadeText = (info, shade, f, lang) => shade.fellBy === null ? f(info.arrives)
    : f(info.falls).split('{task}').join(quoted(taskTitle(shade.fellBy, lang), lang));

  function shadeView(game, id, story, book, tasks, f, said, lang){
    const stage = roadStage(story, book);
    const shade = stage && shadeRow(story, stage.number);
    const info = stage && (shadeInfo(said, stage.number) || shadeInfo(book, stage.number));
    if (!shade || !info) return null;
    const fallen = shade.fellBy !== null;
    const landed = L.damage(game, id, shade.stage);
    const after = fallen && info.fallPicture !== null;
    return { name: f(info.name), picture: after ? info.fallPicture : info.picture,
      pictureAlt: after ? info.fallPictureAlt : info.pictureAlt, text: shadeText(info, shade, f, lang),
      health: shade.health, damage: fallen ? shade.health : Math.min(landed, shade.health), fallen: fallen,
      vow: vowStands(shade, tasks) ? shade.vow[1] : null, moreToCome: moreShades(book, shade.stage) };
  }

  // Today's strikes per task over all stories; those that had no story are left out.
  // notes: the local strike notes [{day, task, title, bonus}].
  function todayStrikes(game, tasks, notes, today, lang){
    const totals = new Map();
    for (const r of game.strikes){
      const hits = r[0] === today ? r[2].filter(h => h[2] !== -1) : [];
      if (hits.length) totals.set(r[1], sum(hits.map(h => h[0])));
    }
    return [...totals].map(([task, strikes]) => {
      const note = notes.find(n => n.day === today && n.task === task);
      const known = tasks.find(t => t.id === task);
      const title = (note && note.title) || (task === '' ? LANTERN_TITLE : (known && known.title) || 'A task');
      // A title the user typed is never changed, also when it reads like one of ours.
      return { task: task, title: known && known.title === title ? title : taskTitle(title, lang), strikes: strikes,
        notes: note ? note.bonus.slice() : [] };
    });
  }

  const weekdayOf = day => new Date(Date.UTC(Math.floor(day / 10000), Math.floor(day / 100) % 100 - 1, day % 100)).getUTCDay();

  // book: of the active story, or null.
  function todayView(game, books, book, tasks, notes, now, device, screen){
    const today = L.dayOf(now, game.zone, device);
    const row = game.days.find(d => d[0] === today);
    const count = row ? row[2].length : 0;
    // One find a day over all packs. Its text is null when its book is not here.
    const from = game.packs.find(([, p]) => p.finds.some(x => x[0] === today));
    const found = from && from[1].finds.find(x => x[0] === today), itsBook = from && showOf(screen, books, from[0]);
    const findInfo = found && itsBook ? itsBook.finds.find(x => x.id === found[1]) : null;
    const mine = active(game, books);
    const brought = !!findInfo && !!book && from[0] === mine.id && finder(book, mine.story.memories, stageNumber(mine.story, book));
    const weekday = weekdayOf(today);
    const due = tasks.filter(t => t.type === 'daily' && (!t.repeat || !!t.repeat[weekday]));
    const next = EMBER_AT.find(n => n > count);
    return { strikes: todayStrikes(game, tasks, notes, today, screen && (screen.wording || screen.lang)),
      toNextEmber: L.embersOf(row) >= DAILY_CAP || next === undefined ? null : next - count,
      toFind: found || !book || !book.finds.length ? null : Math.max(1, FIND_AT - count),
      find: findInfo ? findInfo.text : null, findPicture: findInfo ? findInfo.picture : null,
      finder: brought ? Object.assign({}, itsBook.finder, { line: fill(itsBook.finder.line, words(mine.story, book, itsBook)) }) : null,
      dailiesLeft: due.length ? due.filter(t => !t.done).length : null,
      fullLantern: game.strikes.some(r => r[0] === today && r[1] === '') };
  }

  // Tasks counted per virtue: how far to the next point, and which tasks fed it most.
  function fedViews(game, book, tasks){
    const own = (classOf(book, chosenClass(game)) || {}).virtue;
    const fed = new Map(VIRTUES.map(v => [v, new Map()]));
    for (const d of game.days){
      if (d[0] < game.startDay) continue;
      for (const [task, virtue] of d[2]){
        const v = VIRTUES.includes(virtue) ? virtue : own;
        if (fed.has(v)) fed.get(v).set(task, (fed.get(v).get(task) || 0) + 1);
      }
    }
    const titles = new Map(tasks.map(t => [t.id, t.title]));
    const best = v => [...fed.get(v)].sort((a, b) => b[1] - a[1])
      .map(e => titles.get(e[0])).filter(t => t !== undefined).slice(0, FED_BY_SHOWN);
    return { virtueProgress: Object.fromEntries(VIRTUES.map(v => [v, sum([...fed.get(v).values()]) % PER_POINT])),
      fedBy: Object.fromEntries(VIRTUES.map(v => [v, best(v)])) };
  }

  const linkMap = rows => Object.fromEntries(rows.filter(r => r[1] !== '').map(r => [r[0], r[1]]));

  const fallenViews = (story, book, f, lang) => story.shades.filter(s => s.fellBy !== null && shadeInfo(book, s.stage))
    .map(s => ({ name: f(shadeInfo(book, s.stage).name), text: shadeText(shadeInfo(book, s.stage), s, f, lang),
      picture: shadeInfo(book, s.stage).fallPicture, pictureAlt: shadeInfo(book, s.stage).fallPictureAlt }));

  // {text, picture} of the road finds, newest first.
  const findViews = (pack, book) => [...new Set(pack.finds.map(x => x[1]).reverse())]
    .map(id => book.finds.find(x => x.id === id)).filter(Boolean).map(x => ({ text: x.text, picture: x.picture }));

  // Everything the screens show. Without a story that can be played here (next.type 'none') its parts are empty.
  // screen: see showOf.
  function view(game, books, tasks, notes, now, device, screen){
    const { id, story, book } = active(game, books);
    const said = book && showOf(screen, books, id), lang = screen && screen.lang;
    const map = book ? words(story, book, said) : {};
    const next = nextStep(game, books);
    if (next.stage) next.stage = saidStage(said, next.stage);
    const f = text => fill(text, map);
    const length = book ? road(book).length : 0;
    return Object.assign({ ready: true, pack: id, embers: L.balance(game), classId: chosenClass(game),
      virtues: virtueValues(game, book), memories: book ? story.memories.slice() : [], items: book ? story.items.slice() : [],
      words: map, scene: book ? openView(game, books, tasks, now, device, f, said) : null, next: next,
      chronicle: book ? chronicle(story, said, f) : [], tagLinks: linkMap(game.links),
      walked: book ? Math.min(story.walked, length) : 0, roadLength: length,
      shade: book ? shadeView(game, id, story, book, tasks, f, said, lang) : null,
      today: todayView(game, books, book, tasks, notes || [], now, device, screen),
      gear: gearView(game, books, f, screen),
      tasks: tasks.filter(t => t.type === 'habit' || t.type === 'daily')
        .map(t => ({ id: t.id, title: t.title, type: t.type, canStrike: canStrike(t) })),
      taskLinks: linkMap(game.taskLinks), fallen: book ? fallenViews(story, said, f, lang) : [],
      finds: book ? findViews(L.packOf(game, id), said) : [],
      village: (book && said.progress[progress(book, L.played(game, id).tasks)]) || null,
      summary: book ? summary(id, game, story, book, said, map) : null },
      fedViews(game, book, tasks));
  }

  return { load, loadTexts, makeBook, taskTitle, shownWords, CLASSES, art, keepArt, picturesAhead, view, canPlay, countParts, nextStep, openNext, choose, finish, chooseClass, setVow, canVow, setWord,
    linkTag, linkTask, noteDeath, startShade, ally, skillReady, odds, meets, fill, cut,
    ward, also, helpers, progress, finder, title,
    SLOTS, GEAR_MAX, PRICE, ATTUNE, TEMPER, LOOKS, price, owned, worn, gearBonus, look, offer, waitingPick, pick, buy, attune, temper,
    wear, setLook, gearView, loadHeroArt, checkHeroArt, heroSvg, heroOf, FACE_BOX, itemSvg };
})();
if(typeof module!=="undefined") module.exports=LanternStory;
