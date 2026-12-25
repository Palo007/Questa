// Import, restore, export and snapshots when something is not as expected: another tab
// saved first, a file of yesterday, a fresh device, no space, an unreadable event log, a
// damaged row, a newer version. Real app.js and sync.js (tests/_app-sandbox.js).
process.env.TZ = 'Europe/Berlin';   // M: the Markdown list shows the local day
const { open, profile, wait, task, check, run, DAY } = require('./_app-sandbox.js');
const noEvents = names => names.includes('events');
const start = async (offset) => { const d = open(profile(), null, { offset }); await wait(20); d.sb.File = File; return d; };
const day = d => d.ev('dayStamp(new Date())');
const yday = d => d.ev('dayStamp(new Date(Date.now()-864e5))');
const html = d => d.el('sheet').innerHTML;
// A hand-made file without a hash, as an old or foreign tool would write it.
const plain = o => JSON.stringify(o);
const picker = async (d, text) => { const o = await d.offer(text); if(o){ d.sb.__o = o; d.ev('showImportSectionPicker(__o.data,__o.detected)'); } return o; };

run([
  ['another tab saved first', async () => {
    const p = profile(), A = open(p, null, { frozen: true }); await wait(20);
    A.S.tasks = [task('t', 'todo', 'before')]; A.ev('save()'); await wait(10);
    A.sb.__r = [{ id: 'r', title: 'reward', cost: 5, updatedAt: Date.now() }];
    const file = plain({ rewards: A.sb.__r });
    const B = open(p, null, { frozen: true }); await wait(20);
    for(let i = 0; i < 3; i++) B.ev("S.tasks[0].title='from the other tab';save()");
    await A.apply(file, ['rewards'], 'merge');
    const stored = JSON.parse(p.ls.get('questa.save.v1'));
    check('A1 the import and the change of the other tab are both there', stored.rewards.some(r => r.id === 'r') && stored.tasks[0].title === 'from the other tab', [stored.rewards.length, stored.tasks[0].title]);
  }],
  ['a snapshot of yesterday', async () => {
    const off = { v: 0 }, A = await start(off);
    A.S.tasks = [task('d', 'daily', 'd', { done: true, doneDay: day(A), streak: 3 })]; A.S.lastCron = day(A); A.ev('save()');
    await A.ev('takeSnapshot()'); const id = A.snapshots().pop().id;
    off.v = DAY; A.S.lastCron = day(A); A.ev('save()');
    await A.ev('confirmRestore(' + id + ')'); await wait(10);
    check('B1 its ticks do not count as done today', A.S.tasks[0].done === false && A.S.lastCron === day(A), [A.S.tasks[0].done, A.S.lastCron]);
    check('B2 the restore is reported', A.said(/^toast: Restored snapshot/), A.D);
  }],
  ['parts of a file of yesterday', async () => {
    const A = await start(), y = yday(A), now = day(A);
    A.S.lastCron = now; A.S.char.hp = 40;
    A.S.tasks = [task('d', 'daily', 'd', { done: true, doneDay: now, streak: 3 }), task('h', 'habit', 'h', { cUp: 4 })]; A.ev('save()');
    await A.apply(plain({ prefs: Object.assign({}, JSON.parse(JSON.stringify(A.S.prefs))), lastCron: y }), ['prefs'], 'replace');
    const t = id => A.S.tasks.find(x => x.id === id);
    check('C1 only Settings: the day is not rolled over again', t('d').done === true && t('h').cUp === 4 && A.S.char.hp === 40 && A.S.lastCron === now, [t('d').done, t('h').cUp, A.S.char.hp, A.S.lastCron]);
    await A.apply(plain({ tasks: [task('d', 'daily', 'd', { done: true, doneDay: y }), task('e', 'daily', 'e', { done: true, doneDay: now })], lastCron: y }), ['dailies'], 'replace');
    check('C2 only Dailies: ticks of yesterday are off, those of today stay', !t('d').done && t('e').done === true, [t('d').done, t('e').done]);
  }],
  ['Merge and the character', async () => {
    const O = await start(); O.S.char.lvl = 12; O.S.char.gold = 70;
    O.S.prefs.an = Object.assign(O.S.prefs.an || {}, { views: [{ id: 'v', name: 'from the file', updatedAt: Date.now() - DAY }] }); O.ev('save()');
    const file = await O.backup();
    const N = await start(); await N.apply(file, null, 'merge');
    check('D1 a fresh device gets the character and the saved views', N.S.char.lvl === 12 && N.S.prefs.an.views.length === 1, [N.S.char.lvl, N.S.prefs.an.views]);
    const L = await start(); L.S.char.lvl = 3; L.S.char.xp = 5;
    L.S.prefs.an = Object.assign(L.S.prefs.an || {}, { views: [{ id: 'v', name: 'newer', updatedAt: Date.now() }, { id: 'w', name: 'mine', updatedAt: 1 }] }); L.ev('save()');
    await L.apply(file, null, 'merge');
    check('D2 a character that was played here is kept', L.S.char.lvl === 3, L.S.char.lvl);
    check('D3 views are matched by id, the newer one wins', L.S.prefs.an.views.map(v => v.name).sort().join() === 'mine,newer', L.S.prefs.an.views);
  }],
  ['no space for the restored state', async () => {
    const A = await start(); A.S.tasks = [task('t', 'todo', 't')]; A.ev('save()'); await A.ev('takeSnapshot()'); const id = A.snapshots().pop().id;
    A.ls.setItem = () => { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; };
    A.p.idb.fail = n => n.includes('state');
    A.D.length = 0; await A.ev('confirmRestore(' + id + ')'); await wait(20);
    check('E1 it is not reported as restored', !A.said(/^toast: Restored snapshot/), A.D);
    const B = await start(); B.S.tasks = [task('t', 'todo', 't')]; B.ev('save()'); const file = await B.backup();
    B.ls.setItem = A.ls.setItem; B.p.idb.fail = A.p.idb.fail; B.D.length = 0; await B.apply(file); await wait(20);
    check('E2 an import is not reported as done either', B.said(/^alert: Import not saved/) && !B.said(/^toast: Imported|Import complete/), B.D);
  }],
  ['stored state cannot be read', async () => {
    const p = profile(); p.ls.set('questa.save.v1', '{"char":');
    let A = null, err = ''; try{ A = open(p); await wait(20); }catch(e){ err = e.message; }
    check('F1 the app starts and keeps the unreadable text', !!A && Array.isArray(A.S.tasks) && [...p.ls.keys()].some(k => /\.corrupt\./.test(k)), err);
  }],
  ['damaged rows in a file', async () => {
    const A = await start(), row = { id: 'r', title: 'ok', cost: 1, updatedAt: 1 };
    await A.apply(plain({ tasks: [null, task('t', 'todo', 't'), 'x'], rewards: [null, row], tags: [7], devices: [null] }), null, 'replace');
    check('G1 the good rows are imported, the others are not', A.S.rewards.length === 1 && A.S.tasks.map(x => x && x.id).join() === 't' && A.S.tags.every(x => x && x.id), [A.S.tasks, A.S.rewards, A.S.tags]);
    A.ev('save()'); let again = true; try{ open(A.p); }catch(e){ again = false; }
    check('G2 the app starts again afterwards', again);
    const V = await start(); V.S.tasks = [task('t', 'todo', 't')]; V.ev('save()');
    await V.apply(plain({ prefs: { an: { views: [null, { id: 'v', name: 'v' }], metrics: [null] } } }), null, 'replace');
    const N = open(V.p); await wait(20);
    check('G3 the same for saved views and metrics', N.S.tasks.length === 1 && N.S.prefs.an.views.map(x => x && x.id).join() === 'v', [N.S.tasks.length, N.S.prefs.an]);
  }],
  ['file cannot be read', async () => {
    const A = await start(); await A.offer({ broken: true, size: 5 });
    check('H1 the user is told', A.said(/^alert: Import Error \| This file could not be read/), A.D);
  }],
  ['event log cannot be read', async () => {
    const A = await start(); A.S.tasks = [task('t', 'todo', 't')]; A.ev('save()');
    A.ev("logEvent({kind:'habit',taskId:'t',taskTitle:'t',dir:1})"); await wait(20);
    const file = await A.backup(); await A.ev('takeSnapshot()'); const id = A.snapshots().pop().id, before = A.events().length;
    A.S.tasks = []; A.ev('save()');
    const readFails = () => {   // reading fails, writing works
      A.ev('__ge=getEvents; getEvents=o=>o&&o.strict?Promise.resolve(null):Promise.resolve([])'); A.D.length = 0; };
    const readWorks = () => A.ev('getEvents=__ge');
    readFails(); await A.apply(file); await wait(20); readWorks();
    check('I1 import: tasks are there, no event twice', A.S.tasks.length === 1 && A.events().filter(e => e.kind === 'habit').length === 1, A.events().map(e => e.kind));
    check('I2 import: the message says that the log is missing', A.said(/^alert: Import incomplete .*event log was not/) && !A.said(/^toast: Imported|Import complete/), A.D);
    readFails(); await A.apply(file, ['events']); await wait(20); readWorks();
    check('I3 only the event log: nothing was imported', A.said(/^alert: Import incomplete .*nothing was imported/), A.D);
    readFails(); await A.ev('confirmRestore(' + id + ')'); await wait(20); readWorks();
    check('I4 restore: no event twice, message instead of success', A.events().filter(e => e.kind === 'habit').length === 1 && A.said(/^alert: Restore incomplete/) && !A.said(/^toast: Restored snapshot/), A.D);
    check('I5 nothing was removed from the log', A.events().length >= before);
  }],
  ['export with an unreadable event log', async () => {
    const A = await start(); A.S.tasks = [task('t', 'todo', 't')]; A.ev('save()'); await wait(10);
    A.p.idb.fail = noEvents; A.D.length = 0; A.el('sheet').innerHTML = '';
    A.ev('runExport()'); await wait(40);
    check('J1 there is no file but an error', html(A) === '' && A.said(/^alert: Export Error .*event log could not be read/), [html(A).slice(0, 80), A.D]);
    check('J2 the count is unknown, not 0', await A.ev('countEvents()') === null);
    const n = A.snapshots().length, got = await A.ev('takeSnapshot()');
    check('J3 no snapshot with an empty log', got === null && A.snapshots().length === n, [got, A.snapshots().length]);
    A.ev("runExport(['todos'])"); await wait(40);
    check('J4 an export without the event log still works', /Export part of your data/.test(html(A)), html(A).slice(0, 80));
    A.p.idb.fail = null;
    check('J5 the next snapshot works again', !!(await A.ev('takeSnapshot()')));
  }],
  ['partial export and pictures', async () => {
    const A = await start(); A.ev('syncCfgSave({enabled:true,refreshToken:"t"})');
    A.S.tasks = [task('t', 'todo', 't', { attachments: [{ id: 'a', sha: 'abc' }] }), task('h', 'habit', 'h')]; A.ev('save()');
    A.ev("runExport(['habits'])"); await wait(40);
    check('K1 a partial export is not called a backup and not offered for the backup in Dropbox', /not a full backup/.test(html(A)) && !/exportDropboxBtn/.test(html(A)), html(A).slice(0, 200));
    check('K2 no note about pictures when the file has no such task', !/Pictures are not/.test(html(A)));
    const before = A.S.prefs.lastExportTs; await A.el('exportSaveBtn').onclick(); await wait(10);
    check('K3 the reminder for a full backup is not reset', A.S.prefs.lastExportTs === before, [before, A.S.prefs.lastExportTs]);
    A.ev('runExport()'); await wait(40);
    check('K4 a full backup is, and it says that pictures are not in it', /exportDropboxBtn/.test(html(A)) && /Pictures are not in this file\. They stay on this device and in Dropbox\./.test(html(A)), html(A).slice(0, 200));
  }],
  ['a section of a newer version', async () => {
    const A = await start(), man = s => ({ sections: s, partial: true });
    await picker(A, plain({ tasks: [task('t', 'todo', 't')], somethingNew: { game: 1 }, _backup: man(['todos', 'somethingNew']) }));
    check('L1 the dialog names what cannot be read', /cannot be read here: somethingNew/.test(html(A)), html(A).slice(0, 300));
    const o = await A.offer(plain({ somethingNew: { game: 1 }, _backup: man(['somethingNew']) }));
    check('L2 nothing else in it: newer version, not a broken file', !o && A.said(/made by a newer version of Questa/), A.D);
    await A.apply(await A.backup());
    check('L3 the description of the file does not stay in the state', !('_backup' in A.S));
  }],
  ['Markdown list', async () => {
    const A = await start(); A.sb.__s = { tasks: [task('t', 'todo', 'late', { done: true, completedAt: new Date(2026, 11, 23, 0, 30).getTime() }), task('u', 'todo', 'undated', { done: true })] };
    const md = A.ev('buildTasksMarkdown(__s)');
    check('M1 a task ticked after midnight has the local day', /late.*2026-12-23/.test(md), md);
    check('M2 a task without a time has no day', !/undated.*(\d{4}-|NaN)/.test(md), md);
  }]
]);
