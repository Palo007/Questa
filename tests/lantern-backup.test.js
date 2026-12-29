// The story game in the app: host, export, import, old saves, snapshots, restore, reset.
const fs = require('fs'), path = require('path');
const { open, profile, cloud, wait, task, check, run, DAY } = require('./_app-sandbox.js');
const L = require('../lantern.js');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'lantern', 'backup-with-game.json'), 'utf8'));
const GAME = L.parseFile(fixture.lantern).game;
const LR = L.LANTERN_ROAD, lr = g => L.storyOf(g, LR);
const further = () => { const g = L.parse(GAME).game; lr(g).walked += 4; lr(g).at += 1000; return g; };
const behind = () => { const g = L.parse(GAME).game; lr(g).walked = 0; lr(g).choices = lr(g).choices.slice(0, 1); return g; };

async function start(opt){
  const A = open(profile(), cloud(), Object.assign({ lantern: true, id: 'dev-a', enabled: false }, opt));
  await wait(20);
  A.S.tasks = [task('t', 'todo', 'mine')]; A.ev('save()');
  return A;
}
async function seed(A, game){
  A.sb.__g = JSON.stringify(game);
  await A.ev('LanternStore.change(() => ({ game: JSON.parse(__g), replaceBroken: true }))');
  await wait(10);
}
const held = A => A.ev('LanternStore.read()');
const canon = async A => { const h = await held(A); return h.game ? L.canon(h.game) : null; };
const kv = (A, key) => A.p.idb.stores.kv.m.get(key);
const dataOf = (A, text) => { A.sb.__t = text; return A.ev('(()=>{const p=JSON.parse(__t);const d=_detokenizeSnapshot(p);d._backup=p._backup;return d})()'); };
const go = async (A, text, mode, keys) => { await A.apply(text, keys, mode); await wait(200); };
const plainFile = o => JSON.stringify(Object.assign({ version: 1 }, o));

run([
  ['round trip', async () => {
    const A = await start(); await seed(A, GAME);
    const text = await A.backup();
    const keys = Object.keys(dataOf(A, text));
    check('E1 the game stands in S, directly before the events', Object.keys(JSON.parse(text).S).pop() !== undefined && keys.indexOf('lantern') >= 0, keys);
    check('E2 with every box it is a full backup', !JSON.parse(text)._backup.partial);
    check('E3 S itself holds no game', !('lantern' in A.S));
    const B = await start();
    await go(B, text, 'replace');
    check('I1 a full file gives the game', lr((await held(B)).game).walked === lr(GAME).walked, B.D);
    check('I2 and the tasks, and S holds no game', B.S.tasks.length === 1 && !('lantern' in B.S), B.D);
    check('I3 the class goes to the character', B.S.char.cls === GAME.class[0], [B.S.char.cls, GAME.class[0]]);
    const only = await A.backup(['lantern']);
    check('E4 a file with only the game is partial', JSON.parse(only)._backup.sections.join() === 'lantern');
    const C = await start();
    await go(C, only, 'merge');
    check('I4 only the game: imported, tasks untouched', lr((await held(C)).game).walked === lr(GAME).walked && C.S.tasks[0].title === 'mine', C.D);
  }],
  ['no game: the file as before', async () => {
    const A = await start();
    const full = JSON.parse(await A.backup()), without = JSON.parse(await A.backup(A.ev("ioAllSectionKeys().filter(k => k !== 'lantern')")));
    for(const f of [full, without]){ delete f._backup.exportedAt; delete f._backup.hash; }
    check('N1 no key and the same file', JSON.stringify(full) === JSON.stringify(without) && !('lantern' in full.S));
    const fresh = L.newGame(Date.now(), 'UTC', 'dev-a', 'g1');
    await seed(A, fresh);
    check('N2 a game that is not started is not exported', !('lantern' in JSON.parse(await A.backup()).S));
    A.S.lantern = { left: 'over' };
    check('N3 one left over in S is dropped at export', !('lantern' in JSON.parse(await A.backup()).S));
    check('N4 and at start', !('lantern' in A.ev('migrate(JSON.parse(JSON.stringify(S)))')));
  }],
  ['old backup', async () => {
    const A = await start(); await seed(A, GAME);
    await go(A, plainFile({ char: A.S.char, tasks: [task('x', 'todo', 'theirs')], rewards: [], tags: [] }), 'replace');
    check('O1 tasks replaced as before, the game stays', A.S.tasks.map(t => t.title).join() === 'theirs' && (await canon(A)) === L.canon(GAME), A.D);
  }],
  ['damaged and newer', async () => {
    for(const [name, bad, re] of [['damaged', { v: 1 }, /is damaged and was skipped/], ['newer', { v: 99 }, /needs a newer Questa and was skipped/]]){
      const A = await start();
      await go(A, plainFile({ tasks: [task('x', 'todo', 'theirs')], lantern: bad }), 'replace');
      check('D1 ' + name + ': the rest is imported, with the message', A.S.tasks[0].title === 'theirs' && A.said(re) && !(await held(A)).game && !('lantern' in A.S), A.D);
      A.D.length = 0;
      check('D2 ' + name + ': only the game: no dialog', !(await A.offer(plainFile({ lantern: bad, _backup: { partial: true, sections: ['lantern'] } }))) && A.said(re), A.D);
    }
  }],
  ['merge and replace', async () => {
    const file = plainFile({ lantern: behind() });
    const A = await start(); await seed(A, GAME);
    await go(A, file, 'merge');
    check('M1 merge keeps the further story', lr((await held(A)).game).walked === lr(GAME).walked, A.D);
    check('M2 merge writes no safety copy', kv(A, 'safety') === undefined);
    await go(A, file, 'replace');
    check('R1 replace takes the story of the file', lr((await held(A)).game).walked === 0, A.D);
    check('R2 with a safety copy of the own game', lr(L.parse(kv(A, 'safety')).game).walked === lr(GAME).walked);
    check('R3 not connected: no pending mark', (await held(A)).local.pending === null);
    const B = await start({ lantern: 'on', enabled: true }); await seed(B, GAME);
    await go(B, file, 'replace');
    check('R4 connected: pending mark', typeof (await held(B)).local.pending === 'string', B.D);
    const C = await start({ lantern: 'on', enabled: true });
    await go(C, file, 'merge');
    const h = await held(C);
    check('R5 no own game: merge takes the file, without pending', lr(h.game).walked === 0 && h.local.pending === null, C.D);
  }],
  ['the import dialog', async () => {
    for(const [name, other, ticked] of [['own further', behind(), false], ['file further', further(), true]]){
      const A = await start(); await seed(A, GAME);
      A.ev('__real = showImportSectionPicker');
      A.sb.__file = { size: 10, text: plainFile({ lantern: other }) };
      A.ev('importData({target:{files:[__file],value:""}})'); await wait(400);
      const html = A.el('sheet').innerHTML;
      const box = (html.match(/data-iokey="lantern"[^>]*>/) || [''])[0];
      check('P1 ' + name + ': the box', box !== '' && / checked/.test(box) === ticked, box);
      check('P2 ' + name + ': both stories', /Here: stage \d+, \d+ scenes?\. In the file: stage \d+, \d+ scenes?\./.test(html), html.slice(0, 900));
    }
  }],
  ['the import dialog: a game here that can\'t be read', async () => {
    for(const [name, bad, said, ticked] of [['damaged', '{broken', 'Here: a damaged game. It will be replaced; a safety copy is kept. ', true],
      ['newer', '{"v":99}', 'Here: a game from a newer Questa. It will be replaced; a safety copy is kept. ', false]]){
      const A = await start(); await seed(A, GAME);
      A.p.idb.stores.kv.m.set('game', bad);
      A.sb.__file = { size: 10, text: plainFile({ lantern: GAME }) };
      A.ev('importData({target:{files:[__file],value:""}})'); await wait(400);
      const html = A.el('sheet').innerHTML;
      const box = (html.match(/data-iokey="lantern"[^>]*>/) || [''])[0];
      check('B1 ' + name + ': said', html.indexOf(said + 'In the file: stage ') >= 0, html.slice(0, 900));
      check('B2 ' + name + ': the box', box !== '' && / checked/.test(box) === ticked, box);
      check('B3 ' + name + ': no claim that all is ticked', !/Everything is ticked/.test(html));
    }
  }],
  ['an old save file', async () => {
    const legacy = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'lantern', 'legacy.json'), 'utf8'));
    const c = (legacy.cases || legacy)[0];
    const save = (c.in || c).save;
    const A = await start();
    const text = typeof save === 'string' ? save : JSON.stringify(save);
    const o = await A.offer(text);
    check('S1 offered as a file with only the game', !!o && o.detected.join() === 'lantern', A.D);
    A.sb.__o = o; await A.ev("applyImportSections(__o.data, ['lantern'], 'merge')"); await wait(60);
    check('S2 and imported, tasks untouched', !!(await held(A)).game && A.S.tasks[0].title === 'mine', A.D);
  }],
  ['snapshot and restore', async () => {
    const A = await start(); await seed(A, GAME);
    const id = await A.ev('writeSnapshot("full")'); await wait(20);
    const rec = A.snapshots().find(r => r.id === id);
    check('T1 the snapshot carries the game as text', JSON.parse(rec.payload).lantern === L.canon(GAME));
    await seed(A, further());
    await A.ev('confirmRestore(' + id + ')'); await wait(60);
    check('T2 restore is a Replace, also with the game off', lr((await held(A)).game).walked === lr(GAME).walked, A.D);
    check('T3 with a safety copy', lr(L.parse(kv(A, 'safety')).game).walked === lr(GAME).walked + 4);
    const B = await start();
    const bare = await B.ev('writeSnapshot("full")'); await wait(20);
    check('T4 no game: no key in the snapshot', !('lantern' in JSON.parse(B.snapshots().find(r => r.id === bare).payload)));
    await seed(B, GAME);
    await B.ev('confirmRestore(' + bare + ')'); await wait(60);
    check('T5 a snapshot without it leaves the game alone', (await canon(B)) === L.canon(GAME), B.D);
  }],
  ['reset', async () => {
    const A = await start({ lantern: 'on' }); await seed(A, GAME);
    const linkNo = (await held(A)).local.linkNo;
    A.ev('resetEverything()'); await wait(100);
    const h = await held(A);
    check('X1 the game, its safety copy and the switch are gone', !h.game && kv(A, 'safety') === undefined && !A.ls.getItem('questa.lantern.on'), A.D);
    check('X2 a running sync step is shut out', h.local.linkNo > linkNo, [linkNo, h.local.linkNo]);
  }],
  ['the host', async () => {
    const A = await start({ lantern: 'on' }); await wait(40);
    A.ev('__h = lanternHost()');
    const book = A.ev('__h.book()');
    const parts = book && require('../lantern-story.js').countParts(GAME, { [LR]: book });
    check('H1 book: stages with their Shade, finds as ids', !!parts && parts.stages.some(s => s.shade === true) && parts.finds.every(f => typeof f === 'string'), parts && parts.finds.slice(0, 2));
    check('H2 zone, device, switch, not connected', A.ev('__h.zone()').length > 0 && A.ev('__h.dev()') === 'dev-a' && A.ev('__h.enabled()') && !A.ev('__h.connected()'));
    A.ev("logEvent({kind:'habitTap', dir:1, taskId:'t'})"); await wait(20);
    check('H3 events come from the log', (await A.ev('__h.events({from:0})')).some(e => e.taskId === 't'));
    const stamp = A.S.char.updatedAt;
    A.ev('__h.setClass(S.char.cls)');
    check('H4 the same class writes nothing', A.S.char.updatedAt === stamp);
    A.ev("syncCfgSave({enabled:true,refreshToken:'t'}); __h.setClass('Mage')");
    check('H5 connected: another class is stored and stamped', A.S.char.cls === 'Mage' && A.S.char.updatedAt > (stamp || 0), [A.S.char.cls, stamp, A.S.char.updatedAt]);
    const connected = A.S.char.updatedAt;
    await wait(5); A.ev('__h.setClass(S.char.cls)');
    check('H7 connected: the same class writes nothing', A.S.char.updatedAt === connected, [connected, A.S.char.updatedAt]);
    check('H8 a game in a file is found though its list leaves it out',
      A.ev("detectExportSections({lantern:{v:1}, habits:[], _backup:{partial:true, sections:['habits']}})").indexOf('lantern') !== -1);
    await seed(A, GAME);
    A.ev('death()'); await wait(20);
    check('H6 a fall is noted', (await held(A)).game.comeback[0] > GAME.comeback[0]);
  }],
  ['the class while not connected', async () => {
    const old = Date.now() - 60 * DAY, mid = Date.now() - 2 * DAY;
    for(const mode of ['replace', 'merge']){
      const c = cloud();
      const set = (X, o) => X.ev('S.char=Object.assign(S.char,' + JSON.stringify(o) + ');_adoptStateStamps();save()');
      const B = open(profile(), c, { id: 'dev-b' });
      set(B, { lvl: 30, gold: 500, updatedAt: mid });
      await B.ev('syncNow()'); await wait(40);
      const A = open(profile(), c, { lantern: 'on', id: 'dev-a', enabled: false }); await wait(20);
      set(A, { cls: 'none yet', lvl: 5, gold: 10, updatedAt: old });
      const X = await start(); await seed(X, GAME);
      await go(A, await X.backup(['lantern']), mode, ['lantern']);
      check('K1 ' + mode + ': the class is set, the stamp stays', A.S.char.cls === GAME.class[0] && A.S.char.updatedAt === old, [A.S.char.cls, A.S.char.updatedAt - old]);
      A.ev('syncCfgSave({enabled:true,refreshToken:"t"})');
      await A.ev('syncNow()'); await wait(40); await B.ev('syncNow()'); await wait(40);
      check('K2 ' + mode + ': level 30 stays on both devices', A.S.char.lvl === 30 && B.S.char.lvl === 30, [A.S.char.lvl, B.S.char.lvl]);
    }
  }],
  ['an unreadable game is said', async () => {
    for(const [name, spoil] of [['damaged', A => A.p.idb.stores.kv.m.set('game', '{broken')], ['newer', A => A.p.idb.stores.kv.m.set('game', '{"v":99}')],
      ['blocked', A => { A.p.idb.fail = n => n.includes('kv'); }]]){
      const A = await start({ lantern: 'on' }); await seed(A, GAME); spoil(A);
      A.ev('showExportChooser = (b, f, n, o) => { __shown = { opts: o }; }; __shown = null');
      A.ev('runExport(ioAllSectionKeys())'); await wait(60);
      const o = A.ev('__shown && __shown.opts');
      check('U1 ' + name + ': the file comes, with the message', !!o && /Lantern Road could not be read/.test(o.hint), [o, A.D]);
      check('U2 ' + name + ': and it does not count as a backup', !!o && o.isBackup === false, o);
      const err = await A.ev('buildBackupFile([]).then(() => "", e => e.message)');
      check('U3 ' + name + ': the automatic backup is not written', /Lantern Road could not be read/.test(err), err);
      A.ev('__w = []; console.warn = (...a) => __w.push(a.join(" "))');
      const id = await A.ev('writeSnapshot("full")'); await wait(20);
      const rec = A.snapshots().find(r => r.id === id);
      check('U4 ' + name + ': the snapshot is written without it and says so', !!rec && !('lantern' in JSON.parse(rec.payload)) && A.ev('__w').some(x => /lantern snapshot/.test(x)), A.ev('__w'));
    }
  }],
  ['a game database that does not answer', async () => {
    const p = profile(), real = p.idb.open;
    p.idb.open = (n, v) => n === 'questa-lantern' ? {} : real(n, v);
    const B = open(p, cloud(), { lantern: 'on', id: 'dev-a', enabled: false, setTimeout: (f, ms) => setTimeout(f, ms) });
    B.sb.clearTimeout = clearTimeout;
    const t = Date.now();
    const id = await B.ev('writeSnapshot("full")');
    check('V1 a snapshot waits 1 s at most', !!id && Date.now() - t < 3000, Date.now() - t);
  }],
  ['reset that cannot erase', async () => {
    const A = await start({ lantern: 'on' }); await seed(A, GAME);
    A.p.idb.fail = n => n.includes('kv');
    A.ev('resetEverything()'); await wait(100);
    check('X3 it says the game could not be erased', A.said(/alert: .*could not be erased/), A.D);
  }],
  ['one dialog for both', async () => {
    const A = await start(); await seed(A, GAME);
    A.ev("logEvent({kind:'complete',taskId:'q',taskTitle:'x'})"); await wait(20);
    const text = await A.backup();
    const gameDown = X => { X.p.idb.fail = n => n.includes('kv'); };
    const alerts = X => X.D.filter(x => x.startsWith('alert: '));
    const both = /only 0 of 1 events[\s\S]*Lantern Road could not be saved/;
    const B = await start();
    B.ev('bulkAddEvents = async a => ({ added: 0, failed: a.length, aborted: true }); __html = []; const __al = alertDialog; alertDialog = (t, x, h) => { __html.push(h || ""); return __al(t, x); }');
    gameDown(B);
    await go(B, text, 'replace');
    check('Y1 import: one dialog, the task message first', alerts(B).length === 1 && both.test(alerts(B)[0]), B.D);
    check('Y2 and both texts are visible beside the summary', B.ev('__html').some(h => both.test(h) && /evSummary/.test(h)), B.ev('__html'));
    const id = await A.ev('writeSnapshot("full")'); await wait(20);
    A.ev('bulkAddEvents = async a => ({ added: 0, failed: a.length, aborted: true })');
    gameDown(A); A.D.length = 0;
    await A.ev('confirmRestore(' + id + ')'); await wait(60);
    check('Y3 restore: one dialog with both', alerts(A).length === 1 && /events could be written[\s\S]*Lantern Road could not be saved/.test(alerts(A)[0]), A.D);
  }],
  ['the story game is not loaded', async () => {
    const A = await start(); await seed(A, GAME);
    const full = await A.backup(), only = await A.backup(['lantern']);
    const B = open(profile(), cloud(), { id: 'dev-b', enabled: false });
    for(const [name, text] of [['full', full], ['game only', only]]){
      B.D.length = 0; await B.offer(text);
      check('Z1 ' + name + ': the skipped game is named', B.said(/Lantern Road in this file.*not loaded|not loaded.*Lantern Road in this file/), B.D);
    }
    B.D.length = 0; await B.ev('lanternRestore("{}")');
    check('Z2 a restore says it too', B.said(/not loaded/), B.D);
  }],
  ['the event log cannot be read', async () => {
    const A = await start(); await seed(A, GAME);
    A.ev("logEvent({kind:'complete',taskId:'q',taskTitle:'x'})"); await wait(20);
    const text = await A.backup();
    const B = await start(); B.p.idb.fail = n => n.includes('events');
    await go(B, text, 'replace', ['events', 'lantern']);
    check('W1 the game is in, and the message does not say otherwise', !!(await held(B)).game && !B.said(/nothing was imported/) && B.said(/events were not imported/), B.D);
  }],
  ['over a game that is newer or damaged', async () => {
    for(const [name, bad] of [['newer', '{"v":99}'], ['damaged', '{broken']]) for(const mode of ['replace', 'merge']){
      const A = await start(); await seed(A, GAME);
      const text = await A.backup(['lantern']);
      A.p.idb.stores.kv.m.set('game', bad);
      await go(A, text, mode, ['lantern']);
      check('G1 ' + name + ' ' + mode + ': the import replaces it and keeps the raw text', (await held(A)).status === 'ok' && kv(A, 'safety') === bad, [kv(A, 'safety'), A.D]);
    }
  }],
  ['the game box, and after the import', async () => {
    const A = await start(); await seed(A, GAME);
    const text = await A.backup();
    const B = await start();
    await go(B, text, 'replace', ['todos']);
    check('J1 an unticked game is not imported', !(await held(B)).game, B.D);
    const C = await start({ lantern: 'on' });
    C.ev('__n = []; const __c = LanternStore.countNow; LanternStore.countNow = o => { __n.push(!!(o && o.full)); return __c(o); }; __s = 0; scheduleSync = () => { __s++; }');
    await go(C, text, 'replace', ['lantern']);
    check('J2 counted in full, class given, sync asked', C.ev('__n').includes(true) && C.S.char.cls === GAME.class[0] && C.ev('__s') > 0, [C.ev('__n'), C.S.char.cls, C.ev('__s')]);
  }],
  ['connected, strict events, the state before the game is read', async () => {
    const A = await start({ lantern: 'on', enabled: true });
    check('N5 connected with the game on', A.ev('lanternHost().connected()') === true);
    A.ev('setLantern(false)');
    check('N6 not with the game off', A.ev('lanternHost().connected()') === false);
    A.p.idb.fail = n => n.includes('events');
    check('N7 events that cannot be read are not an empty list', await A.ev('lanternHost().events({from:0})') === null);
    A.p.idb.fail = null;
    A.ev('setLantern(true)'); await seed(A, GAME);
    A.ev("lanternForExport = async () => { S.tasks[0].title = 'changed meanwhile'; return null; }");
    check('N8 the file holds the state from before the game was read', JSON.parse(await A.backup()).S && !/changed meanwhile/.test(await (async () => { A.ev("S.tasks[0].title = 'mine'"); return A.backup(); })()));
  }],
  ['the quick count, and the game switched off', async () => {
    for(const mode of ['on', true]){
      const timers = [];
      const A = await start({ lantern: mode, setTimeout: (f, ms) => { if(ms === 400) timers.push(f); return 0; } });
      await seed(A, GAME);
      A.ev('__n = 0; const __c = LanternStore.countNow; LanternStore.countNow = o => { __n++; return __c(o); }; __f = 0; const __fall = LanternStore.noteFall; LanternStore.noteFall = () => { __f++; return __fall(); }');
      timers.length = 0; A.ev('_lanternTimer = null');
      A.ev("logEvent({kind:'habitTap', dir:1, taskId:'t'})");
      timers.forEach(f => f()); A.ev('death()'); await wait(40);
      const on = mode === 'on';
      check('Q' + (on ? '1 one count after a tap, the fall noted' : '2 game off: nothing is called'),
        A.ev('__n') === (on ? 1 : 0) && A.ev('__f') === (on ? 1 : 0), [A.ev('__n'), A.ev('__f')]);
    }
  }],
  ['story packages in a file', async () => {
    const both = () => { const g = L.install(L.parse(GAME).game, 'moss', 2, 'Moss <b>', 'Ann', 1, GAME.saved + 1), s = L.storyOf(g, 'moss');
      s.prologueWalked = 1; s.walked = 2; return g; };
    const A = await start({ lantern: 'on' }); await seed(A, GAME);
    await A.ev('lanternBooks()');
    const where = async g => { A.sb.__w = JSON.stringify(g); return A.ev('lanternBooks().then(b => lanternWhere(JSON.parse(__w), b))'); };
    const road = await where(GAME), n = lr(GAME).walked;
    check('P1 only The Lantern Road: the text as before', /^stage \d+, \d+ scenes?$/.test(road) && road.endsWith(', ' + n + (n === 1 ? ' scene' : ' scenes')), road);
    const two = await where(both());
    check('P2 each story with its name, the active one first', /^The Lantern Road: stage \d+, \d+ of \d+ scenes; Moss <b>: 2 scenes$/.test(two), two);
    const none = L.uninstall(GAME, LR, GAME.saved + 1);
    check('P3 no story in the file', await where(none) === 'no story', await where(none));
    const mossOn = L.activate(both(), 'moss', GAME.saved + 2);
    // Own is further on The Lantern Road, but the file plays Moss: there it is the file that is further.
    await seed(A, further());
    A.sb.__m = plainFile({ lantern: mossOn }); A.sb.__b = plainFile({ lantern: behind() });
    const ahead = name => A.ev(`(async () => { const d = JSON.parse(${name}); const f = lanternTake(d); const old = showImportSectionPicker; showImportSectionPicker = () => {};
      try { await lanternShowPicker(d, ['lantern'], f); } finally { showImportSectionPicker = old; } return f.ownFurther; })()`);
    check('P4 compared on the story the file plays', await ahead('__m') === false && await ahead('__b') === true);
    A.D.length = 0;
    await go(A, plainFile({ lantern: mossOn }), 'replace');
    check('P5 after the import the missing files are named', A.said(/Install here: Moss <b>/), A.D);
    check('P6 the story came with it', L.storyOf((await held(A)).game, 'moss').walked === 2 && L.activePack((await held(A)).game) === 'moss');
    const text = await A.backup();
    const B = await start(); await go(B, text, 'replace');
    check('P7 a backup carries all packages', L.storyOf((await held(B)).game, 'moss').walked === 2 && lr((await held(B)).game).walked === lr(GAME).walked, B.D);
  }],
  ['a backup of version 1', async () => {
    const A = await start({ lantern: 'on' });
    check('V1 the fixture is one', fixture.lantern.v === 1);
    await go(A, plainFile({ lantern: fixture.lantern }), 'merge');
    check('V2 merge into nothing takes it', (await held(A)).game.v === 2 && lr((await held(A)).game).walked === lr(GAME).walked, A.D);
    check('V3 no story is called missing', !A.said(/Install here/), A.D);
    await seed(A, further());
    await go(A, plainFile({ lantern: fixture.lantern }), 'replace');
    check('V4 replace too, with a safety copy', lr((await held(A)).game).walked === lr(GAME).walked && lr(L.parse(kv(A, 'safety')).game).walked === lr(GAME).walked + 4);
    const before = await canon(A);
    await go(A, plainFile({ tasks: [task('x', 'todo', 'theirs')], lantern: Object.assign(JSON.parse(L.canon(GAME)), { v: 3 }) }), 'replace');
    check('V5 a newer one is refused, own stays as it was', await canon(A) === before && A.said(/needs a newer Questa/), A.D);
    await A.ev('lanternGoBack()');
    check('V6 back to the safety copy', lr((await held(A)).game).walked === lr(GAME).walked + 4, A.D);
  }]
]);
