// screens-small-fixes.test.js -- small faults of the lists, the editor, the Activity tab and the reset (real app.js).
// Against another version: QUESTA_APP_JS=/path/app.js node tests/screens-small-fixes.test.js
const { open, profile, task, check, run, wait, DAY } = require('./_app-sandbox.js');
const fresh = async p => { const t = open(p || profile(), null, {}); await wait(20); return t; };

run([
  ['rewards search', async () => {
    const t = await fresh();
    t.S.rewards = [{ id: 'r', title: 'Film', cost: 5 }]; t.ev('SEARCH_TERM.rewards="zzz"');
    const h = t.ev('viewRewards()');
    check('rewards: no hit is not "No rewards yet"', /No reward matches the search/.test(h) && !/No rewards yet/.test(h));
    t.S.rewards = [];
    check('rewards: none at all still says so', /No rewards yet/.test(t.ev('viewRewards()')));
  }],
  ['filter by a tag that is gone', async () => {
    const t = await fresh();
    t.S.tasks = [task('a', 'habit', 'A', { tags: ['g1'] }), task('b', 'habit', 'B')];
    t.S.tags = [{ id: 'g1', name: 'Sport', color: '#48b677' }];
    const ids = () => t.ev('applyTagFilter(S.tasks,"habits").map(x=>x.id).join()');
    t.ev('FILTEROPEN=true; TAGFILTER.habits=["gone"]; S.prefs.tagFilter=TAGFILTER');
    check('a deleted tag in the filter hides nothing', ids() === 'a,b', ids());
    check('and the filter does not look active', !/filterIcon open active/.test(t.ev('colTitle("Habits","habit")')) && !/tagClear/.test(t.ev('tagFilterBar("habits")')));
    t.ev('TAGFILTER.habits=["gone","g1"]');
    check('a living tag beside it still filters', ids() === 'a' && /filterIcon open active/.test(t.ev('colTitle("Habits","habit")')), ids());
  }],
  ['yesterday', async () => {
    const t = await fresh();
    t.ev('creditYesterday=()=>true; _yesterDay=null; S.tasks=[{id:"a",type:"daily",title:"A"},{id:"b",type:"daily",title:"B"}]; _yesterMissed=S.tasks.slice(); _yesterTick={a:1,b:1}; commitYesterCheck()');
    check('two of them are dailies', t.said(/Credited 2 dailies from yesterday/), t.D);
    t.ev('_yesterDay=null; _yesterMissed=S.tasks.slice(); _yesterTick={a:1}; commitYesterCheck()');
    check('one is a daily', t.said(/Credited 1 daily from yesterday/), t.D);
  }],
  ['reps for a task that is gone', async () => {
    const t = await fresh(); let shut = 0;
    t.el('scrim').classList.remove = () => { shut++; };
    t.S.tasks = []; t.ev('REP={id:"x",sign:1,value:5}; drawRepSheet()');
    check('reps sheet of a deleted task closes and says why', shut === 1 && t.said(/no longer exists/), [shut, t.D]);
    t.D.length = 0; t.ev('addReps("x",5)');
    check('reps for a deleted task are not lost in silence', t.said(/no longer exists/), t.D);
  }],
  ['habit picker', async () => {
    const t = await fresh();
    t.S.tasks = Array.from({ length: 60 }, (_, i) => task('h' + i, 'habit', 'Habit ' + i));
    t.ev('MEDIT={habits:[]}; renderHabitPicker("")');
    check('picker says that there are more', /10 more, type to search/.test(t.el('mHabitList').innerHTML));
    t.ev('renderHabitPicker("habit 1")');
    check('picker: nothing to say when all are shown', !/type to search/.test(t.el('mHabitList').innerHTML));
    t.ev('MEDIT={habits:[{id:"0f3c-gone",reps:""}]}; renderSelectedHabits()');
    check('a deleted habit has a name, not an id', /mSelName">\(deleted habit\)</.test(t.el('mSelected').innerHTML));
  }],
  ['import of views', async () => {
    const t = await fresh();
    t.ev('refreshAnalytics=()=>{}');
    const imp = f => { t.D.length = 0; t.sb.__f = f; t.ev('importViews({target:{files:[__f],value:""}})'); };
    imp({ text: JSON.stringify({ views: [{ source: 'reps', name: 42 }] }) });
    const v = t.ev('anPrefs().views').slice(-1)[0];
    check('a name that is a number becomes text', v.name === '42', v.name);
    imp({ broken: true });
    check('a file that cannot be read is said', t.said(/alert: Error/), t.D);
    imp({ text: '{nope' });
    check('a wrong file is still refused', t.said(/does not look like/), t.D);
    t.ev('refreshAnalytics=()=>{throw new Error("drawing")}');
    try{ imp({ text: JSON.stringify([{ source: 'reps' }]) }); }catch(e){}
    check('a fault while drawing does not blame the file', !t.said(/does not look like/), t.D);
  }],
  ['activity', async () => {
    const t = await fresh(), now = Date.now();
    t.S.tasks = [task('d', 'daily', 'D', { done: true, value: -20 })]; t.S.devices = [];
    let evs = []; t.sb.__evs = () => evs; t.ev('getEvents=async()=>__evs()');
    const show = async list => { evs = list; t.ev('_evPage=0'); t.ev('renderEventDetail(0,Date.now()+1e6)'); await wait(20); return t.el('evFeedContent').innerHTML; };
    let h = await show([{ ts: now, kind: 'subtask', taskType: 'daily', taskId: 'd', taskTitle: 'D', subText: 'part', done: true, deviceId: 'dev1' }]);
    check('a subtask row does not claim today\'s state of the daily', /part/.test(h) && !/daily (not )?complete/.test(h));
    h = await show([{ ts: now, kind: 'miss', taskType: 'daily', taskId: 'd', taskTitle: 'D', deviceId: 'dev1' }]);
    check('an old miss without its damage shows no number', /HP Loss/.test(h) && !/-[\d.]+ HP/.test(h));
    h = await show([{ ts: now, kind: 'miss', taskType: 'daily', taskId: 'd', taskTitle: 'D', deviceId: 'dev1', dmg: 2.5 }]);
    check('a miss with its damage shows it', /-2\.5 HP/.test(h));
    h = await show([{ ts: now - 9000, kind: 'devicename', deviceId: 'devA', deviceName: 'Old name' }, { ts: now - 5000, kind: 'devicename', deviceId: 'devA', deviceName: 'New name' },
      { ts: now, kind: 'habitTap', dir: 1, taskType: 'habit', taskId: 'q', taskTitle: 'Q', dev: 'devA' }]);
    const row = h.slice(0, h.indexOf('Old name') < 0 ? h.length : h.indexOf('Old name'));
    check('a device has its newest name', /New name/.test(row), h.length);
    // next page
    const went = []; t.sb.scrollTo = (x, y) => went.push(y); t.sb.scrollY = 5000;
    t.sb.document.querySelector = q => q === 'header' ? { getBoundingClientRect: () => ({ height: 100 }) } : null;
    t.el('evFeedContent').getBoundingClientRect = () => ({ top: -4000 });
    t.ev('evGoPage(0)'); await wait(20);
    check('a new page starts at its top, below the header', went.join() === '900', went);
    went.length = 0; t.el('evFeedContent').getBoundingClientRect = () => ({ top: 300 });
    t.ev('evGoPage(0)'); await wait(20);
    check('no jump when the top is in sight', went.length === 0, went);
  }],
  ['edit log of subtasks', async () => {
    const t = await fresh(), c = (id, text, done) => ({ id, text, done: !!done });
    const items = async (before, after) => {
      t.S.tasks = [task('t', 'todo', 'T', { checklist: before })]; t.p.idb.stores.events.m.clear();
      t.ev('openEdit("t")'); t.el('eTitle').value = 'T'; t.el('eNotes').value = '';
      t.sb.__cl = after; t.ev('EDIT.checklist=__cl; saveTask()'); await wait(40);
      const e = t.events().find(x => x.changes); const f = e && e.changes.find(x => x.field === 'checklist');
      return f ? f.items.map(i => [i.type, i.from, i.to, i.done].filter(x => x !== undefined).join(':')).join(' ') : '';
    };
    const abc = () => [c('1', 'A'), c('2', 'B'), c('3', 'C')];
    let r = await items(abc(), [c('2', 'B'), c('3', 'C')]);
    check('first subtask removed: one line, not three', r === 'removed:A', r);
    r = await items(abc(), [c('3', 'C'), c('1', 'A'), c('2', 'B')]);
    check('moved: no invented text changes', r === '', r);
    r = await items(abc(), [c('1', 'A2'), c('2', 'B', true), c('3', 'C'), c('4', 'D')]);
    check('changed, ticked, added as before', r === 'changed:A:A2 toggled:B:true added:D', r);
    r = await items([{ text: 'A', done: false }], [{ text: 'A2', done: false }]);
    check('subtasks without an id go by place', r === 'changed:A:A2', r);
  }],
  ['reset', async () => {
    const p = profile(), t = await fresh(p), gone = [];
    t.sb.__gone = gone; t.ev('dbxDelete=async p=>{__gone.push(p)}');
    t.S.tasks = [task('a', 'todo', 'A')]; t.ev('save()'); await wait(20);
    p.idb.stores.backups.m.set(77, { id: 77, ts: 1, state: '{}' });
    await t.ev('attPut("sha1", "pic", true)');
    check('there are a picture and a snapshot', p.idb.stores.blobs.m.size === 1 && p.idb.stores.backups.m.size > 0);
    t.ev('ATT_URLS.sha1="blob:x"; resetEverything()'); await wait(150);
    check('reset: the pictures of this device are gone', p.idb.stores.blobs.m.size === 0 && t.ev('Object.keys(ATT_URLS).length') === 0, p.idb.stores.blobs.m.size);
    check('reset: the snapshots of this device are gone', p.idb.stores.backups.m.size === 0, p.idb.stores.backups.m.size);
    check('reset: the tasks are gone, nothing is deleted on Dropbox', t.S.tasks.every(x => x.id !== 'a') && gone.length === 0, gone);
  }]
]);
