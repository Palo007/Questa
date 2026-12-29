// The Lantern Road in the app: header entry, chip, settings row, midnight reload.
const fs = require('fs'), path = require('path');
const { open, profile, cloud, wait, check, run } = require('./_app-sandbox.js');
const L = require('../lantern.js');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'lantern', 'backup-with-game.json'), 'utf8'));
const GAME = L.parseFile(fixture.lantern).game;
const LR = L.LANTERN_ROAD, lr = g => L.storyOf(g, LR);

// An element that remembers its attributes.
function real(el){
  const at = {};
  el.setAttribute = (n, v) => { at[n] = String(v); };
  el.getAttribute = n => n in at ? at[n] : null;
  el.removeAttribute = n => { delete at[n]; };
  el.at = at;
  return el;
}
async function start(opt){
  const A = open(profile(), cloud(), Object.assign({ lantern: true, id: 'dev-a', enabled: false }, opt));
  A.ui = { host: null, opened: 0, drafts: false, isUp: false };
  A.sb.LanternUI = { use: h => { A.ui.host = h; }, open: page => { A.ui.opened++; A.ui.page = page; }, isOpen: () => A.ui.isUp, lang: () => 'en', screen: () => undefined, hasDrafts: () => A.ui.drafts,
    count: (n, one) => n + ' ' + one + (n === 1 ? '' : 's'),
    wordsOf: id => id === 'moss' ? { opponent: 'sleeper', road: 'stair' } : { opponent: 'Shade', road: 'road' },
    tr: (text, values, id) => A.sb.LanternUI.trn(text, text, values, id),
    trn: (one, other, values, id) => ((values || {}).n === 1 ? one : other).replace(/\{(\w+)\}/g, (all, k) => {
      if (values && k in values) return values[k];
      const words = A.sb.LanternUI.wordsOf(id);
      return words[k]; }) };
  A.avatar = real(A.el('avatarFace'));
  A.packs = [];
  if (opt && opt.packStore) A.sb.LanternPackStore = { start(){}, onChange: f => { A.packs.push(f); } };
  A.ev('lanternStart()');
  await wait(150);   // the story of twelve stages is read here, also on a loaded phone
  return A;
}
async function seed(A, game){
  A.sb.__g = JSON.stringify(game);
  await A.ev('LanternStore.change(() => ({ game: JSON.parse(__g), replaceBroken: true }))');
  await wait(20);
}
const spy = A => A.ev('var __n = []; const __c = LanternStore.countNow; LanternStore.countNow = o => { __n.push(!!(o && o.full)); return __c(o); }; __n');
const show = (A, id, on) => { A.el(id).classList.contains = () => on; };

run([
  ['default', async () => {
    const A = await start({ lanternDefault: true });
    check('D1 the switch is on until it is turned off, as on Android', A.ev('lanternOn()') === true);
  }],
  ['off', async () => {
    const A = await start();
    const asked = [];
    A.sb.fetch = f => { asked.push(f); return Promise.reject(new Error('no')); };
    const counts = spy(A);
    await seed(A, GAME);
    A.ev('renderStats(); lanternSoon(); lanternFall(); lanternStart()');
    await wait(30);
    check('O1 no request', asked.length === 0, asked);
    check('O2 no count', counts.length === 0 && !A.ev('_lanternTimer'), counts);
    check('O3 the header is as it was', Object.keys(A.avatar.at).length === 0, A.avatar.at);
    A.ev('lanternShow()');
    check('O4 the game cannot be opened', A.ui.opened === 0);
    check('O5 the row shows only the switch', A.ev('lanternMore()') === '' && !/ checked /.test(A.ev('lanternRow()')));
  }],
  ['invitation', async () => {
    const A = await start({ lantern: 'on' });
    const strip = A.el('lanternInvite');
    const seen = () => { A.ev('renderStats()'); return !strip.hidden && /Your tasks can light a road/.test(strip.innerHTML); };
    A.ev("TAB = 'habits'");
    check('I1 without a game the task screen invites', seen() && /lanternShow\(\)/.test(strip.innerHTML), strip.innerHTML);
    A.ev("TAB = 'analytics'");
    check('I2 only above the tasks', !seen());
    A.ev("TAB = 'dailies'");
    check('I3 and there again', seen());
    const begun = lr(GAME), blank = JSON.parse(JSON.stringify(GAME));
    blank.class = ['', 0];
    Object.assign(lr(blank), { open: null, prologueWalked: 0, walked: 0 });
    const got = g => ({ status: 'ok', game: g, local: {} });
    const unread = g => { A.sb.__got = got(g); return A.ev('lanternUnread(__got)'); };
    check('I4 a game before its first scene still invites', unread(blank) === true);
    const second = JSON.parse(JSON.stringify(blank)); lr(second).prologueWalked = 1;
    check('I5 not after the first scene', unread(second) === false);
    check('I6 a broken game does not invite', A.ev("lanternUnread({ status: 'broken', local: {} })") === false);
    await seed(A, GAME);
    check('I7 gone once the story has begun', begun && !seen());

    const B = await start({ lantern: 'on' });
    B.ev("TAB = 'todos'; renderStats()");
    check('I8 shown before it is closed', !B.el('lanternInvite').hidden);
    B.ev('lanternNoInvite()');
    await B.ev('lanternBadge()');
    B.ev('renderStats()');
    check('I9 closed, it stays closed', B.el('lanternInvite').hidden === true);
    const C = await start();
    C.ev("TAB = 'habits'; renderStats()");
    check('I10 with the game off there is none', C.el('lanternInvite').hidden === true);
  }],
  ['hero', async () => {
    const A = await start({ lantern: 'on', packStore: true });
    const face = () => A.avatar._hero ? A.avatar.innerHTML : A.avatar.textContent;
    let answer = async g => '<svg>' + (g.hero.find(r => r[0] === 'face') || ['', '1'])[1] + '</svg>';
    A.sb.LanternUI.portrait = g => answer(g);
    A.ev("S.char.faceImg = ''; S.char.face = 'WIZ'; renderStats()");
    check('F1 without a game the emoji is shown', face() === 'WIZ', face());
    await seed(A, GAME);
    check('F2 the hero takes its place', face() === '<svg>1</svg>', face());
    await seed(A, Object.assign({}, GAME, { hero: [['face', '6', 1000]] }));
    check('F3 a new look is drawn at once', face() === '<svg>6</svg>', face());
    A.ev('renderStats()');
    check('F4 it stays when the numbers are drawn again', face() === '<svg>6</svg>', face());
    A.ev("S.char.faceImg = 'data:image/png;base64,AA=='; renderStats(); lanternDraw()");
    check('F5 an uploaded picture goes first', face() === '' && /AA==/.test(A.avatar.style.backgroundImage), face());
    A.ev("S.char.faceImg = ''; renderStats()");
    check('F6 without the picture the hero is back', face() === '<svg>6</svg>' && A.avatar.style.backgroundImage === '', face());
    answer = async () => '<svg>hat</svg>';
    A.packs.forEach(f => f());
    await wait(30);
    check('F10 new files of a package draw the hero again', face() === '<svg>hat</svg>', face());
    const ends = [];
    answer = () => new Promise(done => ends.push(done));
    A.ev('lanternBadge(); lanternBadge()');
    await wait(30);
    ends[1]('<svg>new</svg>'); ends[0]('<svg>old</svg>');
    await wait(10);
    check('F7 an older drawing that ends later is dropped', ends.length === 2 && face() === '<svg>new</svg>', face());
    A.ev('var __on = lanternOn; lanternOn = function(){ return false; }; lanternDraw()');
    check('F8 with the game off the emoji is back', face() === 'WIZ', face());
    A.ev('lanternOn = __on; lanternDraw()');
    check('F9 and the hero with the game on', face() === '<svg>new</svg>', face());
  }],
  ['header', async () => {
    const A = await start({ lantern: 'on' });
    check('H1 the game gets its host', A.ui.host && ['events', 'tasks', 'tags', 'pause', 'now', 'dev', 'zone', 'toast', 'setClass'].every(k => typeof A.ui.host[k] === 'function'));
    const spent = await A.ev(`(async () => {
      const host = lanternHost(), item = { cost: 40, title: 'Star Hat', effect: 'Gear for the Lantern Road' };
      const log = [], keep = logEvent;
      logEvent = e => log.push(e);
      S.char.gold = 50;
      const out = [await host.spend(item, async () => false), host.gold(),
        await host.spend(item, async () => { throw new Error('x'); }), host.gold(), log.length,
        await host.spend(item, async () => true), host.gold(), log[0].kind, log[0].cost,
        await host.spend(item, async () => true), host.gold(), log.length];
      logEvent = keep;
      return JSON.stringify(out);
    })()`);
    check('H3 gear is paid like a potion and the gold comes back when it is not written',
      spent === JSON.stringify(['failed', 50, 'failed', 50, 0, 'done', 10, 'purchase', 40, 'short', 10, 1]), spent);
    A.ui.host.toast('hello');
    check('H2 with the toast of the app', A.said(/toast: hello/), A.D);
    await seed(A, GAME);
    A.ev('renderStats()');
    const n = L.balance(GAME);
    check('H3 the avatar is a named button', A.avatar.at.role === 'button' && A.avatar.at.tabindex === '0' && A.avatar.at.onclick === "lanternShow('gear')" &&
      A.avatar.at['aria-label'].startsWith('Open The Lantern Road') && (n === 0 || A.avatar.at['aria-label'].includes(n + ' spark')), [n, A.avatar.at]);
    A.ev('setLantern(false)');
    check('H4 switched off, the attributes are gone', Object.keys(A.avatar.at).length === 0, A.avatar.at);
    check('H5 and the game is kept', (await A.ev('LanternStore.read()')).status === 'ok');
    const counts = spy(A);
    await A.ev('setLantern(true)');
    check('H6 switched on, everything is counted', counts.join() === 'true', counts);
  }],
  ['a fall while the clock is behind the last played one', async () => {
    const A = await start({ lantern: 'on' });
    const g = L.parseFile(fixture.lantern).game, ahead = Date.now() + 36e5;
    g.comeback = [ahead, ahead];
    await seed(A, g);
    A.ev('lanternFall()'); await wait(40);
    check('F1 the comeback still waits', (await A.ev('LanternStore.read()')).game.comeback.join() === [ahead + 1, ahead].join());
  }],
  ['open over a window', async () => {
    const A = await start({ lantern: 'on' });
    let back = 0;
    A.sb.history.back = () => { back++; };
    show(A, 'scrim', true);
    A.sb.closeSheet = () => show(A, 'scrim', false);
    A.ev('_layerPushed = true; lanternShow()');
    check('W1 the window is closed and the game waits for the step back', back === 1 && A.ui.opened === 0, [back, A.ui.opened]);
    (A.listeners.win.popstate || []).slice().forEach(f => f({ state: null }));
    check('W2 then it opens, once', A.ui.opened === 1, A.ui.opened);
  }],
  ['the avatar opens the gear page', async () => {
    const A = await start({ lantern: 'on' });
    A.ev('renderStats()');
    A.ev(A.avatar.at.onclick);
    check('A1 from the header: the gear page', A.ui.opened === 1 && A.ui.page === 'gear', A.ui);
    A.ev('lanternShow()');
    check('A2 from elsewhere: the page as before', A.ui.opened === 2 && A.ui.page === undefined, A.ui);
    A.sb.history.back = () => {};
    show(A, 'scrim', true);
    A.sb.closeSheet = () => show(A, 'scrim', false);
    A.ev('_layerPushed = true');
    A.ev(A.avatar.at.onclick);
    (A.listeners.win.popstate || []).slice().forEach(f => f({ state: null }));
    check('A3 over a window: still the gear page', A.ui.opened === 3 && A.ui.page === 'gear', A.ui);
  }],
  ['chip', async () => {
    const A = await start({ lantern: 'on' });
    await seed(A, GAME);
    const text = (r, book) => { A.sb.__r = r; A.sb.__b = book; return A.ev('(async () => { const g = await LanternStore.read(); return lanternChipText(__r, g, g, __b ? await lanternBooks() : null); })()'); };
    check('C1 embers and a find', await text({ embers: 2, strikes: 0, find: true }) === '+2 sparks\nA find on the road');
    check('C2 nothing to say', await text({ embers: 0, strikes: 0 }) === '');
    const shade = A.ev('LanternStory.view')(GAME, await A.ev('lanternBooks()'), [], [], Date.now(), 'UTC').shade;
    if(shade){
      const said = await text({ embers: 0, strikes: 1, fullLantern: true }, true);
      check('C3 a strike names the Shade and its health', said.startsWith('All dailies done! 1 strike') && said.includes(shade.name), said);
    } else check('C3 the fixture stands before a Shade', false);
    // A second package: its own Shade is named, and without its files none is.
    const S = A.ev('LanternStory'), moss = S.makeBook([{ finds: [], stages: [{ number: 1, title: 'M', scenes: ['m1', 'm2'] }],
      shades: [{ stage: 1, name: 'The Moss Shade', arrives: 'a', falls: 'f' }], scenes: ['m1', 'm2'].map(id => ({ id: id, title: id, text: id, choices: [] })) }], 1);
    const g = L.activate(L.install(GAME, 'moss', 1, 'Moss', '', 1, GAME.saved + 1), 'moss', GAME.saved + 2);
    Object.assign(L.storyOf(g, 'moss'), { prologueWalked: 1, shades: [{ stage: 1, health: 20, carried: 0, vow: null, fellBy: null }] });
    await seed(A, g);
    A.sb.__moss = { moss: moss };
    A.ev('LanternStore.usePacks({ books: () => __moss, ready: async () => {} })');
    const named = await text({ embers: 0, strikes: 2 }, true);
    check('C6 the Shade of the active package', named.includes('The Moss Shade'), named);
    const words = await text({ embers: 2, strikes: 0, find: true }, true);
    check('C8 in the words of that story', words === '+2 sparks\nA find on the stair', words);
    A.sb.__moss = {};
    const bare = await text({ embers: 3, strikes: 2 }, true);
    check('C7 without its files only the embers', bare === '+3 sparks', bare);
    A.ev('LanternStore.usePacks({ books: () => ({}), ready: async () => {} })');
    await seed(A, GAME);
    A.ev('LanternStore.countNow = async () => ({ embers: 1, strikes: 0 }); lanternQuick()');
    await wait(40);
    check('C4 the quick count shows it', A.el('lanternChip').textContent === '+1 spark', A.el('lanternChip').textContent);
    A.el('lanternChip').textContent = '';
    A.ui.isUp = true;
    A.ev('lanternQuick()');
    await wait(40);
    check('C5 not over the open game', A.el('lanternChip').textContent === '');
  }],
  ['settings row', async () => {
    const A = await start({ lantern: 'on' });
    await seed(A, GAME);
    check('S1 a named switch and Open', /aria-label="The Lantern Road" checked/.test(A.ev('lanternRow()')) && />Open</.test(A.ev('lanternMore()')));
    await A.ev('LanternStore.change(h => { h.local.lastError = "Dropbox <full>"; return h; })');
    await A.ev('lanternBadge()');
    check('S2 the last error, escaped', A.ev('lanternMore()').includes('Dropbox &lt;full'));
    await A.ev('LanternStore.change(h => { h.local.continued = true; return h; })');
    show(A, 'scrim', true);
    await A.ev('lanternBadge()');
    await wait(20);
    check('S3 the other device is named', /continued on another device/.test(A.ev('lanternMore()')));
    check('S4 and the mark is used up', !(await A.ev('LanternStore.read()')).local.continued);
    show(A, 'scrim', false);
    A.ev('lanternRow()');
    check('S5 said once', !/continued on another device/.test(A.ev('lanternMore()')));
    A.ev('_lanternState = { error: "", newer: true, continued: false }');
    check('S6 a newer game asks for an update', A.ev('lanternMore()').includes('Update Questa to continue the game here'));
  }],
  ['a second fall while the comeback is open and the clock went back', async () => {
    const A = await start({ lantern: 'on' });
    const g = L.parseFile(fixture.lantern).game, ahead = Date.now() + 36e5;
    g.comeback = [ahead, ahead - 10];          // the scene is open and noted `ahead`
    await seed(A, g);
    A.ev('lanternFall()'); await wait(40);
    const c = (await A.ev('LanternStore.read()')).game.comeback;
    // Finishing the open scene marks the noted fall as played (lantern-story.js, "Continue").
    check('F2 the second fall still waits after the first scene', c[0] > Math.max(c[1], ahead), [c, ahead]);
  }],
  ['safety copy in settings', async () => {
    const A = await start({ lantern: 'on' });
    await seed(A, GAME);
    A.ev('lanternRow()');
    await A.ev('lanternBadge()');
    check('C1 no copy: no button', !/safety copy/i.test(A.ev('lanternMore()')));
    const other = Object.assign(JSON.parse(JSON.stringify(GAME)), { saved: GAME.saved - 1000 });
    lr(other).walked = 1;
    A.sb.__o = JSON.stringify(other);
    await A.ev('LanternStore.importGame(JSON.parse(__o), false)');
    await A.ev('lanternBadge()');
    const from = A.ev('new Date(' + GAME.saved + ').toLocaleString()');
    const html = A.ev('lanternMore()');
    check('C2 the line and a named button of 44 px', html.includes('Safety copy of the game from ' + from + ', kept before another game replaced it.') &&
      /<button[^>]*min-height:44px[^>]*aria-label="Go back to the safety copy[^"]*"[^>]*>Go back to the safety copy</.test(html), html);
    A.sb.__answer = () => false;
    await A.ev('lanternGoBack()');
    check('C3 asks first', A.said(new RegExp('confirm: .*Replace the game on this device with the safety copy from .*A copy of the present game is kept first\\.')), A.D);
    check('C4 no: nothing changes', lr((await A.ev('LanternStore.read()')).game).walked === 1);
    A.sb.__answer = () => true;
    await A.ev('lanternGoBack()');
    check('C5 yes: the old story is back', lr((await A.ev('LanternStore.read()')).game).walked === lr(GAME).walked, A.D);
    A.ev('LanternStore.countNow = () => Promise.reject(new Error("full")); LanternStore.restoreSafety = () => Promise.resolve(true)');
    await A.ev('lanternGoBack()');
    check('C6 a failed count after it: told as loaded', A.said(/The game was loaded, but/) && !A.said(/could not be loaded/), A.D);
  }],
  ['the quick count, a tap meanwhile, a new day', async () => {
    const timers = [];
    const A = await start({ lantern: 'on', setTimeout: (f, ms) => { if(ms === 400) timers.push(f); return 0; } });
    A.ev('__n = 0; __go = null; LanternStore.countNow = () => { __n++; return new Promise(r => { __go = () => r({ embers: 0, strikes: 0 }); }); }');
    timers.length = 0; A.ev('_lanternTimer = null; lanternQuick()'); await wait(20);
    A.ev('lanternQuick()');
    A.ev('__go()'); await wait(40);
    timers.splice(0).forEach(f => f()); await wait(20);
    check('T1 a tap during a count is counted after it', A.ev('__n') === 2, A.ev('__n'));
    A.ev('__go && __go()'); await wait(40);
    A.ev('_lanternTimer = null; lanternSoon = () => { __soon = 1; }; __soon = 0; startDay()'); await wait(20);
    check('T2 the start of a day asks for a count', A.ev('__soon') === 1);
  }],
  ['not over a question', async () => {
    for(const id of ['confirmOverlay', 'deathOverlay']){
      const A = await start({ lantern: 'on' });
      show(A, id, true); A.ev('lanternShow()');
      check('W3 not opened over ' + id, A.ui.opened === 0);
    }
  }],
  ['focus back to the way in', async () => {
    const A = await start({ lantern: 'on' });
    let focused = 0;
    A.el('gearBtn').focus = () => { focused++; };
    A.ev('lanternShow()');
    check('F1 from the header the focus is left alone', focused === 0 && A.ui.opened === 1);
    show(A, 'scrim', true);
    A.sb.closeSheet = () => show(A, 'scrim', false);
    let at = null;
    A.sb.LanternUI.open = () => { at = focused; };
    A.sb.history.back = () => {};
    A.ev('_layerPushed = true; lanternShow()');
    (A.listeners.win.popstate || []).slice().forEach(f => f({ state: null }));
    check('F2 from Settings the gear has the focus when the game opens, to get it back', at === 1, at);
  }],
  ['hidden export row', async () => {
    const A = await start({ lantern: 'on' });
    A.ev('_ioBindRows = () => {}; showExportFormatPicker = k => { __k = k; }; countEvents = async () => 0; __k = null');
    A.ev('showExportSectionPicker()');
    check('E5 no game: no row', !/data-iokey="lantern"/.test(A.el('sheet').innerHTML));
    A.el('ioExpGo').onclick();
    check('E6 the export still looks for one', A.ev('__k').includes('lantern'), A.ev('__k'));
  }],
  ['midnight', async () => {
    const A = await start({ lantern: 'on' });
    A.ev('var __days = 0; _startNewDay = () => { __days++; }; _dayRolloverDone = true; _yesterDay = null');
    A.ui.isUp = true; A.ui.drafts = true;
    A.ev('checkDay()');
    check('M1 the new day waits for typed words', A.ev('__days') === 0);
    A.ui.drafts = false;
    A.ev('checkDay()');
    check('M2 without words it starts', A.ev('__days') === 1);
  }]
]);
