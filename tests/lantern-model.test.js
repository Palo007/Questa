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

const V = ['', 'grit', 'heart', 'might', 'wit'];
function unique(n, make){
  const rows = new Map();
  for (let i = 0; i < n; i++){ const row = make(); rows.set(row.key, row.value); }
  return [...rows.keys()].sort().map(k => rows.get(k));
}
function randomGame(){
  const g = L.newGame(START, 'UTC', 'd', 'g');
  g.epoch = R(4) ? 0 : 1 + R(2);
  g.startDay = 20260101 + R(4);
  g.strikeFrom = START + R(4);
  g.saved = R(5);
  g.comeback = [R(3), R(3)];
  for (let d = g.startDay; d < g.startDay + 5; d++){
    const n = R(10);
    if (n) g.days.push([d, R(4) ? 0 : 1, unique(n, () => { const t = 't' + R(9); return { key: t, value: [t, V[R(5)]] }; })]);
  }
  const walked = R(Math.min(4, L.earned(g)) + 1);
  Object.assign(g.story, { at: R(4), dev: 'd' + R(3), classId: R(2) ? 'Mage' : null, prologueWalked: R(4), walked: walked,
    spent: walked, open: R(2) ? { scene: 's', kind: 'road', seed: String(R(9)), answered: R(2) === 0 } : null });
  g.strikes = unique(8, () => { const r = [20260101 + R(5), 't' + R(5), R(3), 1 + R(6), 1 + R(3)]; return { key: r.slice(0, 3).join(), value: r }; });
  g.finds = unique(3, () => { const d = 20260101 + R(5); return { key: d, value: [d, 'f' + R(9)] }; });
  g.links = unique(3, () => { const k = 'g' + R(4); return { key: k, value: [k, V[R(5)], R(5)] }; });
  g.taskLinks = unique(3, () => { const k = String(R(12)); return { key: k, value: [k, V[R(5)], R(5)] }; });
  if (R(3) === 0) g[String(R(3))] = R(9);
  const out = L.parse(L.canon(g));
  if (out.result !== 'ok') throw new Error('random game is ' + out.result);
  return out.game;
}

const has = (list, test) => list.some(test);
function lost(from, to){
  return has(from.days, d => !has(to.days, e => e[0] === d[0] && e[1] >= d[1] && d[2].every(t => has(e[2], u => u[0] === t[0])))) ||
    has(from.finds, f => !has(to.finds, e => e[0] === f[0])) ||
    has(from.links.concat(from.taskLinks), l => !has(to.links.concat(to.taskLinks), e => e[0] === l[0] && e[2] >= l[2]));
}
const rowsLost = (from, to) => has(from.strikes, r => !has(to.strikes, e => e[0] === r[0] && e[1] === r[1] && e[2] === r[2] && e[3] >= r[3] && e[4] >= r[4]));

function mergeOrder(){
  const M = (a, b) => L.merge(a, b, 'SYNC'), C = L.canon;
  const stop = Date.now() + 2000;
  let runs = 0;
  for (; runs < 3000 && Date.now() < stop; runs++){
    const a = randomGame(), b = randomGame(), c = randomGame(), ab = M(a, b);
    // At first contact the epoch is the file's, so it is left out of the comparison.
    const first = (x, y) => C(Object.assign(L.merge(x, y, 'FIRST'), { epoch: 0 }));
    note('commutative', C(ab) !== C(M(b, a)) || first(a, b) !== first(b, a));
    note('associative', C(M(ab, c)) !== C(M(a, M(b, c))));
    note('idempotent', C(M(ab, a)) !== C(ab) || C(M(a, a)) !== C(a));
    note('no days, finds or links lost', lost(a, ab) || lost(b, ab));
    note('no strike rows lost at the same epoch', a.epoch === b.epoch && (rowsLost(a, ab) || rowsLost(b, ab)));
    note('no embers lost at the same epoch', a.epoch === b.epoch && L.earned(ab) < Math.max(L.earned(a), L.earned(b)));
    note('never overspent', ab.story.spent > L.earned(ab));
    note('the story is taken whole', ![a.story, b.story].some(s => JSON.stringify(s) === JSON.stringify(ab.story)));
  }
  console.log(runs + ' random triples');
  return report('merge');
}

// ---------------------------------------------------------------- devices, one file, counting

const stages = Array.from({ length: 40 }, (x, i) => ({ number: i + 1, scenes: ['s' + i], shade: true }));

function history(online){
  let T = 1, file = null, ids = 0, replaced = false;
  const cloud = [];
  const mk = n => ({ n: n, g: L.newGame(START, 'UTC', n, 'own-' + n), linked: online, known: null, pend: false, log: [] });
  const D = [mk('a'), mk('b'), mk('c')];
  // Connected: only this device's events count outside the sync step.
  const count = (d, inStep) => {
    const events = d.linked && !inStep ? d.log.filter(e => e.dev === d.n) : d.log;
    d.g = L.count(d.g, { events: events, history: [], now: START + T * DAY / 8, zone: 'UTC', pausedDays: [], pausedNow: false,
      virtueOf: {}, stages: stages, finds: ['f1', 'f2'], random: ['7'], fullLantern: null, fitShade: false }).game;
  };
  const sync = d => {
    if (!d.linked) return;
    for (const e of d.log) if (!cloud.includes(e)) cloud.push(e);
    d.log = cloud.slice();
    if (!file){
      count(d, true);
      d.g.gameId = 'g' + (++ids);
      d.pend = false;
      file = cp(d.g);
      d.known = file.gameId;
      return;
    }
    const first = d.known !== file.gameId, furthest = Math.max(d.g.story.walked, file.story.walked);
    if (first) d.pend = false;
    if (d.pend){
      d.g.epoch = Math.max(d.g.epoch, file.epoch) + 1;
      d.g.gameId = file.gameId;
      d.pend = false;
    } else d.g = L.merge(d.g, file, first ? 'FIRST' : 'SYNC');
    if (first) note('no story progress lost at first contact', d.g.story.walked < furthest);
    count(d, true);
    d.known = file.gameId;
    file = cp(d.g);
  };
  const replace = d => {
    replaced = true;
    const copy = cp(d.g);
    copy.story.walked = R(d.g.story.walked + 1);
    copy.story.at = T;
    copy.story.dev = d.n;
    copy.story.shades = copy.story.shades.filter(s => s.stage <= copy.story.walked + 1);
    copy.strikes = copy.strikes.filter(r => r[2] <= copy.story.walked + 1);
    d.g = L.replaceWith(d.g, copy, START + T * DAY / 8);
    d.pend = d.linked;
    if (!d.linked || !R(2)) return;
    const walked = d.g.story.walked, known = file && d.known === file.gameId;
    sync(d);
    const others = D.filter(x => x !== d && x.linked && x.known === file.gameId && !x.pend);
    others.forEach(sync);
    if (known) note('no Replace undone', file.story.walked !== walked || others.some(x => x.g.story.walked !== walked));
  };
  for (let i = 0; i < 30; i++){
    T++;
    const d = D[R(3)], act = R(8);
    if (online && (act === 4 || act === 5)) continue;
    if (act < 2){
      d.log.push({ uid: 'u' + T, at: START + T * DAY / 8, kind: 'habitTap', task: 't' + R(2), dir: 1, type: 'habit', title: 'T',
        streak: null, value: null, logOnly: false, late: false, dev: d.n });
      count(d, false);
    } else if (act === 2){
      d.g.story.walked++;
      d.g.story.at = T;
      d.g.story.dev = d.n;
    } else if (act === 3){
      if (!d.linked){ d.linked = true; d.known = null; d.pend = false; }
      sync(d);
    } else if (act === 4){
      if (!R(4)){ d.linked = false; d.known = null; d.pend = false; }
    } else if (act === 5){
      if (!R(5)) replace(d);
    } else sync(d);
    if (online){ D.forEach(sync); D.forEach(sync); }
  }
  for (const d of D) if (!d.linked){ d.linked = true; d.known = null; d.pend = false; }
  const furthest = Math.max(...D.map(d => d.g.story.walked), file ? file.story.walked : 0);
  for (let r = 0; r < 3; r++) D.forEach(sync);
  note('all devices end the same', !D.every(d => L.same(d.g, D[0].g)));
  if (replaced) return;
  const g = D[0].g;
  note('no progress lost', g.story.walked < furthest);
  const taps = new Map();
  for (const e of cloud){ const k = L.dayOf(e.at, 'UTC') + ' ' + e.task; taps.set(k, (taps.get(k) || 0) + 1); }
  for (const [k, n] of taps){
    const [day, task] = k.split(' ');
    const rows = g.strikes.filter(r => r[0] === +day && r[1] === task);
    const want = Math.min(3, n);
    note('no tap lost', Math.max(0, ...rows.map(r => r[4])) !== want);
    // Offline a tap can strike in two stages, once for each Shade; online never.
    note('no tap counted twice', rows.some(r => r[3] > want) || (online && rows.reduce((x, r) => x + r[3], 0) !== want));
  }
}

function devices(){
  const stop = Date.now() + 4000;
  let runs = 0;
  for (; runs < 1500 && Date.now() < stop; runs++) history(runs % 2 === 0);
  console.log(runs + ' device histories');
  return report('devices');
}

const failed = mergeOrder() + devices();
process.exit(failed ? 1 : 0);
