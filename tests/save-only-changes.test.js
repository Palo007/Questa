// save-only-changes.test.js -- looking around is no change: leaving (F109), scrolling and
// switching screens (F111) neither store S nor ask for a sync; the screen and the scroll
// position are kept in a key of their own.
const { open, profile, task, check, run, wait } = require('./_app-sandbox.js');
const KEY = 'questa.save.v1';
const start = async p => { const timers = [], t = open(p, null, { setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; } }); await wait(30);
  t.scroll = y => { t.sb.scrollY = y; t.listeners.win.scroll.forEach(f => f()); timers.filter(x => x.ms === 400).forEach(x => x.f()); }; return t; };
const vis = (t, h) => { const d = t.sb.document; d.visibilityState = h ? 'hidden' : 'visible'; d.hidden = h; t.listeners.doc.visibilitychange.forEach(f => f()); };
const leave = async t => { vis(t, true); await wait(30); vis(t, false); t.off.v += 1000; };
const state = t => [t.S.__seq, t.p.ls.get(KEY), t.p.idb.stores.state.m.get('S'), t.snapshots().length];
const same = (a, b) => a.every((x, i) => x === b[i]);
const used = async p => { const t = await start(p); t.S.tasks = [task('a', 'todo', 'a')]; t.S.prefs.lastTab = 'dailies'; t.S.prefs.scroll = { habits: 7 }; t.ev('save()'); await leave(t); return t; };
run([
  ['leaving without an edit', async () => {
    const t = await used(profile()), before = state(t);
    for(let i = 0; i < 3; i++) await leave(t);
    check('nothing is stored, no snapshot', same(before, state(t)), [before[0], before[3], t.S.__seq, t.snapshots().length]);
    t.ev('S.tasks[0].title="b"; save()'); const n = t.S.__seq; await leave(t); await leave(t);
    check('an edit is stored again on leaving, once, with one snapshot', t.S.__seq === n + 1 && t.snapshots().length === before[3] + 1, [n, t.S.__seq, t.snapshots().length]);
  }],
  ['an edit before the page is closed', async () => {
    const t = await used(profile());
    t.ev('S.tasks[0].title="c"; save()'); t.p.ls.delete(KEY);   // the browser had not written it yet
    vis(t, true);
    check('is written again at once', JSON.parse(t.p.ls.get(KEY) || '{"tasks":[{}]}').tasks[0].title === 'c');
  }],
  ['screens and scrolling', async () => {
    const p = profile(), t = await used(p), before = state(t);
    t.ev('switchTab("todos")'); t.scroll(120); t.ev('switchTab("rewards")'); t.scroll(30); t.ev('switchTab("todos")'); await wait(20);
    check('do not store the state', same(before, state(t)) && t.ev('IS_DIRTY') === false, [before[0], t.S.__seq]);
    const n = await start(p); let y = null;
    check('the next start opens the last screen', n.ev('TAB') === 'todos', n.ev('TAB'));
    n.sb.requestAnimationFrame = f => { f(); return 0; }; n.sb.scrollTo = (x, v) => { y = v; }; n.ev('restoreScroll()');
    check('at its position', y === 120, y);
  }],
  ['the first start after the update', async () => {
    const p = profile(); await used(p); p.ls.delete('questa.view.v1');
    const t = await start(p);
    check('takes screen and positions from the old place', t.ev('TAB') === 'dailies' && t.ev('_view.scroll.habits') === 7, [t.ev('TAB'), t.ev('_view')]);
    p.ls.set('questa.view.v1', '{bad'); check('a damaged entry does no harm', (await start(p)).ev('TAB') === 'dailies');
  }],
  ['Reset everything', async () => {
    const p = profile(), t = await used(p); t.ev('switchTab("todos")'); t.ev('resetEverything()'); await wait(60);
    check('clears the entry too', !p.ls.has('questa.view.v1') && t.S.tasks.length === 0, [p.ls.get('questa.view.v1'), t.S.tasks.length]);
  }],
]);
