// snapshot-flow.test.js -- when a local snapshot is written and what it holds: a restored
// backup with its own markers (F5), an edit during the write (F15), closing the app (F106),
// a snapshot from the future (F81), the list without payloads (F105), no technical rows (F107).
const { open, profile, task, check, run, wait, DAY } = require('./_app-sandbox.js');
const start = async o => { const t = open(profile(), null, o); await wait(20); t.S.tasks = [task('a', 'todo', 'a')]; t.ev('save()'); await wait(10); return t; };
const leave = t => { const d = t.sb.document; d.visibilityState = 'hidden'; d.hidden = true; (t.listeners.doc.visibilitychange || []).forEach(f => f()); (t.listeners.win.pagehide || []).forEach(f => f()); };
const back = t => { const d = t.sb.document; d.visibilityState = 'visible'; d.hidden = false; (t.listeners.doc.visibilitychange || []).forEach(f => f()); };
const log = (t, id) => t.ev('logEvent({kind:"habit",taskId:' + JSON.stringify(id) + ',dir:1})');
const kinds = t => t.snapshots().map(s => s.type).join();
const ev = s => JSON.parse(s.payload).events.map(e => e.taskId).filter(Boolean).join();
run([
  ['a restored backup brings its own markers', async () => {
    const t = await start();
    t.ev('(k=>{S.prefs.gfs={daily:k.day,weekly:k.week,monthly:k.month}})(snapshotBoundaryKeys(Date.now()))');
    log(t, 'old'); await wait(10);
    await t.ev('takeSnapshot()'); log(t, 'new'); await wait(10); await t.ev('takeSnapshot()'); await t.ev('takeSnapshot()');
    check('the first one of the day is full, the others hold what came after', kinds(t) === 'full,delta,delta' && ev(t.snapshots()[0]) === 'old' && ev(t.snapshots()[1]) === 'new', [kinds(t), t.snapshots().map(ev)]);
    t.off.v += DAY; await t.ev('takeSnapshot()');
    check('the next day starts with a full one', kinds(t) === 'full,delta,delta,full', kinds(t));
  }],
  ['a snapshot is no change', async () => {
    const t = await start(), seq = t.S.__seq;
    await t.ev('takeSnapshot()');
    check('nothing is saved, so no sync is asked for', t.S.__seq === seq, [seq, t.S.__seq]);
  }],
  ['an edit while a snapshot is written', async () => {
    const t = await start();
    t.ev('openSettings()'); t.sb.__t = task('b', 'todo', 'b'); await wait(1);
    t.ev('S.tasks.push(structuredClone(__t)); save()'); await wait(40);
    check('it still counts as not in a snapshot', t.ev('IS_DIRTY') === true && t.snapshots().length === 1);
    leave(t); await wait(40);
    check('the next one has it', JSON.parse(t.snapshots().pop().payload).stateSnapshot.tasks.length === 2);
    check('then nothing is left to write', t.ev('IS_DIRTY') === false);
  }],
  ['closing the app', async () => {
    const t = await start(), rows = t.events().length;
    leave(t); await wait(40);
    check('two events, one snapshot written', t.snapshots().map(s => s.id).join() === '1', t.snapshots().map(s => s.id));
    back(t); await wait(10);
    check('no technical rows in the event log', t.events().length === rows, t.events().map(e => e.detail));
  }],
  ['the write fails', async () => {
    const t = await start(); t.p.idb.fail = n => n.includes('backups');
    t.ev('openSettings()'); await wait(30);
    check('it is tried again next time', t.ev('IS_DIRTY') === true && !t.ev('_flushPromise'));
    t.p.idb.fail = null; leave(t); await wait(40);
    check('and then stored', t.snapshots().length === 1);
  }],
  ['a snapshot made while the clock was ahead', async () => {
    const t = await start(); t.off.v += 400 * DAY; await t.ev('takeSnapshot()'); t.off.v -= 400 * DAY;
    await t.ev('takeSnapshot()'); log(t, 'x'); await wait(10); await t.ev('takeSnapshot()');
    const l = t.snapshots();
    check('today still gets a full one, and the delta has its events', kinds(t) === 'full,full,delta' && ev(l[2]) === 'x', [kinds(t), l.map(ev)]);
  }],
  ['a full snapshot that was never checked', async () => {
    const t = await start(); await t.ev('takeSnapshot()'); t.snapshots()[0].verified = false; await t.ev('takeSnapshot()');
    check('it cannot be restored, so today gets another one', kinds(t) === 'full,full', kinds(t));
  }],
  ['the restore list', async () => {
    const t = await start(); await t.ev('takeSnapshot()');
    const l = await t.ev('listSnapshots()');
    check('is read without the payloads', l.length === 1 && !('payload' in l[0]) && l[0].size === t.snapshots()[0].payload.length, Object.keys(l[0]));
    t.ev('openRestorePicker()'); await wait(20);
    const h = t.el('sheet').innerHTML;
    check('shows size and events and has the button', new RegExp((l[0].size / 1024).toFixed(1) + 'KB').test(h) && / events/.test(h) && h.includes('confirmRestore(' + l[0].id + ')'), h.slice(0, 600));
    t.S.tasks = []; await t.ev('confirmRestore(' + l[0].id + ')');
    check('and the snapshot comes back', t.S.tasks.map(x => x.id).join() === 'a');
  }],
]);
