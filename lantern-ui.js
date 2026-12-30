// lantern-ui.js - the screens of The Lantern Road (the same pages and words as on Android)
// build: v2026.12.30-1213   (the version stamp; sw.js refuses another one)
var LanternUI = (function(){   // var: after a failed load typeof LanternUI is still safe
  const need = (name, got, path) => got !== undefined ? got : require(path);
  const L = need('Lantern', typeof Lantern !== 'undefined' ? Lantern : undefined, './lantern.js');
  const Story = need('LanternStory', typeof LanternStory !== 'undefined' ? LanternStory : undefined, './lantern-story.js');
  const Store = need('LanternStore', typeof LanternStore !== 'undefined' ? LanternStore : undefined, './lantern-store.js');
  const Packs = need('LanternPackStore', typeof LanternPackStore !== 'undefined' ? LanternPackStore : undefined, './lantern-pack-store.js');

  const ROAD = L.LANTERN_ROAD, ROAD_TITLE = 'The Lantern Road';
  const ROAD_SUMMARY = 'A lantern, a river and a long road. Finished tasks give sparks, and sparks open new scenes.';
  const ROAD_CREDITS = 'Art: the fox, the moth, the other Shades and the small lantern drawn as SVG by Claude; ' +
    'the river, the road, the ferrywoman and the large lantern generated with Google Gemini.';
  const VIRTUES = [['might', 'Might'], ['wit', 'Wit'], ['grit', 'Grit'], ['heart', 'Heart']];
  const TIER = { triumph: 'Triumph', cost: 'At a cost', setback: 'Setback' };
  const NOTE = { streak: '7-day streak', neglected: 'long avoided', vow: 'your chosen task, doubled' };
  const TARGET = { 7: 'Easy', 9: 'Fair', 11: 'Hard', 13: 'Perilous' };
  const NO_TITLE = 'This story';
  const RULES = ['+ on a habit: 1 strike, up to 3 a day', 'A daily: 2 strikes, or 3 with a 7-day streak', 'A to-do: 3 strikes',
    'Something long avoided: 1 more', 'All of today\'s dailies: 3 more',
    'Missing a day costs nothing here. Habits with the difficulty Log do not strike.'];
  const DAY_MS = 86400000, PACE_DAYS = 14;

  let host = null, roadBook = null, heroArt = null, artLoad = null, loadFailed = false, loadingBook = null;
  // What is on the screen: the id of the active story ('' = none), its book (null when it can't be played) and the
  // drawing with the gear of all packages. Set by viewNow().
  let pack = ROAD, book = null, art = null;
  let root = null, picker = null, opener = null, listening = false;
  let drafts = {};   // typed words outlive closing the game; by ref(pack, 'scene/input')
  let held = null, ui = freshUi();
  const SLOW = ['file', 'installFile', 'exportFile'];   // a big file takes a while: a tap meanwhile gets an answer
  let busy = false, slow = false, turn = 0, work = Promise.resolve();

  function freshUi(){
    return { page: 'road', drafts: drafts, boosts: {}, picked: null, vowOpen: false, vowPick: null, howOpen: false, openTask: null,
      openTag: null, lookOpen: false, shopOpen: false, forge: null, continued: false, shownAlly: null, key: '', html: '',
      story: null, fold: null, running: false, checking: false, asked: null, cover: null, said: null };
  }

  // ---------------------------------------------------------------- stories

  const own = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null;   // a package may be called "constructor"

  // {packId: book} of the stories on this device.
  const books = () => Object.assign({}, Packs.books(), roadBook ? { [ROAD]: roadBook } : {});

  // ---------------------------------------------------------------- languages
  // Only what goes to the screen is translated: the game is played and saved with books() and the English names.

  const LANG_KEY = 'questa.storyLang.v1';   // this device only: never in the game, sync or backup
  let chosen = null;   // '' = as the device; kept here too, for a localStorage that throws
  let roadTexts = new Map();   // code -> texts of The Lantern Road
  const roadLaid = new Map();
  let haveTexts = false, textLoad = null;
  function storyChoice(){
    if (chosen === null){
      try { chosen = localStorage.getItem(LANG_KEY) || ''; } catch (e) { chosen = ''; }
      if (!/^([a-z]{2})?$/.test(chosen)) chosen = '';
    }
    return chosen;
  }
  function chooseLang(code){
    chosen = code;
    try { localStorage.setItem(LANG_KEY, code); } catch (e) { /* it lasts until the app is closed */ }
  }
  function deviceLangs(){
    const n = typeof navigator === 'undefined' ? {} : navigator;
    return n.languages && n.languages.length ? n.languages : n.language ? [n.language] : [];
  }
  const pickIn = has => has.length < 2 ? 'en' : LanternPack.pick(storyChoice(), deviceLangs(), has);
  function languagesOf(id){
    if (id === ROAD) return ['en', ...roadTexts.keys()];
    const info = Packs.info(id);
    return info ? info.languages : ['en'];
  }
  const langFor = id => pickIn(languagesOf(id));

  // The book of a story as it is shown.
  function shownBook(id){
    const lang = langFor(id);
    if (lang === 'en') return own(books(), id);
    if (id !== ROAD) return Packs.shown(id, lang);
    if (!roadLaid.has(lang)) roadLaid.set(lang, LanternPack.lay(roadBook, roadTexts.get(lang)));
    return roadLaid.get(lang);
  }

  // What LanternStory takes to show a game; lang is that of the story that is played, wording that of the screens.
  const screenOf = game => ({ books: Object.fromEntries(Object.keys(books()).map(id => [id, shownBook(id)])),
    lang: langFor(game ? L.activePack(game) : ROAD), wording: uiLang() });

  function wordsOf(id){
    if (id === ROAD) return { opponent: 'Shade', road: 'road' };
    const info = Packs.info(id), words = (info && info.manifest.words) || {};
    return { opponent: words.opponent || 'opponent', road: words.road || 'road' };
  }

  // The name of a story, also without its files. The English one is what may be saved.
  function englishTitle(game, id){
    if (id === ROAD) return ROAD_TITLE;
    const info = Packs.info(id), row = game && L.packOf(game, id);
    return info ? info.manifest.title : (row && row.name[1]) || NO_TITLE;
  }

  function titleOf(game, id){
    const lang = langFor(id);
    if (lang === 'en'){
      const name = englishTitle(game, id);
      return name === NO_TITLE ? tr(NO_TITLE) : name;
    }
    return id === ROAD ? shownBook(ROAD).title || ROAD_TITLE : Packs.named(id, lang).title;
  }

  // ---------------------------------------------------------------- wording of the screens
  // The English sentence in the code is the key of its translation in lantern-ui/LL.json (the same file as in the
  // Android app); without one the English is shown. A value is a text, or {one, few, other} by the number {n}.
  // {opponent}, {road} are words of the story: also {opponents}, {Opponent}, {an opponent}. A sentence is looked up
  // with the English words of the story first ("The road goes on"), for only those can be declined.
  // What the player gathers is a spark in every story, for there is one purse; in the code it is still an ember.
  // Anything that is saved stays English: never tr() there.

  const SCREEN_LANGS = ['sk'];   // each has its lantern-ui/LL.json, also in sw.js
  const screenTexts = new Map();   // code -> Map of the texts
  let screenLoad = null;
  const uiLang = () => pickIn(['en', ...screenTexts.keys()]);
  const formOf = (n, lang) => n === 1 ? 'one' : (lang === 'sk' || lang === 'cs') && n >= 2 && n <= 4 ? 'few' : 'other';
  const inForm = (entry, n, lang) => typeof entry === 'string' ? entry : entry[formOf(n, lang)] || entry.other;

  const STORY_WORD = /^(an )?(opponent|road)(s?)$/i;
  // null when name is no word of the story. Without a number {opponents} is the plural of a list.
  function storyWord(name, id, lang, n){
    const m = STORY_WORD.exec(name);
    if (!m) return null;
    const word = m[2].toLowerCase(), english = wordsOf(id)[word], upper = /^(?:An |[A-Z])/.test(name);
    let text = m[3] && n !== 1 ? many(english) : english;
    if (lang !== 'en'){
      const theirs = id === ROAD ? null : Packs.word(id, lang, word), texts = screenTexts.get(lang);
      const forms = theirs || (english === word || id === ROAD ? texts.get(word) : null);
      if (forms) text = m[3] ? inForm(forms, n === undefined ? 2 : n, lang) : forms.one;
      return upper ? cap(text) : text;
    }
    if (m[1]) text = withA(text);
    return upper ? cap(text) : text;
  }

  // one, many: the English for 1 and for other numbers. A value may be told(): then the answer is a list for markup().
  function sentence(one, other, values, id){
    const lang = uiLang(), texts = screenTexts.get(lang), n = values.n;
    const english = other.replace(/\{([^{}]+)\}/g, (all, name) => storyWord(name, id, 'en') || all);
    const entry = texts && (texts.get(english) || texts.get(other));
    const text = entry ? inForm(entry, n, lang) : n === 1 ? one : other;
    const parts = text.split(/\{([^{}]+)\}/).map((part, i) => i % 2 === 0 ? part
      : Object.prototype.hasOwnProperty.call(values, part) ? values[part] : storyWord(part, id, entry ? lang : 'en', n));
    return parts.some(x => x && typeof x === 'object') ? parts : parts.join('');
  }
  const tr = (text, values, id = pack) => sentence(text, text, values || {}, id);
  const trn = (one, other, values, id = pack) => sentence(one, other, values, id);

  function loadScreenTexts(){
    if (screenLoad || screenTexts.size === SCREEN_LANGS.length) return;
    screenLoad = Promise.all(SCREEN_LANGS.filter(l => !screenTexts.has(l)).map(async lang => {
      try {
        const got = await fetchJson('lantern-ui/' + lang + '.json');
        if (got.v === 1) screenTexts.set(lang, new Map(Object.entries(got.texts)));
      } catch (e) { console.warn('lantern screen texts', e); }
    })).then(() => { screenLoad = null; if (screenTexts.size) render(); });
  }

  // The hero's drawing with the layers of the packages, by ref: a bare id could hit the body.
  function drawing(){
    if (!heroArt) return null;
    const layers = Object.assign({}, heroArt.layers);
    for (const id of Object.keys(books())){
      const info = Packs.info(id);
      for (const [item, layer] of Object.entries((info && info.hero && info.hero.layers) || {})) layers[L.ref(id, item)] = layer;
    }
    return Object.assign({}, heroArt, { layers: layers });
  }

  const storyNow = game => L.storyOf(game, L.activePack(game));
  const samePack = (el, game) => el.getAttribute('data-pack') === L.activePack(game);

  // ---------------------------------------------------------------- text

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const many = one => one + 's';
  const count = (n, one) => n + ' ' + (n === 1 ? one : many(one));
  const withA = word => (/^[aeiou]/i.test(word) ? 'an ' : 'a ') + word;
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
  const virtueLabel = id => (VIRTUES.find(v => v[0] === id) || ['', ''])[1];   // English, also for what is saved
  const virtueShown = id => tr(virtueLabel(id));

  // Story text says its language, for screen readers. from = the story the whole element is from; a part of a
  // line of the app is told().
  const langAttr = from => from ? ' lang="' + esc(langFor(from)) + '"' : '';
  const told = (text, from = pack) => ({ text: text, lang: langFor(from) });
  const markup = t => Array.isArray(t) ? t.map(markup).join('')
    : t && typeof t === 'object' ? '<span lang="' + esc(t.lang) + '">' + esc(t.text) + '</span>' : esc(t);
  const heading = (t, from) => '<h3 class="lt-h"' + langAttr(from) + '>' + markup(t) + '</h3>';
  const note = (t, from) => '<p class="lt-note"' + langAttr(from) + '>' + markup(t) + '</p>';
  const body = (t, from) => '<p class="lt-body"' + langAttr(from) + '>' + markup(t) + '</p>';
  const strong = (t, from) => '<p class="lt-strong"' + langAttr(from) + '>' + markup(t) + '</p>';
  const card = (inner, gold) => '<div class="lt-card' + (gold ? ' lt-gold' : '') + '">' + inner + '</div>';
  const attrs = o => Object.entries(o).map(([k, v]) => ' data-' + k + '="' + esc(v) + '"').join('');
  const button = (label, act, data, extra) => '<button type="button" class="lt-btn" data-act="' + act + '"' +
    attrs(data || {}) + ' data-key="' + esc(act + ':' + Object.values(data || {}).join('/')) + '"' + (extra || '') + '>' +
    esc(label) + '</button>';
  // The size by kind of picture, so its place is free before it has loaded.
  const KIND_SIZE = { scene: [1200, 900], shade: [768, 1024] };
  const sizeOf = (name, kind, from) => from !== ROAD ? KIND_SIZE[kind] || [512, 512]
    : /^art_(scene|map|village)_/.test(name) ? [1200, 900] : /^art_(shade|fall|nemesis|fox)_/.test(name) ? [768, 1024] : [512, 512];
  function picture(name, alt, kind, from = pack){
    if (!name) return '';
    const [width, height] = sizeOf(name, kind, from);
    return '<img class="lt-pic' + (kind ? ' lt-' + kind : '') + '" width="' + width + '" height="' + height + '" data-art="' +
      esc(name) + '" data-pack="' + esc(from) + '" alt="' + esc(alt) + '"' + (alt ? langAttr(from) : '') + '>';
  }
  const fill = (text, v) => Story.fill(text, v.words);
  const sceneOf = id => book.scenes.find(s => s.id === id) || null;

  // ---------------------------------------------------------------- road

  function where(v, stage, number){
    return note(tr('Stage {stage} of {stages}: {title}', { stage: stage.number, stages: book.stages.length, title: told(stage.title) })) +
      note(tr('Scene {scene} of {scenes}', { scene: number, scenes: stage.scenes.length }));
  }

  function whereCard(v){
    const next = v.next;
    const title = id => sceneOf(id) ? fill(sceneOf(id).title, v) : '';
    if (v.scene){
      const id = v.scene.scene.id;
      const same = s => s === id || (sceneOf(s) || {}).otherwise === id;
      const stage = book.stages.find(st => st.scenes.some(same));
      return card((stage ? where(v, stage, stage.scenes.findIndex(same) + 1) : '') + heading(v.scene.scene.title, pack));
    }
    if (next.type === 'road') return card((next.numberInStage === 1 ? picture(next.stage.opening, next.stage.openingAlt, 'scene') : '') +
      where(v, next.stage, next.numberInStage) + heading(title(next.sceneId), pack));
    if (next.type === 'prologue' || next.type === 'extra') return card(heading(title(next.sceneId), pack));
    if (next.type === 'chooseClass') return card(heading(tr('Who sets out?')));
    const after = title(book.roadGoesOn);
    return card(after ? heading(after, pack) : heading(tr('The {road} goes on')));
  }

  function roadDrawing(walked, length){
    const x = i => length > 1 ? 8 + 304 * i / (length - 1) : 8;
    const here = Math.max(0, Math.min(walked, length - 1));
    let dots = '';
    for (let i = 0; i < length; i++){
      dots += '<circle cx="' + x(i) + '" cy="12" r="3" class="' + (i < walked ? 'lt-on' : 'lt-off') + '"/>';
    }
    return '<svg class="lt-road" viewBox="0 0 320 24" role="img" aria-label="' +
      esc(tr('{Road}: {walked} of {length} scenes walked', { walked: walked, length: length })) + '"><path class="lt-way" d="M8 12H312"/><path class="lt-walked" d="M8 12H' + x(here) + '"/>' +
      dots + '<circle cx="' + x(here) + '" cy="12" r="8" class="lt-here"/></svg>';
  }

  function rules(){
    return card(strong(tr('Your tasks light this {road}')) +
      body(tr('Every stage has {an opponent} in the way. Finishing your real tasks wears it down. They also give sparks, ' +
        'and a spark opens the next scene.')) + RULES.map(t => note(tr(t))).join(''));
  }

  // What the game is for, before its rules: the first thing a new player of The Lantern Road reads.
  function welcome(){
    return heading(tr('Your tasks can light a road')) + picture('art_scene_waking_road', '', '', ROAD) +
      body(tr('Ticking off a task is a small thing, and by supper it is mostly forgotten. On The Lantern Road it leaves a light behind. This is a story inside Questa, and only what you really do moves it on.')) +
      card(picture('art_item_first_mile_lantern', '', 'shade', ROAD) + strong(tr('A task lights the lantern')) +
        body(tr('Water the plants, send that email, take the walk. The first task you finish each day brings a spark, and a spark opens the next scene: a minute of reading and a choice that is yours.'))) +
      card(picture('art_shade_naysayer', '', 'shade', ROAD) + strong(tr('What stops you gets a face')) +
        body(tr('The fog in your head, the long list of reasons, the word "later". On this road they are Shades, and every strike from a finished task wears one down. At the end of each stage your hero picks a new piece of gear.'))) +
      card(picture('art_scene_x_welcome', '', '', ROAD) + strong(tr('The road waits for you')) +
        body(tr('Miss a day, or a week, and you lose nothing on this road. The first task after a missed day even brings two sparks.')));
  }
  const firstScenes = () => body(tr('It begins with three short scenes. They cost nothing and no answer is wrong. What you do in them suggests who you are on this road.'));

  // Folded: the rules with their numbers and, once the story has begun, the welcome again.
  function howItWorks(again){
    return button(ui.howOpen ? tr('Hide how this works') : tr('How this works'), 'howOpen', {}, ' aria-expanded="' + ui.howOpen + '"') +
      (ui.howOpen ? (again ? welcome() : '') + rules() : '');
  }

  function emberNote(v){
    const n = v.today.toNextEmber;
    if (n === null) return tr('You have all of today\'s sparks. Your first task tomorrow brings the next.');
    if (n === 1) return pack === ROAD ? tr('Finish a task you have not done today to light the lantern.')
      : tr('Finish a task you have not done today for the next spark.');
    return pack === ROAD ? tr('Finish {n} more different tasks today to light the lantern.', { n: n })
      : tr('Finish {n} more different tasks today for the next spark.', { n: n });
  }

  function nextPart(v){
    const next = v.next, here = { pack: pack };
    if (v.scene) return button(tr('Return to the scene'), 'story');
    if (next.type === 'prologue') return button(storyNow(held.game).prologueWalked ? tr('Read on') : tr('Begin'), 'open', here);
    if (next.type === 'extra') return button(tr('Read'), 'open', here);
    if (next.type === 'chooseClass') return button(tr('Choose your class'), 'story');
    if (next.type === 'road'){
      const out = button(tr('Open the next scene (1 spark)'), 'open', here, v.embers > 0 && !next.guarded ? '' : ' disabled');
      if (next.guarded) return out + note(v.shade ? tr('{name} stands in the way. Your tasks wear it down.', { name: told(v.shade.name) })
        : tr('{An opponent} stands in the way. Your tasks wear it down.'));
      return v.embers <= 0 ? out + note(emberNote(v)) : out;
    }
    const end = sceneOf(book.roadGoesOn);
    return end ? picture(end.picture, end.pictureAlt, 'scene') + body(fill(end.text, v), pack) : '';
  }

  function shadePart(s){
    let out = s.fallen ? heading(tr('{name} has fallen', { name: told(s.name) })) : heading(s.name, pack);
    if (!s.fallen){
      out += '<progress class="lt-bar" max="' + s.health + '" value="' + s.damage + '" aria-label="' + esc(tr('Damage')) + '"></progress>' +
        note(trn('{damage} of {n} strike. It guards the last scene of this stage.',
          '{damage} of {n} strikes. It guards the last scene of this stage.', { damage: s.damage, n: s.health }));
    }
    out += picture(s.picture, s.pictureAlt, 'shade') + body(s.text, pack);
    if (s.vow !== null) out += note(tr('Your chosen task: {task}. It strikes double.', { task: s.vow }));
    return card(out, s.fallen);
  }

  function vowPart(tasks){
    let out = button(ui.vowOpen ? tr('Not now') : tr('Choose a task that strikes double'), 'vowOpen');
    if (!ui.vowOpen) return out;
    out += note(tr('Pick the habit or daily that matters most in this stage. It stays until the stage ends. Not doing it costs nothing.'));
    for (const t of tasks){
      const on = ui.vowPick === t.id;
      out += button(t.title, 'vowPick', { id: t.id },
        ' aria-pressed="' + on + '" aria-label="' + esc(t.title + ', ' + tr(t.type)) + '"');
    }
    return out + button(tr('This one'), 'vow', { pack: pack }, tasks.some(t => t.id === ui.vowPick) ? '' : ' disabled');
  }

  // off: no story is chosen, so nothing can strike.
  function todayPart(today, shade, off){
    let out = today.strikes.length || off ? '' : body(tr('No strikes yet. Tick a daily, tap + on a habit or finish a to-do.'));
    for (const s of today.strikes){
      out += strong(trn('{task}: {n} strike', '{task}: {n} strikes', { task: s.title, n: s.strikes }));
      if (s.notes.length) out += note(cap(s.notes.map(n => tr(NOTE[n] || n)).join(', ')));
    }
    out += note(today.toNextEmber === null ? tr('You have all of today\'s sparks.')
      : trn('Next spark: {n} more task.', 'Next spark: {n} more tasks.', { n: today.toNextEmber }));
    const useful = shade !== null && (!shade.fallen || shade.moreToCome);
    if (useful && !today.fullLantern && today.dailiesLeft > 0){
      out += note(tr('All of today\'s dailies done gives 3 more strikes. Still open: {left}.', { left: today.dailiesLeft }));
    }
    if (today.toFind !== null) out += note(trn('Something to find on the {road}: {n} more task.',
      'Something to find on the {road}: {n} more tasks.', { n: today.toFind }));
    if (shade && shade.fallen && shade.moreToCome) out += note(tr('Strikes you land now help against the next {opponent}.'));
    return heading(tr('Today')) + card(out) +
      (today.find !== null ? findCard(today) : '');
  }

  function findCard(today){
    const by = today.finder;
    return card((by ? picture(by.picture, by.pictureAlt, 'shade') + body(by.line, pack) : '') +
      note(tr('Found on the {road} today')) + picture(today.findPicture, '', 'small') + body(today.find, pack), true);
  }

  // The road page when no story can be played here.
  function noStory(why){
    const message = (head, text, label) => card(heading(head) + body(text) + button(label, 'stories', { from: 'road' }));
    if (why === 'off') return message(tr('No story chosen'),
      tr('Your tasks still bring sparks, but nothing strikes until you choose a story.'), tr('Choose a story'));
    const title = titleOf(held.game, pack);
    if (why === 'noFiles') return message(tr('{title} is not on this device', { title: told(title) }),
      tr('Your tasks still count. Install the story here to read on.'), tr('Go to your stories'));
    return message(tr('{title} needs its newer version', { title: told(title) }), pack === ROAD ? tr(UPDATE_APP)
      : tr('You have already read on with a newer version of this story. Install that one here to go on.'), tr('Go to your stories'));
  }

  function roadPage(v){
    if (v.next.type === 'none') return noStory(v.next.why) + pickCard(v.gear.pick) + todayPart(v.today, null, v.next.why === 'off');
    // Before the first Begin: what this is for. Another story has only the rules.
    const fresh = v.classId === null && !v.scene && !storyNow(held.game).prologueWalked;
    const welcomed = fresh && pack === ROAD;   // it stays free of numbers
    let out = welcomed ? welcome() + firstScenes()
      : whereCard(v) + (v.roadLength > 0 ? roadDrawing(v.walked, v.roadLength) : '') + (fresh ? rules() : '');
    out += nextPart(v);
    if (v.shade && !welcomed){
      out += shadePart(v.shade);
      if (v.classId !== null && !v.shade.fallen && v.shade.vow === null && v.tasks.some(t => t.canStrike)) out += vowPart(v.tasks.filter(t => t.canStrike));
    }
    return out + pickCard(v.gear.pick) + (welcomed ? '' : todayPart(v.today, v.shade)) +
      (!fresh || pack === ROAD ? howItWorks(!fresh && pack === ROAD) : '');
  }

  // ---------------------------------------------------------------- gear

  const SLOT_LABEL = { hand: 'Hand', off: 'Off hand', head: 'Head', cloak: 'Cloak' };
  const LOOK_LABEL = { skin: 'Skin', hair: 'Hair', haircolor: 'Hair colour', face: 'Face' };

  const bonusText = item => virtueLabel(item.virtue) ? virtueShown(item.virtue) + ' +' + item.level : tr('No bonus');
  function itemCard(item, extra){
    const from = L.splitRef(item.id)[0];
    return card(Story.itemSvg(art, item, 'lt-item') + strong(item.name, from) +
      note(item.rare ? tr('{bonus}, rare', { bonus: bonusText(item) }) : bonusText(item)) + body(item.text, from) + extra);
  }
  // A button that needs its item in its name for a screen reader.
  const itemButton = (label, act, item, data, spoken) => button(label, act, Object.assign({ id: item.id }, data),
    ' aria-label="' + esc(spoken) + '"');

  function figure(v){
    const names = Object.values(v.gear.worn).filter(Boolean).map(item => item.name);
    const label = (v.classId === null ? tr('Your hero') : tr('Your hero, {class}', { class: tr(cap(v.classId)) })) + '. ' +
      (names.length ? tr('Wearing: {items}.', { items: names.join(', ') }) : tr('Nothing worn yet.'));
    return Story.heroSvg(art, { look: v.gear.look, cls: v.classId, worn: v.gear.worn }, label, 'lt-hero');
  }

  function pickCard(pick){
    if (!pick) return '';
    const who = { name: told(pick.name, pick.pack) };
    return card(strong(pick.items.length === 3 ? tr('{name} left something behind. Pick one of three.', who)
      : tr('{name} left something behind. Pick one.', who)) +
      pick.items.map(item => itemCard(item, itemButton(tr('Take this one'), 'take', item, { stage: pick.stage, pack: pick.pack },
        tr('Take this one: {item}', { item: item.name })))).join(''), true);
  }

  const fold = (label, act, open, data) => button(label, act, data, ' aria-expanded="' + open + '"');

  // The face alone, near enough to tell the six apart.
  const CLOSE_BOX = [66, 41, 68, 68];

  // Each choice is the head of the hero with that one thing changed, without a hat; until the drawing is here its number.
  // A hero without hair borrows the first hair to show the colours on.
  function lookChoice(key, value, look, cls){
    const shown = Object.assign({}, look, key === 'haircolor' && look.hair === 0 ? { hair: 1 } : {}, { [key]: value });
    const head = Story.heroSvg(art, { look: shown, cls: cls, worn: {} }, '', 'lt-face', key === 'face' ? CLOSE_BOX : Story.FACE_BOX);
    const on = look[key] === value;
    const none = key === 'hair' && value === 0, label = none ? tr('None') : String(value), what = tr(LOOK_LABEL[key]);
    // The English is read as "Skin: 3"; a translation says it with the number of looks.
    const spoken = none ? tr('{look}: None', { look: what }) : uiLang() === 'en' ? what + ': ' + label
      : tr('{look} {value} of {last}', { look: what, value: value, last: Story.LOOKS[key].max });
    return '<button type="button" class="lt-btn" data-act="look" data-look="' + key + '" data-value="' + value +
      '" data-key="look:' + key + '/' + value + '" aria-pressed="' + on + '" aria-label="' +
      esc(spoken) + '">' +
      (head || esc(label)) + '</button>';
  }

  function lookPart(look, cls){
    let out = fold(tr('Change your look'), 'lookOpen', ui.lookOpen);
    if (!ui.lookOpen) return out;
    for (const [key, range] of Object.entries(Story.LOOKS)){
      let choices = '';
      for (let value = range.min; value <= range.max; value++) choices += lookChoice(key, value, look, cls);
      out += note(tr(LOOK_LABEL[key])) + '<div class="lt-looks" role="group" aria-label="' + esc(tr(LOOK_LABEL[key])) + '">' +
        choices + '</div>';
    }
    return out;
  }

  function forgePart(item){
    const open = ui.forge === item.id;
    let out = button(tr('At the forge'), 'forge', { id: item.id },
      ' aria-expanded="' + open + '" aria-label="' + esc(tr('At the forge: {item}', { item: item.name })) + '"');
    if (!open) return out;
    out += note(tr('Change its virtue: {price} gold', { price: Story.ATTUNE })) + '<div class="lt-row" role="group" aria-label="' +
      esc(tr('Change its virtue: {item}', { item: item.name })) + '">' + VIRTUES.filter(x => x[0] !== item.virtue).map(([virtue, label]) =>
        itemButton(tr(label), 'attune', item, { virtue: virtue },
          tr('Change {item} to {virtue} for {price} gold', { item: item.name, virtue: tr(label), price: Story.ATTUNE }))).join('') + '</div>';
    if (item.level === 1){
      out += itemButton(tr('Temper to +2: {price} gold', { price: Story.TEMPER }), 'temper', item, {},
        tr('Temper {item} to +2 for {price} gold', { item: item.name, price: Story.TEMPER }));
    }
    return out;
  }

  function gearPage(v){
    const gear = v.gear;
    const bonus = VIRTUES.filter(x => gear.bonus[x[0]] > 0).map(x => tr(x[1]) + ' +' + gear.bonus[x[0]]).join(', ');
    let out = heading(tr('Gear')) + figure(v) + strong(tr('Your gear on a roll: {bonus}', { bonus: bonus || tr('Nothing yet') })) +
      note(tr('Your gold: {gold}', { gold: Math.floor(host.gold() * 100) / 100 })) + lookPart(gear.look, v.classId) + pickCard(gear.pick);
    out += heading(tr('Worn and carried')) + (gear.owned.length ? '' : note(tr('Nothing yet. A fallen {opponent} leaves something behind.')));
    for (const slot of Story.SLOTS){
      const list = gear.owned.filter(item => item.slot === slot);
      if (!list.length) continue;
      const from = item => L.splitRef(item.id)[0];
      out += note(tr(SLOT_LABEL[slot])) + list.map(item => itemCard(item,
        (from(item) === pack ? '' : note(tr('From {title}', { title: told(titleOf(held.game, from(item)), from(item)) }))) +
        (item.worn ? note(tr('Worn')) + itemButton(tr('Take off'), 'takeOff', item, { slot: slot }, tr('Take off: {item}', { item: item.name }))
          : itemButton(tr('Wear'), 'wear', item, { slot: slot }, tr('Wear: {item}', { item: item.name }))) + forgePart(item))).join('');
    }
    out += heading(tr('For gold')) + fold(tr('See what is for sale'), 'shopOpen', ui.shopOpen);
    if (ui.shopOpen){
      out += gear.shop.length ? gear.shop.map(item => itemCard(item, note(tr('{price} gold', { price: Story.PRICE })) +
        itemButton(tr('Buy'), 'buy', item, {}, tr('Buy {item} for {price} gold', { item: item.name, price: Story.PRICE })))).join('')
        : note(tr('Nothing left to buy.'));
    }
    return out;
  }

  // ---------------------------------------------------------------- scene

  const oddsText = o => tr('Triumph {triumph}%, at a cost {cost}%, setback {setback}%', o);

  const boostKey = (scene, choice) => L.ref(pack, scene + '/' + choice);
  const boostRow = (text, on, scene, choice, which) => '<label class="lt-check"><input type="checkbox" data-boost="' +
    which + '" data-id="' + esc(boostKey(scene, choice)) + '" data-key="' + esc(which + ':' + boostKey(scene, choice)) + '"' +
    (on ? ' checked' : '') + '><span>' + markup(text) + '</span></label>';

  const classInfo = id => book && book.classes.find(x => x.id === id) || Story.CLASSES.find(x => x.id === id);

  // A book without classes of its own has Story.CLASSES, the stand-in. Those are texts of the app, in its language.
  const usual = info => Story.CLASSES.some(x => x.id === info.id && x.line === info.line);
  const classBody = (info, text, v) => usual(info) ? body(tr(text)) : body(fill(text, v), pack);
  const classNote = (info, text, v) => usual(info) ? note(tr(text)) : note(fill(text, v), pack);
  const skillName = info => usual(info) ? tr(info.skill) : told(info.skill, pack);

  function choiceCard(v, open, c){
    const choice = c.choice, roll = choice.roll, scene = open.scene.id;
    if (c.locked){
      return card('<button type="button" class="lt-choice" disabled' + langAttr(pack) + '>' + esc(choice.text) + '</button>' +
        note(choice.lockedHint === null ? tr('Locked: something you do not have yet')
          : tr('Locked: {hint}', { hint: told(choice.lockedHint) })));
    }
    const boost = ui.boosts[boostKey(scene, choice.id)] || { skill: false, ally: true };
    const canSkill = roll !== null && open.skillReady && c.oddsWithSkill !== null;
    const useSkill = canSkill && boost.skill, useAlly = roll !== null && open.ally !== null && boost.ally;
    let facts = '', extra = '';
    if (roll !== null){
      const bonus = c.bonus + (useSkill ? 2 : 0) + (useAlly ? 1 : 0);
      const virtue = virtueShown(roll.virtue);
      facts = '<span class="lt-facts">' + esc(c.gear ? tr('{virtue} +{bonus} (gear +{gear})', { virtue: virtue, bonus: bonus, gear: c.gear })
        : virtue + ' +' + bonus) + (c.ward ? ' (' + esc(tr('Your ward')) + ' +' + c.ward + ')' : '') + '</span><span class="lt-facts">' +
        esc(TARGET[roll.target] ? tr('Target {target} ({level})', { target: roll.target, level: tr(TARGET[roll.target]) })
          : tr('Target {target}', { target: roll.target })) +
        '</span><span class="lt-facts">' + esc(oddsText(L.odds(roll.target, bonus))) + '</span>';
    }
    if (canSkill){
      const info = classInfo(v.classId);
      extra += boostRow(tr('{skill}: +{bonus} on this roll, once per chapter',
        { skill: info ? skillName(info) : tr('Class skill'), bonus: 2 }), boost.skill, scene, choice.id, 'skill');
    }
    if (roll !== null && open.ally !== null){
      extra += boostRow(tr('{ally} stands with you: +{bonus} on this roll, once per stage', { ally: open.ally, bonus: 1 }), boost.ally, scene, choice.id, 'ally');
    }
    return card('<button type="button" class="lt-choice" data-act="choose" data-scene="' + esc(scene) + '" data-seed="' + esc(storyNow(held.game).open.seed) +
      '" data-pack="' + esc(pack) + '" data-id="' + esc(choice.id) +
      '" data-key="choose:' + esc(choice.id) + '"><span' + langAttr(pack) + '>' + esc(choice.text) + '</span>' + facts + '</button>' + extra);
  }

  function die(face){
    const lo = 14, mid = 28, hi = 42, pips = [];
    if (face % 2 === 1) pips.push([mid, mid]);
    if (face >= 2) pips.push([lo, lo], [hi, hi]);
    if (face >= 4) pips.push([hi, lo], [lo, hi]);
    if (face === 6) pips.push([lo, mid], [hi, mid]);
    return '<svg class="lt-die" viewBox="0 0 56 56" aria-hidden="true"><rect width="56" height="56" rx="10"/>' +
      pips.map(p => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="5"/>').join('') + '</svg>';
  }

  function gained(v, outcome){
    let out = '';
    for (const m of outcome.memories.map(id => book.memories.find(x => x.id === id)).filter(Boolean)){
      out += card(note(tr('New memory')) + picture(m.picture, '', 'small') + body(fill(m.line, v), pack), true);
    }
    for (const i of outcome.items.map(id => book.items.find(x => x.id === id)).filter(Boolean)){
      out += card(note(tr('New item')) + picture(i.picture, fill(i.name, v)) + body(fill(i.name, v), pack) + note(fill(i.text, v), pack), true);
    }
    return out;
  }

  // The story, scene and seed a button was drawn for.
  const shownAttrs = scene => ({ scene: scene, seed: storyNow(held.game).open.seed, pack: pack });
  function isShown(el, game){
    const story = storyNow(game), open = story && story.open;
    return !!open && samePack(el, game) && open.scene === el.getAttribute('data-scene') && open.seed === el.getAttribute('data-seed');
  }

  function resultPart(v, r){
    let out = r.choiceText ? note(tr('You chose: {choice}', { choice: told(r.choiceText) })) : '';
    if (r.tier !== null){
      const roll = { die1: r.die1, die2: r.die2, bonus: r.bonus, total: r.die1 + r.die2 + r.bonus, target: r.target };
      out += '<div class="lt-dice">' + die(r.die1) + die(r.die2) + '</div>' +
        '<p class="lt-body" aria-label="' + esc(tr('Dice {die1} and {die2}, plus {bonus}, makes {total}. Target {target}.', roll)) + '">' +
        esc(tr('{die1} + {die2} + {bonus} = {total}, target {target}', roll)) + '</p>';
      if (r.ally !== null) out += note(tr('{ally} stood with you: +{bonus}', { ally: r.ally, bonus: 1 }));
      out += heading(tr(TIER[r.tier] || r.tier));
    }
    return out + body(r.outcome.text, pack) + gained(v, r.outcome) + button(tr('Continue'), 'finish', shownAttrs(v.scene.scene.id));
  }

  function inputField(scene, input){
    const key = L.ref(pack, scene + '/' + input.key);
    return '<label class="lt-field"><span' + langAttr(pack) + '>' + esc(input.prompt) + '</span><input type="text"' + langAttr(pack) + ' maxlength="' +
      Math.max(0, input.maxLength) + '" placeholder="' + esc(input.default) + '" value="' + esc(ui.drafts[key]) +
      '" data-draft="' + esc(key) + '" data-key="' + esc(key) + '"></label>' + chips(input, key);
  }

  // Up to 8 names of the user's own to tap; a tap fills the field above.
  const CHIPS = 8;
  function chips(input, key){
    const from = input.pick === 'habits' ? host.tasks().filter(t => t.type === 'habit' || t.type === 'daily').map(t => t.title)
      : input.pick === 'rewards' ? host.rewards().map(r => r.title) : [];
    const names = [...new Set(from.map(name => Story.cut(String(name || '').trim(), input.maxLength).trim()).filter(Boolean))].slice(0, CHIPS);
    if (!names.length) return '';
    const label = tr('From your own list');
    return note(label) + '<div class="lt-row" role="group" aria-label="' + esc(label) + '">' +
      names.map(name => button(name, 'chip', { field: key, max: input.maxLength, text: name })).join('') + '</div>';
  }

  // The block a scene shows below its text.
  function showPart(v, open){
    const list = (label, inner) => inner ? card(strong(tr(label)) + inner) : '';
    if (open.scene.show === 'items') return list('What you carry', itemsOf(v)
      .map(i => picture(i.picture, '', 'small') + body(fill(i.name, v), pack)).join(''));
    if (open.scene.show === 'helpers') return list('Your helpers', open.helpers.map(name => body(name)).join(''));
    return open.scene.show === 'chronicle' ? summaryCard(v.summary) : '';
  }
  const itemsOf = v => v.items.map(id => book.items.find(x => x.id === id)).filter(Boolean);

  function summaryCard(s){
    const row = (label, value) => note([tr(label) + ': ', value]);
    return card(strong(tr('Your road so far')) + (s.title === null ? '' : strong(s.title, pack)) +
      row('Days on the road', s.days) + row('Finished tasks', s.tasks) + row('{Opponents} that fell', s.fallen) +
      s.kept.map(row => note(row.label, pack) + row.words.map(w => body(w, pack)).join('')).join(''), true);
  }

  function scenePage(v){
    const open = v.scene, scene = open.scene;
    let out = picture(scene.picture, scene.pictureAlt, 'scene') + (open.stageTitle !== null ? note(open.stageTitle, pack) : '') +
      heading(scene.title, pack);
    const added = open.also.map(t => body(t, pack)).join('') + showPart(v, open);
    if (open.result) out += added + resultPart(v, open.result);
    else {
      out += body(scene.text, pack) + added + scene.inputs.map(i => inputField(scene.id, i)).join('') +
        open.choices.map(c => choiceCard(v, open, c)).join('');
    }
    return out + button(tr('To the {road}'), 'road');
  }

  function classPage(v){
    const picked = ui.picked === null ? v.next.suggested : ui.picked;
    let out = heading(tr('Who sets out?'));
    for (const info of book.classes){
      const on = picked === info.id;
      out += card('<button type="button" class="lt-choice" role="radio" aria-checked="' + on + '" data-act="pick" data-id="' +
        esc(info.id) + '" data-key="pick:' + esc(info.id) + '">' + esc(tr(cap(info.id))) + '</button>' +
        (info.id === v.next.suggested ? '<p class="lt-suggest">' + esc(tr('Suggested by your first choices')) + '</p>' : '') +
        (on ? note(tr('Selected')) : '') + classBody(info, info.line, v) +
        note(tr('Virtue: {virtue}', { virtue: virtueShown(info.virtue) })) + classNote(info, info.fit, v) +
        note(tr('{skill}: adds {bonus} to one roll per chapter', { skill: skillName(info), bonus: 2 })), on);
    }
    return out + (picked === null ? button(tr('Pick a class'), 'class', {}, ' disabled')
      : button(tr('Walk as {class}', { class: tr(cap(picked)) }), 'class', { id: picked }));
  }

  // ---------------------------------------------------------------- hero and chronicle

  function virtueCards(v, info){
    return VIRTUES.map(([id, label]) => {
      const value = v.virtues[id] || 0;
      let out = strong(tr('{virtue} {value} of {max}', { virtue: tr(label), value: value, max: 3 }));
      if (value < 3) out += note(tr('{done} of {need} tasks to the next point', { done: v.virtueProgress[id] || 0, need: 12 }));
      if (v.fedBy[id].length) out += note(tr('Fed most by: {tasks}', { tasks: v.fedBy[id].join(', ') }));
      if (info && info.virtue === id) out += note(tr('Your class virtue: tasks without a link feed it too.'));
      return card(out);
    }).join('');
  }

  // The virtue a task has from its tags, as the count takes it (virtueByTask in lantern-store).
  function tagVirtue(id, tags, links){
    const task = host.tasks().find(t => t.id === id);
    for (const held of (task && task.tags) || []){
      const tag = tags.find(x => x.name === held);   // a task may hold a tag name instead of its id
      const virtue = links[tag ? tag.id : held];
      if (virtue) return virtue;
    }
    return null;
  }

  function linkCard(kind, id, name, linked, unlinked, open){
    let out = '<button type="button" class="lt-choice" aria-expanded="' + open + '" data-act="expand" data-kind="' + kind +
      '" data-id="' + esc(id) + '" data-key="' + kind + ':' + esc(id) + '"><span>' + esc(name) + '</span><span class="lt-facts">' +
      esc(linked ? tr('Feeds {virtue}', { virtue: virtueShown(linked) }) : unlinked) + '</span></button>';
    if (open){
      out += '<div class="lt-row" role="group">' + [['', 'None']].concat(VIRTUES).map(([virtue, english]) => {
        const on = (linked || '') === virtue, label = virtue ? tr(english) : tr('None');
        return button(label, kind === 'task' ? 'linkTask' : 'linkTag', { id: id, virtue: virtue },
          ' aria-pressed="' + on + '" aria-label="' + esc(name + ': ' + label) + '"');
      }).join('') + '</div>';
    }
    return card(out);
  }

  function heroPage(v, tags){
    const info = classInfo(v.classId);
    let out = heading(v.classId === null ? tr('Your hero') : tr(cap(v.classId))) + figure(v);
    out += info ? classBody(info, info.line, v) : note(tr('Your class is chosen at the end of the prologue.'));
    if (info) out += note(tr('To change it, use the Orb of Rebirth on the Rewards tab.'));
    out += heading(tr('Virtues')) + virtueCards(v, info) + heading(tr('Your habits and dailies'));
    out += v.tasks.length ? note(tr('Optional: tap a task to pick the virtue it feeds from now on. This wins over its tags.'))
      : note(tr('You have no habits or dailies yet.'));
    out += v.tasks.map(t => {
      const byTag = tagVirtue(t.id, tags, v.tagLinks);
      return linkCard('task', t.id, t.title, v.taskLinks[t.id],
        byTag ? tr('Feeds {virtue} by its tag', { virtue: virtueShown(byTag) }) : tr('By its tags or your class'), ui.openTask === t.id);
    }).join('');
    out += heading(tr('Your tags'));
    out += tags.length ? note(tr('Optional: tap a tag to pick the virtue it feeds.'))
      : note(tr('You have no tags yet. Linking tags to virtues is optional.'));
    out += tags.map(t => linkCard('tag', t.id, t.name, v.tagLinks[t.id], tr('Not linked'), ui.openTag === t.id)).join('');
    out += heading(tr('Memories')) + (v.memories.length ? '' : note(tr('None yet. The {road} gives them.')));
    out += v.memories.map(id => book.memories.find(x => x.id === id)).filter(Boolean)
      .map(m => card(picture(m.picture, '', 'small') + body(fill(m.line, v), pack))).join('');
    out += heading(tr('Items')) + (v.items.length ? '' : note(tr('Your pockets are light for now.')));
    out += itemsOf(v).map(i => card(picture(i.picture, fill(i.name, v)) + strong(fill(i.name, v), pack) + note(fill(i.text, v), pack))).join('');
    return out;
  }

  function chroniclePage(v){
    // The summary belongs to a story that shows it itself, once its road is walked.
    const whole = book && v.walked >= v.roadLength && book.scenes.some(s => s.show === 'chronicle');
    let out = (v.village ? card(picture(v.village.picture, v.village.pictureAlt, 'scene') +
      (whole ? '' : note(tr('Finished tasks') + ': ' + v.summary.tasks))) : '') + (whole ? summaryCard(v.summary) : '') +
      heading(tr('Chronicle')) + (v.chronicle.length ? '' : note(tr('Your story starts with the first choice.')));
    out += v.chronicle.map(e => card(strong(e.title, pack) + note(tr('You chose: {choice}', { choice: told(e.choiceText) })) +
      (e.tier !== null ? note(tr(TIER[e.tier] || e.tier)) : '') + body(e.resultText, pack))).join('');
    if (v.fallen.length) out += heading(tr('{Opponents} that fell')) + v.fallen.map(s => card(picture(s.picture, s.pictureAlt, 'shade') + strong(s.name, pack) + body(s.text, pack))).join('');
    if (v.finds.length) out += heading(tr('Found on the {road}')) + v.finds.map(t => card(picture(t.picture, '', 'small') + body(t.text, pack))).join('');
    return out;
  }

  // ---------------------------------------------------------------- the stories page

  const UPDATE_APP = 'Update Questa to continue the game here';
  const NOTHING = 'That did not work. Nothing was changed.';

  // What a story is here: its status line and the steps it offers.
  const STORY_STATES = {
    playing: ['You are playing this story.', ['play', 'restart', 'uninstall', 'forget']],
    ready: ['Installed.', ['play', 'restart', 'uninstall', 'forget']],
    noFiles: ['Its files are not on this device.', ['here', 'uninstall', 'forget']],
    update: ['You have already read on with a newer version of this story.', ['newer', 'uninstall', 'forget']],
    remembered: ['Uninstalled. Your place and gear are remembered.', ['again', 'forget']],
    gone: ['Not installed.', ['install']],
    // Only The Lantern Road: its text comes with the app.
    oldApp: [UPDATE_APP, ['uninstall', 'forget']],
    notLoaded: ['The story could not be loaded.', ['retry', 'uninstall', 'forget']],
    fresh: ['Installed.', ['play']],   // there is no game yet
  };
  const STEP_LABEL = { play: 'Play this story', restart: 'Start again', uninstall: 'Uninstall', forget: 'Forget this story',
    here: 'Install here', newer: 'Install the newer version', again: 'Install again', install: 'Install', retry: 'Try again' };
  const INSTALLS = ['here', 'newer', 'again', 'install'];
  // The steps that take something away wait under "Manage", each with what it means.
  const STEP_MEANS = {
    restart: 'Read the story from the beginning. Your gear and finds stay.',
    uninstall: 'Put the story away on all your devices, with its gear. Your place, gear and finds are remembered: ' +
      'install it again and you go on where you stopped.',
    forget: 'Delete the story with your place, gear and finds on all your devices. If you install it again, it starts as new.',
  };
  const ALWAYS_STAYS = 'Your tasks, gold, level and other stories always stay as they are.';

  function storyState(game, id){
    if (!game) return 'fresh';
    const p = L.packOf(game, id);
    if (!p || p.on[0] !== 1) return p && (p.story || p.gear.length || p.finds.length) ? 'remembered' : 'gone';
    if (id === ROAD && !roadBook) return 'notLoaded';
    const why = Story.canPlay(game, own(books(), id), id);
    if (why === 'ok') return L.activePack(game) === id ? 'playing' : 'ready';
    return why === 'update' && id === ROAD ? 'oldApp' : why;
  }

  function begun(game, id){
    const story = game && L.storyOf(game, id);
    return !!story && (story.open !== null || story.choices.length > 0 || story.prologueWalked > 0 || story.walked > 0);
  }

  // A story that comes with the app always stays. In everything else it is a story like any other.
  const builtIn = id => id === ROAD;
  const LEAVES = ['uninstall', 'forget'];

  const storySteps = (game, id) => STORY_STATES[storyState(game, id)][1]
    .filter(step => step === 'restart' ? begun(game, id) : !builtIn(id) || !LEAVES.includes(step));

  // The active one first, then the installed ones, then those that are only remembered, each by title.
  function listed(game){
    const row = id => {
      const p = game && L.packOf(game, id);
      return { id: id, group: game && L.activePack(game) === id ? 0 : !game || p && p.on[0] === 1 ? 1 : 2,
        name: titleOf(game, id).toLowerCase() };
    };
    const ids = (game ? game.packs.map(x => x[0]) : []).filter(id => id !== ROAD && storyState(game, id) !== 'gone');
    const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
    return [ROAD].concat(ids).map(row)
      .sort((a, b) => a.group - b.group || order(a.name, b.name) || order(a.id, b.id)).map(x => x.id);
  }

  const MB = 1024 * 1024;
  const sizeText = bytes => (Math.max(1, Math.round(bytes * 10 / MB)) / 10).toFixed(1) + ' MB';
  const off = () => ui.running ? ' disabled' : '';   // one step at a time

  function stepButton(step, id, title){
    const label = step === 'play' && begun(held.game, id) ? tr('Continue this story') : tr(STEP_LABEL[step]);
    const means = STEP_MEANS[step] && tr(STEP_MEANS[step]);
    const act = !INSTALLS.includes(step) ? step : id === ROAD ? 'installRoad' : 'file';
    const spoken = ' aria-label="' + esc(step === 'uninstall' ? label + ' ' + title : label + ': ' + title) + '"' + off();
    if (!means) return button(label, act, { pack: id }, spoken);
    return '<button type="button" class="lt-choice lt-step-' + step + '" data-act="' + act + '"' + attrs({ pack: id, key: act + ':' + id }) +
      ' aria-describedby="lt-means-' + step + '"' + spoken + '><span class="lt-strong">' + esc(label) + '</span><span class="lt-facts" id="lt-means-' +
      step + '">' + esc(means) + '</span></button>';
  }

  // Only one part of one card is open at a time.
  const foldButton = (label, part, id, spoken) => button(label, 'fold', { pack: id, part: part },
    ' aria-expanded="' + (ui.fold === part + ':' + id) + '" aria-label="' + esc(spoken) + '"');

  // What the package says about itself, on its card and in the question.
  const facts = m => note(tr('For ages {age} and up', { age: m.age })) + note(tr('Licence: {licence}', { licence: m.licence })) +
    note(tr('Size: {size}', { size: sizeText(m.size) }));

  function storyCard(game, id){
    const title = titleOf(game, id), info = Packs.info(id), row = game && L.packOf(game, id), state = storyState(game, id);
    const author = info ? info.manifest.author : row ? row.name[2] : '';
    const steps = storySteps(game, id), kept = steps.filter(step => STEP_MEANS[step]);
    const cover = info ? info.manifest.cover.slice(4, -5) : id === ROAD && roadBook ? 'art_scene_waking_road' : '';
    let out = picture(cover, '', 'banner', id) + '<p class="lt-strong lt-name"' + langAttr(id) + '>' + esc(title) + '</p>' +
      (id !== ROAD && author ? note(tr('by {author}', { author: author })) : '') +
      '<p class="' + (state === 'playing' ? 'lt-embers' : 'lt-note') + '">' + esc(tr(STORY_STATES[state][0])) + '</p>' +
      steps.filter(step => !STEP_MEANS[step]).map(step => '<div class="lt-main">' + stepButton(step, id, title) + '</div>').join('');
    const about = !!info || id === ROAD;
    if (about || kept.length) out += '<div class="lt-pair">' +
      (about ? foldButton(tr('About'), 'about', id, tr('About this story: {title}', { title: title })) : '') +
      (kept.length ? foldButton(tr('Manage'), 'manage', id, tr('Manage: {title}', { title: title })) : '') + '</div>';
    if (info && ui.fold === 'about:' + id){
      const m = info.manifest;
      // Credits have no translation: under a translated screen they are marked as English.
      out += body(Packs.named(id, langFor(id)).summary, id) + note(tr('Version {version}', { version: m.version })) +
        facts({ age: m.age, licence: m.licence, size: info.size }) +
        (info.credits ? body(uiLang() === 'en' ? info.credits : [{ text: info.credits, lang: 'en' }]) : '') +
        button(tr('Export this story'), 'exportFile', { pack: id },
          ' aria-label="' + esc(tr('Export this story: {title}', { title: title })) + '"' + off()) +
        note(tr('Makes a file to keep or to pass on. Your game is not in it.'));
    }
    if (id === ROAD && ui.fold === 'about:' + id) out += body([{ text: tr(ROAD_SUMMARY), lang: uiLang() }]) +
      note(tr('Comes with Questa.')) + note(tr(ROAD_CREDITS));
    if (kept.length && ui.fold === 'manage:' + id) out += kept.map(step => stepButton(step, id, title)).join('') + note(tr(ALWAYS_STAYS));
    const accent = info && info.manifest.accent;
    return '<div class="lt-card"' + (accent ? ' style="border-color:' + esc(accent) + '"' : '') + '>' + out + '</div>';
  }

  const PROBLEMS = new Map([
    ['E_TOO_BIG', 'This file is too big. A story can have up to 60 MB.'],
    ['E_NEWER', 'This story needs a newer Questa. Update the app first.'],
    ['E_OLDER', 'You already have a newer version of this story.'],
    ['E_SAME', 'This is a different file with the same version number. Ask the author for a new version.'],
    ['E_REMOVED', 'This version does not fit the one you have: parts of the story are missing. Your story was not changed.'],
    ['E_SPACE', 'There is not enough space on this device.'],
    ['E_PICTURE', 'A picture in this story can\'t be shown. Tell the author.'],
    ['E_STORE', 'Questa can\'t keep story files on this device now.'],
    ['E_GAME', NOTHING],
  ].concat(['E_ZIP', 'E_ZIP_PACKED', 'E_NO_MANIFEST'].map(code =>
    [code, 'This file is not a story package, or it is damaged. Try to download it again.']),
  ['E_HASH', 'E_FILES'].map(code => [code, 'This story package is damaged. Try to download it again.'])));

  const problemCard = p => '<div role="alert">' + card(body(PROBLEMS.has(p.code) ? tr(PROBLEMS.get(p.code))
    : tr('There is a mistake in this story package. Tell the author.')) +
    note(p.code + (p.path ? ' ' + p.path : ''))) + '</div>';

  function installQuestion(p){
    const lang = pickIn(p.languages), said = Packs.named(p, lang) || p;
    const yes = p.kind === 'UPDATE' ? tr('Update to version {version}', { version: p.version })
      : p.kind === 'REPAIR' ? tr('Install again') : tr('Install');
    return card((p.otherAuthor ? strong(tr('Careful: the story you had under this name was by {other}. This one is by {author}.',
      { other: p.otherAuthor, author: p.author })) : '') +
      '<img class="lt-pic lt-banner" width="512" height="512" src="' + esc(ui.cover) + '" alt="">' +
      heading([{ text: said.title, lang: lang }]) + note(tr('by {author}', { author: p.author })) +
      body([{ text: said.summary, lang: lang }]) + facts(p) +
      '<div class="lt-main">' + button(yes, 'installFile', {}, off()) + '</div>' + button(tr('Cancel'), 'cancelFile', {}, off()));
  }

  // The name of a language in that language, else its code.
  function languageName(code){
    try {
      const name = Intl.DisplayNames.supportedLocalesOf([code]).length &&
        new Intl.DisplayNames([code], { type: 'language', fallback: 'none' }).of(code);
      if (name) return name[0].toLocaleUpperCase(code) + name.slice(1);
    } catch (e) { /* an old browser: the code */ }
    return code;
  }

  // Only when a story here (on, with its files) or, on a device that wants it, the screens have another language.
  // A chosen one stays listed without one.
  function languageRow(game, ids){
    const there = new Set();
    for (const id of ids){
      const row = game && L.packOf(game, id);
      if (!game || row && row.on[0] === 1) for (const code of languagesOf(id)) if (code !== 'en') there.add(code);
    }
    const now = storyChoice(), wanted = LanternPack.pick('', deviceLangs(), ['en', ...screenTexts.keys()]);
    if (wanted !== 'en') there.add(wanted);
    if (screenTexts.has(now)) there.add(now);
    if (!there.size) return '';
    if (now && now !== 'en') there.add(now);
    const choice = (code, label) => '<button type="button" class="lt-btn" data-act="storyLang" data-code="' + code +
      '" data-key="lang:' + code + '" aria-pressed="' + (now === code) + '"' + (code ? ' lang="' + code + '"' : '') + '>' +
      esc(label) + '</button>';
    return card(strong(tr('Language')) + note(tr('For the whole app and the stories, on this device only.')) +
      '<div class="lt-langs" role="group" aria-label="' + esc(tr('Language')) + '">' + choice('', tr('Same as this device')) +
      choice('en', 'English') + [...there].sort().map(code => choice(code, languageName(code))).join('') + '</div>');
  }

  // game: null before the first Begin.
  function storiesPage(game){
    if (ui.asked) return installQuestion(ui.asked);
    const ids = listed(game), sizes = ids.map(id => Packs.info(id)).filter(Boolean).map(info => info.size);
    return (ui.checking ? '<p class="lt-note" role="status">' + esc(tr('Checking the story...')) + '</p>' : '') +
      (ui.said ? problemCard(ui.said) : '') + ids.map(id => storyCard(game, id)).join('') + languageRow(game, ids) +
      (sizes.length ? note(tr('Stories use {size} on this device.', { size: sizeText(sizes.reduce((a, b) => a + b, 0)) })) : '') +
      button(tr('Install a story from a file'), 'file', {}, off());
  }

  const storiesKey = () => 'stories' + (ui.asked ? '|ask' : ui.checking ? '|checking' : ui.said ? '|said' : '');

  function dropQuestion(){
    if (ui.cover) URL.revokeObjectURL(ui.cover);
    ui.asked = ui.cover = ui.said = null;
  }

  function go(page){
    if (page !== 'stories') dropQuestion();
    ui.page = page;
  }

  // From the story and from the list of stories Back leads to the tasks. Before the first Begin the list goes back to the welcome.
  const backCloses = () => ui.page === 'road' || ui.page === 'stories' && !ui.asked && stateName() !== 'none';

  // One step back inside the game: from the question to the list, else to the story.
  function goBack(){
    if (ui.page === 'stories' && ui.asked) dropQuestion(); else go('road');
  }

  // ---------------------------------------------------------------- the whole page

  // The Lantern Road's own text is needed: it is the active story, or there is no game yet.
  const needsRoad = () => !held || held.status !== 'ok' || L.activePack(held.game) === ROAD;

  // 'loading', 'nobook', 'blocked', 'damaged', 'newer', 'none' or 'ok'
  function stateName(){
    if (held && held.status === 'blocked') return 'blocked';
    if (held && (held.status === 'newer' || held.local.newer)) return 'newer';
    if (held && held.status === 'damaged') return 'damaged';
    if (loadFailed && needsRoad()) return 'nobook';
    if (ui.failed) return 'failed';
    if (!held || (needsRoad() ? !roadBook : !Packs.books())) return 'loading';
    return held.status === 'none' ? 'none' : 'ok';
  }

  const MESSAGES = {
    loading: () => note(tr('The lantern is being lit...')),
    nobook: () => body(tr('The story could not be loaded. Your tasks are not affected.')) + button(tr('Try again'), 'retry'),
    blocked: () => body(tr('The game\'s storage can\'t be opened. Close other Questa tabs and try again. Your tasks are not affected.')) +
      button(tr('Try again'), 'retry'),
    damaged: () => body(tr('The game on this device could not be read. To get it back, import a backup in Settings, or Force pull from Dropbox.')),
    failed: () => body(tr('Something went wrong. Your tasks are not affected.')) + button(tr('Try again'), 'retry'),
    newer: () => body(tr(UPDATE_APP)),
    none: () => welcome() + firstScenes() + button(tr('Begin'), 'begin') + button(tr('All stories'), 'stories') + howItWorks(false),
  };

  function viewNow(){
    const v = Story.view(held.game, books(), host.tasks(), held.notes, host.now(), host.zone(), screenOf(held.game));
    pack = v.pack;
    book = v.next.type === 'none' ? null : shownBook(pack);
    art = drawing();
    return v;
  }

  // The shown page: the story page needs something on the table.
  function pageOf(v){
    if (ui.page === 'story' && !v.scene && v.next.type !== 'chooseClass') return 'road';
    return ui.page;
  }

  // {key, embers, html}; a new key starts at the top.
  function content(){
    const state = stateName();
    const error = held && held.local && held.local.lastError ? '<p class="lt-error">' + esc(held.local.lastError) + '</p>' : '';
    if (state !== 'ok'){
      pack = ROAD;
      book = roadBook && shownBook(ROAD);
      if (state === 'none' && ui.page === 'stories') return { key: storiesKey(), embers: null, back: true, html: storiesPage(null) + error };
      return { key: state, embers: null, html: MESSAGES[state]() + error };
    }
    const v = viewNow();
    const page = pageOf(v);
    if (page !== 'road') ui.howOpen = false;
    ui.shownAlly = v.scene ? v.scene.ally : null;
    const pages = {
      road: () => roadPage(v),
      story: () => v.scene ? scenePage(v) : classPage(v),
      hero: () => heroPage(v, host.tags()),
      gear: () => gearPage(v),
      chronicle: () => chroniclePage(v),
      stories: () => storiesPage(held.game),
    };
    const top = ui.continued ? card(body(tr('Your story continued from your other device')), true) : '';
    const key = page === 'stories' ? storiesKey() : page + (v.scene ? '|' + v.scene.scene.id + '|' + !!v.scene.result : '');
    return { key: key, embers: v.embers, back: !backCloses(), html: top + pages[page]() + error };
  }

  const BACK_ICON = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12H5M11 6l-6 6 6 6"/></svg>';

  function pageHtml(){
    let c;
    try { c = content(); }
    catch (e) { console.warn('lantern page', e); c = { key: 'failed', embers: null, html: MESSAGES.failed() }; }
    const list = c.key.startsWith('stories');   // it belongs to no story: no story's title, no story's pages
    const named = !list && (book && book.title || pack === ROAD);
    const title = !named ? tr('Stories') : book && book.title ? book.title : titleOf(null, ROAD);
    const lang = uiLang(), spoken = named ? langAttr(pack) : '', inside = c.embers !== null && !list;
    const back = '<button type="button" class="lt-back" data-act="' + (!c.back ? 'close' : ui.asked ? 'cancelFile' : 'road') +
      '" data-from="top" data-key="back" aria-label="' + esc(tr(c.back ? 'Back' : 'Close')) + '">' + BACK_ICON + '</button>';
    const name = '<span id="lt-title"' + spoken + '>' + esc(title) + '</span>';
    let head = '<h2>' + name + '</h2>', tabs = '';
    if (inside){
      const here = c.key.split('|')[0];
      const tab = (label, page, icon) => '<button type="button" data-act="' + page + '" data-from="nav" data-key="nav:' + page + '"' +
        (page === here || page === 'road' && here === 'story' ? ' aria-current="page"' : '') +
        '><span class="lt-ic" aria-hidden="true">' + icon + '</span>' + esc(label) + '</button>';
      head = '<div class="lt-head"><h2>' + name + '</h2><span class="lt-embers">' + esc(trn('{n} spark', '{n} sparks', { n: c.embers })) +
        '</span></div><button type="button" class="lt-all" data-act="stories" data-key="stories:top"><span class="lt-ic" aria-hidden="true">📚</span>' +
        esc(tr('All stories')) + '</button>';
      tabs = '<div class="lt-nav" role="navigation" aria-labelledby="lt-title">' + tab(tr('Story'), 'road', '📖') + tab(tr('Hero'), 'hero', '🧙') +
        tab(tr('Gear'), 'gear', '🎒') + tab(tr('Chronicle'), 'chronicle', '📜') + '</div>';
    }
    return { key: c.key, html: '<div class="lt-page' + (inside ? ' lt-tabbed' : '') + '"' + (lang === 'en' ? '' : ' lang="' + lang + '"') +
      '><div class="lt-top">' + back + head + '</div>' + c.html + tabs + '</div>' };
  }

  function render(){
    if (!root) return;
    const next = pageHtml();
    if (next.html === ui.html) return;
    const same = next.key === ui.key, top = same ? root.scrollTop : 0;
    const active = document.activeElement;
    const inside = active && root.contains(active);
    const focus = inside && active.getAttribute('data-key');
    const at = focus && active.selectionStart;
    root.innerHTML = next.html;
    ui.html = next.html;
    ui.key = next.key;
    root.scrollTop = top;
    if (inside) refocus(focus, at);
    showArt();
  }

  function refocus(key, at){
    const found = key && [...root.querySelectorAll('[data-key]')].find(e => e.getAttribute('data-key') === key);
    (found || root).focus({ preventScroll: true });
    if (found && typeof at === 'number') found.setSelectionRange(at, at);
  }

  // The button goes under the title bar, so what it unfolded below it is seen.
  function toTop(act){
    const found = [...root.querySelectorAll('[data-act]')].find(e => e.getAttribute('data-act') === act);
    if (!found || !found.scrollIntoView) return;
    const bar = root.querySelectorAll('.lt-top')[0];
    found.style.scrollMarginTop = (bar ? bar.offsetHeight : 0) + 8 + 'px';
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    found.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
  }

  function showArt(){
    for (const img of root.querySelectorAll('img[data-art]')){
      const name = img.getAttribute('data-art'), from = img.getAttribute('data-pack');
      if (from === ROAD){ Story.art(name).then(url => { if (url) img.src = url; }); continue; }
      // A picture of a package that can't be read leaves no gap.
      img.onerror = () => { img.hidden = true; };
      Packs.picture(from, 'art/' + name + '.webp').then(url => { if (url) img.src = url; else img.hidden = true; });
    }
  }

  // The pictures of this stage and the next are fetched while the story is open, so they are there at once, also
  // without network. A package has all of its own since it was installed. Not when the browser is to save data.
  let aheadOf = '';
  async function loadAhead(){
    if (!held || held.status !== 'ok' || L.activePack(held.game) !== ROAD) return;
    if (typeof navigator !== 'undefined' && navigator.connection && navigator.connection.saveData) return;
    const names = Story.picturesAhead(held.game, books()), wanted = names.join();
    if (!wanted || wanted === aheadOf) return;
    aheadOf = wanted;
    if (!await Story.keepArt(names) && aheadOf === wanted) aheadOf = '';   // tried again after the next step
  }

  // ---------------------------------------------------------------- reading

  const fetchJson = async path => {
    const answer = await fetch(path);
    if (!answer.ok) throw new Error('story: ' + path);
    return answer.json();
  };

  // A failed load is tried again the next time.
  function loadArt(){
    if (!heroArt && !artLoad) artLoad = Story.loadHeroArt(fetchJson).then(got => { heroArt = got; artLoad = null; if (got) render(); });
    return artLoad;
  }

  // The other languages of The Lantern Road never hold up the story: until they are here it is English.
  function loadRoadTexts(){
    if (haveTexts || textLoad) return;
    let missed = false;
    const get = path => fetchJson(path).catch(e => { missed = true; throw e; });
    textLoad = Story.loadTexts(get, roadBook).then(got => {
      haveTexts = !missed;
      roadTexts = got;
      roadLaid.clear();
      if (got.size) render();
    }).catch(e => console.warn('lantern texts', e)).finally(() => { textLoad = null; });
  }

  function loadBook(){
    loadScreenTexts();
    if (roadBook){ loadArt(); loadRoadTexts(); return Promise.resolve(roadBook); }
    if (!loadingBook){
      loadingBook = Story.load(fetchJson).then(b => {
        roadBook = b; loadFailed = false;
        loadArt();
        loadRoadTexts();
        return b;
      }, () => { loadFailed = true; return null; }).finally(() => { loadingBook = null; });
    }
    return loadingBook;
  }

  // The hero's head for the header of the app, as svg; '' when it can't be drawn.
  async function portrait(game){
    await loadBook();
    await loadArt();
    return roadBook && heroArt ? Story.heroSvg(drawing(), Story.heroOf(game, books()), '', 'heroFace', Story.FACE_BOX) : '';
  }

  // Typed words stay while their scene is open, also in a story that rests. The gameId can't tell: the first sync
  // changes it.
  function keepDrafts(got){
    if (got.status !== 'ok' && got.status !== 'none') return;
    const open = (got.status === 'ok' ? got.game.packs : []).filter(([, p]) => p.on[0] === 1 && p.story && p.story.open)
      .map(([id, p]) => L.ref(id, p.story.open.scene + '/'));
    for (const key of Object.keys(drafts)) if (!open.some(start => key.startsWith(start))) delete drafts[key];
  }

  // Another story, or the same one from its beginning (also by a sync): what named its scenes and items goes.
  const runOf = game => { const id = L.activePack(game); return id && id + ' ' + L.storyOf(game, id).run; };

  function keepPage(got){
    const now = got.status !== 'ok' ? null : runOf(got.game);
    if (ui.story !== null && now !== null && ui.story !== now){
      Object.assign(ui, { boosts: {}, picked: null, vowOpen: false, vowPick: null, forge: null, shownAlly: null });
      if (ui.page === 'story') ui.page = 'road';
    }
    ui.story = now;
  }

  const hasDrafts = () => Object.values(drafts).some(v => v.trim() !== '');

  // For the header badge and chip: the balance, or null when there is no game.
  async function emberCount(){
    const got = await Store.read();
    return got.status === 'ok' ? L.balance(got.game) : null;
  }

  async function refresh(){
    const mine = ++turn;
    const got = await Store.read();
    if (mine !== turn || !root) return;
    held = got;
    keepDrafts(got);
    keepPage(got);
    if (got.status === 'ok' && got.local.continued){
      ui.continued = true;
      await Store.change(h => { h.local.continued = false; return h; });
    }
    render();
    loadAhead();
  }

  async function start(){
    render();
    await Promise.all([loadBook(), Packs.ready()]);
    try { await Store.countNow({ full: true }); }
    catch (e) { console.warn('lantern count', e); }
    try { await refresh(); }
    catch (e) { console.warn('lantern read', e); ui.failed = true; render(); }
  }

  // The events of the 14 days before today, as Lantern.count wants them; null when the log can't be read.
  async function readHistory(game){
    if (host.history) return host.history();
    let records;
    try { records = await host.events({ from: host.now() - (PACE_DAYS + 2) * DAY_MS }); }
    catch (e) { return null; }
    if (!records) return null;
    const dayAt = t => L.dayOf(t, game.zone, host.zone());
    const today = dayAt(host.now());
    const first = dayAt(host.now() - PACE_DAYS * DAY_MS);
    const logs = new Set(host.tasks().filter(t => t.type === 'habit' && String(t.difficulty).toLowerCase() === 'log').map(t => t.id));
    const number = x => typeof x === 'number' && Number.isFinite(x) ? x : null;
    return records.filter(r => Number.isFinite(r.ts) && dayAt(r.ts) < today && dayAt(r.ts) >= first)
      .map(r => ({ uid: r.uid || '', at: r.ts, kind: r.kind, task: r.taskId || '', dir: number(r.dir),
        type: r.taskType || null, title: r.taskTitle || '', streak: number(r.streak), value: number(r.value),
        logOnly: r.log === true || logs.has(r.taskId), late: r.late === true && r.kind === 'complete' }));
  }

  // ---------------------------------------------------------------- actions

  // What only the user changes: these move story.at.
  const played = g => {
    const s = storyNow(g);
    return s && JSON.stringify([s.open, s.choices, s.prologueWalked, s.walked, s.spent, g.class[0], s.welcome, s.words,
      s.shades.filter(x => x.vow !== null).map(x => [x.stage, x.vow]), g.comeback]);
  };

  // One change of the game by the user. step(game, local) gives a LanternStory result.
  async function act(step){
    let result = null;
    const after = await Store.change(h => {
      if (h.status !== 'ok' || h.local.newer) return null;
      const before = h.game;
      result = step(before, h.local);
      const game = result.game;
      if (L.canon(game) === L.canon(before)) return null;
      const story = played(game) !== played(before);
      h.game = game;
      const marks = g => JSON.stringify([g.links, g.taskLinks, g.packs.map(([, p]) => p.gear), g.hero]);
      if (story || marks(game) !== marks(before)){
        game.saved = host.now();
      }
      if (story) Store.noteAction(h, host.now(), host.dev());
      if (result.comebackOpen) h.local.comebackOpen = result.comebackOpen;
      const was = storyNow(before);
      if (was && was.open && was.open.kind === 'comeback' && !storyNow(game).open) h.local.comebackOpen = null;
      return h;
    });
    if (after.status === 'blocked'){ host.toast(tr('That did not work. Try again.')); return null; }
    Store.askSync();
    return result;
  }

  // True only when the step really changed the stored game.
  async function writeGear(step){
    let changed = false;
    const result = await act(game => {
      const out = step(game);
      changed = L.canon(out.game) !== L.canon(game);
      return out;
    });
    return result !== null && changed;
  }

  // A forge or shop step. It asks once, then the app takes the gold, writes the gear and gives the gold
  // back when that failed. offer: {cost, item (its English name, which is saved), shown, ask, effect}.
  async function spend(el, step, offer){
    if (host.gold() < offer.cost){ host.toast(tr('Not enough gold')); return false; }
    const yes = await host.confirm(offer.shown, offer.ask, tr('Yes'), tr('Cancel'));
    if (root) el.focus();
    if (!yes) return false;
    const seen = await Store.read();
    if (seen.status !== 'ok' || seen.local.newer || L.canon(step(seen.game).game) === L.canon(seen.game)) return false;
    const done = await host.spend({ cost: offer.cost, title: offer.item, effect: offer.effect }, () => writeGear(step));
    if (done === 'short') host.toast(tr('Not enough gold'));
    else if (done !== 'done') host.toast(tr('That did not work. Try again.'));
    return done === 'done';
  }

  // The item of a button; its id is the ref.
  function itemOf(el){
    const [from, id] = L.splitRef(el.getAttribute('data-id')), its = own(books(), from);
    const item = its && its.gear.find(x => x.id === id);
    if (!item) return item;
    // name is saved with the purchase; shown is for the screen.
    const said = shownBook(from).gear.find(x => x.id === id);
    return { id: el.getAttribute('data-id'), name: item.name, shown: said.name, from: from };
  }
  const gearStep = (step, input) => game => step(game, books(), Object.assign({ now: host.now() }, input));

  // For the steps that may measure a Shade: the history is read before the change.
  async function actWithHistory(step){
    const seen = await Store.read();
    if (seen.status !== 'ok') return null;
    const history = await readHistory(seen.game);
    if (!history){ host.toast(tr('Your task log could not be read. Try again.')); return null; }
    return act((game, local) => step(game, { now: host.now(), history: history, zone: host.zone(), fitShade: !local.known }, local));
  }

  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

  // id: the story the button was drawn for. Another one is not opened: it could cost an ember.
  // free: also not when the next scene costs one.
  const openStep = (id, free) => actWithHistory((game, input) => L.activePack(game) !== id ||
    free && Story.nextStep(game, books()).type === 'road' ? { game: game }
    : Story.openNext(game, books(), Object.assign(input, { seed: String(crypto.getRandomValues(new Uint32Array(1))[0]) })));

  async function begin(){
    let made = false;
    await Store.change(h => {
      made = h.status === 'none';
      if (!made) return null;
      h.game = L.newGame(host.now(), host.zone(), host.dev(), newId());
      return h;
    });
    await Store.countNow({ full: true });
    if (made) await openStep(ROAD);   // else a sync was faster
    go(made ? 'story' : 'road');
  }

  // Only the scene that was on the screen is played; after a change it is just drawn again.
  async function choose(el){
    const id = el.getAttribute('data-id');
    const shows = game => isShown(el, game);
    const seen = await Store.read();
    if (seen.status !== 'ok' || !shows(seen.game)) return;
    const open = viewNow().scene;
    if (!open) return;
    const scene = open.scene.id;
    const boost = ui.boosts[boostKey(scene, id)] || { skill: false, ally: true };
    const inputs = {};
    for (const i of open.scene.inputs) inputs[i.key] = ui.drafts[L.ref(pack, scene + '/' + i.key)] || '';
    const shownAlly = ui.shownAlly;
    await act(game => !shows(game) ? { game: game } : Story.choose(game, books(), { choiceId: id, useSkill: boost.skill,
      useAlly: boost.ally && shownAlly !== null, shownAlly: shownAlly, inputs: inputs, tasks: host.tasks(),
      now: host.now(), device: host.zone() }, screenOf(game)));
  }

  // ---------------------------------------------------------------- steps with a story

  // The stored game when this story still offers the step, else null.
  async function offered(id, step){
    const seen = await Store.read();
    return seen.status === 'ok' && !seen.local.newer && storySteps(seen.game, id).includes(step) ? seen.game : null;
  }
  const markOf = (game, id) => { const p = L.packOf(game, id); return JSON.stringify([p.gen, p.story && p.story.run]); };

  // Asks, and does it only when the story is still what the questions were about.
  const askedStep = (step, questions, act) => async el => {
    const id = el.getAttribute('data-pack'), before = await offered(id, step);
    if (!before) return;
    for (const [title, text, yes] of questions(titleOf(before, id))) if (!await host.confirm(title, text, yes, tr('Cancel'))) return;
    const now = await offered(id, step);
    if (!now || markOf(now, id) !== markOf(before, id) || !await act(id)) host.toast(tr(NOTHING));
  };

  // Into the story: to what is on the table, else to the road, where the next scene costs an ember.
  async function play(el){
    if ((await Store.read()).status === 'none') return begin();
    const id = el.getAttribute('data-pack'), mine = ui;
    if (!await offered(id, 'play')) return;
    await Store.countNow();   // the strikes so far belong to the old story
    const now = await offered(id, 'play');
    if (!now || L.activePack(now) !== id && !await Store.activate(id)) return host.toast(tr(NOTHING));
    await openStep(id, true);
    const got = await Store.read();
    if (ui !== mine || ui.page !== 'stories' || got.status !== 'ok' || L.activePack(got.game) !== id) return;   // left meanwhile
    keepPage(got);   // now, or the new story would lead to the road
    go(storyNow(got.game).open || Story.nextStep(got.game, books()).type === 'chooseClass' ? 'story' : 'road');
  }

  async function installRoad(){
    const seen = await Store.read();
    if (seen.status !== 'ok' || seen.local.newer || !storySteps(seen.game, ROAD).some(step => INSTALLS.includes(step))) return;
    const saved = await Store.install({ id: ROAD, version: 1, title: ROAD_TITLE, author: '', content: L.CONTENT });
    host.toast(saved ? tr('Installed: {title}', { title: titleOf(null, ROAD) }) : tr(NOTHING));
  }

  // The user picked a file: check it, then ask.
  function readFile(file){
    if (!file || busy || !root) return;
    const mine = ui;
    dropQuestion();
    ui.checking = true;
    run('file', 'file:', async () => {
      let got;
      try { got = await Packs.check(file); } finally { mine.checking = false; }
      if (!root || ui !== mine || ui.page !== 'stories') return;   // nobody waits for it any more
      if (!got.ok){ ui.said = got; return; }
      ui.asked = got;
      ui.cover = URL.createObjectURL(got.cover);
    }, NOTHING);
  }

  async function installFile(){
    const mine = ui, asked = ui.asked;
    if (!asked) return;
    // A sync can have brought the story of another author since the check.
    const seen = await Store.read(), row = seen.status === 'ok' && L.packOf(seen.game, asked.id);
    const author = row ? row.name[2] : '', other = author !== asked.author ? author : '';
    if (other !== asked.otherAuthor){
      asked.otherAuthor = other;
      if (other) return;
    }
    const said = Packs.named(asked, pickIn(asked.languages)) || asked;   // before: the install drops the check
    const got = await Packs.install(asked);
    if (ui === mine) dropQuestion();
    if (got.ok){
      host.toast(tr('Installed: {title}', { title: said.title }));
      Packs.freePictures();   // a repair brings back pictures that were not there
      ui.html = '';
    } else if (ui === mine) ui.said = got;
    else host.toast(tr(NOTHING));
  }

  async function exportFile(el){
    const got = await Packs.exportPack(el.getAttribute('data-pack'));
    if (!got.ok) return host.toast(got.code === 'E_HASH' ? tr('A file of this story is damaged. Install the story again, then export it.')
      : tr(NOTHING));
    const url = URL.createObjectURL(got.blob), link = document.createElement('a');
    link.href = url;
    link.download = got.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);   // a big file on a slow phone
    host.toast(tr('Download started. Check your Downloads folder.'));   // the browser does not say whether it was saved
  }

  // These are the buttons of the stories page that are off while one of them runs.
  const STORY_ACTIONS = {
    play: play,
    restart: askedStep('restart', title => [[tr('Start {title} again from the beginning?', { title: title }),
      tr('Gear and finds stay. Sparks you spent stay spent. This can\'t be undone.'), tr('Start again')]], id => Store.restart(id)),
    uninstall: askedStep('uninstall', title => [[tr('Uninstall {title}?', { title: title }),
      tr('The story and its gear go from all your devices.\n\nYour place, gear and finds are remembered. They come back when ' +
        'you install it again.'), tr('Uninstall')]], id => Packs.uninstall(id)),
    forget: askedStep('forget', title => [[tr('Forget {title}?', { title: title }),
      tr('This deletes the story, your place, its gear and your finds on all your devices. If you install it again, it starts as ' +
        'new.\n\nYour tasks, gold, level and other stories stay. Sparks you spent stay spent. A copy of the present game is kept first.'),
      tr('Forget')],
    [tr('Really forget {title}?', { title: title }), tr('Installing it again will not bring your place, gear or finds back.'),
      tr('Yes, forget it')]], id => Packs.forget(id)),
    installRoad: installRoad,
    installFile: installFile,
    exportFile: exportFile,
  };

  const ACTIONS = {
    begin: begin,
    retry: async () => { loadFailed = false; ui.failed = false; await start(); },
    open: async el => { await openStep(el.getAttribute('data-pack')); ui.page = 'story'; },
    choose: choose,
    finish: async el => {
      const seen = await Store.read();
      if (seen.status !== 'ok' || !isShown(el, seen.game)) return;
      await actWithHistory((game, input, local) => !isShown(el, game) ? { game: game }
        : Story.finish(game, books(), Object.assign(input, { comebackOpen: local.comebackOpen })));
      await Store.countNow();
      ui.page = 'road';
    },
    class: async el => {
      const id = el.getAttribute('data-id');
      const born = host.reborn && host.reborn();
      const result = await act(game => {
        if (game.class[0]) return { game: game };   // a sync brought one
        const chosen = Story.chooseClass(game, books(), { classId: id }).game;
        return { game: born ? L.rebirth(chosen, chosen.class[0], born[0]) : chosen };   // newer than that rebirth
      });
      if (result && result.game.class[0] && host.setClass) host.setClass(result.game.class[0], result.game.class[1]);
      ui.page = 'road';
    },
    vow: async el => {
      const id = ui.vowPick;
      await Store.countNow();   // strikes landed before the vow are not doubled
      await actWithHistory((game, input) => !samePack(el, game) ? { game: game }
        : Story.setVow(game, books(), Object.assign(input, { taskId: id, tasks: host.tasks() })));
      ui.vowOpen = false;
      ui.vowPick = null;
    },
    take: el => act(game => {
      const next = Story.waitingPick(game, books());   // only the pick that was on the screen
      return next && next.pack === el.getAttribute('data-pack') && String(next.stage) === el.getAttribute('data-stage')
        ? gearStep(Story.pick, { itemId: el.getAttribute('data-id') })(game) : { game: game };
    }),
    wear: el => act(gearStep(Story.wear, { slot: el.getAttribute('data-slot'), itemId: el.getAttribute('data-id') })),
    takeOff: el => act(gearStep(Story.wear, { slot: el.getAttribute('data-slot'), itemId: '' })),
    look: el => act(gearStep(Story.setLook, { key: el.getAttribute('data-look'), value: el.getAttribute('data-value') })),
    buy: async el => {
      const item = itemOf(el);
      if (!item) return;
      if (await spend(el, gearStep(Story.buy, { itemId: item.id }), { cost: Story.price('buy', item), item: item.name, shown: item.shown,
        ask: tr('Buy {item} for {price} gold?', { item: item.shown, price: Story.price('buy', item) }),
        effect: 'Gear for ' + (item.from === ROAD ? 'the Lantern Road' : englishTitle(held.game, item.from)) })){
        host.toast(tr('Bought: {item}', { item: item.shown }));
      }
    },
    attune: async el => {
      const item = itemOf(el), virtue = el.getAttribute('data-virtue');
      if (!item) return;
      await spend(el, gearStep(Story.attune, { itemId: item.id, virtue: virtue }), { cost: Story.price('attune', item),
        item: item.name, shown: item.shown, ask: tr('Change {item} to {virtue} for {price} gold?',
          { item: item.shown, virtue: virtueShown(virtue), price: Story.price('attune', item) }), effect: 'Now for ' + virtueLabel(virtue) });
    },
    temper: async el => {
      const item = itemOf(el);
      if (!item) return;
      await spend(el, gearStep(Story.temper, { itemId: item.id }), { cost: Story.price('temper', item), item: item.name,
        shown: item.shown, ask: tr('Temper {item} to +2 for {price} gold?', { item: item.shown, price: Story.price('temper', item) }),
        effect: 'Tempered' });
    },
    linkTask: el => act(game => Story.linkTask(game, books(), { taskId: el.getAttribute('data-id'),
      virtue: el.getAttribute('data-virtue'), now: host.now() })),
    linkTag: el => act(game => Story.linkTag(game, books(), { tagId: el.getAttribute('data-id'),
      virtue: el.getAttribute('data-virtue'), now: host.now() })),
  };

  // These only change what is on the screen.
  const SCREEN = {
    road: () => go('road'),
    story: () => go('story'),
    hero: () => go('hero'),
    chronicle: () => go('chronicle'),
    gear: () => go('gear'),
    stories: () => go('stories'),
    fold: el => {
      const fold = el.getAttribute('data-part') + ':' + el.getAttribute('data-pack');
      ui.fold = ui.fold === fold ? null : fold;
    },
    cancelFile: () => dropQuestion(),
    storyLang: el => { const code = el.getAttribute('data-code'); chooseLang(code); if (typeof setAppLang === 'function') setAppLang(code); },
    lookOpen: () => { ui.lookOpen = !ui.lookOpen; },
    shopOpen: () => { ui.shopOpen = !ui.shopOpen; },
    forge: el => { ui.forge = ui.forge === el.getAttribute('data-id') ? null : el.getAttribute('data-id'); },
    pick: el => { ui.picked = el.getAttribute('data-id'); },
    vowOpen: () => { ui.vowOpen = !ui.vowOpen; },
    howOpen: () => { ui.howOpen = !ui.howOpen; },
    chip: el => {
      ui.drafts[el.getAttribute('data-field')] = Story.cut(el.getAttribute('data-text'), Number(el.getAttribute('data-max'))).trim();
      ui.html = '';   // drawn again also when only the typed text differs
    },
    vowPick: el => { ui.vowPick = el.getAttribute('data-id'); },
    expand: el => {
      const which = el.getAttribute('data-kind') === 'task' ? 'openTask' : 'openTag';
      ui[which] = ui[which] === el.getAttribute('data-id') ? null : el.getAttribute('data-id');
    },
  };

  // One action at a time: a double tap acts once. failure: the text for a step with a story, whose buttons are off
  // meanwhile.
  function run(name, key, job, failure){
    if (busy){
      if (slow) host.toast(tr('One moment, a story file is being read.'));
      return;
    }
    busy = true;
    slow = SLOW.includes(name);
    const mine = ui;
    if (failure){ ui.running = true; render(); }
    work = (async () => {
      try {
        try { await job(); } finally { mine.running = ui.running = false; }   // ui: closed and opened again meanwhile
        await refresh();
      } catch (e) {
        console.warn('lantern ' + name, e);
        host.toast(failure ? tr(failure) : tr('That did not work. Try again.'));
        await refresh().catch(() => { ui.failed = true; render(); });
      } finally { busy = slow = false; }
      // The button was off, or a question was on top: neither keeps the focus.
      if (failure && root && !root.contains(document.activeElement)) refocus(key);
    })();
  }

  function onClick(event){
    const el = event.target && event.target.closest && event.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const name = el.getAttribute('data-act');
    if (name === 'close') return close();
    if (SCREEN.hasOwnProperty(name)){
      SCREEN[name](el);
      render();
      if (name === 'howOpen' && ui.howOpen) toTop(name);
      return;
    }
    if (name === 'file'){ if (!busy) picker.click(); return; }   // at once: a browser opens it only inside the tap
    if (STORY_ACTIONS.hasOwnProperty(name)) run(name, el.getAttribute('data-key'), () => STORY_ACTIONS[name](el), NOTHING);
    else if (ACTIONS.hasOwnProperty(name)) run(name, '', () => ACTIONS[name](el));
  }

  function onInput(event){
    const el = event.target;
    const draft = el.getAttribute('data-draft'), boost = el.getAttribute('data-boost');
    if (draft !== null) ui.drafts[draft] = el.value;
    if (boost !== null){
      const id = el.getAttribute('data-id');
      ui.boosts[id] = Object.assign({ skill: false, ally: true }, ui.boosts[id], { [boost]: el.checked });
      render();
    }
  }

  const appOnTop = () => !!document.querySelector('.scrim.show, .optScrim.show, .yScrim.show, .deathOverlay.show, #attViewer.show');

  // Escape is Back. Tab stays inside.
  function onKey(event){
    // A dialog of the app is on top (the same list as in app.js).
    if (appOnTop()) return;
    if (event.key === 'Escape'){
      event.preventDefault();
      event.stopPropagation();
      if (backCloses()) close(); else { goBack(); render(); }
    } else if (event.key === 'Tab'){
      const list = [...root.querySelectorAll('button:not([disabled]),input')];
      if (!list.length) return;
      const at = list.indexOf(document.activeElement);
      const out = event.shiftKey ? at <= 0 : at < 0 || at === list.length - 1;
      if (!out) return;
      event.preventDefault();
      list[event.shiftKey ? list.length - 1 : 0].focus();
    }
  }

  // ---------------------------------------------------------------- open and close

  const CSS = [
    '.lt-root{position:fixed;inset:0;z-index:49;overflow-y:auto;background:var(--bg);color:var(--ink);overscroll-behavior:contain;color-scheme:dark}',   // dark already: a browser's night mode leaves it alone
    '.lt-page{overflow-wrap:anywhere;max-width:var(--appw);margin:0 auto;display:flex;flex-direction:column;gap:12px;padding:0 12px calc(24px + env(safe-area-inset-bottom))}',
    '.lt-tabbed{padding-bottom:calc(84px + env(safe-area-inset-bottom))}',
    '.lt-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.lt-row .lt-btn{flex:1 1 auto;font-size:13px;padding:6px 8px}',
    '.lt-top h2,.lt-head{flex:1 1 0;min-width:0}.lt-top h2{font-size:17px;line-height:1.2;margin:0}.lt-top .lt-embers{display:block;font-size:13px;margin-top:2px}',
    '.lt-langs{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:6px}.lt-langs .lt-btn{font-size:13px;padding:6px 4px}.lt-langs .lt-btn:first-child{grid-column:1/-1}',
    '.lt-back,.lt-all{flex:none;background:none;border:0;color:var(--ink);font:inherit;cursor:pointer;padding:0;min-height:44px}',
    '.lt-back{width:44px;display:flex;align-items:center;justify-content:center}.lt-all{font-size:12px;color:var(--accent);min-width:64px;padding:2px 4px}',
    '.lt-page p,.lt-h{margin:0;overflow-wrap:anywhere}.lt-h{font-size:17px}.lt-body{white-space:pre-line;line-height:1.45}',
    'body.lt-open #missedReminders{z-index:48}',
    '.lt-top{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:4px;margin:0 -12px;padding:calc(4px + env(safe-area-inset-top)) 12px 4px 4px;background:linear-gradient(180deg,#2a1947,#36205c);border-bottom:1px solid var(--line)}.lt-btn,.lt-choice,.lt-check{overflow-wrap:anywhere}.lt-check span{min-width:0}',
    '.lt-note{color:var(--muted);font-size:13px}.lt-strong{font-weight:700}.lt-suggest,.lt-embers{color:var(--gold);font-weight:700}',
    '.lt-error{color:var(--orange);font-size:12px}',
    '.lt-card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}',
    '.lt-gold{border-color:var(--gold)}',
    '.lt-btn,.lt-choice{min-height:44px;min-width:44px;border:1px solid var(--line);border-radius:9px;background:var(--panel2);color:var(--ink);font:inherit;padding:8px 12px;cursor:pointer}',
    '.lt-btn{background:var(--panel);font-size:14px;font-weight:600}',
    '.lt-choice{display:flex;flex-direction:column;gap:2px;text-align:left}.lt-facts{color:var(--muted);font-size:13px}',
    '.lt-btn:disabled,.lt-choice:disabled{opacity:.5;cursor:default}',
    '.lt-btn[aria-pressed=true]{background:var(--panel2);border-color:var(--accent);font-weight:700}',
    '.lt-btn[aria-pressed=true]::before{content:"✓ "}',
    '.lt-check{display:flex;align-items:center;gap:10px;min-height:48px}.lt-check input{width:22px;height:22px}',
    '.lt-field{display:flex;flex-direction:column;gap:4px}.lt-field input{min-height:48px;border:1px solid var(--line);border-radius:10px;background:var(--panel);color:var(--ink);font:inherit;padding:8px 12px}',
    '.lt-pic{display:block;max-width:100%;height:auto;border-radius:12px;align-self:center}',
    '.lt-hero{display:block;width:100%;max-width:200px;height:auto;flex:none;align-self:center}',
    '.lt-item{width:72px;height:72px;flex:none;align-self:center}',
    '.lt-looks{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}.lt-looks .lt-btn{position:relative;min-width:0;padding:3px;font-size:13px}',
    '.lt-face{display:block;width:100%;height:auto}.lt-looks .lt-btn[aria-pressed=true]{box-shadow:inset 0 0 0 1px var(--accent)}',
    '.lt-looks .lt-btn[aria-pressed=true]::before{content:"✓";position:absolute;right:-4px;top:-6px;width:18px;height:18px;border-radius:50%;background:var(--accent);color:#1d0f38;font-size:12px;line-height:18px}',
    '.lt-pic[hidden]{display:none}',
    '.lt-pic.lt-banner{width:100%;aspect-ratio:16/9;object-fit:cover}.lt-name{font-size:18px}',
    '.lt-main .lt-btn{width:100%;background:var(--accent);border-color:var(--accent);color:#1d0f38;font-weight:700}',
    '.lt-pair{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px}',
    // The same bar as under the tasks.
    '.lt-nav{position:fixed;left:0;right:0;bottom:0;z-index:2;margin:0 auto;max-width:var(--appw);display:flex;background:#2a1947;border-top:1px solid var(--line)}',
    '.lt-nav button{flex:1 1 0;min-width:0;border:0;border-top:2px solid transparent;background:none;color:var(--muted);font:inherit;font-size:12px;padding:7px 2px calc(10px + env(safe-area-inset-bottom));cursor:pointer}',
    '.lt-nav button[aria-current]{color:var(--accent);background:rgba(189,168,255,.15);border-top-color:var(--accent);font-weight:700}.lt-ic{display:block;font-size:20px}',
    '.lt-btn[aria-expanded]::after{content:" ▾"}.lt-btn[aria-expanded=true]::after{content:" ▴"}.lt-step-forget .lt-strong{color:var(--orange)}',
    'body.lt-open #confirmText{white-space:pre-line}',
    '.lt-pic.lt-small{max-width:96px}',
    '.lt-pic.lt-shade{max-width:180px}',   // two classes: .lt-pic alone would win
    '.lt-bar{width:100%;height:12px;accent-color:var(--hp)}',
    '.lt-road{width:100%;height:24px;flex:none}.lt-road path{fill:none;stroke-width:4;stroke-linecap:round}',
    '.lt-way{stroke:var(--line)}.lt-walked{stroke:var(--gold)}.lt-on{fill:var(--gold)}.lt-off{fill:var(--line)}.lt-here{fill:var(--gold);opacity:.35}',
    '.lt-dice{display:flex;gap:12px}.lt-die{width:56px;height:56px;animation:lt-turn .5s ease-out}.lt-die rect{fill:var(--ink)}.lt-die circle{fill:var(--bg)}',
    '@keyframes lt-turn{from{transform:rotate(-360deg)}}',
    '@media (prefers-reduced-motion:reduce){.lt-die{animation:none}}',
  ].join('\n');

  function addStyle(){
    if (document.getElementById('lantern-style')) return;
    const style = document.createElement('style');
    style.id = 'lantern-style';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  // ---------------------------------------------------------------- the Back button

  // As app.js does for its windows: one history entry of our own while the game is open.
  let pushed = false, backing = false;   // our entry is in the history / our own history.back() is on its way

  function pushEntry(){
    if (backing || typeof history === 'undefined') return;   // popstate pushes it then
    // An app window that is closing still has its entry and will step back: push after that.
    if (history.state && history.state.layer && !appOnTop()) return;
    try {
      if (!(history.state && history.state.lantern)) history.pushState({ lantern: 1 }, '');
      pushed = true;
    } catch (e) { pushed = false; }
  }

  function dropEntry(){
    if (!pushed) return;
    pushed = false;
    try { backing = true; history.back(); } catch (e) { backing = false; }
  }

  // The browser's Back.
  function onPop(event){
    if (backing){ backing = false; if (root) pushEntry(); return; }
    if (!pushed){ if (root) pushEntry(); return; }
    if (event.state && event.state.lantern) return;   // still on our entry
    pushed = false;
    if (backCloses()) return close();
    goBack();
    render();
    pushEntry();
  }

  function use(h){
    host = h;
    if (!listening){
      listening = true;
      Store.onChange(() => { if (root && !busy) refresh(); });
      Packs.onChange(() => { if (root && !busy) refresh(); });
      if (typeof addEventListener === 'function'){
        addEventListener('popstate', onPop);
        addEventListener('languagechange', render);
        addEventListener('storage', e => {   // chosen in another tab
          if (e.key !== LANG_KEY && e.key !== null) return;
          chosen = null;
          render();
        });
      }
      // An entry left over from before a reload would swallow the first Back.
      if (typeof history !== 'undefined' && history.state && history.state.lantern){ pushed = true; dropEntry(); }
    }
  }

  function open(page){
    if (!host) return;
    if (root){ go(page || ui.page); render(); return; }
    addStyle();
    opener = document.activeElement;
    ui = freshUi();
    ui.page = page || 'road';
    ui.running = slow;
    held = null;
    loadFailed = false;
    root = document.createElement('div');
    root.className = 'lt-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'lt-title');
    root.setAttribute('tabindex', '-1');
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(root);
    // Outside the page, which is drawn anew while the user looks for the file.
    picker = document.createElement('input');
    picker.setAttribute('type', 'file');
    picker.setAttribute('accept', '.questapack,application/zip,application/octet-stream');
    picker.setAttribute('hidden', '');
    picker.addEventListener('change', () => { const file = picker.files[0]; readFile(file); picker.value = ''; });
    document.body.appendChild(picker);
    root.focus();
    if (document.body.classList) document.body.classList.add('lt-open');
    pushEntry();
    work = start().catch(e => console.warn('lantern open', e));
  }

  function close(){
    if (!root) return;
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    picker.remove();
    root = picker = null;
    dropQuestion();
    Packs.freePictures();
    if (document.body.classList) document.body.classList.remove('lt-open');
    dropEntry();
    if (opener && opener.focus) opener.focus();
  }

  const isOpen = () => root !== null;
  const settled = () => work;   // for tests: the work started by the last open or tap

  return { choose: chooseLang, use, open, close, isOpen, count, tr, trn, lang: uiLang, loadBook, portrait, book: () => roadBook, screen: screenOf, settled, hasDrafts, emberCount };
})();
if(typeof module!=="undefined") module.exports=LanternUI;
