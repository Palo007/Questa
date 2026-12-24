// editor-lost-input.test.js -- typed work in a sheet is not lost and lands where it belongs:
// pictures, paste, tags, reminders, reward cost, deleted metric, and the question before a
// sheet with changes is closed (Cancel, tap beside it, Back, Escape, History).
const { readSource, extractFunction } = require('./_extract');
const { open, profile, task, check, run, wait } = require('./_app-sandbox.js');
const APP = process.env.QUESTA_APP_JS ? require('fs').readFileSync(process.env.QUESTA_APP_JS, 'utf8') : readSource('app.js');
const live = (t, id) => { const el = t.el(id), s = el.cls = el.cls || new Set(); el.classList = { add: c => s.add(c), remove: c => s.delete(c), toggle(){}, contains: c => s.has(c) }; return el; };
const LAYERS = ['scrim', 'optScrim', 'confirmOverlay', 'deathOverlay', 'yScrim'];
async function start(tasks, o){
  const t = open(profile(), null, o); await wait(20);
  t.S.tasks = tasks || [task('a', 'todo', 'a')]; t.S.rewards = []; t.S.tags = [];
  LAYERS.forEach(id => live(t, id));
  t.sb.__src = extractFunction(APP, /^function closeSheet\(/, 'closeSheet');
  t.ev('closeSheet=(0,eval)("("+__src+")")');           // the sandbox replaces it, here it is under test
  // a browser history: entries, and popstate for back()
  const h = t.hist = { st: [null], left: false, state: null, replaceState(){},
    pushState(s){ h.st.push(s); h.state = s; }, back(){ setImmediate(() => h.key()); },
    key(){ if(h.st.length < 2){ h.left = true; return; } h.st.pop(); h.state = h.st[h.st.length - 1]; (t.listeners.win.popstate || []).forEach(f => f({ state: h.state })); } };
  t.sb.history = h;
  // the MutationObserver of a browser
  t.seen = async () => { t.ev('typeof layerSync==="function"&&layerSync()'); await wait(5); };
  t.shown = id => t.el(id).cls.has('show');
  t.edit = async (id, type) => { t.ev('openEdit(' + JSON.stringify(id) + ',' + JSON.stringify(type || 'todo') + ')'); t.sync(); await t.seen(); };
  t.sync = () => { t.el('eTitle').value = t.ev('EDIT.title'); t.el('eNotes').value = t.ev('EDIT.notes'); };
  t.type = s => { t.el('eTitle').value = s; t.sb.__s = s; t.ev('EDIT.title=__s'); };
  t.asked = () => t.D.filter(x => /^confirm: Discard changes/.test(x));
  t.esc = o => { const e = Object.assign({ key: 'Escape', preventDefault(){ this.defaultPrevented = true; } }, o); (t.listeners.doc.keydown || []).forEach(f => f(e)); };
  return t;
}
const gate = () => { let go; const p = new Promise(r => { go = r; }); return { p, go }; };
const pictures = t => { const g = gate(); t.sb.__g = g; t.ev('attProcessFile=async f=>{await __g.p;return{sha:"s"+f,fullBlob:1,thumbBlob:1,w:1,h:1,bytes:1}};attPut=async()=>{}'); return g; };
run([
  ['pictures', async () => {
    let t = await start([task('a', 'todo', 'a'), task('b', 'todo', 'b')]), g = pictures(t);
    await t.edit('a'); let p = t.ev('attPickFiles({files:["1"]})');
    t.ev('closeSheet()'); await t.edit('b'); g.go(); await p;
    check('a picture chosen for one task does not go into the next one opened', !t.ev('EDIT.attachments'), t.ev('EDIT.attachments'));
    t = await start(); g = pictures(t); await t.edit('a'); t.type('new title');
    let draws = 0; t.sb.__draw = () => draws++; t.ev('drawSheet=()=>__draw()');
    p = t.ev('attPickFiles({files:["1"]})');
    check('the button says that pictures are being added', /disabled[^>]*>Adding/.test(t.ev('attEditorBlock(EDIT)')));
    t.ev('saveTask()');
    check('Save waits for the pictures', t.S.tasks[0].title === 'a' && t.shown('scrim') && t.said(/Images are still being added/), t.D);
    g.go(); await p;
    check('only the picture block is redrawn', draws === 0, draws);
    t.ev('saveTask()');
    check('then Save keeps them', t.S.tasks[0].title === 'new title' && (t.S.tasks[0].attachments || []).length === 1);
  }],
  ['paste', async () => {
    const t = await start(); const paste = async s => { t.sb.__s = s; t.ev('applyPaste(__s)'); return t.ev('({title:EDIT.title,notes:EDIT.notes,cl:EDIT.checklist.map(c=>c.text+(c.done?"*":"")).join()})'); };
    await t.edit('a');
    let r = await paste('Buy milk\n\nNotes:\n- semi\n- oat');
    check('"- " lines in the notes stay notes', r.title === 'Buy milk' && r.notes === '- semi\n- oat' && r.cl === '', r);
    t.ev('EDIT.checklist=[{id:"1",text:"old",done:true}];EDIT.notes="mine"');
    r = await paste('Trip\npack early\n- [ ] bag\n- [x] map');
    check('pasted subtasks are added, the old ones stay', r.cl === 'old*,bag,map*', r);
    check('the first line is the title, the next plain line goes to the notes', r.title === 'Trip' && r.notes === 'mine\npack early', r);
    const g = gate(); t.sb.navigator.clipboard = { readText: () => g.p.then(() => 'Pasted') };
    let p = t.ev('pasteEditTask()'); t.ev('closeSheet()'); g.go(); let err = null; await p.catch(e => { err = e.message; });
    check('closing during the clipboard wait throws nothing', !err, err);
    const g2 = gate(); t.sb.navigator.clipboard = { readText: () => g2.p.then(() => 'Pasted') };
    await t.edit('a'); p = t.ev('pasteEditTask()'); t.ev('closeSheet()'); await t.edit('a'); g2.go(); await p.catch(() => {});
    check('a late paste does not go into another editor', t.ev('EDIT.title') === 'a', t.ev('EDIT.title'));
  }],
  ['tags', async () => {
    let t = await start(); await t.edit('a');
    t.el('eTagInput').value = 'Work'; t.ev('addTagToEdit()');
    check('a new tag shows in the editor', /Work/.test(t.ev('tagEditorBlock(EDIT)')));
    t.ev('closeSheet()');
    check('Cancel leaves no tag behind', t.S.tags.length === 0, t.S.tags);
    await t.edit('a'); t.el('eTagInput').value = 'Work'; t.ev('addTagToEdit()'); t.ev('saveTask()');
    check('Save creates it and gives it to the task', t.S.tags.length === 1 && t.S.tasks[0].tags.join() === t.S.tags[0].id, [t.S.tags, t.S.tasks[0].tags]);
    await t.edit('a'); t.ev('EDIT._tagText="home"'); t.el('eTagInput').value = 'home';
    check('half-typed text survives a redraw', /value="home"/.test(t.ev('tagEditorBlock(EDIT)')));
    t.ev('saveTask()');
    check('a typed tag without "+ Add" is saved', t.S.tags.map(g => g.name).join() === 'Work,home' && t.S.tasks[0].tags.length === 2, t.S.tags);
    check('no draft fields are stored', !Object.keys(t.S.tasks[0]).some(k => k[0] === '_'), Object.keys(t.S.tasks[0]));
    await t.edit(null); t.type('n'); t.ev('EDIT._tagText="WORK"'); t.ev('saveTask()');
    check('a new task takes the existing tag in any case', t.S.tags.length === 2 && t.S.tasks[0].tags[0] === t.S.tags[0].id && !('_tagText' in t.S.tasks[0]));
  }],
  ['reminders', async () => {
    const rem = (id, on, time) => ({ id, enabled: on, kind: 'once', time, date: '2027-01-01', lastFiredKey: '' });
    const ids = t => (t.S.tasks[0].reminders || []).map(r => r.id).join();
    let t = await start([task('a', 'todo', 'a', { reminders: [rem('1', true, '08:00'), rem('2', true, '09:00')] })]);
    await t.edit('a'); t.type('b'); t.ev('saveTask()');
    check('saving keeps the further reminders', ids(t) === '1,2', ids(t));
    await t.edit('a'); t.ev('EDIT._reminderEnabled=false;saveTask()');
    check('switching off removes the shown one only', ids(t) === '2', ids(t));
    t = await start([task('a', 'todo', 'a', { reminders: [rem('1', false, '08:00')] })]);
    await t.edit('a'); t.type('b'); t.ev('saveTask()');
    check('one that was already off stays', ids(t) === '1', ids(t));
    t = await start([task('a', 'todo', 'a', { reminders: [Object.assign(rem('1', true, '08:00"><b>'), { date: '"><i>' })] })]);
    await t.edit('a'); const h = t.ev('drawReminderEditor(EDIT)');
    check('time and date are escaped', !/<b>|<i>/.test(h), h);
  }],
  ['reward cost', async () => {
    const t = await start(); const cost = async v => { t.ev('openReward()'); t.el('rTitle').value = 'x'; t.el('rNotes').value = ''; t.el('rCost').value = v; t.ev('saveReward()'); };
    await cost('2,50'); check('"2,50" is 2.5', t.S.rewards[0].cost === 2.5, t.S.rewards);
    await cost('ten'); check('text is refused and the sheet stays', t.S.rewards.length === 1 && t.shown('scrim') && t.said(/cost must be a number/), t.D);
    await cost(''); check('empty is still 0', t.S.rewards.length === 2 && t.S.rewards[1].cost === 0);
  }],
  ['metric deleted meanwhile', async () => {
    const t = await start(); const m = () => t.ev('anPrefs().metrics');
    t.ev('anPrefs().metrics=[{id:"m",name:"n",keyword:"k",exact:false,habits:[]}];drawMetricEditor=()=>{};drawViewBuilder=()=>{}');
    t.ev('bEditMetric("m");anPrefs().metrics=[]'); t.el('mName').value = 'mine'; t.el('mKw').value = 'kw'; t.ev('bSaveMetric()');
    check('builder: saved as a new metric', m().length === 1 && m()[0].name === 'mine' && m()[0].id !== 'm', m());
    t.ev('MEDIT={id:"m",_mid:"m",name:"",keyword:"",exact:false,habits:[]};anPrefs().metrics=[];saveMetricEditor()');
    check('metric editor: the same', m().length === 1 && m()[0].name === 'mine', m());
  }],
  ['the question before closing', async () => {
    const t = await start(); let yes = false; t.sb.__answer = () => yes;
    const tap = (down, up) => { const s = t.el('scrim'); if(s.onpointerdown) s.onpointerdown({ target: down }); s.onclick({ target: up }); };
    const scrim = { id: 'scrim' }, field = { id: 'eTitle' };
    await t.edit('a'); tap(scrim, scrim); await wait(5);
    check('nothing changed: a tap beside the sheet closes it', !t.shown('scrim') && !t.asked().length, t.D);
    await t.edit('a'); tap(field, scrim); await wait(5);
    check('a text selection that ends outside does not close it', t.shown('scrim'));
    t.type('typed'); tap(scrim, scrim); await wait(5);
    check('changed: it asks with the words of the Android app', t.asked()[0] === 'confirm: Discard changes? | You have unsaved changes in this task.', t.D);
    check('Cancel keeps the typed text', t.shown('scrim') && (t.ev('EDIT') || {}).title === 'typed');
    t.ev('evOpenTaskHistory("a")'); await wait(5);
    check('History asks too', t.asked().length === 2 && t.shown('scrim') && !t.ev('_evTaskId'));
    yes = true; t.ev('evOpenTaskHistory("a")'); await wait(5);
    check('Yes goes to the history', !t.shown('scrim') && t.ev('_evTaskId') === 'a');
    await t.edit('a');
    check('the editor Cancel button asks', /askCloseSheet\(\)">Cancel/.test(t.el('sheet').innerHTML));
    t.type('x'); t.ev('saveTask()'); check('Save does not ask', t.asked().length === 3 && !t.shown('scrim'));
    yes = false; t.D.length = 0;
    t.ev('openReward()'); t.el('rTitle').value = ''; t.el('rCost').value = '10'; t.el('rNotes').value = ''; t.ev('EDIT=null');
    t.el('rTitle').value = 'Gaming'; tap(scrim, scrim); await wait(5);
    check('a typed reward asks', /in this reward/.test(t.asked()[0]) && t.shown('scrim'), t.D);
    t.el('rTitle').value = ''; t.ev('closeSheet()'); t.D.length = 0;
    t.ev('newView()'); t.el('scrim').classList.add('show'); t.el('vName').value = ''; t.ev('VDRAFT.source="xp"'); tap(scrim, scrim); await wait(5);
    check('a new view asks', /in this view/.test(t.asked()[0]) && !!t.ev('VDRAFT'), t.D);
  }],
  ['Back and Escape', async () => {
    const t = await start(); let yes = false; t.sb.__answer = () => yes;
    await t.edit('a'); t.hist.key(); await t.seen();
    check('Back closes the sheet and stays in the app', !t.shown('scrim') && !t.hist.left);
    t.hist.key(); check('the next Back leaves', t.hist.left); t.hist.left = false;
    await t.edit('a'); t.ev('closeSheet()'); await t.seen(); await t.seen();
    check('a sheet closed by its button leaves no history entry', t.hist.st.length === 1, t.hist.st);
    await t.edit('a'); t.type('typed'); t.hist.key(); await t.seen();
    check('Back on typed text asks and keeps it', t.asked().length === 1 && t.shown('scrim') && (t.ev('EDIT') || {}).title === 'typed');
    t.hist.key(); await t.seen(); check('and Back works again after that', t.asked().length === 2 && !t.hist.left);
    t.esc({ defaultPrevented: true }); t.esc({ isComposing: true }); await wait(5);
    check('Escape for another box or a keyboard is left alone', t.asked().length === 2);
    yes = true; t.esc(); await t.seen(); check('Escape closes', t.asked().length === 3 && !t.shown('scrim'));
    await t.seen(); t.el('scrim').classList.add('show'); t.el('optScrim').classList.add('show'); await t.seen();
    t.hist.key(); await t.seen(); check('Back closes the top menu first', !t.shown('optScrim') && t.shown('scrim') && t.hist.st.length === 2);
    let no = 0; t.el('confirmNoBtn').click = () => { no++; t.el('confirmOverlay').classList.remove('show'); };
    t.el('confirmOverlay').classList.add('show'); t.hist.key(); await t.seen();
    check('Back on a question is Cancel', no === 1 && t.shown('scrim'));
    t.el('scrim').classList.remove('show'); await t.seen(); await t.seen();
    t.el('yScrim').classList.add('show'); t.esc(); check('the question about yesterday stays', t.shown('yScrim'));
  }],
]);
