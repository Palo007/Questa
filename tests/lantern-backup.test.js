// The story game in the app: host, export, import, old saves, snapshots, restore, reset.
const fs = require('fs'), path = require('path');
const { open, profile, cloud, wait, task, check, run } = require('./_app-sandbox.js');
const L = require('../lantern.js');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'lantern', 'backup-with-game.json'), 'utf8'));
const GAME = L.parse(fixture.lantern).game;
const further = () => { const g = L.parse(GAME).game; g.story.walked += 4; g.story.at += 1000; return g; };
const behind = () => { const g = L.parse(GAME).game; g.story.walked = 0; g.story.choices = g.story.choices.slice(0, 1); return g; };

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
const go = async (A, text, mode, keys) => { await A.apply(text, keys, mode); await wait(60); };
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
    check('I1 a full file gives the game', (await held(B)).game.story.walked === GAME.story.walked, B.D);
    check('I2 and the tasks, and S holds no game', B.S.tasks.length === 1 && !('lantern' in B.S), B.D);
    check('I3 the class goes to the character', B.S.char.cls === GAME.story.classId, [B.S.char.cls, GAME.story.classId]);
    const only = await A.backup(['lantern']);
    check('E4 a file with only the game is partial', JSON.parse(only)._backup.sections.join() === 'lantern');
    const C = await start();
    await go(C, only, 'merge');
    check('I4 only the game: imported, tasks untouched', (await held(C)).game.story.walked === GAME.story.walked && C.S.tasks[0].title === 'mine', C.D);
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
    check('M1 merge keeps the further story', (await held(A)).game.story.walked === GAME.story.walked, A.D);
    check('M2 merge writes no safety copy', kv(A, 'safety') === undefined);
    await go(A, file, 'replace');
    check('R1 replace takes the story of the file', (await held(A)).game.story.walked === 0, A.D);
    check('R2 with a safety copy of the own game', L.parse(kv(A, 'safety')).game.story.walked === GAME.story.walked);
    check('R3 not connected: no pending mark', (await held(A)).local.pending === null);
    const B = await start({ lantern: 'on', enabled: true }); await seed(B, GAME);
    await go(B, file, 'replace');
    check('R4 connected: pending mark', typeof (await held(B)).local.pending === 'string', B.D);
    const C = await start({ lantern: 'on', enabled: true });
    await go(C, file, 'merge');
    const h = await held(C);
    check('R5 no own game: merge takes the file, without pending', h.game.story.walked === 0 && h.local.pending === null, C.D);
  }],
  ['the import dialog', async () => {
    for(const [name, other, ticked] of [['own further', behind(), false], ['file further', further(), true]]){
      const A = await start(); await seed(A, GAME);
      A.ev('__real = showImportSectionPicker');
      A.sb.__file = { size: 10, text: plainFile({ lantern: other }) };
      A.ev('importData({target:{files:[__file],value:""}})'); await wait(80);
      const html = A.el('sheet').innerHTML;
      const box = (html.match(/data-iokey="lantern"[^>]*>/) || [''])[0];
      check('P1 ' + name + ': the box', box !== '' && / checked/.test(box) === ticked, box);
      check('P2 ' + name + ': both stories', /Here: stage \d+, \d+ scenes?\. In the file: stage \d+, \d+ scenes?\./.test(html), html.slice(0, 900));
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
    check('T2 restore is a Replace, also with the game off', (await held(A)).game.story.walked === GAME.story.walked, A.D);
    check('T3 with a safety copy', L.parse(kv(A, 'safety')).game.story.walked === GAME.story.walked + 4);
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
    check('H1 book: stages with their Shade, finds as ids', !!book && book.stages.some(s => s.shade === true) && book.finds.every(f => typeof f === 'string'), book && book.finds.slice(0, 2));
    check('H2 zone, device, switch, not connected', A.ev('__h.zone()').length > 0 && A.ev('__h.dev()') === 'dev-a' && A.ev('__h.enabled()') && !A.ev('__h.connected()'));
    A.ev("logEvent({kind:'habitTap', dir:1, taskId:'t'})"); await wait(20);
    check('H3 events come from the log', (await A.ev('__h.events({from:0})')).some(e => e.taskId === 't'));
    const stamp = A.S.char.updatedAt;
    A.ev('__h.setClass(S.char.cls)');
    check('H4 the same class writes nothing', A.S.char.updatedAt === stamp);
    A.ev("__h.setClass('Mage')");
    check('H5 another class is stored and stamped', A.S.char.cls === 'Mage' && A.S.char.updatedAt > (stamp || 0), [A.S.char.cls, stamp, A.S.char.updatedAt]);
    await seed(A, GAME);
    A.ev('death()'); await wait(20);
    check('H6 a fall is noted', (await held(A)).game.comeback[0] > GAME.comeback[0]);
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
  }]
]);
