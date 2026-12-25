// lantern-ui.js - the screens of The Lantern Road (the same pages and words as on Android)
// build: v2026.12.26-0044   (the version stamp; sw.js refuses another one)
var LanternUI = (function(){   // var: after a failed load typeof LanternUI is still safe
  const need = (name, got, path) => got !== undefined ? got : require(path);
  const L = need('Lantern', typeof Lantern !== 'undefined' ? Lantern : undefined, './lantern.js');
  const Story = need('LanternStory', typeof LanternStory !== 'undefined' ? LanternStory : undefined, './lantern-story.js');
  const Store = need('LanternStore', typeof LanternStore !== 'undefined' ? LanternStore : undefined, './lantern-store.js');

  const VIRTUES = [['might', 'Might'], ['wit', 'Wit'], ['grit', 'Grit'], ['heart', 'Heart']];
  const TIER = { triumph: 'Triumph', cost: 'At a cost', setback: 'Setback' };
  const NOTE = { streak: '7-day streak', neglected: 'long avoided', vow: 'your chosen task, doubled' };
  const TARGET = { 7: 'Easy', 9: 'Fair', 11: 'Hard', 13: 'Perilous' };
  const DAY_MS = 86400000, PACE_DAYS = 14;

  let host = null, book = null, heroArt = null, loadFailed = false, loadingBook = null;
  let root = null, opener = null, listening = false;
  let drafts = {};   // typed words outlive closing the game
  let held = null, ui = freshUi();
  let busy = false, turn = 0, work = Promise.resolve();

  function freshUi(){
    return { page: 'road', drafts: drafts, boosts: {}, picked: null, vowOpen: false, vowPick: null, openTask: null,
      openTag: null, lookOpen: false, shopOpen: false, forge: null, continued: false, shownAlly: null, key: '', html: '' };
  }

  // ---------------------------------------------------------------- text

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const count = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
  const virtueLabel = id => (VIRTUES.find(v => v[0] === id) || ['', ''])[1];

  const heading = t => '<h3 class="lt-h">' + esc(t) + '</h3>';
  const note = t => '<p class="lt-note">' + esc(t) + '</p>';
  const body = t => '<p class="lt-body">' + esc(t) + '</p>';
  const strong = t => '<p class="lt-strong">' + esc(t) + '</p>';
  const card = (inner, gold) => '<div class="lt-card' + (gold ? ' lt-gold' : '') + '">' + inner + '</div>';
  const attrs = o => Object.entries(o).map(([k, v]) => ' data-' + k + '="' + esc(v) + '"').join('');
  const button = (label, act, data, extra) => '<button type="button" class="lt-btn" data-act="' + act + '"' +
    attrs(data || {}) + ' data-key="' + esc(act + ':' + Object.values(data || {}).join('/')) + '"' + (extra || '') + '>' +
    esc(label) + '</button>';
  // The size by kind of picture, so its place is free before it has loaded.
  const sizeOf = name => /^art_scene_/.test(name) ? [1200, 900] : /^art_(shade|nemesis|fox)_/.test(name) ? [768, 1024] : [512, 512];
  const picture = (name, alt, cls) => name ? '<img class="lt-pic' + (cls ? ' ' + cls : '') + '" width="' + sizeOf(name)[0] +
    '" height="' + sizeOf(name)[1] + '" data-art="' + esc(name) + '" alt="' + esc(alt) + '">' : '';
  const fill = (text, v) => Story.fill(text, v.words);
  const sceneOf = id => book.scenes.find(s => s.id === id) || null;

  // ---------------------------------------------------------------- road

  function where(v, stage, number){
    return note('Stage ' + stage.number + ' of ' + book.stages.length + ': ' + stage.title) +
      note('Scene ' + number + ' of ' + stage.scenes.length);
  }

  function whereCard(v){
    const next = v.next;
    const title = id => sceneOf(id) ? fill(sceneOf(id).title, v) : '';
    if (v.scene){
      const id = v.scene.scene.id;
      const same = s => s === id || (sceneOf(s) || {}).otherwise === id;
      const stage = book.stages.find(st => st.scenes.some(same));
      return card((stage ? where(v, stage, stage.scenes.findIndex(same) + 1) : '') + heading(v.scene.scene.title));
    }
    if (next.type === 'road') return card(where(v, next.stage, next.numberInStage) + heading(title(next.sceneId)));
    if (next.type === 'prologue' || next.type === 'extra') return card(heading(title(next.sceneId)));
    if (next.type === 'chooseClass') return card(heading('Who sets out?'));
    return card(heading(title(book.roadGoesOn) || 'The road goes on'));
  }

  function roadDrawing(walked, length){
    const x = i => length > 1 ? 8 + 304 * i / (length - 1) : 8;
    const here = Math.max(0, Math.min(walked, length - 1));
    let dots = '';
    for (let i = 0; i < length; i++){
      dots += '<circle cx="' + x(i) + '" cy="12" r="3" class="' + (i < walked ? 'lt-on' : 'lt-off') + '"/>';
    }
    return '<svg class="lt-road" viewBox="0 0 320 24" role="img" aria-label="Road: ' + walked + ' of ' + length +
      ' scenes walked"><path class="lt-way" d="M8 12H312"/><path class="lt-walked" d="M8 12H' + x(here) + '"/>' +
      dots + '<circle cx="' + x(here) + '" cy="12" r="8" class="lt-here"/></svg>';
  }

  function rules(){
    return card(strong('Your tasks light this road') +
      body('Every stage has a Shade in the way. Finishing your real tasks wears it down. They also give embers, and an ember opens the next scene.') +
      ['+ on a habit: 1 strike, up to 3 a day', 'A daily: 2 strikes, or 3 with a 7-day streak', 'A to-do: 3 strikes',
        'Something long avoided: 1 more', 'All of today\'s dailies: 3 more',
        'Missing a day costs nothing here. Habits with the difficulty Log do not strike.'].map(note).join(''));
  }

  function emberNote(v){
    const n = v.today.toNextEmber;
    if (n === null) return 'All of today\'s embers are lit. Your first task tomorrow brings the next.';
    if (n === 1) return 'Finish a task you have not done today to light the lantern.';
    return 'Finish ' + n + ' more different tasks today to light the lantern.';
  }

  function nextPart(v){
    const next = v.next;
    if (v.scene) return button('Return to the scene', 'story');
    if (next.type === 'prologue') return button(held.game.story.prologueWalked ? 'Read on' : 'Begin', 'open');
    if (next.type === 'extra') return button('Read', 'open');
    if (next.type === 'chooseClass') return button('Choose your class', 'story');
    if (next.type === 'road'){
      const out = button('Open the next scene (1 ember)', 'open', {}, v.embers > 0 && !next.guarded ? '' : ' disabled');
      if (next.guarded) return out + note((v.shade ? v.shade.name : 'A Shade') + ' stands in the way. Your tasks wear it down.');
      return v.embers <= 0 ? out + note(emberNote(v)) : out;
    }
    const end = sceneOf(book.roadGoesOn);
    return end ? picture(end.picture, end.pictureAlt) + body(fill(end.text, v)) : '';
  }

  function shadePart(s){
    let out = heading(s.fallen ? s.name + ' has fallen' : s.name);
    if (!s.fallen){
      out += '<progress class="lt-bar" max="' + s.health + '" value="' + s.damage + '" aria-label="Damage"></progress>' +
        note(s.damage + ' of ' + count(s.health, 'strike') + '. It guards the last scene of this stage.');
    }
    out += picture(s.picture, s.pictureAlt, 'lt-shade') + body(s.text);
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
    return out + button('This one', 'vow', {}, tasks.some(t => t.id === ui.vowPick) ? '' : ' disabled');
  }

  function todayPart(today, shade){
    let out = today.strikes.length ? '' : body('No strikes yet. Tick a daily, tap + on a habit or finish a to-do.');
    for (const s of today.strikes){
      out += strong(s.title + ': ' + count(s.strikes, 'strike'));
      if (s.notes.length) out += note(cap(s.notes.map(n => NOTE[n] || n).join(', ')));
    }
    out += note(today.toNextEmber === null ? 'All of today\'s embers are lit.' : 'Next ember: ' + count(today.toNextEmber, 'more task') + '.');
    const useful = shade !== null && (!shade.fallen || shade.moreToCome);
    if (useful && !today.fullLantern && today.dailiesLeft > 0){
      out += note('All of today\'s dailies done gives 3 more strikes. Still open: ' + today.dailiesLeft + '.');
    }
    if (today.toFind !== null) out += note('Something to find on the road: ' + count(today.toFind, 'more task') + '.');
    if (shade && shade.fallen && shade.moreToCome) out += note('Strikes you land now help against the next Shade.');
    return heading('Today') + card(out) +
      (today.find !== null ? card(note('Found on the road today') + body(today.find), true) : '');
  }

  function roadPage(v){
    let out = whereCard(v);
    if (v.roadLength > 0) out += roadDrawing(v.walked, v.roadLength);
    // The rules stand before the first Begin, not again under every scene of the prologue.
    if (v.classId === null && !v.scene && !held.game.story.prologueWalked) out += rules();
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
  const itemCard = (item, extra) => card(Story.itemSvg(heroArt, item, 'lt-item') + strong(item.name) +
    note(bonusText(item) + (item.rare ? ', rare' : '')) + body(item.text) + extra);
  // A button that needs its item in its name for a screen reader.
  const itemButton = (label, act, item, data, spoken) => button(label, act, Object.assign({ id: item.id }, data),
    ' aria-label="' + esc(spoken || label + ': ' + item.name) + '"');

  function figure(v){
    const names = Object.values(v.gear.worn).filter(Boolean).map(item => item.name);
    const label = 'Your hero' + (v.classId === null ? '' : ', ' + cap(v.classId)) + '. ' +
      (names.length ? 'Wearing: ' + names.join(', ') + '.' : 'Nothing worn yet.');
    return Story.heroSvg(heroArt, { look: v.gear.look, cls: v.classId, worn: v.gear.worn }, label, 'lt-hero');
  }

  function pickCard(pick){
    if (!pick) return '';
    return card(strong(pick.name + ' left something behind. ' + (pick.items.length === 3 ? 'Pick one of three.' : 'Pick one.')) +
      pick.items.map(item => itemCard(item, itemButton('Take this one', 'take', item, { stage: pick.stage },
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
    out += heading('Worn and carried') + (gear.owned.length ? '' : note('Nothing yet. A fallen Shade leaves something behind.'));
    for (const slot of Story.SLOTS){
      const list = gear.owned.filter(item => item.slot === slot);
      if (!list.length) continue;
      out += note(SLOT_LABEL[slot]) + list.map(item => itemCard(item,
        (item.worn ? note('Worn') + itemButton('Take off', 'takeOff', item, { slot: slot })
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

  const boostRow = (text, on, scene, choice, which) => '<label class="lt-check"><input type="checkbox" data-boost="' +
    which + '" data-id="' + esc(scene + '/' + choice) + '" data-key="' + esc(which + ':' + scene + '/' + choice) + '"' +
    (on ? ' checked' : '') + '><span>' + esc(text) + '</span></label>';

  function choiceCard(v, open, c){
    const choice = c.choice, roll = choice.roll, scene = open.scene.id;
    if (c.locked){
      return card('<button type="button" class="lt-choice" disabled>' + esc(choice.text) + '</button>' +
        note('Locked: ' + (choice.lockedHint === null ? 'something you do not have yet' : choice.lockedHint)));
    }
    const boost = ui.boosts[scene + '/' + choice.id] || { skill: false, ally: true };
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
      const info = book.classes.find(x => x.id === v.classId);
      extra += boostRow((info ? info.skill : 'Class skill') + ': +2 on this roll, once per chapter', boost.skill, scene, choice.id, 'skill');
    }
    if (roll !== null && open.ally !== null){
      extra += boostRow(open.ally + ' stands with you: +1 on this roll, once per stage', boost.ally, scene, choice.id, 'ally');
    }
    return card('<button type="button" class="lt-choice" data-act="choose" data-scene="' + esc(scene) + '" data-seed="' + esc(held.game.story.open.seed) +
      '" data-id="' + esc(choice.id) +
      '" data-key="choose:' + esc(choice.id) + '"><span>' + esc(choice.text) + '</span>' + facts + '</button>' + extra);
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
      out += card(note('New memory') + body(fill(m.line, v)), true);
    }
    for (const i of outcome.items.map(id => book.items.find(x => x.id === id)).filter(Boolean)){
      out += card(note('New item') + picture(i.picture, fill(i.name, v)) + body(fill(i.name, v)) + note(fill(i.text, v)), true);
    }
    return out;
  }

  // The scene and seed a button was drawn for.
  const shownAttrs = scene => ({ scene: scene, seed: held.game.story.open.seed });
  const isShown = (el, game) => !!game.story.open && game.story.open.scene === el.getAttribute('data-scene') &&
    game.story.open.seed === el.getAttribute('data-seed');

  function resultPart(v, r){
    let out = note('You chose: ' + r.choiceText);
    if (r.tier !== null){
      const total = r.die1 + r.die2 + r.bonus;
      out += '<div class="lt-dice">' + die(r.die1) + die(r.die2) + '</div>' +
        '<p class="lt-body" aria-label="' + esc('Dice ' + r.die1 + ' and ' + r.die2 + ', plus ' + r.bonus + ', makes ' +
        total + '. Target ' + r.target + '.') + '">' + r.die1 + ' + ' + r.die2 + ' + ' + r.bonus + ' = ' + total +
        ', target ' + r.target + '</p>';
      if (r.ally !== null) out += note(r.ally + ' stood with you: +1');
      out += heading(TIER[r.tier] || r.tier);
    }
    return out + body(r.outcome.text) + gained(v, r.outcome) + button('Continue', 'finish', shownAttrs(v.scene.scene.id));
  }

  function inputField(scene, input){
    const key = scene + '/' + input.key;
    return '<label class="lt-field"><span>' + esc(input.prompt) + '</span><input type="text" maxlength="' +
      Math.max(0, input.maxLength) + '" placeholder="' + esc(input.default) + '" value="' + esc(ui.drafts[key]) +
      '" data-draft="' + esc(key) + '" data-key="' + esc(key) + '"></label>';
  }

  function scenePage(v){
    const open = v.scene, scene = open.scene;
    let out = picture(scene.picture, scene.pictureAlt) + (open.stageTitle !== null ? note(open.stageTitle) : '') +
      heading(scene.title);
    if (open.result) out += resultPart(v, open.result);
    else {
      out += body(scene.text) + scene.inputs.map(i => inputField(scene.id, i)).join('') +
        open.choices.map(c => choiceCard(v, open, c)).join('');
    }
    return out + button('To the road', 'road');
  }

  function classPage(v){
    const picked = ui.picked === null ? v.next.suggested : ui.picked;
    let out = heading('Who sets out?');
    for (const info of book.classes){
      const on = picked === info.id;
      out += card('<button type="button" class="lt-choice" role="radio" aria-checked="' + on + '" data-act="pick" data-id="' +
        esc(info.id) + '" data-key="pick:' + esc(info.id) + '">' + esc(cap(info.id)) + '</button>' +
        (info.id === v.next.suggested ? '<p class="lt-suggest">Suggested for you</p>' : '') +
        (on ? note('Selected') : '') + body(fill(info.line, v)) + note('Virtue: ' + virtueLabel(info.virtue)) +
        note(fill(info.fit, v)) + note(info.skill + ': adds 2 to one roll per chapter'), on);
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
    const info = book.classes.find(x => x.id === v.classId);
    let out = heading(v.classId === null ? 'Your hero' : cap(v.classId)) + figure(v);
    out += info ? body(fill(info.line, v)) : note('Your class is chosen at the end of the prologue.');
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
    out += heading('Memories') + (v.memories.length ? '' : note('None yet. The road gives them.'));
    out += v.memories.map(id => book.memories.find(x => x.id === id)).filter(Boolean)
      .map(m => card(body(fill(m.line, v)))).join('');
    out += heading('Items') + (v.items.length ? '' : note('Your pockets are light for now.'));
    out += v.items.map(id => book.items.find(x => x.id === id)).filter(Boolean)
      .map(i => card(picture(i.picture, fill(i.name, v)) + strong(fill(i.name, v)) + note(fill(i.text, v)))).join('');
    return out;
  }

  function chroniclePage(v){
    let out = heading('Chronicle') + (v.chronicle.length ? '' : note('Your story starts with the first choice.'));
    out += v.chronicle.map(e => card(strong(e.title) + note('You chose: ' + e.choiceText) +
      (e.tier !== null ? note(TIER[e.tier] || e.tier) : '') + body(e.resultText))).join('');
    if (v.fallen.length) out += heading('Shades that fell') + v.fallen.map(s => card(strong(s.name) + body(s.text))).join('');
    if (v.finds.length) out += heading('Found on the road') + v.finds.map(t => card(body(t))).join('');
    return out;
  }

  // ---------------------------------------------------------------- the whole page

  // 'loading', 'nobook', 'blocked', 'damaged', 'newer', 'none' or 'ok'
  function stateName(){
    if (held && held.status === 'blocked') return 'blocked';
    if (held && (held.status === 'newer' || held.local.newer)) return 'newer';
    if (held && held.status === 'damaged') return 'damaged';
    if (loadFailed) return 'nobook';
    if (ui.failed) return 'failed';
    if (!held || !book) return 'loading';
    return held.status === 'none' ? 'none' : 'ok';
  }

  const MESSAGES = {
    loading: () => note('The lantern is being lit...'),
    nobook: () => body('The story could not be loaded. Your tasks are not affected.') + button('Try again', 'retry'),
    blocked: () => body('The game\'s storage can\'t be opened. Close other Questa tabs and try again. Your tasks are not affected.') +
      button('Try again', 'retry'),
    damaged: () => body('The game on this device could not be read. To get it back, import a backup in Settings, or Force pull from Dropbox.'),
    failed: () => body('Something went wrong. Your tasks are not affected.') + button('Try again', 'retry'),
    newer: () => body('Update Questa to continue the game here'),
    none: () => rules() + button('Begin', 'begin'),
  };

  function viewNow(){
    return Story.view(held.game, book, host.tasks(), held.notes, host.now(), host.zone());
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
    if (state !== 'ok') return { key: state, embers: null, html: MESSAGES[state]() + error };
    const v = viewNow();
    const page = pageOf(v);
    ui.shownAlly = v.scene ? v.scene.ally : null;
    const pages = {
      road: () => roadPage(v),
      story: () => v.scene ? scenePage(v) : classPage(v),
      hero: () => heroPage(v, host.tags()),
      gear: () => gearPage(v),
      chronicle: () => chroniclePage(v),
    };
    const top = ui.continued ? card(body('Your story continued from your other device'), true) : '';
    const key = page + (v.scene ? '|' + v.scene.scene.id + '|' + !!v.scene.result : '');
    return { key: key, embers: v.embers, html: top + pages[page]() + error };
  }

  function pageHtml(){
    let c;
    try { c = content(); }
    catch (e) { console.warn('lantern page', e); c = { key: 'failed', embers: null, html: MESSAGES.failed() }; }
    const title = book && book.title ? book.title : 'The Lantern Road';
    const bar = c.embers === null ? '' : '<div class="lt-row"><span class="lt-embers" aria-label="' +
      esc(count(c.embers, 'ember') + ' in your lantern') + '">' + esc(count(c.embers, 'ember')) + '</span>' +
      button('Hero', 'hero') + button('Gear', 'gear') + button('Chronicle', 'chronicle') + '</div>';
    return { key: c.key, html: '<div class="lt-page"><div class="lt-top">' +
      (ui.page === 'road' || c.embers === null ? '' : button('Back', 'road', { from: 'top' })) +
      '<h2 id="lt-title">' + esc(title) + '</h2>' + button('Close', 'close') + '</div>' + bar + c.html + '</div>' };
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
      Story.art(img.getAttribute('data-art')).then(url => { if (url) img.src = url; });
    }
  }

  // ---------------------------------------------------------------- reading

  function loadBook(){
    if (book) return Promise.resolve(book);
    if (!loadingBook){
      const fetchJson = async path => {
        const answer = await fetch(path);
        if (!answer.ok) throw new Error('story: ' + path);
        return answer.json();
      };
      loadingBook = Story.load(fetchJson).then(b => {
        book = b; loadFailed = false;
        Story.loadHeroArt(fetchJson).then(art => { heroArt = art; render(); });
        return b;
      }, () => { loadFailed = true; return null; }).finally(() => { loadingBook = null; });
    }
    return loadingBook;
  }

  // What LanternStore's host.book() wants; null until the story is loaded.
  const storeBook = () => book && {
    stages: book.stages.map(s => ({ number: s.number, scenes: s.scenes, shade: book.shades.some(x => x.stage === s.number) })),
    finds: book.finds.map(f => f.id) };

  // Typed words stay while their scene is open. The gameId can't tell: the first sync changes it.
  function keepDrafts(got){
    if (got.status !== 'ok' && got.status !== 'none') return;
    const open = got.status === 'ok' && got.game.story.open;
    for (const key of Object.keys(drafts)) if (!open || !key.startsWith(open.scene + '/')) delete drafts[key];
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
    if (got.status === 'ok' && got.local.continued){
      ui.continued = true;
      await Store.change(h => { h.local.continued = false; return h; });
    }
    render();
  }

  async function start(){
    render();
    await loadBook();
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
    const s = g.story;
    return JSON.stringify([s.open, s.choices, s.prologueWalked, s.walked, s.spent, s.classId, s.welcome, s.words,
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
      const marks = g => JSON.stringify([g.links, g.taskLinks, g.gear, g.hero]);
      if (story || marks(game) !== marks(before)){
        game.saved = host.now();
      }
      if (story) Store.noteAction(h, host.now(), host.dev());
      if (result.comebackOpen) h.local.comebackOpen = result.comebackOpen;
      if (before.story.open && before.story.open.kind === 'comeback' && !game.story.open) h.local.comebackOpen = null;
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
  // back when that failed. offer: {cost, item (its name), ask, effect}.
  async function spend(el, step, offer){
    if (host.gold() < offer.cost){ host.toast('Not enough gold'); return false; }
    const yes = await host.confirm(offer.item, offer.ask);
    if (root) el.focus();
    if (!yes) return false;
    const seen = await Store.read();
    if (seen.status !== 'ok' || seen.local.newer || L.canon(step(seen.game).game) === L.canon(seen.game)) return false;
    const done = await host.spend({ cost: offer.cost, title: offer.item, effect: offer.effect }, () => writeGear(step));
    if (done === 'short') host.toast('Not enough gold');
    else if (done !== 'done') host.toast('That did not work. Try again.');
    return done === 'done';
  }

  const itemOf = el => (book.gear || []).find(x => x.id === el.getAttribute('data-id'));
  const gearStep = (step, input) => game => step(game, book, Object.assign({ now: host.now() }, input));

  // For the steps that may measure a Shade: the history is read before the change.
  async function actWithHistory(step){
    const seen = await Store.read();
    if (seen.status !== 'ok') return null;
    const history = await readHistory(seen.game);
    if (!history){ host.toast('Your task log could not be read. Try again.'); return null; }
    return act((game, local) => step(game, { now: host.now(), history: history, zone: host.zone(), fitShade: !local.known }, local));
  }

  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

  const openStep = () => actWithHistory((game, input) =>
    Story.openNext(game, book, Object.assign(input, { seed: String(crypto.getRandomValues(new Uint32Array(1))[0]) })));

  async function begin(){
    await Store.change(h => {
      if (h.status !== 'none') return null;
      h.game = L.newGame(host.now(), host.zone(), host.dev(), newId());
      return h;
    });
    await Store.countNow({ full: true });
    await openStep();
    ui.page = 'story';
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
    const boost = ui.boosts[scene + '/' + id] || { skill: false, ally: true };
    const inputs = {};
    for (const i of open.scene.inputs) inputs[i.key] = ui.drafts[scene + '/' + i.key] || '';
    const shownAlly = ui.shownAlly;
    await act(game => !shows(game) ? { game: game } : Story.choose(game, book, { choiceId: id, useSkill: boost.skill,
      useAlly: boost.ally && shownAlly !== null, shownAlly: shownAlly, inputs: inputs, tasks: host.tasks(),
      now: host.now(), device: host.zone() }));
  }

  const ACTIONS = {
    begin: begin,
    retry: async () => { loadFailed = false; ui.failed = false; await start(); },
    open: async () => { await openStep(); ui.page = 'story'; },
    choose: choose,
    finish: async el => {
      const seen = await Store.read();
      if (seen.status !== 'ok' || !isShown(el, seen.game)) return;
      await actWithHistory((game, input, local) => !isShown(el, game) ? { game: game }
        : Story.finish(game, book, Object.assign(input, { comebackOpen: local.comebackOpen })));
      await Store.countNow();
      ui.page = 'road';
    },
    class: async el => {
      const id = el.getAttribute('data-id');
      const born = host.reborn && host.reborn();
      const result = await act(game => {
        const chosen = Story.chooseClass(game, book, { classId: id }).game;
        return { game: born ? L.rebirth(chosen, chosen.story.classId, born[0]) : chosen };   // newer than that rebirth
      });
      const story = result && result.game.story;
      if (story && story.classId !== null && host.setClass) host.setClass(story.classId, story.reborn ? story.reborn[0] : 0);
      ui.page = 'road';
    },
    vow: async () => {
      const id = ui.vowPick;
      await Store.countNow();   // strikes landed before the vow are not doubled
      await actWithHistory((game, input) => Story.setVow(game, book, Object.assign(input, { taskId: id, tasks: host.tasks() })));
      ui.vowOpen = false;
      ui.vowPick = null;
    },
    take: el => act(game => {
      const next = Story.waiting(game, book);   // only the pick that was on the screen
      return next && String(next.stage) === el.getAttribute('data-stage')
        ? gearStep(Story.pick, { itemId: el.getAttribute('data-id') })(game) : { game: game };
    }),
    wear: el => act(gearStep(Story.wear, { slot: el.getAttribute('data-slot'), itemId: el.getAttribute('data-id') })),
    takeOff: el => act(gearStep(Story.wear, { slot: el.getAttribute('data-slot'), itemId: '' })),
    look: el => act(gearStep(Story.setLook, { key: el.getAttribute('data-look'), value: el.getAttribute('data-value') })),
    buy: async el => {
      const item = itemOf(el);
      if (!item) return;
      if (await spend(el, gearStep(Story.buy, { itemId: item.id }), { cost: Story.price('buy', item), item: item.name,
        ask: 'Buy ' + item.name + ' for ' + Story.price('buy', item) + ' gold?', effect: 'Gear for the Lantern Road' })){
        host.toast('Bought: ' + item.name);
      }
    },
    attune: async el => {
      const item = itemOf(el), virtue = el.getAttribute('data-virtue');
      if (!item) return;
      await spend(el, gearStep(Story.attune, { itemId: item.id, virtue: virtue }), { cost: Story.price('attune', item),
        item: item.name, ask: 'Change ' + item.name + ' to ' + virtueLabel(virtue) + ' for ' + Story.price('attune', item) +
        ' gold?', effect: 'Now for ' + virtueLabel(virtue) });
    },
    temper: async el => {
      const item = itemOf(el);
      if (!item) return;
      await spend(el, gearStep(Story.temper, { itemId: item.id }), { cost: Story.price('temper', item), item: item.name,
        ask: 'Temper ' + item.name + ' to +2 for ' + Story.price('temper', item) + ' gold?', effect: 'Tempered' });
    },
    linkTask: el => act(game => Story.linkTask(game, book, { taskId: el.getAttribute('data-id'),
      virtue: el.getAttribute('data-virtue'), now: host.now() })),
    linkTag: el => act(game => Story.linkTag(game, book, { tagId: el.getAttribute('data-id'),
      virtue: el.getAttribute('data-virtue'), now: host.now() })),
  };

  // These only change what is on the screen.
  const SCREEN = {
    road: () => { ui.page = 'road'; },
    story: () => { ui.page = 'story'; },
    hero: () => { ui.page = 'hero'; },
    chronicle: () => { ui.page = 'chronicle'; },
    gear: () => { ui.page = 'gear'; },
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

  function onClick(event){
    const el = event.target && event.target.closest && event.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const name = el.getAttribute('data-act');
    if (name === 'close') return close();
    if (SCREEN.hasOwnProperty(name)){ SCREEN[name](el); render(); return; }
    if (busy || !ACTIONS.hasOwnProperty(name)) return;   // a double tap acts once
    busy = true;
    work = (async () => {
      try { await ACTIONS[name](el); await refresh(); }
      catch (e) {
        console.warn('lantern ' + name, e);
        host.toast('That did not work. Try again.');
        await refresh().catch(() => { ui.failed = true; render(); });
      }
      finally { busy = false; }
    })();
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
      if (ui.page !== 'road'){ ui.page = 'road'; render(); } else close();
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
    '.lt-page{max-width:var(--appw);margin:0 auto;display:flex;flex-direction:column;gap:12px;padding:calc(8px + env(safe-area-inset-top)) 12px calc(24px + env(safe-area-inset-bottom))}',
    '.lt-top,.lt-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.lt-top h2{flex:1;font-size:18px;margin:0}',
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
    ui.page = 'road';
    render();
    pushEntry();
  }

  function use(h){
    host = h;
    if (!listening){
      listening = true;
      Store.onChange(() => { if (root && !busy) refresh(); });
      if (typeof addEventListener === 'function') addEventListener('popstate', onPop);
      // An entry left over from before a reload would swallow the first Back.
      if (typeof history !== 'undefined' && history.state && history.state.lantern){ pushed = true; dropEntry(); }
    }
  }

  function open(page){
    if (!host) return;
    if (root){ ui.page = page || ui.page; render(); return; }
    addStyle();
    opener = document.activeElement;
    ui = freshUi();
    ui.page = page || 'road';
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
    root.focus();
    if (document.body.classList) document.body.classList.add('lt-open');
    pushEntry();
    work = start().catch(e => console.warn('lantern open', e));
  }

  function close(){
    if (!root) return;
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    root = null;
    if (document.body.classList) document.body.classList.remove('lt-open');
    dropEntry();
    if (opener && opener.focus) opener.focus();
  }

  const isOpen = () => root !== null;
  const settled = () => work;   // for tests: the work started by the last open or tap

  return { use, open, close, isOpen, loadBook, book: storeBook, settled, hasDrafts, emberCount };
})();
if(typeof module!=="undefined") module.exports=LanternUI;
