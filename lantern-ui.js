// lantern-ui.js - the screens of The Lantern Road (the same pages and words as on Android)
// build: v2026.12.27-2108   (the version stamp; sw.js refuses another one)
var LanternUI = (function(){   // var: after a failed load typeof LanternUI is still safe
  const need = (name, got, path) => got !== undefined ? got : require(path);
  const L = need('Lantern', typeof Lantern !== 'undefined' ? Lantern : undefined, './lantern.js');
  const Story = need('LanternStory', typeof LanternStory !== 'undefined' ? LanternStory : undefined, './lantern-story.js');
  const Store = need('LanternStore', typeof LanternStore !== 'undefined' ? LanternStore : undefined, './lantern-store.js');
  const Packs = need('LanternPackStore', typeof LanternPackStore !== 'undefined' ? LanternPackStore : undefined, './lantern-pack-store.js');

  const ROAD = L.LANTERN_ROAD, ROAD_TITLE = 'The Lantern Road';
  const ROAD_SUMMARY = 'A lantern, a river and a long road. Finished tasks light embers, and embers open new scenes.';
  const ROAD_CREDITS = 'Art: the fox, the moth, the other Shades and the small lantern drawn as SVG by Claude; ' +
    'the river, the road, the ferrywoman and the large lantern generated with Google Gemini.';
  const VIRTUES = [['might', 'Might'], ['wit', 'Wit'], ['grit', 'Grit'], ['heart', 'Heart']];
  const TIER = { triumph: 'Triumph', cost: 'At a cost', setback: 'Setback' };
  const NOTE = { streak: '7-day streak', neglected: 'long avoided', vow: 'your chosen task, doubled' };
  const TARGET = { 7: 'Easy', 9: 'Fair', 11: 'Hard', 13: 'Perilous' };
  const DAY_MS = 86400000, PACE_DAYS = 14;

  let host = null, roadBook = null, heroArt = null, artLoad = null, loadFailed = false, loadingBook = null;
  // What is on the screen: the id of the active story ('' = none), its book (null when it can't be played), its
  // words and the drawing with the gear of all packages. Set by viewNow().
  let pack = ROAD, book = null, say = wordsOf(ROAD), art = null;
  let root = null, picker = null, opener = null, listening = false;
  let drafts = {};   // typed words outlive closing the game; by ref(pack, 'scene/input')
  let held = null, ui = freshUi();
  const SLOW = ['file', 'installFile', 'exportFile'];   // a big file takes a while: a tap meanwhile gets an answer
  let busy = false, slow = false, turn = 0, work = Promise.resolve();

  function freshUi(){
    return { page: 'road', drafts: drafts, boosts: {}, picked: null, vowOpen: false, vowPick: null, openTask: null,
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

  // What LanternStory takes to show a game; lang is that of the story that is played.
  const screenOf = game => ({ books: Object.fromEntries(Object.keys(books()).map(id => [id, shownBook(id)])),
    lang: langFor(game ? L.activePack(game) : ROAD) });

  function wordsOf(id){
    if (id === ROAD) return { ember: 'ember', opponent: 'Shade', road: 'road' };
    const info = Packs.info(id), words = (info && info.manifest.words) || {};
    return { ember: words.ember || 'ember', opponent: words.opponent || 'opponent', road: words.road || 'road' };
  }

  // The name of a story, also without its files. The English one is what may be saved.
  function englishTitle(game, id){
    if (id === ROAD) return ROAD_TITLE;
    const info = Packs.info(id), row = game && L.packOf(game, id);
    return info ? info.manifest.title : (row && row.name[1]) || 'This story';
  }

  function titleOf(game, id){
    const lang = langFor(id);
    if (lang === 'en') return englishTitle(game, id);
    return id === ROAD ? shownBook(ROAD).title || ROAD_TITLE : Packs.named(id, lang).title;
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
  const virtueLabel = id => (VIRTUES.find(v => v[0] === id) || ['', ''])[1];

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
    : /^art_scene_/.test(name) ? [1200, 900] : /^art_(shade|nemesis|fox)_/.test(name) ? [768, 1024] : [512, 512];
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
    return note(['Stage ' + stage.number + ' of ' + book.stages.length + ': ', told(stage.title)]) +
      note('Scene ' + number + ' of ' + stage.scenes.length);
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
    if (next.type === 'road') return card(where(v, next.stage, next.numberInStage) + heading(title(next.sceneId), pack));
    if (next.type === 'prologue' || next.type === 'extra') return card(heading(title(next.sceneId), pack));
    if (next.type === 'chooseClass') return card(heading('Who sets out?'));
    const after = title(book.roadGoesOn);
    return card(after ? heading(after, pack) : heading('The ' + say.road + ' goes on'));
  }

  function roadDrawing(walked, length){
    const x = i => length > 1 ? 8 + 304 * i / (length - 1) : 8;
    const here = Math.max(0, Math.min(walked, length - 1));
    let dots = '';
    for (let i = 0; i < length; i++){
      dots += '<circle cx="' + x(i) + '" cy="12" r="3" class="' + (i < walked ? 'lt-on' : 'lt-off') + '"/>';
    }
    return '<svg class="lt-road" viewBox="0 0 320 24" role="img" aria-label="' + esc(cap(say.road)) + ': ' + walked + ' of ' + length +
      ' scenes walked"><path class="lt-way" d="M8 12H312"/><path class="lt-walked" d="M8 12H' + x(here) + '"/>' +
      dots + '<circle cx="' + x(here) + '" cy="12" r="8" class="lt-here"/></svg>';
  }

  function rules(){
    return card(strong('Your tasks light this ' + say.road) +
      body('Every stage has ' + withA(say.opponent) + ' in the way. Finishing your real tasks wears it down. They also give ' +
        many(say.ember) + ', and ' + withA(say.ember) + ' opens the next scene.') +
      ['+ on a habit: 1 strike, up to 3 a day', 'A daily: 2 strikes, or 3 with a 7-day streak', 'A to-do: 3 strikes',
        'Something long avoided: 1 more', 'All of today\'s dailies: 3 more',
        'Missing a day costs nothing here. Habits with the difficulty Log do not strike.'].map(t => note(t)).join(''));
  }

  function emberNote(v){
    const n = v.today.toNextEmber, why = pack === ROAD ? 'to light the lantern.' : 'for the next ' + say.ember + '.';
    if (n === null) return 'All of today\'s ' + many(say.ember) + ' are lit. Your first task tomorrow brings the next.';
    if (n === 1) return 'Finish a task you have not done today ' + why;
    return 'Finish ' + n + ' more different tasks today ' + why;
  }

  function nextPart(v){
    const next = v.next, here = { pack: pack };
    if (v.scene) return button('Return to the scene', 'story');
    if (next.type === 'prologue') return button(storyNow(held.game).prologueWalked ? 'Read on' : 'Begin', 'open', here);
    if (next.type === 'extra') return button('Read', 'open', here);
    if (next.type === 'chooseClass') return button('Choose your class', 'story');
    if (next.type === 'road'){
      const out = button('Open the next scene (1 ' + say.ember + ')', 'open', here, v.embers > 0 && !next.guarded ? '' : ' disabled');
      if (next.guarded) return out + note([v.shade ? told(v.shade.name) : cap(withA(say.opponent)), ' stands in the way. Your tasks wear it down.']);
      return v.embers <= 0 ? out + note(emberNote(v)) : out;
    }
    const end = sceneOf(book.roadGoesOn);
    return end ? picture(end.picture, end.pictureAlt, 'scene') + body(fill(end.text, v), pack) : '';
  }

  function shadePart(s){
    let out = s.fallen ? heading([told(s.name), ' has fallen']) : heading(s.name, pack);
    if (!s.fallen){
      out += '<progress class="lt-bar" max="' + s.health + '" value="' + s.damage + '" aria-label="Damage"></progress>' +
        note(s.damage + ' of ' + count(s.health, 'strike') + '. It guards the last scene of this stage.');
    }
    out += picture(s.picture, s.pictureAlt, 'shade') + body(s.text, pack);
    if (s.vow !== null) out += note('Your chosen task: ' + s.vow + '. It strikes double.');
    return card(out, s.fallen);
  }

  function vowPart(tasks){
    let out = button(ui.vowOpen ? 'Not now' : 'Choose a task that strikes double', 'vowOpen');
    if (!ui.vowOpen) return out;
    out += note('Pick the habit or daily that matters most in this stage. It stays until the stage ends. Not doing it costs nothing.');
    for (const t of tasks){
      const on = ui.vowPick === t.id;
      out += button(t.title, 'vowPick', { id: t.id },
        ' aria-pressed="' + on + '" aria-label="' + esc(t.title + ', ' + t.type) + '"');
    }
    return out + button('This one', 'vow', { pack: pack }, tasks.some(t => t.id === ui.vowPick) ? '' : ' disabled');
  }

  // A title of ours ("A task") that is shown in the story's language; what the user typed is not marked.
  function fixedTitle(title){
    const lang = langFor(pack);
    return ['Every daily of the day', 'A task'].some(t => t !== title && Story.taskTitle(t, lang) === title) ? told(title) : title;
  }

  // off: no story is chosen, so nothing can strike.
  function todayPart(today, shade, off){
    let out = today.strikes.length || off ? '' : body('No strikes yet. Tick a daily, tap + on a habit or finish a to-do.');
    for (const s of today.strikes){
      out += strong([fixedTitle(s.title), ': ' + count(s.strikes, 'strike')]);
      if (s.notes.length) out += note(cap(s.notes.map(n => NOTE[n] || n).join(', ')));
    }
    out += note(today.toNextEmber === null ? 'All of today\'s ' + many(say.ember) + ' are lit.' : 'Next ' + say.ember + ': ' + count(today.toNextEmber, 'more task') + '.');
    const useful = shade !== null && (!shade.fallen || shade.moreToCome);
    if (useful && !today.fullLantern && today.dailiesLeft > 0){
      out += note('All of today\'s dailies done gives 3 more strikes. Still open: ' + today.dailiesLeft + '.');
    }
    if (today.toFind !== null) out += note('Something to find on the ' + say.road + ': ' + count(today.toFind, 'more task') + '.');
    if (shade && shade.fallen && shade.moreToCome) out += note('Strikes you land now help against the next ' + say.opponent + '.');
    return heading('Today') + card(out) +
      (today.find !== null ? card(note('Found on the ' + say.road + ' today') + body(today.find, pack), true) : '');
  }

  // The road page when no story can be played here.
  function noStory(why){
    const message = (head, text, label) => card(heading(head) + body(text) + button(label, 'stories', { from: 'road' }));
    if (why === 'off') return message('No story chosen', 'Your tasks still bring ' + many(say.ember) +
      ', but nothing strikes until you choose a story.', 'Choose a story');
    const title = titleOf(held.game, pack);
    if (why === 'noFiles') return message([told(title), ' is not on this device'],
      'Your tasks still count. Install the story here to read on.', 'Go to your stories');
    return message([told(title), ' needs its newer version'], pack === ROAD ? UPDATE_APP :
      'You have already read on with a newer version of this story. Install that one here to go on.', 'Go to your stories');
  }

  function roadPage(v){
    if (v.next.type === 'none') return noStory(v.next.why) + pickCard(v.gear.pick) + todayPart(v.today, null, v.next.why === 'off');
    let out = whereCard(v);
    if (v.roadLength > 0) out += roadDrawing(v.walked, v.roadLength);
    // The rules stand before the first Begin, not again under every scene of the prologue.
    if (v.classId === null && !v.scene && !storyNow(held.game).prologueWalked) out += rules();
    out += nextPart(v);
    if (v.shade){
      out += shadePart(v.shade);
      if (v.classId !== null && !v.shade.fallen && v.shade.vow === null && v.tasks.some(t => t.canStrike)) out += vowPart(v.tasks.filter(t => t.canStrike));
    }
    return out + pickCard(v.gear.pick) + todayPart(v.today, v.shade);
  }

  // ---------------------------------------------------------------- gear

  const SLOT_LABEL = { hand: 'Hand', off: 'Off hand', head: 'Head', cloak: 'Cloak' };
  const LOOK_LABEL = { skin: 'Skin', hair: 'Hair', haircolor: 'Hair colour', face: 'Face' };

  const bonusText = item => virtueLabel(item.virtue) ? virtueLabel(item.virtue) + ' +' + item.level : 'No bonus';
  function itemCard(item, extra){
    const from = L.splitRef(item.id)[0];
    return card(Story.itemSvg(art, item, 'lt-item') + strong(item.name, from) +
      note(bonusText(item) + (item.rare ? ', rare' : '')) + body(item.text, from) + extra);
  }
  // A button that needs its item in its name for a screen reader.
  const itemButton = (label, act, item, data, spoken) => button(label, act, Object.assign({ id: item.id }, data),
    ' aria-label="' + esc(spoken || label + ': ' + item.name) + '"');

  function figure(v){
    const names = Object.values(v.gear.worn).filter(Boolean).map(item => item.name);
    const label = 'Your hero' + (v.classId === null ? '' : ', ' + cap(v.classId)) + '. ' +
      (names.length ? 'Wearing: ' + names.join(', ') + '.' : 'Nothing worn yet.');
    return Story.heroSvg(art, { look: v.gear.look, cls: v.classId, worn: v.gear.worn }, label, 'lt-hero');
  }

  function pickCard(pick){
    if (!pick) return '';
    return card(strong([told(pick.name, pick.pack), ' left something behind. ' + (pick.items.length === 3 ? 'Pick one of three.' : 'Pick one.')]) +
      pick.items.map(item => itemCard(item, itemButton('Take this one', 'take', item, { stage: pick.stage, pack: pick.pack },
        'Take this one: ' + item.name))).join(''), true);
  }

  const fold = (label, act, open, data) => button(label, act, data, ' aria-expanded="' + open + '"');

  function lookChoice(key, value, on){
    const colors = heroArt && (key === 'skin' || key === 'haircolor') ? heroArt.colors[key][value][0] : null;
    const label = key === 'hair' && value === 0 ? 'None' : String(value);
    return '<button type="button" class="lt-btn" data-act="look" data-look="' + key + '" data-value="' + value +
      '" data-key="look:' + key + '/' + value + '" aria-pressed="' + on + '" aria-label="' +
      esc(LOOK_LABEL[key] + ': ' + label) + '">' +
      (colors ? '<span class="lt-swatch" style="background:' + colors + '"></span> ' : '') + esc(label) + '</button>';
  }

  function lookPart(look){
    let out = fold('Change your look', 'lookOpen', ui.lookOpen);
    if (!ui.lookOpen) return out;
    for (const [key, range] of Object.entries(Story.LOOKS)){
      let choices = '';
      for (let value = range.min; value <= range.max; value++) choices += lookChoice(key, value, look[key] === value);
      out += note(LOOK_LABEL[key]) + '<div class="lt-row" role="group" aria-label="' + LOOK_LABEL[key] + '">' +
        choices + '</div>';
    }
    return out;
  }

  function forgePart(item){
    const open = ui.forge === item.id;
    let out = button('At the forge', 'forge', { id: item.id },
      ' aria-expanded="' + open + '" aria-label="' + esc('At the forge: ' + item.name) + '"');
    if (!open) return out;
    out += note('Change its virtue: ' + Story.ATTUNE + ' gold') + '<div class="lt-row" role="group" aria-label="' +
      esc('Change its virtue: ' + item.name) + '">' + VIRTUES.filter(x => x[0] !== item.virtue).map(([virtue, label]) =>
        itemButton(label, 'attune', item, { virtue: virtue },
          'Change ' + item.name + ' to ' + label + ' for ' + Story.ATTUNE + ' gold')).join('') + '</div>';
    if (item.level === 1){
      out += itemButton('Temper to +2: ' + Story.TEMPER + ' gold', 'temper', item, {},
        'Temper ' + item.name + ' to +2 for ' + Story.TEMPER + ' gold');
    }
    return out;
  }

  function gearPage(v){
    const gear = v.gear;
    const bonus = VIRTUES.filter(x => gear.bonus[x[0]] > 0).map(x => x[1] + ' +' + gear.bonus[x[0]]).join(', ');
    let out = heading('Gear') + figure(v) + strong('Your gear on a roll: ' + (bonus || 'Nothing yet')) +
      note('Your gold: ' + Math.floor(host.gold() * 100) / 100) + lookPart(gear.look) + pickCard(gear.pick);
    out += heading('Worn and carried') + (gear.owned.length ? '' : note('Nothing yet. A fallen ' + say.opponent + ' leaves something behind.'));
    for (const slot of Story.SLOTS){
      const list = gear.owned.filter(item => item.slot === slot);
      if (!list.length) continue;
      const from = item => L.splitRef(item.id)[0];
      out += note(SLOT_LABEL[slot]) + list.map(item => itemCard(item,
        (from(item) === pack ? '' : note(['From ', told(titleOf(held.game, from(item)), from(item))])) + (item.worn ? note('Worn') + itemButton('Take off', 'takeOff', item, { slot: slot })
          : itemButton('Wear', 'wear', item, { slot: slot })) + forgePart(item))).join('');
    }
    out += heading('For gold') + fold('See what is for sale', 'shopOpen', ui.shopOpen);
    if (ui.shopOpen){
      out += gear.shop.length ? gear.shop.map(item => itemCard(item, note(Story.PRICE + ' gold') +
        itemButton('Buy', 'buy', item, {}, 'Buy ' + item.name + ' for ' + Story.PRICE + ' gold'))).join('')
        : note('Nothing left to buy.');
    }
    return out;
  }

  // ---------------------------------------------------------------- scene

  const oddsText = o => 'Triumph ' + o.triumph + '%, at a cost ' + o.cost + '%, setback ' + o.setback + '%';

  const boostKey = (scene, choice) => L.ref(pack, scene + '/' + choice);
  const boostRow = (text, on, scene, choice, which) => '<label class="lt-check"><input type="checkbox" data-boost="' +
    which + '" data-id="' + esc(boostKey(scene, choice)) + '" data-key="' + esc(which + ':' + boostKey(scene, choice)) + '"' +
    (on ? ' checked' : '') + '><span>' + markup(text) + '</span></label>';

  const classInfo = id => book && book.classes.find(x => x.id === id) || Story.CLASSES.find(x => x.id === id);

  // Story.CLASSES, the stand-in, is English; a book without classes of its own has them too.
  function classFrom(id){
    const mine = book && book.classes.find(x => x.id === id);
    return mine && !Story.CLASSES.some(x => x.id === id && x.line === mine.line) ? pack : 'en';
  }

  function choiceCard(v, open, c){
    const choice = c.choice, roll = choice.roll, scene = open.scene.id;
    if (c.locked){
      return card('<button type="button" class="lt-choice" disabled' + langAttr(pack) + '>' + esc(choice.text) + '</button>' +
        note(['Locked: ', choice.lockedHint === null ? 'something you do not have yet' : told(choice.lockedHint)]));
    }
    const boost = ui.boosts[boostKey(scene, choice.id)] || { skill: false, ally: true };
    const canSkill = roll !== null && open.skillReady && c.oddsWithSkill !== null;
    const useSkill = canSkill && boost.skill, useAlly = roll !== null && open.ally !== null && boost.ally;
    let facts = '', extra = '';
    if (roll !== null){
      const bonus = c.bonus + (useSkill ? 2 : 0) + (useAlly ? 1 : 0);
      facts = '<span class="lt-facts">' + esc(virtueLabel(roll.virtue) + ' +' + bonus +
        (c.gear ? ' (gear +' + c.gear + ')' : '')) + '</span><span class="lt-facts">' +
        esc('Target ' + roll.target + (TARGET[roll.target] ? ' (' + TARGET[roll.target] + ')' : '')) +
        '</span><span class="lt-facts">' + esc(oddsText(L.odds(roll.target, bonus))) + '</span>';
    }
    if (canSkill){
      const info = classInfo(v.classId);
      extra += boostRow([info ? told(info.skill, classFrom(v.classId)) : 'Class skill', ': +2 on this roll, once per chapter'],
        boost.skill, scene, choice.id, 'skill');
    }
    if (roll !== null && open.ally !== null){
      extra += boostRow(open.ally + ' stands with you: +1 on this roll, once per stage', boost.ally, scene, choice.id, 'ally');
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
      out += card(note('New memory') + body(fill(m.line, v), pack), true);
    }
    for (const i of outcome.items.map(id => book.items.find(x => x.id === id)).filter(Boolean)){
      out += card(note('New item') + picture(i.picture, fill(i.name, v)) + body(fill(i.name, v), pack) + note(fill(i.text, v), pack), true);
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
    let out = r.choiceText ? note(['You chose: ', told(r.choiceText)]) : '';
    if (r.tier !== null){
      const total = r.die1 + r.die2 + r.bonus;
      out += '<div class="lt-dice">' + die(r.die1) + die(r.die2) + '</div>' +
        '<p class="lt-body" aria-label="' + esc('Dice ' + r.die1 + ' and ' + r.die2 + ', plus ' + r.bonus + ', makes ' +
        total + '. Target ' + r.target + '.') + '">' + r.die1 + ' + ' + r.die2 + ' + ' + r.bonus + ' = ' + total +
        ', target ' + r.target + '</p>';
      if (r.ally !== null) out += note(r.ally + ' stood with you: +1');
      out += heading(TIER[r.tier] || r.tier);
    }
    return out + body(r.outcome.text, pack) + gained(v, r.outcome) + button('Continue', 'finish', shownAttrs(v.scene.scene.id));
  }

  function inputField(scene, input){
    const key = L.ref(pack, scene + '/' + input.key);
    return '<label class="lt-field"><span' + langAttr(pack) + '>' + esc(input.prompt) + '</span><input type="text"' + langAttr(pack) + ' maxlength="' +
      Math.max(0, input.maxLength) + '" placeholder="' + esc(input.default) + '" value="' + esc(ui.drafts[key]) +
      '" data-draft="' + esc(key) + '" data-key="' + esc(key) + '"></label>';
  }

  function scenePage(v){
    const open = v.scene, scene = open.scene;
    let out = picture(scene.picture, scene.pictureAlt, 'scene') + (open.stageTitle !== null ? note(open.stageTitle, pack) : '') +
      heading(scene.title, pack);
    if (open.result) out += resultPart(v, open.result);
    else {
      out += body(scene.text, pack) + scene.inputs.map(i => inputField(scene.id, i)).join('') +
        open.choices.map(c => choiceCard(v, open, c)).join('');
    }
    return out + button('To the ' + say.road, 'road');
  }

  function classPage(v){
    const picked = ui.picked === null ? v.next.suggested : ui.picked;
    let out = heading('Who sets out?');
    for (const info of book.classes){
      const on = picked === info.id;
      out += card('<button type="button" class="lt-choice" role="radio" aria-checked="' + on + '" data-act="pick" data-id="' +
        esc(info.id) + '" data-key="pick:' + esc(info.id) + '">' + esc(cap(info.id)) + '</button>' +
        (info.id === v.next.suggested ? '<p class="lt-suggest">Suggested for you</p>' : '') +
        (on ? note('Selected') : '') + body(fill(info.line, v), classFrom(info.id)) + note('Virtue: ' + virtueLabel(info.virtue)) +
        note(fill(info.fit, v), classFrom(info.id)) + note([told(info.skill, classFrom(info.id)), ': adds 2 to one roll per chapter']), on);
    }
    return out + (picked === null ? button('Pick a class', 'class', {}, ' disabled')
      : button('Walk as ' + cap(picked), 'class', { id: picked }));
  }

  // ---------------------------------------------------------------- hero and chronicle

  function virtueCards(v, info){
    return VIRTUES.map(([id, label]) => {
      const value = v.virtues[id] || 0;
      let out = strong(label + ' ' + value + ' of 3');
      if (value < 3) out += note((v.virtueProgress[id] || 0) + ' of 12 tasks to the next point');
      if (v.fedBy[id].length) out += note('Fed most by: ' + v.fedBy[id].join(', '));
      if (info && info.virtue === id) out += note('Your class virtue: tasks without a link feed it too.');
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
      esc(linked ? 'Feeds ' + virtueLabel(linked) : unlinked) + '</span></button>';
    if (open){
      out += '<div class="lt-row" role="group">' + [['', 'None']].concat(VIRTUES).map(([virtue, label]) => {
        const on = (linked || '') === virtue;
        return button(label, kind === 'task' ? 'linkTask' : 'linkTag', { id: id, virtue: virtue },
          ' aria-pressed="' + on + '" aria-label="' + esc(name + ': ' + label) + '"');
      }).join('') + '</div>';
    }
    return card(out);
  }

  function heroPage(v, tags){
    const info = classInfo(v.classId);
    let out = heading(v.classId === null ? 'Your hero' : cap(v.classId)) + figure(v);
    out += info ? body(fill(info.line, v), classFrom(v.classId)) : note('Your class is chosen at the end of the prologue.');
    if (info) out += note('To change it, use the Orb of Rebirth on the Rewards tab.');
    out += heading('Virtues') + virtueCards(v, info) + heading('Your habits and dailies');
    out += v.tasks.length ? note('Optional: tap a task to pick the virtue it feeds from now on. This wins over its tags.')
      : note('You have no habits or dailies yet.');
    out += v.tasks.map(t => {
      const byTag = tagVirtue(t.id, tags, v.tagLinks);
      return linkCard('task', t.id, t.title, v.taskLinks[t.id],
        byTag ? 'Feeds ' + virtueLabel(byTag) + ' by its tag' : 'By its tags or your class', ui.openTask === t.id);
    }).join('');
    out += heading('Your tags');
    out += tags.length ? note('Optional: tap a tag to pick the virtue it feeds.')
      : note('You have no tags yet. Linking tags to virtues is optional.');
    out += tags.map(t => linkCard('tag', t.id, t.name, v.tagLinks[t.id], 'Not linked', ui.openTag === t.id)).join('');
    out += heading('Memories') + (v.memories.length ? '' : note('None yet. The ' + say.road + ' gives them.'));
    out += v.memories.map(id => book.memories.find(x => x.id === id)).filter(Boolean)
      .map(m => card(body(fill(m.line, v), pack))).join('');
    out += heading('Items') + (v.items.length ? '' : note('Your pockets are light for now.'));
    out += v.items.map(id => book.items.find(x => x.id === id)).filter(Boolean)
      .map(i => card(picture(i.picture, fill(i.name, v)) + strong(fill(i.name, v), pack) + note(fill(i.text, v), pack))).join('');
    return out;
  }

  function chroniclePage(v){
    let out = heading('Chronicle') + (v.chronicle.length ? '' : note('Your story starts with the first choice.'));
    out += v.chronicle.map(e => card(strong(e.title, pack) + note(['You chose: ', told(e.choiceText)]) +
      (e.tier !== null ? note(TIER[e.tier] || e.tier) : '') + body(e.resultText, pack))).join('');
    if (v.fallen.length) out += heading(cap(many(say.opponent)) + ' that fell') + v.fallen.map(s => card(strong(s.name, pack) + body(s.text, pack))).join('');
    if (v.finds.length) out += heading('Found on the ' + say.road) + v.finds.map(t => card(body(t, pack))).join('');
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

  const storySteps = (game, id) => STORY_STATES[storyState(game, id)][1].filter(step => step !== 'restart' || begun(game, id));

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
    const label = step === 'play' && begun(held.game, id) ? 'Continue this story' : STEP_LABEL[step], means = STEP_MEANS[step];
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
  const facts = m => note('For ages ' + m.age + ' and up') + note('Licence: ' + m.licence) + note('Size: ' + sizeText(m.size));

  function storyCard(game, id){
    const title = titleOf(game, id), info = Packs.info(id), row = game && L.packOf(game, id), state = storyState(game, id);
    const author = info ? info.manifest.author : row ? row.name[2] : '';
    const steps = storySteps(game, id), kept = steps.filter(step => STEP_MEANS[step]);
    const cover = info ? info.manifest.cover.slice(4, -5) : id === ROAD && roadBook ? 'art_scene_waking_road' : '';
    let out = picture(cover, '', 'banner', id) + '<p class="lt-strong lt-name"' + langAttr(id) + '>' + esc(title) + '</p>' +
      (id !== ROAD && author ? note('by ' + author) : '') +
      '<p class="' + (state === 'playing' ? 'lt-embers' : 'lt-note') + '">' + esc(STORY_STATES[state][0]) + '</p>' +
      steps.filter(step => !STEP_MEANS[step]).map(step => '<div class="lt-main">' + stepButton(step, id, title) + '</div>').join('');
    const about = !!info || id === ROAD;
    if (about || kept.length) out += '<div class="lt-pair">' +
      (about ? foldButton('About', 'about', id, 'About this story: ' + title) : '') +
      (kept.length ? foldButton('Manage', 'manage', id, 'Manage: ' + title) : '') + '</div>';
    if (info && ui.fold === 'about:' + id){
      const m = info.manifest;
      out += body(Packs.named(id, langFor(id)).summary, id) + note('Version ' + m.version) +
        facts({ age: m.age, licence: m.licence, size: info.size }) + (info.credits ? body(info.credits) : '') +
        button('Export this story', 'exportFile', { pack: id }, ' aria-label="' + esc('Export this story: ' + title) + '"' + off()) +
        note('Makes a file to keep or to pass on. Your game is not in it.');
    }
    if (id === ROAD && ui.fold === 'about:' + id) out += body([{ text: ROAD_SUMMARY, lang: 'en' }]) + note('Comes with Questa.') + note(ROAD_CREDITS);
    if (kept.length && ui.fold === 'manage:' + id) out += kept.map(step => stepButton(step, id, title)).join('') + note(ALWAYS_STAYS);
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

  const problemCard = p => '<div role="alert">' + card(body(PROBLEMS.get(p.code) || 'There is a mistake in this story package. Tell the author.') +
    note(p.code + (p.path ? ' ' + p.path : ''))) + '</div>';

  function installQuestion(p){
    const lang = pickIn(p.languages), said = Packs.named(p, lang) || p;
    const yes = p.kind === 'UPDATE' ? 'Update to version ' + p.version : p.kind === 'REPAIR' ? 'Install again' : 'Install';
    return card((p.otherAuthor ? strong('Careful: the story you had under this name was by ' + p.otherAuthor + '. This one is by ' +
      p.author + '.') : '') + '<img class="lt-pic lt-banner" width="512" height="512" src="' + esc(ui.cover) + '" alt="">' +
      heading([{ text: said.title, lang: lang }]) + note('by ' + p.author) + body([{ text: said.summary, lang: lang }]) + facts(p) +
      '<div class="lt-main">' + button(yes, 'installFile', {}, off()) + '</div>' + button('Cancel', 'cancelFile', {}, off()));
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

  // Only when a story here (on, with its files) has another language. A chosen one stays listed without one.
  function languageRow(game, ids){
    const there = new Set();
    for (const id of ids){
      const row = game && L.packOf(game, id);
      if (!game || row && row.on[0] === 1) for (const code of languagesOf(id)) if (code !== 'en') there.add(code);
    }
    if (!there.size) return '';
    const now = storyChoice();
    if (now && now !== 'en') there.add(now);
    const choice = (code, label) => '<button type="button" class="lt-btn" data-act="storyLang" data-code="' + code +
      '" data-key="lang:' + code + '" aria-pressed="' + (now === code) + '"' + (code ? ' lang="' + code + '"' : '') + '>' +
      esc(label) + '</button>';
    return strong('Story language') + note('For the text of the stories, on this device only.') +
      '<div class="lt-row" role="group" aria-label="Story language">' + choice('', 'Same as this device') +
      choice('en', 'English') + [...there].sort().map(code => choice(code, languageName(code))).join('') + '</div>';
  }

  // game: null before the first Begin.
  function storiesPage(game){
    if (ui.asked) return heading('Stories') + installQuestion(ui.asked);
    const ids = listed(game), sizes = ids.map(id => Packs.info(id)).filter(Boolean).map(info => info.size);
    return heading('Stories') + (ui.checking ? '<p class="lt-note" role="status">Checking the story...</p>' : '') +
      (ui.said ? problemCard(ui.said) : '') + ids.map(id => storyCard(game, id)).join('') + languageRow(game, ids) +
      (sizes.length ? note('Stories use ' + sizeText(sizes.reduce((a, b) => a + b, 0)) + ' on this device.') : '') +
      button('Install a story from a file', 'file', {}, off());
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

  // One step back: from the question to the list, else to the road.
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
    loading: () => note('The lantern is being lit...'),
    nobook: () => body('The story could not be loaded. Your tasks are not affected.') + button('Try again', 'retry'),
    blocked: () => body('The game\'s storage can\'t be opened. Close other Questa tabs and try again. Your tasks are not affected.') +
      button('Try again', 'retry'),
    damaged: () => body('The game on this device could not be read. To get it back, import a backup in Settings, or Force pull from Dropbox.'),
    failed: () => body('Something went wrong. Your tasks are not affected.') + button('Try again', 'retry'),
    newer: () => body(UPDATE_APP),
    none: () => rules() + button('Begin', 'begin') + button('Stories', 'stories'),
  };

  function viewNow(){
    const v = Story.view(held.game, books(), host.tasks(), held.notes, host.now(), host.zone(), screenOf(held.game));
    pack = v.pack;
    book = v.next.type === 'none' ? null : shownBook(pack);
    say = wordsOf(pack);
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
      say = wordsOf(ROAD);
      if (state === 'none' && ui.page === 'stories') return { key: storiesKey(), embers: null, back: true, html: storiesPage(null) + error };
      return { key: state, embers: null, html: MESSAGES[state]() + error };
    }
    const v = viewNow();
    const page = pageOf(v);
    ui.shownAlly = v.scene ? v.scene.ally : null;
    const pages = {
      road: () => roadPage(v),
      story: () => v.scene ? scenePage(v) : classPage(v),
      hero: () => heroPage(v, host.tags()),
      gear: () => gearPage(v),
      chronicle: () => chroniclePage(v),
      stories: () => storiesPage(held.game),
    };
    const top = ui.continued ? card(body('Your story continued from your other device'), true) : '';
    const key = page === 'stories' ? storiesKey() : page + (v.scene ? '|' + v.scene.scene.id + '|' + !!v.scene.result : '');
    return { key: key, embers: v.embers, back: ui.page !== 'road', html: top + pages[page]() + error };
  }

  function pageHtml(){
    let c;
    try { c = content(); }
    catch (e) { console.warn('lantern page', e); c = { key: 'failed', embers: null, html: MESSAGES.failed() }; }
    const title = book && book.title ? book.title : pack === ROAD ? titleOf(null, ROAD) : 'Stories';
    const bar = c.embers === null ? '' : '<div class="lt-row"><span class="lt-embers" aria-label="' +
      esc(count(c.embers, say.ember) + (pack === ROAD ? ' in your lantern' : '')) + '">' + esc(count(c.embers, say.ember)) + '</span></div><div class="lt-nav">' +
      button('Hero', 'hero') + button('Gear', 'gear') + button('Chronicle', 'chronicle') + button('Stories', 'stories') + '</div>';
    return { key: c.key, html: '<div class="lt-page"><div class="lt-top">' +
      (c.back ? button('Back', ui.asked ? 'cancelFile' : 'road', { from: 'top' }) : '') +
      '<h2 id="lt-title"' + (book && book.title || pack === ROAD ? langAttr(pack) : '') + '>' + esc(title) + '</h2>' + button('Close', 'close') + '</div>' + bar + c.html + '</div>' };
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

  function showArt(){
    for (const img of root.querySelectorAll('img[data-art]')){
      const name = img.getAttribute('data-art'), from = img.getAttribute('data-pack');
      if (from === ROAD){ Story.art(name).then(url => { if (url) img.src = url; }); continue; }
      // A picture of a package that can't be read leaves no gap.
      img.onerror = () => { img.hidden = true; };
      Packs.picture(from, 'art/' + name + '.webp').then(url => { if (url) img.src = url; else img.hidden = true; });
    }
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
    if (after.status === 'blocked'){ host.toast('That did not work. Try again.'); return null; }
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
    if (host.gold() < offer.cost){ host.toast('Not enough gold'); return false; }
    const yes = await host.confirm(offer.shown, offer.ask);
    if (root) el.focus();
    if (!yes) return false;
    const seen = await Store.read();
    if (seen.status !== 'ok' || seen.local.newer || L.canon(step(seen.game).game) === L.canon(seen.game)) return false;
    const done = await host.spend({ cost: offer.cost, title: offer.item, effect: offer.effect }, () => writeGear(step));
    if (done === 'short') host.toast('Not enough gold');
    else if (done !== 'done') host.toast('That did not work. Try again.');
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
    if (!history){ host.toast('Your task log could not be read. Try again.'); return null; }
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
    for (const [title, text, yes] of questions(titleOf(before, id))) if (!await host.confirm(title, text, yes)) return;
    const now = await offered(id, step);
    if (!now || markOf(now, id) !== markOf(before, id) || !await act(id)) host.toast(NOTHING);
  };

  // Into the story: to what is on the table, else to the road, where the next scene costs an ember.
  async function play(el){
    if ((await Store.read()).status === 'none') return begin();
    const id = el.getAttribute('data-pack'), mine = ui;
    if (!await offered(id, 'play')) return;
    await Store.countNow();   // the strikes so far belong to the old story
    const now = await offered(id, 'play');
    if (!now || L.activePack(now) !== id && !await Store.activate(id)) return host.toast(NOTHING);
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
    host.toast(saved ? 'Installed: ' + titleOf(null, ROAD) : NOTHING);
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
      host.toast('Installed: ' + said.title);
      Packs.freePictures();   // a repair brings back pictures that were not there
      ui.html = '';
    } else if (ui === mine) ui.said = got;
    else host.toast(NOTHING);
  }

  async function exportFile(el){
    const got = await Packs.exportPack(el.getAttribute('data-pack'));
    if (!got.ok) return host.toast(got.code === 'E_HASH' ? 'A file of this story is damaged. Install the story again, then export it.' : NOTHING);
    const url = URL.createObjectURL(got.blob), link = document.createElement('a');
    link.href = url;
    link.download = got.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);   // a big file on a slow phone
    host.toast('Download started. Check your Downloads folder.');   // the browser does not say whether it was saved
  }

  // These are the buttons of the stories page that are off while one of them runs.
  const STORY_ACTIONS = {
    play: play,
    restart: askedStep('restart', title => [['Start ' + title + ' again from the beginning?',
      'Gear and finds stay. Embers you spent stay spent. This can\'t be undone.', 'Start again']], id => Store.restart(id)),
    uninstall: askedStep('uninstall', title => [['Uninstall ' + title + '?', 'The story and its gear go from all your devices.\n\n' +
      'Your place, gear and finds are remembered. They come back when you install it again.', 'Uninstall']], id => Packs.uninstall(id)),
    forget: askedStep('forget', title => [['Forget ' + title + '?', 'This deletes the story, your place, its gear and your finds on ' +
      'all your devices. If you install it again, it starts as new.\n\nYour tasks, gold, level and other stories stay. ' +
      'Embers you spent stay spent. A copy of the present game is kept first.', 'Forget'],
    ['Really forget ' + title + '?', 'Installing it again will not bring your place, gear or finds back.', 'Yes, forget it']],
    id => Packs.forget(id)),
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
        ask: 'Buy ' + item.shown + ' for ' + Story.price('buy', item) + ' gold?',
        effect: 'Gear for ' + (item.from === ROAD ? 'the Lantern Road' : englishTitle(held.game, item.from)) })){
        host.toast('Bought: ' + item.shown);
      }
    },
    attune: async el => {
      const item = itemOf(el), virtue = el.getAttribute('data-virtue');
      if (!item) return;
      await spend(el, gearStep(Story.attune, { itemId: item.id, virtue: virtue }), { cost: Story.price('attune', item),
        item: item.name, shown: item.shown, ask: 'Change ' + item.shown + ' to ' + virtueLabel(virtue) + ' for ' + Story.price('attune', item) +
        ' gold?', effect: 'Now for ' + virtueLabel(virtue) });
    },
    temper: async el => {
      const item = itemOf(el);
      if (!item) return;
      await spend(el, gearStep(Story.temper, { itemId: item.id }), { cost: Story.price('temper', item), item: item.name,
        shown: item.shown, ask: 'Temper ' + item.shown + ' to +2 for ' + Story.price('temper', item) + ' gold?', effect: 'Tempered' });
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
    storyLang: el => chooseLang(el.getAttribute('data-code')),
    lookOpen: () => { ui.lookOpen = !ui.lookOpen; },
    shopOpen: () => { ui.shopOpen = !ui.shopOpen; },
    forge: el => { ui.forge = ui.forge === el.getAttribute('data-id') ? null : el.getAttribute('data-id'); },
    pick: el => { ui.picked = el.getAttribute('data-id'); },
    vowOpen: () => { ui.vowOpen = !ui.vowOpen; },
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
      if (slow) host.toast('One moment, a story file is being read.');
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
        host.toast(failure || 'That did not work. Try again.');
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
    if (SCREEN.hasOwnProperty(name)){ SCREEN[name](el); render(); return; }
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

  // Escape goes to the road first, then closes. Tab stays inside.
  function onKey(event){
    // A dialog of the app is on top (the same list as in app.js).
    if (appOnTop()) return;
    if (event.key === 'Escape'){
      event.preventDefault();
      event.stopPropagation();
      if (ui.page !== 'road'){ goBack(); render(); } else close();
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
    '.lt-root{position:fixed;inset:0;z-index:49;overflow-y:auto;background:var(--bg);color:var(--ink);overscroll-behavior:contain}',
    '.lt-page{overflow-wrap:anywhere;max-width:var(--appw);margin:0 auto;display:flex;flex-direction:column;gap:12px;padding:calc(8px + env(safe-area-inset-top)) 12px calc(24px + env(safe-area-inset-bottom))}',
    '.lt-top,.lt-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.lt-top h2{flex:1 1 8em;min-width:0;font-size:18px;margin:0}',
    '.lt-page p,.lt-h{margin:0;overflow-wrap:anywhere}.lt-h{font-size:17px}.lt-body{white-space:pre-line;line-height:1.45}',
    'body.lt-open #missedReminders{z-index:48}',
    '.lt-top{position:sticky;top:0;z-index:1;background:var(--bg)}.lt-btn,.lt-choice,.lt-check{overflow-wrap:anywhere}.lt-check span{min-width:0}',
    '.lt-note{color:var(--muted);font-size:13px}.lt-strong{font-weight:700}.lt-suggest,.lt-embers{color:var(--gold);font-weight:700}',
    '.lt-error{color:var(--orange);font-size:12px}',
    '.lt-card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}',
    '.lt-gold{border-color:var(--gold)}',
    '.lt-btn,.lt-choice{min-height:48px;min-width:48px;border:1px solid var(--line);border-radius:10px;background:var(--panel2);color:var(--ink);font:inherit;padding:8px 14px;cursor:pointer}',
    '.lt-choice{display:flex;flex-direction:column;gap:2px;text-align:left}.lt-facts{color:var(--muted);font-size:13px}',
    '.lt-btn:disabled,.lt-choice:disabled{opacity:.5;cursor:default}',
    '.lt-btn[aria-pressed=true]{background:var(--gold);border-color:var(--gold);color:var(--bg);font-weight:700}',
    '.lt-btn[aria-pressed=true]::before{content:"✓ "}',
    '.lt-check{display:flex;align-items:center;gap:10px;min-height:48px}.lt-check input{width:22px;height:22px}',
    '.lt-field{display:flex;flex-direction:column;gap:4px}.lt-field input{min-height:48px;border:1px solid var(--line);border-radius:10px;background:var(--panel);color:var(--ink);font:inherit;padding:8px 12px}',
    '.lt-pic{display:block;max-width:100%;height:auto;border-radius:12px;align-self:center}',
    '.lt-hero{display:block;width:100%;max-width:200px;height:auto;flex:none;align-self:center}',
    '.lt-item{width:72px;height:72px;flex:none;align-self:center}',
    '.lt-swatch{display:inline-block;width:18px;height:18px;border-radius:50%;border:1px solid var(--ink);vertical-align:middle}',
    '.lt-pic[hidden]{display:none}',
    '.lt-pic.lt-banner{width:100%;aspect-ratio:16/9;object-fit:cover}.lt-name{font-size:18px}',
    '.lt-main .lt-btn{width:100%;background:var(--accent);border-color:var(--accent);color:var(--bg);font-weight:700}',
    '.lt-pair,.lt-nav{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px}.lt-nav .lt-btn{padding:8px 2px;font-size:14px}',
    '.lt-btn[aria-expanded]::after{content:" ▾"}.lt-btn[aria-expanded=true]::after{content:" ▴"}.lt-step-forget .lt-strong{color:var(--orange)}',
    'body.lt-open #confirmText{white-space:pre-line}',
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

  // Back goes to the road first, then closes.
  function onPop(event){
    if (backing){ backing = false; if (root) pushEntry(); return; }
    if (!pushed){ if (root) pushEntry(); return; }
    if (event.state && event.state.lantern) return;   // still on our entry
    pushed = false;
    if (ui.page === 'road') return close();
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

  return { use, open, close, isOpen, wordsOf, count, loadBook, portrait, book: () => roadBook, screen: screenOf, settled, hasDrafts, emberCount };
})();
if(typeof module!=="undefined") module.exports=LanternUI;
