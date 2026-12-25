// screens-open-findings.test.js -- the last findings of the screen review: the place in a list after a
// repaint, empty periods in the charts, typing in the Activity search, the avatar, and buttons by keyboard.
const { open, profile, task, check, run, wait } = require('./_app-sandbox.js');
const SRC = require('fs').readFileSync(process.env.QUESTA_APP_JS || __dirname + '/../app.js', 'utf8');
const HTML = require('fs').readFileSync(process.env.QUESTA_INDEX_HTML || __dirname + '/../index.html', 'utf8');
const start = async o => { const t = open(profile(), null, o); await wait(20); t.S.tasks = [task('a', 'todo', 'Buy Milk')]; return t; };
const ms = (y, m, d, h) => new Date(y, m - 1, d, h || 0).getTime();
run([
  ['place in the list', async () => {
    const t = await start(); let to = [], late = [];
    t.sb.requestAnimationFrame = f => { f(); return 0; }; t.sb.scrollTo = (x, y) => { to.push(y); t.sb.scrollY = y; };
    t.sb.__src = require('./_extract').extractFunction(SRC, /^function render\(\)\{/, 'render');
    t.sb.__late = () => new Promise(r => late.push(r));
    t.ev('__render=(0,eval)("("+__src+")");evRenderActivity=()=>__late()');
    const get = t.sb.document.getElementById; let old = null; t.sb.document.getElementById = id => id === 'anEventDetail' ? old : get(id);
    t.ev('_view.scroll={activity:700,todos:50};TAB="activity"'); t.sb.scrollY = 0;
    t.ev('__render()'); check('Activity: no jump before the list is there', to.length === 0, to);
    t.ev('saveScroll()'); check('the short page does not overwrite the place', t.ev('_view.scroll.activity') === 700);
    t.ev('__render()'); late[0](); await wait(5); check('only the newest repaint restores', to.length === 0, to);
    late[1](); await wait(5); check('then it goes to the old place', to.join() === '700', to);
    old = { replaceWith(){} }; t.sb.scrollY = 900; to = []; t.ev('__render()');
    check('a repaint of the same screen stays where the user is', to.join() === '900', to);
    t.ev('TAB="todos";__render()'); check('another tab has its own place', to[1] === 50, to);
  }],
  ['empty periods', async () => {
    const t = await start(); const from = ms(2026, 1, 5), to = ms(2026, 3, 1, 12);
    t.sb.__ev = [ms(2026, 1, 21, 9), ms(2026, 2, 18, 9)].map((ts, i) => ({ id: i + 1, kind: 'habitTap', dir: 1, taskId: 'h', taskType: 'habit', taskTitle: '10 squats', ts }));
    t.sb.__f = from; t.sb.__t = to; let bars = null; t.sb.__bars = r => { bars = r; return ''; };
    t.ev('barsCard=(r)=>__bars(r);anSourceEvents=()=>__ev');
    t.ev('anBucket=(e,g)=>({kind:"cat",rows:g==="month"?[{label:"2026-02",v:3}]:g==="week"?[{label:"2026-01-19",v:1},{label:"2026-02-16",v:2}]:[{label:"Mon",v:1}]})');
    const view = g => { t.ev('renderView({source:"events",group:"' + g + '",chart:"bar"},__f,__t)'); return bars.map(b => b.label + '=' + b.v).join(' '); };
    check('week bars: empty weeks are 0', view('week') === '2026-01-05=0 2026-01-12=0 2026-01-19=1 2026-01-26=0 2026-02-02=0 2026-02-09=0 2026-02-16=2 2026-02-23=0', bars);
    check('month bars: empty months are 0', view('month') === '2026-01=0 2026-02=3 2026-03=0', bars);
    check('other groups are left alone', view('weekday') === 'Mon=1', bars);
    t.ev('anRepsSeries=()=>[{d:localDayKey(__ev[0].ts),v:10}]');
    const b = t.ev('anBreakdown("x",__f,__t,"week")');
    let line = null; t.sb.__line = s => { line = s; return ''; };
    t.ev('svgSpark=(s,c)=>{ if(c) __line(s); return ""; };barsCard=()=>"";anDetailDashboard(__f,__t)');
    check('cumulative: every day of the window has its place', line && line.length === 56 && line[0].d === from && line.reduce((n, s) => n + s.v, 0) === 10, line && line.length);
    check('the breakdown starts with the window', b[0].label === '2026-01-05' && b.length === 8 && b[2].v === 10, b);
  }],
  ['Activity search', async () => {
    const timers = []; const t = await start({ setTimeout: f => timers.push(f) }); let drawn = 0; t.sb.__n = () => { drawn++; };
    t.ev('renderEventDetail=()=>__n();_evWin=[0,1];TAB="activity"'); timers.length = 0;
    t.ev('evSetSearch("a",true);evSetSearch("ab",true)'); check('typing does not redraw for each letter', drawn === 0, drawn);
    timers[timers.length - 1](); check('after a pause it does', drawn === 1, drawn);
    t.ev('evSetSearch("b")'); check('a link searches at once', drawn === 2, drawn);
    check('the field uses the pause', /oninput="evSetSearch\(this\.value,\s*true\)"/.test(SRC));
  }],
  ['settings', async () => {
    const t = await start(); const s = t.sb.__log = []; t.ev('openSettings=()=>__log.push("settings");openOpt=k=>__log.push(k);closeOpt=()=>__log.push("closed");setAutoBackupTiers({daily:true})');
    check('a backup tick leaves its window open', s[s.length - 1] === 'autoBackup' && t.S.prefs.autoBackupEnabled.daily === true, s);
    const face = v => { t.sb.__v = v; t.ev('setCharFace(__v)'); return t.S.char.face; };
    check('avatar: an emoji of several parts stays whole', face('👩🏽‍🚀') === '👩🏽‍🚀', t.S.char.face);
    check('avatar: one emoji, or two letters', face('🐱🐶') === '🐱' && face('abc') === 'ab');
    check('avatar: empty gives the wizard', face(' ') === '🧙');
  }],
  ['debug copy', async () => {
    const t = await start(), made = []; const mk = t.sb.document.createElement;
    t.sb.document.createElement = tag => { const e = mk(tag); e.select = () => {}; made.push(e); return e; };
    t.sb.document.execCommand = () => false; t.sb.navigator.clipboard = { writeText: () => Promise.reject(new Error('no')) };
    t.ev('showSyncDebugOverlay()'); await wait(60);
    const b = made.find(e => e.textContent === 'Copy'); b.onclick(); await wait(5);
    check('a failed copy does not say Copied', /failed/.test(b.textContent), b.textContent);
    t.sb.navigator.clipboard = { writeText: () => Promise.resolve() }; b.onclick(); await wait(5); check('a good one does', b.textContent === 'Copied!', b.textContent);
  }],
  ['subtask order', async () => {
    const t = await start(); const a = t.S.tasks[0]; a.checklist = ['x', 'y'].map(i => ({ id: i, text: i })); a.updatedAt = 5;
    const drop = l => { t.sb.document.querySelectorAll = q => /subitem/.test(q) ? l.map(i => ({ dataset: { idx: String(i) } })) : []; t.ev('commitSubOrder("a")'); };
    drop([0, 1]); check('dropped where it was: the task is not changed', a.updatedAt === 5, a.updatedAt);
    drop([1, 0]); check('a new order is stored', a.updatedAt > 5 && a.checklist[0].id === 'y');
  }],
  ['buttons by keyboard', async () => {
    const t = await start(); t.sb.MouseEvent = function(type){ this.type = type; };
    const card = t.ev('taskCard(S.tasks[0])');
    check('the tick is a check box with a name', /class="check"[^>]*role="checkbox" tabindex="0" aria-checked="false" aria-label="Buy Milk"/.test(card), card);
    check('the title is a button', /class="ttl" role="button" tabindex="0"/.test(card), card);
    check('a quote in the title stays inside the name', /aria-label="&quot;x&quot;"/.test(t.ev('btnA("\\"x\\"")')));
    let clicks = 0, stopped = 0; const el = o => Object.assign({ isConnected: true, matches: q => /^\[role\]\[tabindex\]/.test(q), closest: () => null, getBoundingClientRect: () => ({ left: 0, top: 0, width: 2, height: 2 }), dispatchEvent(e){ if(e.type === 'click') clicks++; } }, o);
    const key = (k, target, o) => t.listeners.doc.keydown.forEach(f => f(Object.assign({ key: k, target, preventDefault(){ stopped++; } }, o)));
    key('Enter', el()); key(' ', el()); check('Enter and Space press it', clicks === 2 && stopped === 2, [clicks, stopped]);
    key(' ', el(), { repeat: true }); check('a held key presses once', clicks === 2 && stopped === 3, [clicks, stopped]);
    key('a', el()); key('Enter', el({ matches: () => false })); check('other keys and elements are left alone', clicks === 2 && stopped === 3, [clicks, stopped]);
    let focused = 0; const again = { matches: () => true, getAttribute: () => 'go()', focus(){ focused++; } }; t.sb.document.querySelectorAll = q => q === '[onclick]' ? [again] : [];
    key('Enter', el({ isConnected: false, closest(){ return { hasAttribute: a => a === 'onclick', getAttribute: () => 'go()' }; } }));
    check('drawn again: the focus is on the new one', focused === 1, focused);
  }],
  ['page', async () => {
    const z = re => +(HTML.match(re) || [])[1];
    check('a message is above every window', z(/#toast\{[^}]*z-index:(\d+)/) > 200);
    check('missed reminders are below an open sheet', z(/#missedReminders\{[^}]*z-index:(\d+)/) < 50);
    check('messages are read out', /id="toast" role="status"/.test(HTML));
    check('keyboard focus can be seen', /\[role\]\[tabindex\]:focus-visible\{outline:2px/.test(HTML));
  }],
]);
