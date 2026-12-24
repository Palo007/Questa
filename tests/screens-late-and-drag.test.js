// screens-late-and-drag.test.js -- late results do not replace another screen, and a render in the
// middle of a touch leaves no listeners: viewer, export, restore list, drag, Activity, search.
const { open, profile, task, check, run, wait } = require('./_app-sandbox.js');
const start = async o => { const t = open(profile(), null, o); await wait(20); t.S.tasks = [task('a', 'todo', 'Buy Milk')]; return t; };
const live = el => { const s = el.cls = new Set(); el.classList = { add: c => s.add(c), remove: c => s.delete(c), toggle(){}, contains: c => s.has(c) }; return el; };
// an element that keeps its listeners
const node = o => { const L = {}; return Object.assign({ L, dataset: {}, style: {}, classList: { add(){}, remove(){}, contains: () => false }, isConnected: true,
  addEventListener(k, f){ (L[k] = L[k] || []).push(f); }, removeEventListener(k, f){ L[k] = (L[k] || []).filter(x => x !== f); },
  fire(k, e){ (L[k] || []).slice().forEach(f => f(Object.assign({ cancelable: true, preventDefault(){}, stopPropagation(){}, touches: [], timeStamp: 1, target: { closest: () => null } }, e))); },
  left(){ return ['touchmove', 'touchend', 'touchcancel'].reduce((n, k) => n + (L[k] || []).length, 0); } }, o); };
const gate = () => { let go; const p = new Promise(r => { go = r; }); return { p, go }; };
const touch = (x, y) => ({ touches: [{ clientX: x, clientY: y }] });
// removeEventListener on window works here, so leftovers can be counted
const win = t => { const L = {}; t.sb.addEventListener = (k, f) => { (L[k] = L[k] || []).push(f); }; t.sb.removeEventListener = (k, f) => { L[k] = (L[k] || []).filter(x => x !== f); }; return () => Object.values(L).reduce((n, a) => n + a.length, 0); };
run([
  ['drag order', async () => {
    const t = await start(); let rows = []; t.sb.document.querySelectorAll = q => /#view \.(subitem|task)/.test(q) ? rows : [];
    t.S.tasks[0].checklist = ['x', 'y', 'z'].map(i => ({ id: i, text: i }));
    const drop = l => { rows = l.map(i => ({ dataset: { idx: String(i) } })); t.ev('commitSubOrder("a")'); return t.S.tasks[0].checklist.map(c => c.id).join(); };
    check('subtasks take the new order', drop([2, 0, 1]) === 'z,x,y');
    check('a row on screen twice changes nothing', drop([0, 0, 1]) === 'z,x,y', t.S.tasks[0].checklist);
    check('a row missing on screen is not deleted', drop([1, 0]) === 'z,x,y', t.S.tasks[0].checklist);
    t.S.tasks = [task('a', 'todo', 'a'), task('b', 'todo', 'b')];
    rows = ['b', 'b', 'a'].map(id => ({ dataset: { id, list: 'todos' } })); t.ev('TAB="todos";commitOrder()');
    check('a card on screen twice does not double the task', t.S.tasks.map(x => x.id).join() === 'b,a', t.S.tasks.map(x => x.id));
    t.ev('_dragEl={};_dragSubEl={};resetDragState()');
    check('a render forgets the card dragged with the mouse', t.ev('_dragEl===null&&_dragSubEl===null'));
  }],
  ['listeners after a render during a touch', async () => {
    const t = await start(), inWin = win(t); t.sb.scrollBy = () => {}; let glides = 0; t.sb.__glide = () => glides++; t.ev('startInertia=()=>__glide()');
    for(const [name, fn] of [['card', 'enableTouchDrag'], ['subtask', 'enableSubTouchDrag']]){
      const c = node(); t.sb.__c1 = c; t.ev(fn + '(__c1)');
      c.fire('touchstart', touch(5, 5)); c.fire('touchmove', touch(5, 60)); t.ev('resetDragState()'); c.isConnected = false;
      c.fire('touchend');
      check(name + ': none are left', c.left() === 0 && inWin() === 0, [c.left(), inWin()]);
    }
    const handle = node(), ci = node({ dataset: { idx: '0' }, querySelector: q => /handle/.test(q) ? handle : null, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }), cloneNode: () => node({ querySelector: () => null, remove(){} }) });
    t.sb.document.querySelectorAll = q => /\.ci/.test(q) ? [ci] : []; t.sb.document.querySelector = () => null;
    t.ev('enableEditChecklistDragReorder()'); handle.fire('touchstart', touch(5, 5)); t.ev('resetDragState()'); handle.fire('touchend');
    check('editor row: none are left', handle.left() === 0 && inWin() === 0, [handle.left(), inWin()]);
  }],
  ['the range slider', async () => {
    const t = await start(), h0 = node(), h1 = node(), sl = node({ clientWidth: 300, getBoundingClientRect: () => ({ left: 0, width: 300 }) });
    const get = t.sb.document.getElementById; t.sb.document.getElementById = id => ({ anH0: h0, anH1: h1, anSlider: sl }[id] || get(id));
    let draws = 0; t.sb.__d = () => draws++; t.ev('refreshAnalytics=()=>__d();initAnalytics()'); draws = 0;
    const doc = () => ['touchmove', 'touchend'].reduce((n, k) => n + (t.listeners.doc[k] || []).length, 0), before = doc();
    h0.fire('touchstart', touch(0, 0));
    check('touch is followed on the handle, not on document', doc() === before && h0.left() === 3, [doc() - before, h0.left()]);
    h0.fire('touchmove', touch(150, 0)); h0.fire('touchend'); check('the range is stored on release', draws === 1 && h0.left() === 0, draws);
    h0.fire('touchstart', touch(0, 0)); sl.isConnected = false; const was = t.ev('anPrefs().fromOff'); h0.fire('touchmove', touch(299, 0)); h0.fire('touchcancel');
    check('a slider that is gone moves nothing', t.ev('anPrefs().fromOff') === was && draws === 1 && h0.left() === 0);
  }],
  ['the viewer', async () => {
    const t = await start(), img = { style: {}, src: '', removeAttribute(){ this.src = ''; } }, msg = {}, any = { style: {} }, gates = {};
    t.sb.__el = Object.assign(live({}), { clientWidth: 400, clientHeight: 800, querySelector: q => q === 'img' ? img : q === '.avMsg' ? msg : any });
    t.sb.__e = k => (gates[k] = gates[k] || gate()).p; t.ev('ATTV.el=__el;attEnsure=k=>__e(k)');
    t.ev('attShowViewer([{sha:"A"}],0);attCloseViewer(true);attShowViewer([{sha:"B"}],0)');
    gates.B.go('urlB'); await wait(5); gates.A.go('urlA'); await wait(5);
    check('a late picture of the task before is not shown', img.src === 'urlB', img.src);
    t.ev('syncCfgSave({enabled:false});attShowViewer([{sha:"C"}],0)'); gates.C.go(null); await wait(5);
    check('without sync it does not promise the next sync', /sync is off/.test(msg.textContent), msg.textContent);
    t.ev('ATTV.s=2;ATTV.tx=900;ATTV.ty=-5000;attViewerApply()');
    check('the picture cannot be moved off the screen', img.style.transform === 'translate(0px,-800px) scale(2)', img.style.transform);
  }],
  ['swipes', async () => {
    const t = await start(); let sel = ''; t.sb.document.querySelector = q => { if(/scrim/.test(q)) sel = q; return null; };
    t.listeners.doc.touchstart.forEach(f => f({ touches: [{ clientX: 0, clientY: 0 }], target: { closest: () => null } }));
    check('no tab change behind the viewer or the death screen', /#attViewer\.show/.test(sel) && /\.deathOverlay\.show/.test(sel), sel);
  }],
  ['export', async () => {
    const t = await start(), sc = live(t.el('scrim')); let title = 'What kind of file?', shown = 0;
    t.sb.document.querySelector = () => ({ textContent: title }); t.sb.__sh = () => shown++; t.ev('showExportChooser=()=>__sh()');
    const go = async mid => { sc.cls.add('show'); title = 'What kind of file?'; t.el('expFmtJson').textContent = 'Choose'; const g = gate(); t.sb.__g = g; t.ev('getEvents=async()=>{await __g.p;return[]};countEvents=async()=>0;runExport(["todos","events"])'); const b = Object.assign({}, t.el('expFmtJson')); mid(); g.go(); await wait(40); return b; };
    const b = await go(() => {});
    check('the button is off while the file is made', b.disabled === true && /Preparing/.test(b.textContent), b.textContent);
    check('then the chooser opens and the button is back', shown === 1 && t.el('expFmtJson').disabled === false && t.el('expFmtJson').textContent === 'Choose');
    await go(() => sc.cls.delete('show')); check('cancelled: the chooser does not open', shown === 1, shown);
    await go(() => { title = 'Edit To-Do'; }); check('another sheet is not replaced', shown === 1, shown);
    let closed = 0; t.sb.__cl = () => closed++; t.ev('closeSheet=()=>__cl()'); t.sb.File = function(){};
    for(const n of ['AbortError', 'DataError']){ t.sb.navigator.share = async () => { throw Object.assign(new Error(n), { name: n }); }; await t.ev('exportShare({}, "a.json", 1, {})'); }
    check('a share that fails keeps the chooser', closed === 0 && t.said(/Share failed: DataError/) && !t.said(/AbortError/), closed);
  }],
  ['the snapshot list', async () => {
    const t = await start(), sc = live(t.el('scrim')); let title = 'Settings'; t.sb.document.querySelector = () => ({ textContent: title });
    const go = async mid => { sc.cls.add('show'); title = 'Settings'; t.el('sheet').innerHTML = 'mine'; const g = gate(); t.sb.__g = g; t.ev('listSnapshots=async()=>{await __g.p;return[{id:1,ts:1,verified:true,type:"full"}]};openRestorePicker()'); mid(); g.go(); await wait(20); return t.el('sheet').innerHTML; };
    check('opens from Settings', /Select a snapshot/.test(await go(() => {})));
    check('does not replace a sheet opened meanwhile', await go(() => { title = 'Edit To-Do'; }) === 'mine');
  }],
  ['settings, search, escaping', async () => {
    const t = await start(); const h = [...require('fs').readFileSync(process.env.QUESTA_APP_JS || __dirname + '/../app.js', 'utf8').matchAll(/id="catCardThick"[^\n]*/g)][0][0];
    check('the card thickness is saved on release', /onchange="save\(\)"/.test(h), h);
    check('its label is written the same way as at the start', /\\'\+\\'\+this\.value\+\\' '/.test(h), h);
    t.ev('SEARCH_TERM.todos="MILK"'); check('search finds in any case', t.ev('applySearch(S.tasks,"todos").length') === 1);
    const c = t.ev('colTitle("T",null,"todos")'); check('the search field keeps capitals', /value="MILK"/.test(c) && !/toLowerCase/.test(c), c);
  }],
  ['Activity', async () => {
    const t = await start(), view = t.el('view'), get = t.sb.document.getElementById; let html = '', cur = node({ id: 'old', innerHTML: 'list' }); const old = cur;
    Object.defineProperty(view, 'innerHTML', { set(v){ html = v; if(/anEventDetail/.test(v)){ const n = node({ id: 'new', innerHTML: 'Loading', replaceWith(x){ if(cur === n) cur = x; } }); cur = n; } else cur = null; }, get: () => html });
    t.sb.document.getElementById = id => id === 'anEventDetail' ? cur : get(id);
    const src = require('fs').readFileSync(process.env.QUESTA_APP_JS || __dirname + '/../app.js', 'utf8'); t.sb.__src = require('./_extract').extractFunction(src, /^function render\(\)\{/, 'render');
    t.ev('evRenderActivity=()=>{};TAB="activity";(0,eval)("("+__src+")")()');
    check('a repaint keeps the shown list', cur === old, cur && cur.id);
    t.S.tasks = []; t.sb.document.getElementById = id => id === 'evFeedContent' && !/evFeedContent/.test(old.innerHTML) ? null : id === 'anEventDetail' ? cur : get(id);
    t.sb.__ev = [{ kind: 'delete', taskType: '<b>x</b>', taskId: 'q', taskTitle: 'q', ts: Date.now() }, { kind: 'create', taskType: '<b>x</b>', taskId: 'q', taskTitle: 'q', ts: Date.now() }];
    t.ev('getEvents=async()=>__ev;_evTaskId=null;_evCustom=null;renderEventDetail(0,Date.now()+1)'); await wait(20);
    check('the search field has an id, so the focus comes back', /<input type="text" id="evSearch"/.test(cur.innerHTML), cur.innerHTML.slice(0, 200));
    const feed = t.el('evFeedContent').innerHTML; check('the task type is escaped in the rows', /Deleted &lt;b&gt;/.test(feed) && /Created &lt;b&gt;/.test(feed), feed.slice(0, 300));
  }],
  ['reminder after a sync', async () => {
    const t = await start(); const d = new Date(Date.now() + t.off.v), p = n => String(n).padStart(2, '0'); let sent = 0;
    t.sb.Notification = function(){ sent++; }; t.sb.Notification.permission = 'granted';
    t.S.prefs.notificationsEnabled = true;
    t.S.tasks[0].reminders = [{ id: 'r', enabled: true, kind: 'once', date: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), time: p(d.getHours()) + ':' + p(d.getMinutes()), lastFiredKey: '' }];
    t.ev('checkReminders()'); t.S.tasks[0].reminders[0].lastFiredKey = ''; t.ev('checkReminders()');
    check('a task copy with the old key does not ring again', sent === 1, sent);
    t.off.v += 864e5; const n = new Date(Date.now() + t.off.v); t.S.tasks[0].reminders[0].date = n.getFullYear() + '-' + p(n.getMonth() + 1) + '-' + p(n.getDate()); t.ev('checkReminders()');
    check('the next day it rings again', sent === 2, sent);
  }],
]);
