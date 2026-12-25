// lantern-story.js - the story steps of The Lantern Road (no DOM, no storage)
// build: v2026.12.25-2033   (the version stamp; sw.js refuses another one)
var LanternStory = (function(){   // var: after a failed load typeof LanternStory is still safe
  const L = typeof Lantern !== 'undefined' ? Lantern : require('./lantern.js');

  const VIRTUES = ['might', 'wit', 'grit', 'heart'];
  const TIERS = ['triumph', 'cost', 'setback'];
  const SKILL_BONUS = 2, ALLY_BONUS = 1, STREAK_DAYS = 7, VIRTUE_MAX = 3, PER_POINT = 12, CLASS_START = 2;
  const EMBER_AT = [1, 4, 7], DAILY_CAP = 3, FIND_AT = 3, FED_BY_SHOWN = 3;
  const LANTERN_TITLE = 'Every daily of the day';
  const ART_CACHE = 'lantern-art-v1';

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
    NameInput: { key: str, prompt: str, default: str, maxLength: ['int', 40] },
    Scene: { id: str, title: str, text: str, picture: optStr, pictureAlt: optStr, inputs: listOf('NameInput', []),
      requires: ['Condition?', null], otherwise: optStr, choices: listOf('Choice') },
    Stage: { number: int, title: str, scenes: listOf('string') },
    ClassInfo: { id: str, virtue: str, line: str, fit: str, skill: str },
    Item: { id: str, name: str, text: str, picture: optStr },
    MemoryInfo: { id: str, line: str },
    ShadeInfo: { stage: int, name: str, picture: optStr, pictureAlt: optStr, arrives: str, falls: str },
    FindInfo: { id: str, text: str },
    Book: { title: ['string', ''], prologue: listOf('string', []), stages: listOf('Stage', []), comeback: ['string', ''],
      welcomeBack: ['string', ''], roadGoesOn: ['string', ''], classes: listOf('ClassInfo', []), items: listOf('Item', []),
      memories: listOf('MemoryInfo', []), scenes: listOf('Scene', []), shades: listOf('ShadeInfo', []),
      finds: listOf('FindInfo', []) },
  };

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
  function makeBook(parts){
    const all = parts.map(p => read(p, 'Book', 'book'));
    const book = {};
    for (const [k, [type]] of Object.entries(SHAPES.Book)){
      book[k] = Array.isArray(type) ? [].concat(...all.map(p => p[k])) : (all.find(p => p[k] !== '') || { [k]: '' })[k];
    }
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

  const shown = new Map();

  // A URL of a story picture, kept for use without network; null for no picture.
  function art(name){
    if (!/^art_[a-z0-9_]+$/.test(name || '')) return Promise.resolve(null);
    if (!shown.has(name)) shown.set(name, fetchArt('story/art/' + name + '.webp', name));
    return shown.get(name);
  }

  async function fetchArt(url, name){
    try {
      const cache = await caches.open(ART_CACHE);
      let answer = await cache.match(url);
      if (!answer){
        answer = await fetch(url);
        if (!answer.ok) throw new Error('no picture');
        await cache.put(url, answer.clone());
      }
      return URL.createObjectURL(await answer.blob());
    } catch (e) {
      shown.delete(name);   // asked again next time
      return url;
    }
  }

  // ---------------------------------------------------------------- the book's questions

  const sceneOf = (book, id) => book.scenes.find(s => s.id === id) || null;
  const classOf = (book, id) => book.classes.find(c => c.id === id) || null;
  const shadeInfo = (book, stage) => book.shades.find(s => s.stage === stage) || null;
  const road = book => [].concat(...book.stages.map(s => s.scenes));
  const stageOf = (book, id) => book.stages.find(st => st.scenes.includes(id) ||
    st.scenes.some(s => (sceneOf(book, s) || {}).otherwise === id)) || null;
  const moreShades = (book, stage) => book.stages.some(s => s.number > stage && shadeInfo(book, s.number) !== null);
  const roadStage = (game, book) => {
    const id = road(book)[game.story.walked];
    return id === undefined ? null : stageOf(book, id);
  };
  const shadeRow = (game, stage) => game.story.shades.find(s => s.stage === stage) || null;

  // ---------------------------------------------------------------- hero

  function virtueValues(game, book){
    const counted = new Map(Object.entries(L.virtues(game)));
    const own = (classOf(book, game.story.classId) || {}).virtue;
    return Object.fromEntries(VIRTUES.map(v => {
      const count = (counted.get(v) || 0) + (v === own ? counted.get('') || 0 : 0);
      return [v, Math.min(VIRTUE_MAX, (v === own ? CLASS_START : 0) + Math.floor(count / PER_POINT))];
    }));
  }

  const hero = (game, book) => ({ cls: game.story.classId, virtues: virtueValues(game, book),
    memories: game.story.memories, items: game.story.items });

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
  function suggestClass(game, book){
    const leans = game.story.choices.filter(c => book.prologue.includes(c.scene))
      .map(c => ((sceneOf(book, c.scene) || { choices: [] }).choices.find(x => x.id === c.choice) || {}).leans)
      .filter(Boolean);
    const count = id => leans.filter(x => x === id).length;
    const best = Math.max(0, ...leans.map(count));
    return leans.filter(id => count(id) === best).pop() || null;
  }

  function nextStep(game, book){
    const story = game.story;
    const first = book.prologue[story.prologueWalked];
    if (first !== undefined) return { type: 'prologue', sceneId: first };
    if (story.classId === null) return { type: 'chooseClass', suggested: suggestClass(game, book) };
    if (game.comeback[0] > game.comeback[1] && sceneOf(book, book.comeback)){
      return { type: 'extra', sceneId: book.comeback, kind: 'comeback' };
    }
    if (story.welcome && sceneOf(book, book.welcomeBack)) return { type: 'extra', sceneId: book.welcomeBack, kind: 'welcomeBack' };
    const roadId = road(book)[story.walked];
    const scene = roadId === undefined ? null : resolve(book, roadId, hero(game, book));
    const stage = scene && stageOf(book, roadId);
    if (!stage) return { type: 'roadGoesOn' };
    const shade = shadeRow(game, stage.number);
    const guarded = roadId === stage.scenes[stage.scenes.length - 1] && shade !== null && shade.fellBy === null;
    return { type: 'road', sceneId: scene.id, stage: stage, numberInStage: stage.scenes.indexOf(roadId) + 1, guarded: guarded };
  }

  // ---------------------------------------------------------------- the Shade, ally, skill, odds

  // Adds the Shade of the stage the hero is in, on first sight. input: {now, history, zone, fitShade}.
  // Lantern.count with no events does the measuring; only the Shades are taken from it.
  function startShade(game, book, input){
    const out = clone(game);
    const stages = book.stages.map(s => ({ number: s.number, scenes: s.scenes, shade: shadeInfo(book, s.number) !== null }));
    const counted = L.count(out, { events: [], history: input.history || [], now: input.now, zone: input.zone,
      pausedDays: [], pausedNow: false, virtueOf: {}, stages: stages, finds: [], random: ['0'], fullLantern: null,
      fitShade: !!input.fitShade }).game;
    out.story.shades = counted.story.shades;
    return { game: out };
  }

  const canStrike = t => t.type === 'daily' ||
    (t.type === 'habit' && String(t.difficulty || '').toLowerCase() !== 'log' && t.up !== false);
  const vowStands = (shade, tasks) => shade.vow !== null && tasks.some(t => t.id === shade.vow[0] && canStrike(t));

  function canVow(game, book, tasks){
    const stage = roadStage(game, book);
    const shade = stage && shadeRow(game, stage.number);
    return !!shade && shade.fellBy === null && !vowStands(shade, tasks);
  }

  // One vow per stage, while its Shade stands. A new one only when the chosen task can no longer strike.
  // input: {taskId, tasks, now, history, zone, fitShade}
  function setVow(game, book, input){
    const out = startShade(game, book, input).game;
    const task = input.tasks.find(t => t.id === input.taskId && canStrike(t));
    if (!task || !canVow(out, book, input.tasks)) return { game: out };
    shadeRow(out, roadStage(out, book).number).vow = [task.id, task.title];
    return { game: out };
  }

  const openScene = (game, book) => game.story.open === null ? null : sceneOf(book, game.story.open.scene);

  // Who can stand with the hero on a roll now: the vowed task if done today, or the longest streak.
  function ally(game, book, tasks, now, device){
    const open = game.story.open;
    if (open === null || open.kind !== 'road') return null;
    const stage = stageOf(book, open.scene);
    if (!stage || game.story.allyUsedStage === stage.number) return null;
    const shade = shadeRow(game, stage.number);
    const today = L.dayOf(now, game.zone, device);
    if (shade && shade.vow && game.strikes.some(r => r[0] === today && r[1] === shade.vow[0])) return shade.vow[1];
    let best = null;
    for (const t of tasks){
      if (t.type === 'daily' && (t.streak || 0) >= STREAK_DAYS && (!best || t.streak > best.streak)) best = t;
    }
    return best ? best.title : null;
  }

  // The class skill: once per stage, on the road.
  function skillReady(game, book){
    const open = game.story.open;
    if (open === null || open.kind !== 'road' || game.story.classId === null) return false;
    const stage = stageOf(book, open.scene);
    return !!stage && game.story.skillUsedStage !== stage.number;
  }

  // The dice bonus without the skill and the chances of a choice; null odds without a roll.
  function odds(game, book, choice){
    if (!choice.roll) return { bonus: 0, odds: null, oddsWithSkill: null };
    const bonus = virtueValues(game, book)[choice.roll.virtue] || 0;
    return { bonus: bonus, odds: L.odds(choice.roll.target, bonus),
      oddsWithSkill: L.odds(choice.roll.target, bonus + SKILL_BONUS) };
  }

  // ---------------------------------------------------------------- play

  // Opens what nextStep says; a road scene costs 1 ember. input: {now, seed, history, zone, fitShade}.
  function openNext(game, book, input){
    if (openScene(game, book)) return { game: clone(game) };
    const out = startShade(game, book, input).game;
    const next = nextStep(out, book);
    if (next.type === 'chooseClass' || next.type === 'roadGoesOn' || next.guarded) return { game: out };
    const kind = next.type === 'extra' ? next.kind : next.type;
    if (kind === 'road'){
      if (L.balance(out) < 1) return { game: out };
      out.story.spent += 1;
    }
    out.story.open = { scene: next.sceneId, kind: kind, seed: String(input.seed), answered: false };
    out.content = Math.max(out.content, L.newGame(0, 'UTC', '', '').content);
    const result = { game: out };
    if (kind === 'comeback') result.comebackOpen = [out.story.open.seed, out.comeback[0]];
    return result;
  }

  // What the user typed, cut to the length of its field; empty = the default.
  function wordOf(field, typed){
    let word = String(typed).trim().slice(0, Math.max(0, field.maxLength));
    const last = word.charCodeAt(word.length - 1);
    if (last >= 0xD800 && last <= 0xDBFF) word = word.slice(0, -1);
    return word.trim() || field.default;
  }

  function putWord(story, key, value){
    story.words = story.words.filter(w => w[0] !== key).concat([[key, value]]).sort((a, b) => compare(a[0], b[0]));
  }

  // input: {key, value}; only keys that a scene of the book asks for.
  function setWord(game, book, input){
    const out = clone(game);
    const field = [].concat(...book.scenes.map(s => s.inputs)).find(i => i.key === input.key);
    if (field) putWord(out.story, field.key, wordOf(field, input.value));
    return { game: out };
  }

  // Rolls for the choice into record; false when the ally is not the one the user saw.
  function rollChoice(game, book, choice, input, record){
    const story = game.story;
    const stage = stageOf(book, story.open.scene);
    const skill = !!(input.useSkill && stage && skillReady(game, book));
    const helper = input.useAlly && stage ? ally(game, book, input.tasks || [], input.now, input.device) : null;
    if (input.useAlly && input.shownAlly != null && helper !== input.shownAlly) return false;
    const dice = L.dice(story.open.seed);
    const bonus = (virtueValues(game, book)[choice.roll.virtue] || 0) + (skill ? SKILL_BONUS : 0) +
      (helper !== null ? ALLY_BONUS : 0);
    Object.assign(record, { tier: L.tier(dice[0] + dice[1] + bonus, choice.roll.target), dice: dice, bonus: bonus,
      target: choice.roll.target, skill: skill, ally: helper });
    if (skill) story.skillUsedStage = stage.number;
    if (helper !== null) story.allyUsedStage = stage.number;
    return true;
  }

  const outcomeOf = (choice, tier) => tier === null ? choice.result : TIERS.includes(tier) ? choice[tier] : null;

  // input: {choiceId, useSkill, useAlly, shownAlly, inputs: {key: text}, tasks, now, device}.
  // allyChanged: another ally stands there than the one the user saw, so nothing was rolled.
  function choose(game, book, input){
    const out = clone(game);
    const scene = openScene(out, book);
    if (!scene || out.story.open.answered) return { game: out };
    const choice = scene.choices.find(c => c.id === input.choiceId);
    if (!choice || !meets(choice.requires, hero(out, book))) return { game: out };
    const record = { scene: scene.id, choice: choice.id, tier: null, dice: null, bonus: 0, target: 0, skill: false,
      ally: null, at: input.now };
    if (choice.roll && !rollChoice(out, book, choice, input, record)) return { game: out, allyChanged: true };
    const typed = new Map(Object.entries(input.inputs || {}));
    for (const field of scene.inputs){
      if (typed.has(field.key)) putWord(out.story, field.key, wordOf(field, typed.get(field.key)));
    }
    const outcome = outcomeOf(choice, record.tier) || { memories: [], items: [] };
    out.story.choices.push(record);
    out.story.memories = [...new Set(out.story.memories.concat(outcome.memories))];
    out.story.items = [...new Set(out.story.items.concat(outcome.items))];
    out.story.open.answered = true;
    return { game: out };
  }

  // "Continue" after a result. input: {comebackOpen: [seed, time] | null, now, history, zone, fitShade}.
  function finish(game, book, input){
    const out = clone(game);
    const open = out.story.open;
    if (open === null || !open.answered) return { game: out };
    out.story.open = null;
    if (open.kind === 'prologue') out.story.prologueWalked += 1;
    else if (open.kind === 'welcomeBack') out.story.welcome = false;
    else if (open.kind === 'comeback'){
      const noted = input.comebackOpen;
      out.comeback[1] = Math.max(out.comeback[1], noted && noted[0] === open.seed ? noted[1] : out.comeback[0]);
    } else out.story.walked += 1;
    return startShade(out, book, input);
  }

  // input: {classId}. The character's class is written by the caller.
  function chooseClass(game, book, input){
    const out = clone(game);
    const story = out.story;
    if (story.classId === null && story.prologueWalked >= book.prologue.length && !openScene(out, book) &&
        classOf(book, input.classId)) story.classId = input.classId;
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
  function linkTag(game, book, input){
    const out = clone(game);
    out.links = link(out.links, input.tagId, input.virtue, input.now);
    return { game: out };
  }

  // input: {taskId, virtue, now}. A task's own link wins over its tags.
  function linkTask(game, book, input){
    const out = clone(game);
    out.taskLinks = link(out.taskLinks, input.taskId, input.virtue, input.now);
    return { game: out };
  }

  // A fall to 0 HP on this device. input: {now}
  function noteDeath(game, book, input){
    const out = clone(game);
    // Past the last played fall, so that a slow clock does not swallow it.
    if (out.story.classId !== null) out.comeback[0] = Math.max(input.now, out.comeback[0] + 1, out.comeback[1] + 1);
    return { game: out };
  }

  // ---------------------------------------------------------------- view

  // Every declared word at its default, overlaid with what the user wrote.
  function words(game, book){
    const out = new Map();
    for (const s of book.scenes) for (const i of s.inputs) if (!out.has(i.key)) out.set(i.key, i.default);
    for (const [k, v] of game.story.words) out.set(k, v);
    return Object.fromEntries(out);
  }

  // {nemesis} and friends replaced by the user's words.
  const fill = (text, map) => Object.entries(map).reduce((acc, [k, v]) => acc.split('{' + k + '}').join(v), text);

  function fillChoice(c, f){
    const outcome = o => o && Object.assign({}, o, { text: f(o.text) });
    return Object.assign({}, c, { text: f(c.text), lockedHint: c.lockedHint === null ? null : f(c.lockedHint),
      result: outcome(c.result), triumph: outcome(c.triumph), cost: outcome(c.cost), setback: outcome(c.setback) });
  }

  function lastResult(game, scene){
    const r = game.story.choices.filter(c => c.scene === scene.id).pop();
    const choice = r && scene.choices.find(c => c.id === r.choice);
    const outcome = choice && outcomeOf(choice, r.tier);
    if (!outcome) return null;
    return { choiceId: choice.id, choiceText: choice.text, outcome: outcome, tier: r.tier,
      die1: r.dice ? r.dice[0] : 0, die2: r.dice ? r.dice[1] : 0, bonus: r.bonus, target: r.target,
      skillUsed: r.skill, ally: r.ally };
  }

  function openView(game, book, tasks, now, device, f){
    const raw = openScene(game, book);
    if (!raw) return null;
    const scene = Object.assign({}, raw, { title: f(raw.title), text: f(raw.text), choices: raw.choices.map(c => fillChoice(c, f)) });
    const answered = game.story.open.answered;
    const who = hero(game, book);
    const stage = game.story.open.kind === 'road' ? stageOf(book, raw.id) : null;
    return { scene: scene,
      choices: scene.choices.map(c => Object.assign({ choice: c, locked: !meets(c.requires, who) }, odds(game, book, c))),
      result: answered ? lastResult(game, scene) : null,
      skillReady: !answered && skillReady(game, book),
      stageTitle: stage ? stage.title : null,
      ally: answered ? null : ally(game, book, tasks, now, device) };
  }

  function chronicle(game, book, f){
    return game.story.choices.map(r => {
      const scene = sceneOf(book, r.scene);
      const choice = scene && scene.choices.find(c => c.id === r.choice);
      const outcome = choice && outcomeOf(choice, r.tier);
      return outcome ? { sceneId: scene.id, title: f(scene.title), choiceText: f(choice.text),
        resultText: f(outcome.text), tier: r.tier } : null;
    }).filter(Boolean);
  }

  // How it arrives, or how it fell. The task's title goes in last, so braces in it are left alone.
  const shadeText = (info, shade, f) => shade.fellBy === null ? f(info.arrives)
    : f(info.falls).split('{task}').join('“' + shade.fellBy + '”');

  function shadeView(game, book, tasks, f){
    const stage = roadStage(game, book);
    const shade = stage && shadeRow(game, stage.number);
    const info = stage && shadeInfo(book, stage.number);
    if (!shade || !info) return null;
    const fallen = shade.fellBy !== null;
    const landed = shade.carried + sum(game.strikes.filter(r => r[2] === shade.stage).map(r => r[3]));
    return { name: f(info.name), picture: info.picture, pictureAlt: info.pictureAlt, text: shadeText(info, shade, f),
      health: shade.health, damage: fallen ? shade.health : Math.min(landed, shade.health), fallen: fallen,
      vow: vowStands(shade, tasks) ? shade.vow[1] : null, moreToCome: moreShades(book, shade.stage) };
  }

  // Today's strikes per task over all stages. notes: the local strike notes [{day, task, title, bonus}].
  function todayStrikes(game, tasks, notes, today){
    const totals = new Map();
    for (const r of game.strikes) if (r[0] === today) totals.set(r[1], (totals.get(r[1]) || 0) + r[3]);
    return [...totals].map(([task, strikes]) => {
      const note = notes.find(n => n.day === today && n.task === task);
      const known = tasks.find(t => t.id === task);
      const title = (note && note.title) || (task === '' ? LANTERN_TITLE : (known && known.title) || 'A task');
      return { task: task, title: title, strikes: strikes, notes: note ? note.bonus.slice() : [] };
    });
  }

  const weekdayOf = day => new Date(Date.UTC(Math.floor(day / 10000), Math.floor(day / 100) % 100 - 1, day % 100)).getUTCDay();

  function todayView(game, book, tasks, notes, now, device){
    const today = L.dayOf(now, game.zone, device);
    const row = game.days.find(d => d[0] === today);
    const count = row ? row[2].length : 0;
    const found = game.finds.find(x => x[0] === today);
    const weekday = weekdayOf(today);
    const due = tasks.filter(t => t.type === 'daily' && (!t.repeat || !!t.repeat[weekday]));
    const next = EMBER_AT.find(n => n > count);
    return { strikes: todayStrikes(game, tasks, notes, today),
      toNextEmber: L.embersOf(row) >= DAILY_CAP || next === undefined ? null : next - count,
      toFind: found || !book.finds.length ? null : Math.max(1, FIND_AT - count),
      find: found ? (book.finds.find(x => x.id === found[1]) || { text: null }).text : null,
      dailiesLeft: due.length ? due.filter(t => !t.done).length : null,
      fullLantern: game.strikes.some(r => r[0] === today && r[1] === '') };
  }

  // Tasks counted per virtue: how far to the next point, and which tasks fed it most.
  function fedViews(game, book, tasks){
    const own = (classOf(book, game.story.classId) || {}).virtue;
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

  const fallenViews = (game, book, f) => game.story.shades.filter(s => s.fellBy !== null && shadeInfo(book, s.stage))
    .map(s => ({ name: f(shadeInfo(book, s.stage).name), text: shadeText(shadeInfo(book, s.stage), s, f) }));

  // Texts of the road finds, newest first.
  const findTexts = (game, book) => [...new Set(game.finds.map(x => x[1]).reverse())]
    .map(id => book.finds.find(x => x.id === id)).filter(Boolean).map(x => x.text);

  // Everything the screens show.
  function view(game, book, tasks, notes, now, device){
    const map = words(game, book);
    const f = text => fill(text, map);
    const story = game.story;
    return Object.assign({ ready: true, embers: L.balance(game), classId: story.classId,
      virtues: virtueValues(game, book), memories: story.memories.slice(), items: story.items.slice(), words: map,
      scene: openView(game, book, tasks, now, device, f), next: nextStep(game, book),
      chronicle: chronicle(game, book, f), tagLinks: linkMap(game.links),
      walked: Math.min(story.walked, road(book).length), roadLength: road(book).length,
      shade: shadeView(game, book, tasks, f), today: todayView(game, book, tasks, notes || [], now, device),
      tasks: tasks.filter(t => t.type === 'habit' || t.type === 'daily')
        .map(t => ({ id: t.id, title: t.title, type: t.type, canStrike: canStrike(t) })),
      taskLinks: linkMap(game.taskLinks), fallen: fallenViews(game, book, f), finds: findTexts(game, book) },
      fedViews(game, book, tasks));
  }

  return { load, makeBook, art, view, nextStep, openNext, choose, finish, chooseClass, setVow, canVow, setWord,
    linkTag, linkTask, noteDeath, startShade, ally, skillReady, odds, meets, fill };
})();
if(typeof module!=="undefined") module.exports=LanternStory;
