// A restore must hold: in the next sync rounds, against a second tab, and at the next
// start. Real confirmRestore, applyImportSections, save() and merge (tests/_app-sandbox.js).
const { open, profile, cloud, wait, task, check, run, DAY } = require('./_app-sandbox.js');
const HOUR = 36e5;
const title = (d, id) => (d.S.tasks.find(t => t.id === id) || {}).title;
const add = (d, id) => d.ev("S.tasks.push({id:'" + id + "',type:'todo',title:'" + id + "',createdAt:now(),updatedAt:now(),tags:[],checklist:[],history:[]});save()");
const rename = (d, id, t) => d.ev("(t=>{t.title='" + t + "';t.updatedAt=now()})(S.tasks.find(t=>t.id==='" + id + "'));save()");
const remove = (d, id) => d.ev("S.tasks=S.tasks.filter(t=>t.id!=='" + id + "');delMark('" + id + "');save()");

// A, B and C share one Dropbox. The backup is made on A, then things go wrong on A and
// B, C is offline the whole time. restore(A, backup) brings the backup back on A.
async function threeDevices(offlineDays, restore){
  const c = cloud(), off = { v: 0 };
  const [A, B, C] = ['a', 'b', 'c'].map(x => open(profile(), c, { id: x.repeat(12), offset: off })); await wait(30);
  const sync = async (...l) => { for(const d of l){ await d.ev('syncNow()'); off.v += 60e3; } };
  A.S.tasks = [task('gone', 'todo', 'gone'), task('text', 'todo', 'good text'), task('f', 'todo', 'f'), task('g', 'todo', 'g'), task('d', 'daily', 'daily', { streak: 7 })];
  A.S.rewards = [{ id: 'r', title: 'good reward', cost: 5, updatedAt: Date.now() - DAY }];
  A.S.char.lvl = 9; A.S.char.gold = 500; A.ev('save()'); await sync(A, B, C, A, B, C);
  await A.ev('takeSnapshot()');
  const backup = { file: await A.backup(), snap: A.snapshots().pop().id }; off.v += DAY;

  remove(A, 'gone'); rename(A, 'text', 'bad text'); remove(A, 'r'); A.ev("S.rewards=[];delMark('r');S.char.lvl=3;S.char.gold=20;save()");
  add(A, 'newA'); add(B, 'newB'); add(C, 'newC'); rename(C, 'f', 'f edited on C'); off.v += HOUR; rename(C, 'text', 'offline text');
  await sync(A, B, A, B); off.v += DAY; add(B, 'newB2'); off.v += HOUR;
  A.D.length = 0;
  await restore(A, backup); off.v += 60e3;
  await sync(A, B, A, B);
  const two = [A, B].map(d => [title(d, 'gone'), title(d, 'text'), d.S.rewards.map(r => r.title).join(), d.S.char.lvl, d.S.char.gold].join());
  off.v += 2 * DAY; rename(C, 'g', 'g edited later'); add(B, 'late'); await sync(B, A);
  off.v += (offlineDays - 5) * DAY; await sync(C, A, B, C, A, B);
  return { A, B, C, two };
}
const all = (r, f) => [r.A, r.B, r.C].map(f);
const every = (r, f, want) => all(r, f).every(x => x === want);

async function holds(n, days, restore){
  const r = await threeDevices(days, restore);
  check(n + 'a both devices show the restored state after syncing', r.two.every(x => x === 'gone,good text,good reward,9,500'), r.two);
  check(n + 'b a third device, offline for ' + days + ' days, does not undo it', every(r, d => title(d, 'text'), 'good text') && every(r, d => title(d, 'gone'), 'gone') && every(r, d => d.S.char.lvl, 9),
    all(r, d => [title(d, 'text'), title(d, 'gone'), d.S.char.lvl]));
  check(n + 'c tasks made since the backup are not lost', ['newA', 'newB', 'newB2', 'newC', 'late'].every(id => every(r, d => title(d, id), id)), all(r, d => d.S.tasks.map(t => t.id)));
  check(n + 'd edits of records the restore did not change are kept', every(r, d => title(d, 'f'), 'f edited on C') && every(r, d => title(d, 'g'), 'g edited later'), all(r, d => [title(d, 'f'), title(d, 'g')]));
  check(n + 'e the daily is one record with its streak', every(r, d => d.S.tasks.filter(t => t.id === 'd').length, 1));
  return r;
}

// One browser, two tabs. Tab 2 has the state from before the restore.
async function secondTab(n, put, want){
  const p = profile(), A = open(p); await wait(20);
  A.S.tasks = [task('old', 'todo', 'old')]; A.ev('save()'); await wait(10);
  await A.ev('takeSnapshot()'); const backup = { file: await A.backup(), snap: A.snapshots().pop().id };
  A.S.tasks = [task('other', 'todo', 'other')]; for(let i = 0; i < 4; i++) A.ev('save()'); await wait(10);
  const T2 = open(p); await wait(20);
  const mirror = p.idb.stores.state.m.get('S');
  await put(A, backup); await wait(20);
  T2.ev('save()');
  const stored = JSON.parse(p.ls.get('questa.save.v1')).tasks.map(t => t.id).join();
  check(n + 'a a second tab takes the new state over', T2.S.tasks.map(t => t.id).join() === want && stored === want, [T2.S.tasks.map(t => t.id), stored]);
  p.idb.stores.state.m.set('S', mirror);   // the IndexedDB write was lost: app killed right after
  const next = open(p); await next.ev('reconcileDurableState()'); await wait(10);
  check(n + 'b an older IndexedDB copy does not win at the next start', next.S.tasks.map(t => t.id).join() === want, next.S.tasks.map(t => t.id));
}
const snapRestore = (d, b) => d.ev('confirmRestore(' + b.snap + ')');

run([
  ['snapshot restore, C offline 28 days', async () => {
    const r = await holds('R1', 28, snapRestore);
    check('R1f the question says what happens on the other devices', r.A.said(/^confirm: Confirm Restore .*wins on all your devices\. Tasks made after the backup are kept/), r.A.D[0]);
  }],
  ['snapshot restore, C offline 200 days', () => holds('R2', 200, snapRestore)],
  ['import, Replace all', () => holds('I1', 28, (d, b) => d.apply(b.file, null, 'replace'))],
  ['import of some sections', async () => {
    const r = await threeDevices(28, (d, b) => d.apply(b.file, ['todos', 'rewards'], 'replace'));
    check('I2 to-dos and rewards hold on all devices, the character was not touched', r.two.every(x => x === 'gone,good text,good reward,3,20') && every(r, d => title(d, 'text'), 'good text'), r.two);
  }],
  ['import, Merge', async () => {
    const r = await threeDevices(28, (d, b) => d.apply(b.file, null, 'merge'));
    check('I3a what was deleted comes back and stays', every(r, d => title(d, 'gone'), 'gone') && every(r, d => d.S.rewards.length, 1));
    check('I3b the newer text wins, as the dialog says', every(r, d => title(d, 'text') !== 'good text', true), all(r, d => title(d, 'text')));
  }],
  ['not connected', async () => {
    const A = open(profile()); await wait(20); const at = Date.now() - 5 * DAY;
    A.S.tasks = [task('x', 'todo', 'x', { updatedAt: at }), task('y', 'todo', 'y', { updatedAt: at })]; A.S.char.lvl = 5; A.ev('save()');
    const file = await A.backup(), stamp = JSON.parse(JSON.stringify(A.S.char.updatedAt));
    rename(A, 'x', 'new x'); remove(A, 'y'); A.S.char.lvl = 1; A.ev('save()'); A.D.length = 0;
    await A.apply(file);
    const t = id => A.S.tasks.find(q => q.id === id);
    check('N1 a changed record keeps the stamp from the file', t('x').title === 'x' && t('x').updatedAt === at);
    check('N2 a record that was deleted here is stamped, or the deletion would win later', t('y').updatedAt > at && A.S.deletions.length === 1, A.S.deletions);
    check('N3 the character keeps the stamp from the file', A.S.char.lvl === 5 && A.S.char.updatedAt === stamp, [A.S.char.updatedAt, stamp]);
  }],
  ['import first, connect Dropbox later', async () => {
    const c = cloud(), off = { v: 0 }, O = open(profile(), c, { id: 'o'.repeat(12), offset: off }); await wait(20);
    O.S.char.lvl = 5; O.S.char.gold = 100; O.ev('save()'); const file = await O.backup(); off.v += DAY;
    O.S.char.lvl = 9; O.S.char.gold = 900; O.ev('save()'); await O.ev('syncNow()'); off.v += DAY;
    const N = open(profile(), c, { id: 'n'.repeat(12), offset: off, enabled: false }); await wait(20);
    await N.apply(file); N.ev('syncCfgSave({enabled:true})'); off.v += 60e3;
    await N.ev('syncNow()'); await O.ev('syncNow()');
    check('N4 the current character wins against the one in the old backup', N.S.char.lvl === 9 && O.S.char.lvl === 9 && O.S.char.gold === 900, [N.S.char.lvl, O.S.char.lvl]);
  }],
  ['connected: what was never uploaded is kept, the rest of the backup wins', async () => {
    for(const [n, restore] of [['U1', snapRestore], ['U2', (d, b) => d.apply(b.file, null, 'replace')]]){
      const c = cloud(), off = { v: 0 }, [A, B] = ['a', 'b'].map(x => open(profile(), c, { id: x.repeat(12), offset: off })); await wait(30);
      const sync = async (...l) => { for(const d of l){ await d.ev('syncNow()'); off.v += 60e3; } };
      const view = (id, name) => ({ id, name, createdAt: 1, updatedAt: Date.now() - DAY });
      A.S.tasks = [task('old', 'todo', 'old'), task('dead', 'todo', 'dead')]; A.S.prefs.an = { views: [view('v0', 'first')], metrics: [] }; A.ev('save()'); await sync(A, B);
      await A.ev('takeSnapshot()'); const backup = { file: await A.backup(), snap: A.snapshots().pop().id }; off.v += HOUR;
      A.ev('S.prefs.paused=true;S.prefs.pausedAt=now();save()'); await sync(A, B);
      add(A, 'fresh'); A.S.rewards.push({ id: 'rw', title: 'rw', cost: 1, updatedAt: Date.now() + off.v }); A.S.prefs.an.views.push(view('v1', 'second')); A.ev('save()');   // no sync
      add(A, 'binned'); remove(A, 'binned');
      await restore(A, backup); await sync(A, B, A, B);
      const see = d => [d.S.tasks.map(t => t.id).sort().join('+'), d.S.rewards.some(r => r.id === 'rw'), (d.S.prefs.an.views || []).map(v => v.id).sort().join('+'), !!d.S.prefs.paused].join();
      check(n + ' new task, reward and view are on both devices, a deleted one is not, pause is off as in the backup',
        [A, B].every(d => see(d) === 'dead+fresh+old,true,v0+v1,false'), [see(A), see(B)]);
    }
  }],
  ['connected, first sync not done yet: Merge does not beat the character in Dropbox', async () => {
    const c = cloud(), off = { v: 0 }, [A, B] = ['a', 'b'].map(x => open(profile(), c, { id: x.repeat(12), offset: off })); await wait(30);
    A.S.char.lvl = 5; A.S.char.gold = 100; A.ev('save()'); const file = await A.backup(); off.v += DAY;
    A.S.char.lvl = 9; A.S.char.gold = 900; A.ev('save()'); await A.ev('syncNow()'); off.v += DAY;
    await B.apply(file, null, 'merge'); for(const d of [B, A, B]){ await d.ev('syncNow()'); off.v += 60e3; }
    check('U3 level 9 stays', [A, B].every(d => d.S.char.lvl === 9 && d.S.char.gold === 900), [A.S.char.lvl, B.S.char.lvl]);
  }],
  ['file from before the stamps, connect Dropbox later', async () => {
    const c = cloud(), off = { v: 0 }, O = open(profile(), c, { id: 'o'.repeat(12), offset: off }); await wait(20);
    const old = JSON.parse(JSON.stringify(O.S.char)); old.lvl = 5; old.gold = 100; delete old.updatedAt;
    O.S.char.lvl = 9; O.S.char.gold = 900; O.ev('save()'); await O.ev('syncNow()'); off.v += DAY;
    const N = open(profile(), c, { id: 'n'.repeat(12), offset: off, enabled: false }); await wait(20);
    await N.apply(JSON.stringify({ char: old, tasks: [], rewards: [], prefs: {}, tags: [] })); N.ev('syncCfgSave({enabled:true})'); off.v += 60e3;
    await N.ev('syncNow()'); await O.ev('syncNow()');
    check('N5 the current character wins', O.S.char.lvl === 9 && O.S.char.gold === 900, [O.S.char.lvl, O.S.char.gold]);
  }],
  ['the old character is imported again after a fresh start was pushed', async () => {
    const c = cloud(), off = { v: 0 }, [A, B] = ['a', 'b'].map(x => open(profile(), c, { id: x.repeat(12), offset: off })); await wait(30);
    A.S.char.lvl = 9; A.ev('save()'); const file = await A.backup();
    for(const d of [A, B]){ await d.ev('syncNow()'); off.v += 60e3; }
    A.ev('S.char=freshState().char;save()'); await A.ev('syncForcePush()'); off.v += 60e3;
    await A.apply(file, null, 'merge'); for(const d of [A, B, A]){ await d.ev('syncNow()'); off.v += 60e3; }
    check('F1 level 9 is back and stays', [A, B].every(d => d.S.char.lvl === 9), [A.S.char.lvl, B.S.char.lvl]);
  }],
  ['second tab, snapshot', () => secondTab('T1', snapRestore, 'old')],
  ['second tab, import', () => secondTab('T2', (d, b) => d.apply(b.file), 'old')],
  ['second tab, reset', () => secondTab('T3', d => d.ev('resetEverything()'), '')]
]);
