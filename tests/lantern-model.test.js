// lantern-model.test.js -- random tests of the story game rules (from the two reference models).
// Run: node tests/lantern-model.test.js [seed]   (also run by node tests/run.js)
const L = require('../lantern.js');

let seed = +(process.argv[2] || 1);
const R = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor(seed / 4294967296 * n); };
const cp = o => JSON.parse(JSON.stringify(o));
const START = Date.UTC(2026, 0, 5, 8), DAY = 86400000;

const bad = {};
const note = (what, wrong) => { bad[what] = (bad[what] || 0) + (wrong ? 1 : 0); };
function report(label){
  let failed = 0;
  for (const k of Object.keys(bad)){
    console.log((bad[k] ? 'FAIL ' : 'PASS ') + label + ': ' + k + (bad[k] ? ' (' + bad[k] + ' times)' : ''));
    failed += bad[k] ? 1 : 0;
    delete bad[k];
  }
  return failed;
}

// ---------------------------------------------------------------- merge order

const LR = L.LANTERN_ROAD, STEP = 1000000;
const V = ['', 'grit', 'heart', 'might', 'wit'];
function unique(n, make){
  const rows = new Map();
  for (let i = 0; i < n; i++){ const row = make(); rows.set(row.key, row.value); }
  return [...rows.keys()].sort().map(k => rows.get(k));
}
const linkRows = key => unique(3, () => { const k = key(); return { key: k, value: [k, V[R(5)], R(5)] }; });
const FRESH = L.newGame(START, 'UTC', 'd', 'g');   // made once, it is slow
function randomPack(id){
  const gen = R(3) ? 0 : 1 + R(2), walked = R(4);
  return [id, { gen: gen, burnt: R(3), on: [R(2), R(4)], name: [R(3), 'n' + R(2), ''],
    gear: unique(3, () => { const k = 'i' + R(4); return { key: k, value: [k, V[1 + R(4)], 1 + R(2), R(4), R(3)] }; }),
    finds: unique(3, () => { const d = 20260101 + R(5); return { key: d, value: [d, 'f' + R(9)] }; }),
    story: R(4) === 0 ? null : Object.assign(cp(FRESH.packs[0][1].story), { dev: 'd' + R(3), epoch: R(3), run: gen * STEP + R(2),
      at: R(4), prologueWalked: R(4), walked: walked, spent: walked, burnt: R(3),
      open: R(2) ? { scene: 's', kind: 'road', seed: String(R(9)), answered: R(2) === 0 } : null,
      shades: unique(2, () => { const n = R(3); return { key: n, value: { stage: n, health: 9, carried: R(3), vow: null, fellBy: R(3) ? null : 'T' } }; }) }) }];
}
function randomGame(){
  const g = cp(FRESH);
  g.epoch = R(4) ? 0 : 1 + R(2);
  g.startDay = 20260101 + R(4);
  g.strikeFrom = START + R(4);
  g.saved = R(5);
  g.comeback = [R(3), R(3)];
  g.class = R(2) ? ['Mage', R(3), R(3)] : ['', 0, R(3)];
  // "constructor" is a legal id and must be nothing special.
  g.packs = ['constructor', LR, 'moss'].filter(() => R(4)).map(randomPack);
  g.active = [['', LR, 'moss', 'constructor'][R(4)], R(3)];
  for (let d = g.startDay; d < g.startDay + 5; d++){
    const n = R(10);
    if (n) g.days.push([d, R(4) ? 0 : 1, unique(n, () => { const t = 't' + R(9); return { key: t, value: [t, V[R(5)]] }; })]);
  }
  g.strikes = unique(8, () => { const r = [20260101 + R(5), 't' + R(5)]; return { key: r.join(), value: r.concat([
    Array.from({ length: R(4) }, () => [R(4), L.ref([LR, 'moss'][R(2)], R(3)), R(3) - 1])]) }; });
  g.links = linkRows(() => 'g' + R(4));
  g.taskLinks = linkRows(() => String(R(12)));
  g.hero = linkRows(() => 'h' + R(4));
  if (R(3) === 0) g[String(R(3))] = R(9);
  if (R(3) === 0 && g.packs.length) g.packs[0][1][String(R(3))] = R(9);
  const out = L.parse(L.canon(g));
  if (out.result !== 'ok') throw new Error('random game is ' + out.result);
  return out.game;
}

const has = (list, test) => list.some(test);
function lost(from, to){
  return has(from.days, d => !has(to.days, e => e[0] === d[0] && e[1] >= d[1] && d[2].every(t => has(e[2], u => u[0] === t[0])))) ||
    ['links', 'taskLinks', 'hero'].some(k => has(from[k], l => !has(to[k], e => e[0] === l[0] && e[2] >= l[2])));
}
const hitsLost = (from, to) => has(from.strikes, r => !has(to.strikes, e => e[0] === r[0] && e[1] === r[1] && r[2].every((h, i) => i < e[2].length && e[2][i][0] >= h[0])));
// Gear and finds of a pack stay unless the other side has forgotten it since.
const thingsLost = (from, to) => has(from.packs, ([id, p]) => { const q = L.packOf(to, id); return !q || q.gen < p.gen || q.gen === p.gen &&
  (has(p.gear, r => !has(q.gear, e => e[0] === r[0] && e[2] >= r[2] && e[4] >= r[4])) || has(p.finds, f => !has(q.finds, e => e[0] === f[0]))); });
const storyMixed = (a, b, ab) => has(ab.packs, ([id, p]) => p.story !== null &&
  ![a, b].some(g => { const q = L.packOf(g, id); return q && q.gen === p.gen && JSON.stringify(q.story) === JSON.stringify(p.story); }));

function mergeOrder(){
  const M = (a, b) => L.merge(a, b, 'SYNC'), C = L.canon;
  let runs = 0;
  for (; runs < 400; runs++){
    const a = randomGame(), b = randomGame(), c = randomGame(), ab = M(a, b);
    // At first contact the epoch is the file's, so it is left out of the comparison.
    const first = (x, y) => C(Object.assign(L.merge(x, y, 'FIRST'), { epoch: 0 }));
    note('commutative', C(ab) !== C(M(b, a)) || first(a, b) !== first(b, a));
    note('associative', C(M(ab, c)) !== C(M(a, M(b, c))));
    note('idempotent', C(M(ab, a)) !== C(ab) || C(M(ab, b)) !== C(ab) || C(M(a, a)) !== C(a));
    note('no days, links or looks lost', lost(a, ab) || lost(b, ab));
    note('no gear or finds lost in a gen', thingsLost(a, ab) || thingsLost(b, ab));
    note('no hits lost at the same epoch', a.epoch === b.epoch && (hitsLost(a, ab) || hitsLost(b, ab)));
    note('no embers lost at the same epoch', a.epoch === b.epoch && L.earned(ab) < Math.max(L.earned(a), L.earned(b)));
    note('each story is taken whole', storyMixed(a, b, ab));
    const other = Object.assign({}, b, { gameId: 'h' });
    note('every merge gives a valid game', [ab, L.merge(a, b, 'IMPORT'), L.merge(a, other, 'IMPORT'), L.merge(a, other, 'FIRST'),
      L.replaceGame(a, b, START), L.raise(a, b)].some(g => L.parse(C(g)).result !== 'ok' || C(L.parse(C(g)).game) !== C(g)));
  }
  console.log(runs + ' random triples');
  return report('merge');
}

// ---------------------------------------------------------------- devices, one file, counting

const IDS = [LR, 'moss', 'fen'];
let fallen = 0, finds = 0;   // so that a run in which nothing happens is seen

// The real count: habit taps of one strike each, a book of 40 stages with one scene and a Shade each, small finds.
const STAGES = Array.from({ length: 40 }, (x, i) => ({ number: i + 1, scenes: ['s' + (i + 1)], shade: true }));
function countTaps(game, events, now){
  const active = L.activePack(game);
  return L.count(game, { events: events.map(e => ({ uid: e.task + e.at, at: e.at, kind: 'habitTap', task: e.task, dir: 1, type: null, title: e.task,
    streak: null, value: null, logOnly: false, late: false })), history: [], now: now, zone: 'UTC', pausedDays: [], pausedNow: false, virtueOf: {},
    stages: active ? STAGES : null, finds: active ? ['x', 'y'] : null, random: ['' + R(1000)], fullLantern: null, fitShade: false }).game;
}
// Damage of all Shades. What a Shade took over from the one before (its excess, at most half the new health) is not counted twice.
function allDamage(g){
  let n = 0;
  for (const [id, p] of g.packs) (p.story ? p.story.shades : []).forEach((x, i, all) => {
    const over = i ? Math.max(0, L.damage(g, id, all[i - 1].stage) - all[i - 1].health) : 0;
    n += L.damage(g, id, x.stage) - Math.min(x.carried, over, Math.floor(x.health / 2));
  });
  return n;
}
const furthest = (games, id) => Math.max(0, ...games.map(g => g && L.storyOf(g, id)).filter(Boolean).map(s => s.walked));

// kind: 'online' = everybody syncs after each act; 'offline'; 'acts' = also restart, forget, Replace, force push, a deleted file.
function history(kind){
  const online = kind === 'online', acts = kind === 'acts';
  let T = 1, file = null, marks = [], ids = 0, tapped = 0, twice = false;
  const cloud = [], backups = [];
  const mk = n => ({ n: n, g: L.newGame(START, 'UTC', n, 'own-' + n), linked: online, known: '', pending: null, log: [] });
  const D = [mk('a'), mk('b'), mk('c')];
  const now = () => START + T * DAY / 8;
  // Connected: only this device's events count outside the sync step.
  const count = (d, inStep) => {
    d.g = countTaps(d.g, d.linked && !inStep ? d.log.filter(e => e.dev === d.n) : d.log, now());
    if (!twice) note('never more damage than taps', allDamage(d.g) > tapped);
  };
  // The sync step of CONTRACT-PACKAGES 2.7.
  const sync = d => {
    if (!d.linked) return;
    for (const e of d.log) if (!cloud.includes(e)) cloud.push(e);
    d.log = cloud.slice();
    if (file){
      const first = d.known === '', remade = !first && d.known !== file.gameId, own = cp(d.g);
      if (first || !remade && marks.includes(d.pending)) d.pending = null;
      d.known = file.gameId;
      if (remade) d.g.gameId = file.gameId;
      // By 2.3, not related: the story that wins at a first contact gets a new run with its damage inside when the other's run is
      // greater. A tap that another device has struck elsewhere can then stand in both.
      if (first && own.packs.some(([id, p]) => { const q = L.packOf(file, id); return q && (q.gen !== p.gen || p.story && q.story && q.story.run !== p.story.run); })) twice = true;
      d.g = L.merge(d.pending ? L.raise(d.g, file) : d.g, file, first ? 'FIRST' : 'SYNC');
      for (const [id, p] of own.packs){
        const q = L.packOf(d.g, id), theirs = L.packOf(file, id);
        if (d.pending) note('no Replace or force push undone', p.story && (!q.story || q.story.walked !== p.story.walked || q.story.spent !== p.story.spent));
        else {
          note('nothing forgotten comes back', !first && p.gen > 0 && !p.story && q.story && theirs.gen < p.gen);
          if (first && !acts) note('no story progress lost at first contact', furthest([d.g], id) < furthest([own, file], id));
        }
      }
    } else {
      d.g.gameId = d.known = 'g' + (++ids);
      marks = [];
    }
    count(d, true);
    if (d.pending) marks = [d.pending].concat(marks).slice(0, 10);
    d.pending = null;
    file = cp(d.g);
  };
  for (let i = 0; i < 30; i++){
    T++;
    const d = D[R(3)], act = R(acts ? 16 : 11), id = IDS[R(3)], story = L.storyOf(d.g, id);
    if (act < 3){
      const n = 1 + R(4), task = 't' + R(3);   // enough taps for finds and fallen Shades
      for (let k = 0; k < n; k++) d.log.push({ at: now() + k, task: task, dev: d.n });
      tapped += n;
      count(d, false);
    } else if (act < 5){
      if (story && L.packOf(d.g, id).on[0]){ Object.assign(story, { walked: story.walked + 1, at: Math.max(T, story.at + 1), dev: d.n, spent: story.spent + R(2) }); count(d, false); }
    } else if (act === 5){
      if (!d.linked){ d.linked = true; d.known = ''; d.pending = null; }
      sync(d);
    } else if (act === 6){
      if (!online && !R(4)){ d.linked = false; d.known = ''; d.pending = null; }
    } else if (act === 7) d.g = L.install(d.g, id, 1 + R(2), id, '', 1, now());
    else if (act === 8) d.g = L.activate(d.g, id, now());
    else if (act === 9) d.g = L.uninstall(d.g, id, now());
    else if (act === 11) d.g = L.restartStory(d.g, id, now());
    else if (act === 12){ if (R(2)) d.g = L.forget(d.g, id, now()); }
    else if (act === 13) backups.push(cp(d.g));
    else if (act === 14){
      if (backups.length && R(2)){
        d.g = L.replaceGame(d.g, backups[R(backups.length)], now());
        // Accepted (CONTRACT 3): a Replace while a device is not connected can count taps of those days again.
        if (D.some(x => x.known === '')) twice = true;
      }
      if (d.known) d.pending = 'p' + T;   // else only a force push
      count(d, false);
    } else if (act === 15 && !R(3)) file = null;
    else sync(d);
    if (online){ D.forEach(sync); D.forEach(sync); }
  }
  for (const d of D) if (!d.linked){ d.linked = true; d.known = ''; d.pending = null; }
  const before = IDS.map(id => furthest(D.map(d => d.g).concat(file), id));
  for (let r = 0; r < 4; r++) D.forEach(sync);
  note('all devices end the same', !D.every(d => L.same(d.g, D[0].g)));
  note('the end is a valid game', L.parse(L.canon(D[0].g)).result !== 'ok');
  const g = D[0].g, again = countTaps(cp(g), D[0].log, now());
  note('counting again changes nothing', !L.same(again, g));
  for (const [, p] of g.packs){ fallen += p.story ? p.story.shades.filter(x => x.fellBy !== null).length : 0; finds += p.finds.length; }
  if (acts) return;
  note('no progress lost', IDS.some((id, i) => furthest([g], id) < before[i]));
  const taps = new Map();
  for (const e of cloud){ const k = L.dayOf(e.at, 'UTC') + ' ' + e.task; taps.set(k, (taps.get(k) || 0) + 1); }
  for (const [k, n] of taps){
    const [day, task] = k.split(' '), rows = g.strikes.filter(r => r[0] === +day && r[1] === task);
    note('no tap lost and none counted twice', rows.length !== 1 || rows[0][2].length !== Math.min(3, n) || rows[0][2].some(h => h[0] !== 1));
  }
}

function devices(){
  const kinds = ['online', 'offline', 'acts', 'acts'];
  let runs = 0;
  for (; runs < 600; runs++) history(kinds[runs % 4]);
  note('Shades fall and things are found', !fallen || !finds);
  console.log(runs + ' device histories with the real count, ' + fallen + ' fallen Shades and ' + finds + ' finds at their ends');
  return report('devices');
}

const failed = mergeOrder() + devices();
process.exit(failed ? 1 : 0);
