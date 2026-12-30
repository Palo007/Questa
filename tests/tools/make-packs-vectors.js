// make-packs-vectors.js -- writes the packs-*.json vectors (story packages, saved game version 2; CONTRACT-PACKAGES 6.1).
//   node tests/tools/make-packs-vectors.js [OTHER_FOLDER]
// writes tests/fixtures/lantern/packs-*.json and, when a folder is given, the same bytes there.
// No clock, no unseeded random. "up", merge and install to raise: games from packs-reference.js, the answers in "ask"
// typed from the contract. Count, pick and gear: games and answers typed by hand, with a "why".
'use strict';
const fs = require('fs'), path = require('path');
const R = require('./packs-reference.js');
const { LR, STEP } = R;
const fixtures = path.join(__dirname, '../fixtures/lantern');
const cl = v => JSON.parse(JSON.stringify(v));

const TODAY = 20270120, YESTERDAY = 20270119;
const H = h => Date.UTC(2027, 0, 20, h);
const NOW = H(12);

// ---------------------------------------------------------------- games

const shade = (stage, health, carried = 0, o = {}) => Object.assign({ stage, health, carried, vow: null, fellBy: null }, o);
const NAMES = { [LR]: [1, 'The Lantern Road', ''], moss: [1, 'The Moss King', 'Ann'], fen: [1, 'The Quiet Fen', 'Ben'], bare: [1, 'Bare Hills', 'Cid'] };
const story = (o, run = 0) => Object.assign(R.blank(run, 0, 1), { at: 10, dev: 'devA', prologueWalked: 1 }, o);
const pack = (id, storyFields, o = {}) => [id, Object.assign({ gen: 0, burnt: 0, on: [1, 0], name: NAMES[id], gear: [], finds: [],
  story: storyFields && story(storyFields) }, o)];
const game = (o, ...packs) => Object.assign({ v: 2, gameId: 'g', epoch: 0, saved: 0, zone: 'UTC', startDay: 20270101, comeback: [0, 0],
  class: ['Mage', 0, 0], active: [LR, 0], days: [], strikeFrom: 0, strikes: [], links: [], taskLinks: [],
  packs: packs.sort((a, b) => a[0] < b[0] ? -1 : 1) }, o);
const day = (d, n) => [d, 0, Array.from({ length: n }, (_, i) => ['t' + (i + 1), ''])];   // 7 tasks = 3 embers
const v1 = o => { const s = Object.assign({ at: 10, dev: 'devA', classId: 'Mage', prologueWalked: 1, walked: 0, spent: 0, skillUsedStage: 0,
  allyUsedStage: 0, welcome: false, open: null, choices: [], shades: [], memories: [], items: [], words: [] }, o.story);
  return Object.assign({ v: 1, content: 1, gameId: 'g', epoch: 0, saved: 0, zone: 'UTC', startDay: 20270101, comeback: [0, 0], story: s, days: [],
    strikeFrom: 0, strikes: [], finds: [], links: [], taskLinks: [] }, Object.assign({}, o, { story: s })); };
// A copy with some fields changed by hand: top fields, then fields of packs, "story" inside a pack field by field.
function changed(input, fields, packs = {}){
  const g = Object.assign(cl(input), fields);
  for (const [id, o] of Object.entries(packs)){
    const p = R.pk(g, id), { story: s, ...others } = o;
    Object.assign(p, others);
    if (s) Object.assign(p.story, s);
  }
  return g;
}

// ---------------------------------------------------------------- books

const scene = id => ({ id, title: 'Scene ' + id, text: 'Text of ' + id + '.', choices: [{ id: 'a', text: 'Go on.', result: { text: 'You go on.' } }] });
const book = (title, stages, o = {}) => Object.assign({ title, prologue: ['p1'],
  stages: stages.map((ids, i) => ({ number: i + 1, title: 'Stage ' + (i + 1), scenes: ids })), scenes: ['p1'].concat(...stages).map(scene),
  shades: stages.map((_, i) => ({ stage: i + 1, name: 'Opponent ' + (i + 1), arrives: 'It comes.', falls: 'It goes: {task}.' })) }, o);
const gear = (id, slot, virtue, rare) => Object.assign({ id, slot, virtue }, rare ? { rare: true } : {}, { name: 'The ' + id, text: 'A ' + id + '.' });
const BOOKS = {
  moss: book('The Moss King', [['m1', 'm2', 'm3', 'm4'], ['m5', 'm6']], { finds: [{ id: 'button', text: 'A button.' }, { id: 'pebble', text: 'A pebble.' }],
    gear: [gear('helm', 'head', 'might'), gear('shawl', 'cloak', 'heart'), gear('shield', 'off', 'might'), gear('staff', 'hand', 'wit')] }),
  fen: book('The Quiet Fen', [['f1'], ['f2'], ['f3'], ['f4']], { gear: [gear('eel_crown', 'head', 'heart', true), gear('lamp', 'hand', 'wit'),
    gear('mist_cloak', 'cloak', 'grit'), gear('reed_hat', 'head', 'grit'), gear('rope', 'off', 'might')] }),
  bare: book('Bare Hills', [['b1', 'b2']])
};

// ---------------------------------------------------------------- cases made of steps

const OPS = {
  up: (g, s) => R.up(g[s.game]),
  merge: (g, s) => R.merge(g[s.own], g[s.other], s.mode),
  install: (g, s) => R.install(g[s.game], s.id, s.version, s.title, s.author, s.content, s.now),
  uninstall: (g, s) => R.uninstall(g[s.game], s.id, s.now),
  activate: (g, s) => R.activate(g[s.game], s.id, s.now),
  forget: (g, s) => R.forget(g[s.game], s.id, s.now),
  restart: (g, s) => R.restart(g[s.game], s.id),
  replace: (g, s) => R.replaceGame(s.own === null ? null : g[s.own], g[s.copy], s.now, s.newId),
  raise: (g, s) => R.raise(g[s.own], g[s.remote]),
  join: (g, s) => { const d = { g: g[s.own], known: s.known, pending: s.pending }; R.join(d, { game: g[s.remote], marks: s.marks }); return d.g; }
};
const ask = (fn, of, args, is) => ({ fn, game: of, args, is });
// steps: {op, ..., to: name of the result}; a step with "by hand" result carries it in "gives".
function steps(row, name, why, games, list, asks){
  const known = cl(games), out = {};
  for (const s of list){
    out[s.to] = s.gives || OPS[s.op](known, s);
    known[s.to] = out[s.to];
    delete s.gives;
  }
  return { row, name, why, games, steps: list, out, ask: asks };
}
const install = (g, id, now, to) => ({ op: 'install', game: g, id, version: 1, title: NAMES[id][1], author: NAMES[id][2], content: 1, now, to });
const act = (op, g, id, now, to) => ({ op, game: g, id, now, to });
const sync = (own, other, to) => ({ op: 'merge', own, other, mode: 'SYNC', both: true, to });
const merge = (own, other, mode, to) => ({ op: 'merge', own, other, mode, to });

function upCases(){
  const at = (o, p) => p.reduce((x, k) => x[k], o), out = [];
  const add = (file, where) => {
    let g = at(JSON.parse(fs.readFileSync(path.join(fixtures, file + '.json'), 'utf8')), where);
    if (g === null) return;
    if (typeof g === 'string') g = JSON.parse(g);
    const taps = new Map();   // the answers by the rules of version 1, without "up"
    for (const r of g.strikes){ const k = JSON.stringify([r[0], r[1]]); taps.set(k, Math.max(taps.get(k) || 0, Math.min(3, r[4]))); }
    out.push({ row: 'up-plain', name: file + ' ' + where.join('.'), file: file + '.json', at: where, out: { earned: R.earned(g), spent: g.story.spent,
      damage: g.story.shades.map(s => [s.stage, s.carried + g.strikes.filter(r => r[2] === s.stage).reduce((n, r) => n + r[3], 0)]).sort((a, b) => a[0] - b[0]),
      covered: [...taps].map(([k, n]) => JSON.parse(k).concat(n)).sort(R.compareKeys) } });
  };
  const cases = (file, list, ...wheres) => {
    const all = JSON.parse(fs.readFileSync(path.join(fixtures, file + '.json'), 'utf8'))[list];
    all.forEach((_, i) => wheres.forEach(w => add(file, [list, i].concat(w))));
  };
  cases('merge', 'cases', ['in', 'a'], ['in', 'b'], ['out']);
  cases('gear', 'merge', ['own'], ['other'], ['expect']);
  cases('gear', 'replace', ['own'], ['copy'], ['expect']);
  cases('gear', 'canon', ['text']);
  cases('replace', 'cases', ['in', 'own'], ['in', 'copy'], ['out']);
  cases('count', 'cases', ['in', 'game'], ['out', 'game']);
  cases('count-shades', 'cases', ['in', 'game'], ['out', 'game']);
  return out;
}

function upStepCases(){
  const D = TODAY, one = (row, name, why, g, asks) => steps(row, name, why, { a: g }, [{ op: 'up', game: 'a', to: 'b' }], asks);
  const hits = (task, is) => ask('hits', 'b', [D, task], is), dmg = (stage, is) => ask('damage', 'b', [LR, stage], is);
  const vowed = n => v1({ story: { shades: [shade(1, 40, 0, { vow: ['h', 'Walk'] })] }, strikes: [[D, 'h', 1, n, 3]] });
  return [
    one('up-vow', 'six strikes, three taps, the vow', 'The task is the vow, so u = 2: 6 - 2*2 = 2, 2, 2.', vowed(6), [hits('h', [[2, '1', 0], [2, '1', 0], [2, '1', 0]]), dmg(1, 6)]),
    one('up-vow', 'three strikes are too few for u = 2', '3 < 2*2, so u = 1: 3 - 1*2 = 1, 1, 1.', vowed(3), [hits('h', [[1, '1', 0], [1, '1', 0], [1, '1', 0]]), dmg(1, 3)]),
    one('up-vow', 'one strike is too few for u = 1', '1 < 3 - 1, so u = 0: 1, 0, 0.', vowed(1), [hits('h', [[1, '1', 0], [0, '1', 0], [0, '1', 0]]), dmg(1, 1)]),
    one('up-two-stages', 'two taps in stage 1, the third in stage 2', 'First row: free 2, u 1: 4 - 1 = 3, then 1. Second row: free 3 - 2 = 1: 1.',
      v1({ story: { shades: [shade(1, 40), shade(2, 40)] }, strikes: [[D, 'h', 1, 4, 2], [D, 'h', 2, 1, 3]] }),
      [hits('h', [[3, '1', 0], [1, '1', 0], [1, '2', 0]]), dmg(1, 4), dmg(2, 1)]),
    one('up-covered', 'second row with the same taps', 'The second row (same taps, greater stage) finds no free tap: its 2 strikes go to carried of stage 2.',
      v1({ story: { shades: [shade(1, 40), shade(2, 40, 5)] }, strikes: [[D, 'h', 1, 2, 2], [D, 'h', 2, 2, 2]] }),
      [hits('h', [[1, '1', 0], [1, '1', 0]]), dmg(1, 2), dmg(2, 7), ask('story', 'b', [LR, 'shades'], [shade(1, 40), shade(2, 40, 7)])]),
    one('up-covered', 'no Shade to carry the second row', 'The same, but stage 2 has no Shade: its strikes are dropped.',
      v1({ story: { shades: [shade(1, 40)] }, strikes: [[D, 'h', 1, 2, 2], [D, 'h', 2, 2, 2]] }), [hits('h', [[1, '1', 0], [1, '1', 0]]), dmg(1, 2)]),
    one('up-plain', 'every field finds its place', 'class = [id, reborn time, walked]; story epoch = game epoch; gear and finds in the pack; unknown keys stay at the top or in the story.',
      v1({ epoch: 3, saved: 77, story: { reborn: [55, 'Bard'], classId: 'Bard', walked: 4, spent: 2, later: { b: 1, a: 2 } }, finds: [[D, 'glove']],
        gear: [['kettle_hammer', 'might', 1, 100, 1]], hero: [['hand', 'kettle_hammer', 100]], future: 'kept' }),
      [ask('top', 'b', ['class'], ['Bard', 55, 4]), ask('top', 'b', ['future'], 'kept'), ask('story', 'b', [LR, 'epoch'], 3), ask('story', 'b', [LR, 'later'], { a: 2, b: 1 }),
        ask('pack', 'b', [LR, 'finds'], [[D, 'glove']]), ask('spent', 'b', [], 2)])
  ];
}

function mergeCases(){
  const cases = [], add = (...x) => cases.push(steps(...x));
  const S40 = shade(1, 40);
  add('tap-two-stories', 'one tap struck in two stories', 'Each tap number keeps one hit, the greater by strikes, ref, run.',
    { a: game({ strikes: [[TODAY, 'h', [[2, '1', 0]]]] }, pack(LR, { shades: [S40] }), pack('moss', { shades: [S40] })),
      b: game({ strikes: [[TODAY, 'h', [[1, 'moss:1', 0]]]] }, pack(LR, { shades: [S40] }), pack('moss', { shades: [S40] })) }, [sync('a', 'b', 'm')],
    [ask('hits', 'm', [TODAY, 'h'], [[2, '1', 0]]), ask('damage', 'm', [LR, 1], 2), ask('damage', 'm', ['moss', 1], 0)]);
  const on = v => game({}, pack(LR, {}), pack('moss', {}, { on: v }));
  add('ties', 'installed and uninstalled in the same millisecond', 'max(at, flag): the flag decides, on wins.', { a: on([1, 5]), b: on([0, 5]) },
    [sync('a', 'b', 'm')], [ask('pack', 'm', ['moss', 'on'], [1, 5])]);
  add('ties', 'uninstalled one millisecond later', 'The later time wins.', { a: on([1, 5]), b: on([0, 6]) }, [sync('a', 'b', 'm')], [ask('pack', 'm', ['moss', 'on'], [0, 6])]);
  add('ties', 'two active stories at the same time', 'max(at, id): "moss" > "lantern-road".', { a: changed(on([1, 0]), { active: [LR, 9] }), b: changed(on([1, 0]), { active: ['moss', 9] }) },
    [sync('a', 'b', 'm')], [ask('top', 'm', ['active'], ['moss', 9])]);

  add('ties', 'two stories equal up to dev', 'The canonical text decides, keys in the order of 2.1: "spent" stands before "burnt", so spent 1 wins.', { a: game({}, pack(LR, { spent: 1 })), b: game({}, pack(LR, { burnt: 1 })) },
    [sync('a', 'b', 'm')], [ask('story', 'm', [LR, 'spent'], 1), ask('story', 'm', [LR, 'burnt'], 0)]);

  const both = game({ active: ['moss', 5] }, pack(LR, {}), pack('moss', { walked: 2, spent: 1 }));
  add('uninstall-offline', 'A uninstalls, B plays on', 'on has the later time 60; the story of B is further.',
    { a: both, b: changed(both, {}, { moss: { story: { walked: 5, spent: 2, at: 70, dev: 'devB' } } }) }, [act('uninstall', 'a', 'moss', 60, 'a2'), sync('a2', 'b', 'm')],
    [ask('pack', 'm', ['moss', 'on'], [0, 60]), ask('story', 'm', ['moss', 'walked'], 5), ask('spent', 'm', [], 2), ask('activeNow', 'm', [], '')]);

  const ten = [day(20270110, 7), day(20270111, 7), day(20270112, 7)];
  const five = game({ days: ten }, pack(LR, { walked: 3, spent: 3 }), pack('moss', { walked: 2, spent: 2 }, { on: [0, 9] }));
  add('embers-off', 'spent in a story that is off still counts', 'Earned 1 + 3*3 = 10; spent 3 + 2.', { a: five }, [act('activate', 'a', LR, 20, 'b')],
    [ask('earned', 'b', [], 10), ask('spent', 'b', [], 5), ask('balance', 'b', [], 5)]);
  const more = changed(five, { days: ten.concat([day(20270113, 7), day(20270114, 7)]) });
  add('embers-overdraft', 'two offline devices spend the same embers', '10 - (3+5) - (2+5) = -5, shown as 0; 6 more earned: 16 - 15 = 1.',
    { a: changed(five, {}, { [LR]: { story: { walked: 5, spent: 8, at: 50 } } }), b: changed(five, {}, { moss: { on: [1, 30], story: { walked: 4, spent: 7, at: 50, dev: 'devB' } } }), c: more },
    [sync('a', 'b', 'm'), sync('m', 'c', 'n')],
    [ask('earned', 'm', [], 10), ask('spent', 'm', [], 15), ask('balance', 'm', [], 0), ask('earned', 'n', [], 16), ask('spent', 'n', [], 15), ask('balance', 'n', [], 1)]);

  const hurt = game({ days: ten, strikes: [[TODAY, 'h', [[1, '1', 0], [1, '1', 0]]]] },
    pack(LR, { walked: 3, spent: 3, shades: [S40] }, { gear: [['kettle_hammer', 'might', 1, 100, 1]], finds: [[20270110, 'glove']] }));
  add('restart', 'restart, then a sync with the old state', 'run 1 beats run 0; hits of run 0 are dead but cover their taps; burnt = 3.', { a: hurt },
    [{ op: 'restart', game: 'a', id: LR, now: 60, dev: 'devA', to: 'b' }, sync('b', 'a', 'm')],
    [ask('damage', 'a', [LR, 1], 2)].concat(...['b', 'm'].map(g => [ask('balance', g, [], 7), ask('damage', g, [LR, 1], 0), ask('covered', g, [TODAY, 'h'], 2),
      ask('story', g, [LR, 'walked'], 0), ask('story', g, [LR, 'run'], 1), ask('story', g, [LR, 'burnt'], 3)]),
      [ask('pack', 'm', [LR, 'gear'], [['kettle_hammer', 'might', 1, 100, 1]])]));

  const worn = game({ days: ten, active: ['moss', 5], hero: [['head', 'moss:helm', 20]] }, pack(LR, {}),
    pack('moss', { walked: 2, spent: 2 }, { gear: [['helm', 'might', 1, 20, 1]], finds: [[20270110, 'button']] }));
  const further = changed(worn, {}, { moss: { story: { walked: 9, at: 40, dev: 'devB' } } });
  const gone = g => [ask('pack', g, ['moss', 'story'], null), ask('pack', g, ['moss', 'gen'], 1), ask('pack', g, ['moss', 'burnt'], 2), ask('pack', g, ['moss', 'gear'], []),
    ask('pack', g, ['moss', 'finds'], []), ask('pack', g, ['moss', 'name'], [0, '', '']), ask('pack', g, ['moss', 'on'], [0, 60]), ask('balance', g, [], 8), ask('activeNow', g, [], '')];
  add('forget', 'forget, then a sync with an old state that is further', 'gen 1 beats gen 0, so nothing of the old pack counts; burnt = 2; the slot is empty with a new time.',
    { a: worn, b: further }, [act('forget', 'a', 'moss', 60, 'f'), sync('f', 'b', 'm')],
    [...gone('f'), ...gone('m'), ask('top', 'm', ['hero'], [['head', '', 60]])]);
  add('forget-import', 'Import Merge of an old backup of the same game', 'Same gameId = related: only the side with gen 1 counts.', { a: worn, b: further },
    [act('forget', 'a', 'moss', 60, 'f'), merge('f', 'b', 'IMPORT', 'm')], gone('m'));
  add('forget-import', 'Import Merge from another game', 'Not related: both sides count. r = 1000000, the run of the winner is lower: folded, run 1000001. on = max(at, flag) stays [0, 60].',
    { a: worn, b: changed(further, { gameId: 'other' }) }, [act('forget', 'a', 'moss', 60, 'f'), merge('f', 'b', 'IMPORT', 'm')],
    [ask('pack', 'm', ['moss', 'gen'], 1), ask('story', 'm', ['moss', 'walked'], 9), ask('story', 'm', ['moss', 'run'], STEP + 1), ask('pack', 'm', ['moss', 'gear'], [['helm', 'might', 1, 20, 1]]),
      ask('pack', 'm', ['moss', 'on'], [0, 60]), ask('top', 'm', ['gameId'], 'g')]);
  add('forget-import', 'Replace with the old backup', 'The gens differ: gen 2, run 2000000; on, active and the gear from the copy.', { a: worn, b: worn },
    [act('forget', 'a', 'moss', 60, 'f'), { op: 'replace', own: 'f', copy: 'b', now: NOW, newId: 'unused', to: 'm' }],
    [ask('pack', 'm', ['moss', 'gen'], 2), ask('story', 'm', ['moss', 'run'], 2 * STEP), ask('story', 'm', ['moss', 'walked'], 2), ask('pack', 'm', ['moss', 'on'], [1, NOW]), ask('pack', 'm', ['moss', 'gear'], [['helm', 'might', 1, 20, 1]]), ask('activeNow', 'm', [], 'moss'), ask('spent', 'm', [], 2)]);
  const lr = game({ days: ten }, pack(LR, { walked: 9, spent: 4, shades: [S40] }));
  add('forget-file', 'the Dropbox file was deleted and made again by 1.11', 'known "g" is set, so this is a SYNC under the new gameId: gen 1 stands, 4 burnt once.',
    { a: lr, old: v1({ gameId: 'new', days: ten, story: { walked: 9, spent: 4, shades: [S40] } }) },
    [act('forget', 'a', LR, 60, 'f'), { op: 'up', game: 'old', to: 'remote' }, { op: 'join', own: 'f', known: 'g', pending: null, remote: 'remote', marks: [], knownAfter: 'new', pendingAfter: null, to: 'm' }],
    [ask('pack', 'm', [LR, 'story'], null), ask('pack', 'm', [LR, 'gen'], 1), ask('earned', 'm', [], 10), ask('spent', 'm', [], 4), ask('balance', 'm', [], 6), ask('top', 'm', ['gameId'], 'new')]);
  const mossOnly = game({ active: ['moss', 5] }, pack('moss', { walked: 2 }));
  add('forget-reinstall', 'A forgets at 60, B uninstalls at 61 and installs at 62', 'Only the side with gen 1 counts, for on too.', { a: mossOnly },
    [act('forget', 'a', 'moss', 60, 'f'), act('uninstall', 'a', 'moss', 61, 'b1'), install('b1', 'moss', 62, 'b2'), sync('f', 'b2', 'm')],
    [ask('pack', 'm', ['moss', 'gen'], 1), ask('pack', 'm', ['moss', 'on'], [0, 60]), ask('pack', 'm', ['moss', 'story'], null)]);
  add('looks', 'looks are no refs', 'Only the slots hand, off, head, cloak are emptied. "2" would read as a ref of LR.', { a: game({ hero: [['hand', 'lamp', 5], ['skin', '2', 5]] }, pack(LR, {}, { gear: [['lamp', 'wit', 1, 5, 1]] })) },
    [act('forget', 'a', LR, 60, 'f')], [ask('top', 'f', ['hero'], [['hand', '', 60], ['skin', '2', 5]])]);

  const before = game({}, pack(LR, { walked: 9, spent: 4, at: 50 }));
  const again = changed(R.restart(before, LR), {}, { [LR]: { story: { prologueWalked: 1, walked: 4, spent: 3, at: 80, dev: 'devA' } } });
  add('restart-import', 'backup of the same game from before the restart', 'IMPORT, same gameId: run first, so run 1 at walked 4 stays; spent 4 burnt + 3 = 7.', { a: again, b: before },
    [merge('a', 'b', 'IMPORT', 'm')], [ask('story', 'm', [LR, 'walked'], 4), ask('story', 'm', [LR, 'run'], 1), ask('spent', 'm', [], 7)]);
  add('restart-import', 'the same backup with another gameId', 'Not related: reached first, so walked 9 wins; its run 0 < 1, so it is folded and gets run 2.', { a: again, b: changed(before, { gameId: 'other' }) },
    [merge('a', 'b', 'IMPORT', 'm')], [ask('story', 'm', [LR, 'walked'], 9), ask('story', 'm', [LR, 'run'], 2), ask('spent', 'm', [], 4)]);
  add('forget-both', 'both devices forget', 'Both gen 1, burnt = max(2, 2).', { a: worn }, [act('forget', 'a', 'moss', 60, 'f1'), act('forget', 'a', 'moss', 65, 'f2'), sync('f1', 'f2', 'm')],
    [ask('pack', 'm', ['moss', 'gen'], 1), ask('pack', 'm', ['moss', 'burnt'], 2), ask('spent', 'm', [], 2), ask('pack', 'm', ['moss', 'on'], [0, 65])]);

  const rows = game({ strikes: [[20270105, 'a', [[1, '1', 0]]], [YESTERDAY, 'z', [[1, '1', 0]]]] }, pack(LR, { walked: 2, shades: [S40] }));
  add('replace-game', 'Replace with a copy that has damage 2', 'The older row goes over into run 1 and still counts there; the row from yesterday on is empty, its damage goes into carried.',
    { own: rows, copy: rows }, [{ op: 'replace', own: 'own', copy: 'copy', now: NOW, newId: 'unused', to: 'r' }, { op: 'raise', own: 'r', remote: 'own', to: 'x' }, merge('x', 'own', 'SYNC', 'm')],
    ['r', 'm'].flatMap(g => [ask('damage', g, [LR, 1], 2), ask('covered', g, [20270105, 'a'], 1), ask('hits', g, [20270105, 'a'], [[1, '1', 1]]), ask('covered', g, [YESTERDAY, 'z'], 0), ask('story', g, [LR, 'run'], 1)])
      .concat([ask('top', 'r', ['strikeFrom'], NOW), ask('top', 'r', ['saved'], NOW)]));
  add('replace-game', 'no own game', 'As with own = copy, under a new gameId.', { copy: rows }, [{ op: 'replace', own: null, copy: 'copy', now: NOW, newId: 'NEW', to: 'r' }],
    [ask('top', 'r', ['gameId'], 'NEW'), ask('damage', 'r', [LR, 1], 2), ask('story', 'r', [LR, 'run'], 1)]);
  const two = game({ strikes: [[20270105, 'a', [[1, '1', 0], [2, 'moss:1', 2], [1, 'moss:1', 1]]], [YESTERDAY, 'z', [[1, 'moss:1', 2]]]] },
    pack(LR, { walked: 2, shades: [S40] }), pack('moss', { walked: 1, shades: [S40] }));
  two.packs.find(p => p[0] === 'moss')[1].story.run = 2;
  add('replace-game', 'each story takes its own strikes along', 'The Lantern Road goes to run 1, moss from run 2 to run 3; the strike of run 1 of moss is dead and stays so.',
    { copy: two }, [{ op: 'replace', own: null, copy: 'copy', now: NOW, newId: 'NEW', to: 'r' }],
    [ask('hits', 'r', [20270105, 'a'], [[1, '1', 1], [2, 'moss:1', 3], [1, 'moss:1', 1]]), ask('damage', 'r', [LR, 1], 1), ask('damage', 'r', ['moss', 1], 3)]);
  const imported = game({}, pack(LR, { walked: 9, epoch: 3 }));
  add('replace-epoch', 'the own story has epoch 3 in a game with epoch 0', 'epochs = 3, so raise gives 4: greater than the old state\'s 3.', { own: imported, copy: game({}, pack(LR, { walked: 2 })) },
    [{ op: 'replace', own: 'own', copy: 'copy', now: NOW, newId: 'unused', to: 'r' }, { op: 'raise', own: 'r', remote: 'own', to: 'x' }, merge('x', 'own', 'SYNC', 'm')],
    [ask('story', 'r', [LR, 'epoch'], 3), ask('top', 'r', ['epoch'], 0), ask('top', 'x', ['epoch'], 4), ask('story', 'm', [LR, 'walked'], 2)]);
  const m5 = game({ active: ['moss', 5] }, pack('moss', { walked: 5 }));
  add('replace-forget', 'Replace here, forget on the other device', 'raise sees gen 1 and gives the own pack gen 2, run 2000000.', { own: m5, copy: changed(m5, {}, { moss: { story: { walked: 2 } } }) },
    [{ op: 'replace', own: 'own', copy: 'copy', now: NOW, newId: 'unused', to: 'r' }, act('forget', 'own', 'moss', NOW + 9, 'f'), { op: 'raise', own: 'r', remote: 'f', to: 'x' }, merge('x', 'f', 'SYNC', 'm')],
    [ask('story', 'm', ['moss', 'walked'], 2), ask('pack', 'm', ['moss', 'gen'], 2), ask('story', 'm', ['moss', 'run'], 2 * STEP), ask('pack', 'm', ['moss', 'on'], [1, NOW])]);
  const alone = game({}, pack(LR, {}));
  add('raise', 'a pack only the remote has', 'The merge keeps it, but the own strike rows win, so its hit is gone.', { own: alone, remote: game({ strikes: [[20270105, 'q', [[2, 'moss:1', 0]]]] }, pack(LR, {}), pack('moss', { walked: 1, shades: [S40] })) },
    [{ op: 'raise', own: 'own', remote: 'remote', to: 'x' }, merge('x', 'remote', 'SYNC', 'm')], [ask('damage', 'remote', ['moss', 1], 2), ask('story', 'm', ['moss', 'walked'], 1), ask('damage', 'm', ['moss', 1], 0), ask('top', 'm', ['strikes'], [])]);
  const newer = game({ active: ['moss', 5] }, ['moss', { gen: 1, burnt: 2, on: [1, 70], name: NAMES.moss, gear: [], finds: [], story: story({ walked: 9, at: 80, dev: 'devB' }, STEP) }]);
  add('raise', 'the remote has a higher gen', 'Own gen = 1 + 1, own story folded (damage 3), run 2000000: it wins over walked 9.',
    { own: game({ active: ['moss', 5], strikes: [[TODAY, 'h', [[1, 'moss:1', 0], [2, 'moss:1', 0]]]] }, pack('moss', { walked: 2, shades: [S40] })), remote: newer },
    [{ op: 'raise', own: 'own', remote: 'remote', to: 'x' }, merge('x', 'remote', 'SYNC', 'm')],
    [ask('pack', 'm', ['moss', 'gen'], 2), ask('story', 'm', ['moss', 'run'], 2 * STEP), ask('story', 'm', ['moss', 'walked'], 2), ask('damage', 'm', ['moss', 1], 3)]);
  return cases;
}

// ---------------------------------------------------------------- merge-laws

function lawCases(){
  let seed = 20261226;
  const r = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; }, pick = a => a[r(a.length)];
  const some = list => list.filter(() => r(2));
  const choice = i => ({ scene: 's' + (i + 1), choice: pick(['a', 'b']), tier: null, dice: null, bonus: 0, target: 0, skill: false, ally: null, at: i + 1 });
  const randomStory = gen => Object.assign({ epoch: r(3), run: gen * STEP + r(2), content: 1, at: r(3), dev: pick(['a', 'b']), prologueWalked: r(2), walked: r(3), spent: r(3), burnt: r(2),
    skillUsedStage: 0, allyUsedStage: 0, welcome: false, open: pick([null, null, { scene: 's1', kind: 'road', seed: '5', answered: !!r(2) }]), choices: r(3) ? [] : [choice(0)],
    shades: some([1]).map(n => shade(n, 12, r(3), { fellBy: pick([null, 'x']) })), memories: [], items: some(['MAP']), words: [] }, r(6) ? {} : { extra: r(3) });
  const randomPack = id => { const gen = r(2); return [id, Object.assign({ gen, burnt: r(3), on: [r(2), r(3)], name: [r(2), pick(['a', 'b']), ''],
    gear: some(['i', 'j']).map(i => [i, pick(['wit', 'grit']), 1 + r(2), r(3), r(3)]), finds: some([20270101, 20270102]).map(d => [d, pick(['f', 'g'])]), story: r(3) ? randomStory(gen) : null }, r(6) ? {} : { extra: r(3) })]; };
  const randomGame = () => {
    const hero = some(['hand']).map(k => [k, pick(['', 'moss:i']), r(3)]);
    return Object.assign({ v: 2, gameId: 'G', epoch: r(3), saved: r(3), zone: pick(['UTC', 'Europe/Bratislava']), startDay: 20270101 + r(2), comeback: [r(3), r(3)],
      class: pick([['', 0, 0], ['Mage', r(2), r(3)], ['Bard', r(2), r(3)]]), active: [pick(['', LR, 'moss']), r(3)],
      days: some([20270101, 20270102]).map(d => [d, r(2), some(['t', 'u']).map(t => [t, pick(['', 'wit'])])]), strikeFrom: r(3),
      strikes: some(['t', 'u']).map(t => [20270101, t, Array.from({ length: r(4) }, () => [r(4), pick(['0', '1', 'moss:1']), pick([-1, 0, 1, STEP])])]),
      links: some(['k']).map(k => [k, pick(['', 'wit']), r(3)]), taskLinks: [], packs: [LR, 'moss'].filter(() => r(4)).map(randomPack) }, hero.length ? { hero } : {}, r(6) ? {} : { extra: pick([1, 'x', [2]]) });
  };
  return Array.from({ length: 30 }, (_, i) => {
    const a = randomGame(), b = randomGame(), c = randomGame(), ab = R.merge(a, b, 'SYNC');
    return { row: 'merge-laws', name: 'triple ' + (i + 1), in: { a, b, c }, out: { ab, abc: R.merge(ab, c, 'SYNC') } };
  });
}

// ---------------------------------------------------------------- count, by hand

const event = (task, at, o) => Object.assign({ uid: 'u-' + task + '-' + at, at, kind: 'complete', task, dir: null, type: 'daily', title: task.toUpperCase(), streak: null, value: null, logOnly: false, late: false }, o);
const tap = (task, at) => event(task, at, { kind: 'habitTap', dir: 1, type: null });
const view = id => id ? { stages: BOOKS[id].stages.map(s => ({ number: s.number, scenes: s.scenes, shade: true })), finds: (BOOKS[id].finds || []).map(f => f.id) } : { stages: null, finds: null };
const ctx = (events, now, bookId, o) => Object.assign({ events, history: [], now, zone: 'UTC', pausedDays: [], pausedNow: false, virtueOf: {} }, view(bookId), { random: ['0'], fullLantern: null, fitShade: false }, o);
const report = (o = {}) => Object.assign({ embers: 0, strikes: 0, fell: false, find: false, fullLantern: false, newestAt: 0 }, o);
const count = (g, context, gives, rep, to) => ({ op: 'count', game: g, ctx: context, report: rep, to, gives });

function countCases(){
  const cases = [], add = (...x) => cases.push(steps(...x));
  const from = { strikeFrom: H(0) }, tasks = (...ids) => [TODAY, 0, ids.map(t => [t, ''])];
  const taps = [tap('h', H(8)), tap('h', H(9)), tap('h', H(10))], dead = [[1, '0', -1], [1, '0', -1], [1, '0', -1]];
  const none = game(Object.assign({ active: ['', 5] }, from), pack(LR, {})), counted = changed(none, { days: [tasks('h')], strikes: [[TODAY, 'h', dead]] });
  const shadeNow = R.install(counted, 'moss', 1, NAMES.moss[1], NAMES.moss[2], 1, H(13));
  const first = changed(shadeNow, {}, { moss: { story: { shades: [shade(1, 15)] } } });
  add('no-active', 'three taps without a story, then an install', 'Section 3 count 1 and 2: embers always; hit [1, "0", -1] for each tap. The new story is active at once, gets its Shade (no history: health 15), ' +
    'and the three taps are covered. Only the daily after that strikes, for 2.', { a: none },
    [count('a', ctx(taps, H(12), null), counted, report({ embers: 1, strikes: 3, newestAt: H(10) }), 'b'), install('b', 'moss', H(13), 'c'), count('c', ctx(taps, H(14), 'moss'), first, report(), 'd'),
      count('d', ctx(taps.concat(event('d', H(14))), H(15), 'moss'), changed(first, { days: [tasks('d', 'h')], strikes: [[TODAY, 'd', [[2, 'moss:1', 0]]], [TODAY, 'h', dead]] }), report({ strikes: 2, newestAt: H(14) }), 'e')],
    [ask('earned', 'b', [], 2), ask('activeNow', 'b', [], ''), ask('activeNow', 'c', [], 'moss'), ask('damage', 'd', ['moss', 1], 0), ask('damage', 'd', [LR, 1], 0), ask('covered', 'd', [TODAY, 'h'], 3), ask('damage', 'e', ['moss', 1], 2)]);
  const off = game(Object.assign({ active: ['moss', 5] }, from), pack(LR, {}), pack('moss', { shades: [shade(1, 15)] }, { on: [0, 9] }));
  add('no-active', 'the active story is uninstalled', 'active[0] is not on, so there is no active story (2.1). LR is on, but it is not the active one.', { a: off },
    [count('a', ctx(taps.slice(0, 1), H(12), null), changed(off, { days: [tasks('h')], strikes: [[TODAY, 'h', dead.slice(0, 1)]] }), report({ embers: 1, strikes: 1, newestAt: H(8) }), 'b')],
    [ask('damage', 'b', ['moss', 1], 0), ask('damage', 'b', [LR, 1], 0)]);

  const abc = [event('a', H(8)), event('b', H(9)), event('c', H(10))], hit = r => [[2, r, 0]];
  const lost = game(Object.assign({ active: ['moss', 5] }, from), pack(LR, {}), pack('moss', { walked: 5, shades: [shade(1, 12, 12, { fellBy: 'X' }), shade(2, 12, 8)] }));
  add('no-files', 'the active story has no book on this device', 'Target = the greatest stage in story.shades, 2. 8 + 2 (a) = 10, + 2 (b) = 12 = health: B fells it. Three tasks, but a find needs the book.', { a: lost },
    [count('a', ctx(abc, H(12), null), changed(lost, { days: [tasks('a', 'b', 'c')], strikes: ['a', 'b', 'c'].map(t => [TODAY, t, hit('moss:2')]) },
      { moss: { story: { shades: [shade(1, 12, 12, { fellBy: 'X' }), shade(2, 12, 8, { fellBy: 'B' })] } } }), report({ embers: 1, strikes: 6, fell: true, newestAt: H(10) }), 'b')],
    [ask('damage', 'b', ['moss', 2], 14), ask('damage', 'b', ['moss', 1], 12), Object.assign(ask('canPlay', 'b', ['moss'], 'noFiles'), { books: [LR] }), Object.assign(ask('waitingPick', 'b', [], null), { books: [LR] })]);
  const start = game(Object.assign({ active: ['moss', 5] }, from), pack(LR, {}), pack('moss', {}));
  add('no-files', 'no book and no Shade yet', 'No stage in story.shades: 0, so ref(moss, 0) = "moss:0". No new Shade without the book.', { a: start },
    [count('a', ctx(abc.slice(0, 1), H(12), null), changed(start, { days: [tasks('a')], strikes: [[TODAY, 'a', hit('moss:0')]] }), report({ embers: 1, strikes: 2, newestAt: H(8) }), 'b')], [ask('story', 'b', ['moss', 'shades'], [])]);

  const moved = finds => game({ active: ['moss', H(10)], strikeFrom: H(0) - 5 * 86400000, days: [[YESTERDAY, 0, [['a', ''], ['b', ''], ['c', '']]], tasks('a', 'b', 'c')] },
    pack(LR, {}, { finds }), pack('moss', { shades: [shade(1, 15)] }));
  const four = { days: [[YESTERDAY, 0, [['a', ''], ['b', ''], ['c', '']]], tasks('a', 'b', 'c', 'd')], strikes: [[TODAY, 'd', hit('moss:1')]] };
  const late = ctx([event('d', H(11))], H(12), 'moss');
  add('find-one', 'the story changes after today\'s find', 'Today has a find already, in the pack of LR. The fourth task gives one ember more.', { a: moved([[TODAY, 'glove']]) },
    [count('a', late, changed(moved([[TODAY, 'glove']]), four), report({ embers: 1, strikes: 2, newestAt: H(11) }), 'b')], [ask('pack', 'b', ['moss', 'finds'], [])]);
  add('find-one', 'the same without today\'s find', 'Now today gives one. Yesterday does not: it is before the day of active.at. random 0 = the first of the least found.', { a: moved([]) },
    [count('a', late, changed(moved([]), four, { moss: { finds: [[TODAY, 'button']] } }), report({ embers: 1, strikes: 2, find: true, newestAt: H(11) }), 'b')], [ask('pack', 'b', ['moss', 'finds'], [[TODAY, 'button']]), ask('pack', 'b', [LR, 'finds'], [])]);

  // The other changes of section 3, count; not a row of 6.1.
  const two = (lrShade, mossShade, o) => game(Object.assign({ active: ['moss', 5] }, from, o), pack(LR, { shades: [lrShade] }), pack('moss', { shades: [mossShade] }));
  const vows = two(shade(1, 40, 0, { vow: ['a', 'A'] }), shade(1, 40, 0, { vow: ['b', 'B'] }));
  add('count-rules', 'only the vow of the target\'s Shade doubles', 'Task a is the vow in LR, which rests: 2. Task b is the vow in moss: 2 x 2.', { a: vows },
    [count('a', ctx(abc.slice(0, 2), H(12), 'moss'), changed(vows, { days: [tasks('a', 'b')], strikes: [[TODAY, 'a', hit('moss:1')], [TODAY, 'b', [[4, 'moss:1', 0]]]] }), report({ embers: 1, strikes: 6, newestAt: H(9) }), 'b')], [ask('damage', 'b', ['moss', 1], 6)]);
  const shared = two(shade(1, 40), shade(1, 40), { days: [tasks('h')], strikes: [[TODAY, 'h', [[1, '1', 0]]]] });
  add('count-rules', 'a tap struck in LR, two more after the change to moss', 'covered = 1, so only taps 2 and 3 strike, in moss.', { a: shared },
    [count('a', ctx(taps, H(12), 'moss'), changed(shared, { strikes: [[TODAY, 'h', [[1, '1', 0], [1, 'moss:1', 0], [1, 'moss:1', 0]]]] }), report({ strikes: 2, newestAt: H(10) }), 'b')], [ask('damage', 'b', [LR, 1], 1), ask('damage', 'b', ['moss', 1], 2)]);
  const empty = two(shade(1, 40), shade(1, 40), { strikes: [[TODAY, 'd', []], [TODAY, 't', []]] });
  add('count-rules', 'rows without hits, as Replace leaves them', 'The daily has no covered tap and strikes. The to-do has a row, so never again.', { a: empty },
    [count('a', ctx([event('d', H(8)), event('t', H(9), { type: 'todo' })], H(12), 'moss'), changed(empty, { days: [tasks('d', 't')], strikes: [[TODAY, 'd', hit('moss:1')], [TODAY, 't', []]] }), report({ embers: 1, strikes: 2, newestAt: H(9) }), 'b')], []);
  const lit = two(shade(1, 40), shade(1, 40));
  add('count-rules', 'Full lantern', 'Row task "", one hit with 3 strikes. It adds no task and no event, so newestAt stays 0.', { a: lit },
    [count('a', ctx([], H(12), 'moss', { fullLantern: H(10) }), changed(lit, { strikes: [[TODAY, '', [[3, 'moss:1', 0]]]] }), report({ strikes: 3, fullLantern: true }), 'b')], [ask('damage', 'b', ['moss', 1], 3)]);
  const resting = two(shade(1, 12, 12), shade(1, 40));
  add('count-rules', 'a resting story does not fall', 'LR has 12 of 12, but moss is active.', { a: resting }, [count('a', ctx([], H(12), 'moss'), resting, report(), 'b')], [ask('damage', 'b', [LR, 1], 12)]);
  const rerun = game(Object.assign({ active: ['moss', 5], days: [tasks('a', 'b')], strikes: [[TODAY, 'a', [[2, 'moss:1', 1]]], [TODAY, 'b', [[2, 'moss:1', 0]]]] }, from), pack(LR, {}), pack('moss', { run: 1, shades: [shade(1, 12, 10)] }));
  add('count-rules', 'fall title without a new strike', '10 + 2 (a, run 1) = 12. The hit of b has run 0 and is dead, so the latest event of a task with a live hit is A, not B.', { a: rerun },
    [count('a', ctx(abc.slice(0, 2), H(12), 'moss'), changed(rerun, {}, { moss: { story: { shades: [shade(1, 12, 10, { fellBy: 'A' })] } } }), report({ fell: true }), 'b')], [ask('damage', 'b', ['moss', 1], 12)]);
  return cases;
}

// ---------------------------------------------------------------- gear and pick, by hand

function gearCases(){
  const cases = [], add = (...x) => cases.push(steps(...x)), all = [LR, 'moss', 'fen', 'bare'];
  const G = (fn, of, args, is, books = all) => Object.assign(ask(fn, of, args, is), { books });
  const fell = (stage = 1) => shade(stage, 12, 12, { fellBy: 'X' });

  const scene = game({ gameId: 'g1', active: ['moss', 5], hero: [['head', 'moss:helm', 20]] }, pack(LR, {}),
    pack('moss', { walked: 1, open: { scene: 'm2', kind: 'road', seed: '5', answered: false }, shades: [fell()] }, { gear: [['helm', 'might', 1, 20, 0]] }));
  const left = ['moss', 1, ['shield', 'staff', 'shawl']];
  add('uninstall-install', 'scene open, pick waits, gear worn', 'Off: nothing of the pack is shown or worn, nothing is lost. Offer: helm is owned; ranks of g1:1:moss:ID: shield 5828, staff 61b1, shawl eb61, all of other slots.', { a: scene },
    [act('uninstall', 'a', 'moss', 60, 'b'), install('b', 'moss', 70, 'c')],
    [G('canPlay', 'a', ['moss'], 'ok'), G('waitingPick', 'a', [], left), G('gearBonus', 'a', ['might'], 1), G('worn', 'a', [], ['', '', 'moss:helm', '']),
      G('canPlay', 'b', ['moss'], 'off'), G('waitingPick', 'b', [], null), G('gearBonus', 'b', ['might'], 0), G('worn', 'b', [], ['', '', '', '']), ask('activeNow', 'b', [], ''),
      ask('pack', 'c', ['moss', 'on'], [1, 70]), ask('sameBut', 'c', ['a', ['packs', 1, 1, 'on']], true), ask('activeNow', 'c', [], 'moss'),
      G('canPlay', 'c', ['moss'], 'ok'), G('waitingPick', 'c', [], left), G('gearBonus', 'c', ['might'], 1), G('worn', 'c', [], ['', '', 'moss:helm', ''])]);

  const three = game({ gameId: 'g1', hero: [['hand', 'kettle_hammer', 9], ['head', 'moss:helm', 9], ['off', 'moss:shield', 9]] },
    pack(LR, {}, { gear: [['kettle_hammer', 'might', 1, 9, 0]] }), pack('moss', {}, { gear: [['helm', 'might', 1, 9, 0], ['shield', 'might', 1, 9, 0]] }));
  add('gear', 'three +1 from two packs', '1 + 1 + 1 = 3, at most 2 in all. A pack without its book gives nothing: 1 left. The bare id "helm" would be an item of LR, which has none.',
    { a: three, bareId: changed(three, { hero: [['head', 'helm', 9]] }) }, [],
    [G('worn', 'a', [], ['kettle_hammer', 'moss:shield', 'moss:helm', '']), G('gearBonus', 'a', ['might'], 2), G('gearBonus', 'a', ['wit'], 0), G('gearBonus', 'a', ['might'], 1, [LR]), G('worn', 'a', [], ['kettle_hammer', '', '', ''], [LR]),
      G('worn', 'bareId', [], ['', '', '', '']), G('gearBonus', 'bareId', ['might'], 0)]);

  const waits = active => game({ gameId: 'g1', active: [active, 5] }, pack(LR, { shades: [fell()] }), pack('moss', { shades: [fell()] }));
  const lrOffer = [LR, 1, ['margin_book', 'kettle_hammer', 'star_hat']];   // the first offer of gear.json
  add('gear', 'picks wait in LR and moss, moss is active', 'The active story first. Ranks of g1:1:moss:ID: helm 2bf8, shield 5828, staff 61b1, shawl eb61. The pick is put on (free slot) as moss:helm; then LR\'s turn.', { a: waits('moss') },
    [{ op: 'pick', game: 'a', item: 'helm', now: 1000, books: all, to: 'b', gives: changed(waits('moss'), { hero: [['head', 'moss:helm', 1000]] }, { moss: { gear: [['helm', 'might', 1, 1000, 1]] } }) }],
    [G('waitingPick', 'a', [], ['moss', 1, ['helm', 'shield', 'staff']]), G('waitingPick', 'b', [], lrOffer), G('gearBonus', 'b', ['might'], 1)]);
  add('gear', 'the same, LR is active', 'The active story first.', { a: waits(LR) }, [], [G('waitingPick', 'a', [], lrOffer)]);
  const fen = pack('fen', { shades: [fell(4)] });
  add('gear', 'no active story: by id', '"fen" < "lantern-road" < "moss". Stage 4 always has a rare: eel_crown (head); then by rank mist_cloak 155b, reed_hat 6058 (head, taken), lamp 8c6f.',
    { a: game({ gameId: 'g1', active: ['', 5] }, pack(LR, { shades: [fell()] }), pack('moss', { shades: [fell()] }), fen) }, [],
    [G('waitingPick', 'a', [], ['fen', 4, ['eel_crown', 'mist_cloak', 'lamp']]), G('waitingPick', 'a', [], lrOffer, [LR, 'moss'])]);
  add('gear', 'fewer than three left', 'helm and shield are owned, bought (stage 0): what there is, staff 61b1 and shawl eb61.',
    { a: game({ gameId: 'g1', active: ['moss', 5] }, pack(LR, {}), pack('moss', { shades: [fell()] }, { gear: [['helm', 'might', 1, 9, 0], ['shield', 'might', 1, 9, 0]] })) }, [], [G('waitingPick', 'a', [], ['moss', 1, ['staff', 'shawl']])]);
  for (const c of JSON.parse(fs.readFileSync(path.join(fixtures, 'gear.json'), 'utf8')).offer){
    const rows = c.owned.slice().sort().map(id => [id, 'wit', 1, 0, 0]);
    add('gear', 'offer of version 1: ' + c.name, 'Unchanged: the seeds of LR have no prefix. Same list as in gear.json.', { a: game({ gameId: c.gameId }, pack(LR, {}, { gear: rows })) }, [], [G('offer', 'a', [LR, c.stage], c.expect)]);
  }
  add('pick-empty', 'a pack without gear, LR waits behind it', 'The offer of bare is empty, so it does not block LR.', { a: game({ gameId: 'g1', active: ['bare', 5] }, pack(LR, { shades: [fell()] }), pack('bare', { shades: [fell()] })) }, [],
    [G('offer', 'a', ['bare', 1], []), G('waitingPick', 'a', [], lrOffer)]);
  return cases;
}

// ---------------------------------------------------------------- small

function smallCases(){
  const text = '{"v":2,"gameId":"g","epoch":0,"saved":0,"zone":"UTC","startDay":20270120,"comeback":[0,0],"class":["",0,0],"active":["lantern-road",0],"days":[],"strikeFrom":' + H(0) +
    ',"strikes":[],"links":[],"taskLinks":[],"packs":[["lantern-road",{"gen":0,"burnt":0,"on":[1,0],"name":[1,"The Lantern Road",""],"gear":[],"finds":[],"story":{"epoch":0,"run":0,"content":1,"at":0,"dev":"devA",' +
    '"prologueWalked":0,"walked":0,"spent":0,"burnt":0,"skillUsedStage":0,"allyUsedStage":0,"welcome":false,"open":null,"choices":[],"shades":[],"memories":[],"items":[],"words":[]}}]]}';
  const v3 = changed(game({}, pack(LR, {})), { v: 3 });
  return [
    { row: 'small', name: 'version 1 with content 2', why: 'The rule of the v1 parse stays (2.1).', do: 'parse', in: { game: v1({ content: 2 }) }, out: { result: 'newer' } },
    { row: 'small', name: 'version 3', why: 'v > 2 is checked first (2.1).', do: 'parse', in: { game: v3 }, out: { result: 'newer' } },
    { row: 'small', name: 'version 3 with nothing else in order', why: 'Checked first, before damage.', do: 'parse', in: { game: { v: 3 } }, out: { result: 'newer' } },
    { row: 'small', name: 'a new game', why: 'newGame = up of the v1 newGame. story.dev = this device, as in v1. Not started: no key "lantern" in a backup, no Dropbox file.', do: 'newGame', in: { now: NOW, zone: 'UTC', dev: 'devA', gameId: 'g' }, out: { canon: text, started: false } }
  ];
}

// ---------------------------------------------------------------- files

// Every version 2 game in canonical form (2.1), wherever it stands.
function tidy(v){
  if (Array.isArray(v)) return v.map(tidy);
  if (v === null || typeof v !== 'object') return v;
  if (v.v === 2 && v.packs) return JSON.parse(R.canon(v));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)]));
}

function build(){
  const file = (about, cases, more = {}) => '{"about":' + JSON.stringify(about) + ',' + Object.entries(more).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v) + ',\n').join('') +
    '"cases":[\n' + cases.map(c => JSON.stringify(tidy(c))).join(',\n') + '\n]}\n';
  return {
    'packs-up.json': file('up(v1) keeps embers, damage and covered taps of the version 1 games in the other files. See README.md.', upCases()),
    'packs-laws.json': file('SYNC merge: fixed triples for a+b = b+a, (a+b)+c = a+(b+c), a+a = a. See README.md.', lawCases()),
    'packs-steps.json': file('up, merge and the functions install to raise, step by step. See README.md.', upStepCases().concat(mergeCases())),
    'packs-count.json': file('Counting in version 2, made by hand. See README.md.', countCases()),
    'packs-gear.json': file('Gear, picks and uninstall over several packs, made by hand. See README.md.', gearCases(), { books: BOOKS }),
    'packs-small.json': file('Newer games and the new game. See README.md.', smallCases())
  };
}

module.exports = { build, OPS, fixtures };
if (require.main === module){
  for (const [name, text] of Object.entries(build())){
    for (const dir of [fixtures].concat(process.argv[2] || [])) fs.writeFileSync(path.join(dir, name), text);
    console.log(name, JSON.parse(text).cases.length, 'cases', text.length, 'characters');
  }
}
