// The Orb of Rebirth: level 1 and a new class, in the app, the game and a sync merge.
const fs = require('fs'), path = require('path');
const { open, profile, cloud, wait, check, run } = require('./_app-sandbox.js');
const L = require('../lantern.js');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'lantern', 'backup-with-game.json'), 'utf8'));
const GAME = L.parse(fixture.lantern).game;
GAME.story.classId = 'Mage';

async function start(char, lantern){
  const A = open(profile(), cloud(), { lantern: true, id: 'dev-a', enabled: false });
  await wait(30);
  A.sb.__c = JSON.stringify(Object.assign({ name: 'P', cls: 'Mage', lvl: 42, xp: 50, hp: 20, maxHp: 50, mp: 7, gold: 300.5 }, char));
  A.ev('Object.assign(S.char, JSON.parse(__c))');
  if (lantern){
    A.sb.__g = JSON.stringify(lantern);
    await A.ev('LanternStore.change(() => ({ game: JSON.parse(__g), replaceBroken: true }))');
  }
  return A;
}
const char = A => JSON.parse(A.ev('JSON.stringify(S.char)'));
const game = async A => { await A.ev('LanternStore.read().then(h => { __out = h.game ? JSON.stringify(h.game) : ""; })'); return JSON.parse(A.ev('__out') || 'null'); };

run([
  ['character', async () => {
    const A = await start();
    A.ev('__log = []; logEvent = e => __log.push(e)');
    await A.ev("doRebirth('Bard')");
    const c = char(A);
    check('C1 level 1, 0 XP, full HP, the new class, 100 gold less, MP as it was',
      c.lvl === 1 && c.xp === 0 && c.hp === 50 && c.maxHp === 50 && c.cls === 'Bard' && c.gold === 200.5 && c.mp === 7 && c.name === 'P' && c.reborn > 0, c);
    const e = JSON.parse(A.ev('JSON.stringify(__log)'))[0];
    check('C2 it is a purchase in the log', e && e.kind === 'purchase' && e.taskTitle === 'Orb of Rebirth' && e.cost === 100 && e.effect === 'From level 42 to level 1, Bard', e);
    check('C3 and it is told', A.said(/Reborn: level 1, Bard/), A.D);
  }],
  ['price', async () => {
    let A = await start({ lvl: 49, gold: 99.99 });
    await A.ev("doRebirth('Bard')");
    check('P1 not enough gold: nothing changes', char(A).lvl === 49 && char(A).cls === 'Mage' && A.said(/Not enough gold/), char(A));
    A = await start({ lvl: 50, gold: 0 });
    await A.ev("doRebirth('Bard')");
    check('P2 free from level 50; one coin, so the sync does not take it for a new installation', char(A).lvl === 1 && char(A).gold === 1, char(A));
    A = await start({ lvl: 3, gold: 100 });
    await A.ev("doRebirth('Mage')");
    check('P3 the same class is fine, one coin stays', char(A).lvl === 1 && char(A).gold === 1 && char(A).cls === 'Mage', char(A));
    A = await start({ lvl: 1, xp: 0, gold: 500 });
    await A.ev("doRebirth('Mage')");
    check('P4 nothing to reset: nothing paid', char(A).gold === 500 && A.said(/at the start already/), char(A));
    await A.ev("doRebirth('Ranger')");
    check('P5 at level 1 with another class', char(A).gold === 400 && char(A).cls === 'Ranger', char(A));
  }],
  ['card', async () => {
    const A = await start();
    const cards = () => { A.ev("__h = viewRewards()"); return A.ev("typeof __h === 'string' ? __h : ''"); };
    check('K1 the shop has the orb with its price', /Orb of Rebirth/.test(cards()) && /100 gold/.test(cards()));
    A.ev('S.char.lvl = 50');
    check('K2 and says when it is free', /<span class="pill">Free<\/span>/.test(cards()));
    const book = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'story', 'en', 'book.json'), 'utf8'));
    check('K3 the classes are those of the story', A.ev("REBIRTH.classes.map(k => k[0] + k[1].toLowerCase()).sort().join()") ===
      book.classes.map(c => c.id + c.virtue).sort().join());
  }],
  ['game', async () => {
    const A = await start({}, GAME);
    const before = await game(A);
    await A.ev("doRebirth('Bard')");
    const g = await game(A), s = g.story;
    check('G1 the story has the class and the rebirth', s.classId === 'Bard' && s.reborn[1] === 'Bard' && s.reborn[0] > 0, s);
    check('G2 it is this device\'s step', s.at > before.story.at && s.dev !== before.story.dev, [s.at, s.dev]);
    const same = x => { x = JSON.parse(JSON.stringify(x)); x.saved = 0; for (const k of ['at', 'dev', 'classId', 'reborn']) delete x.story[k]; return L.canonValue ? L.canonValue(x) : JSON.stringify(x); };
    check('G3 nothing else of the game changes', same(g) === same(before));
    const m = L.merge(g, Object.assign(JSON.parse(JSON.stringify(before)), { story: Object.assign({}, before.story, { walked: before.story.walked + 1 }) }), 'SYNC');
    check('G4 the class holds against another device that walked on', m.story.classId === 'Bard' && m.story.walked === before.story.walked + 1, m.story);
  }],
  ['no class yet', async () => {
    const fresh = JSON.parse(JSON.stringify(GAME)); fresh.story.classId = null;
    const A = await start({}, fresh);
    await A.ev("doRebirth('Bard')");
    const s = (await game(A)).story;
    check('N1 the prologue still asks for it', s.classId === null && !('reborn' in s) && char(A).cls === 'Bard' && char(A).lvl === 1, s);
  }],
  ['blocked', async () => {
    const A = await start({}, GAME);
    A.ev("__change = LanternStore.change; LanternStore.change = () => Promise.reject(new Error('blocked'))");
    await A.ev("doRebirth('Bard')");
    check('B1 the story cannot be stored: the character is reborn all the same', char(A).lvl === 1 && char(A).cls === 'Bard', char(A));
    A.ev("LanternStore.change = __change; lanternSetClass('Mage', 0)");
    check('B2 and the old class of the story does not come back', char(A).cls === 'Bard', char(A));
    A.ev("localStorage.setItem('questa.lantern.on', '1')");
    await A.ev('lanternBook()');
    await A.ev('LanternStore.countNow()');
    check('B3 the next count brings it to the story', (await game(A)).story.classId === 'Bard', (await game(A)).story);
  }],
  ['pure', async () => {
    const g = JSON.parse(JSON.stringify(GAME)), r = L.rebirth(g, 'Bard', 500);
    check('L1 the story takes only a later rebirth', r.story.reborn[0] === 500 && L.rebirth(r, 'Mage', 500) === r && L.rebirth(r, 'Mage', 501).story.classId === 'Mage');
    check('L2 the given game stays as it was', JSON.stringify(g) === JSON.stringify(GAME));
    const A = await start({ gold: 900 });
    A.ev("rebirth(S.char, 'Bard'); S.char.reborn += 5000; __first = S.char.reborn; rebirth(S.char, 'Mage')");
    check('L3 a second rebirth is later, also with the clock gone back', A.ev('S.char.reborn === __first + 1'), char(A));
  }],
  ['merge', async () => {
    const A = await start();
    A.ev(`__sub = c => ({tasks:[],rewards:[],tags:[],devices:[],an:{views:[],metrics:[]},history:[],charHistory:[],monthlyBackups:[],lastCron:0,char:c,deletions:[]});
      __base = {name:'P',face:'W',cls:'Mage',lvl:42,xp:50,hp:20,maxHp:50,mp:7,gold:300,updatedAt:1000};
      __born = Object.assign({}, __base, {updatedAt:3000}); rebirth(__born, 'Bard');
      __on = Object.assign({}, __base, {xp:80, gold:305, updatedAt:2000});
      __q = (typeof QuestaSync !== 'undefined' ? QuestaSync : window.QuestaSync);
      __m1 = __q.merge(__sub(__base), __sub(__born), __sub(__on), 3000, 2000, 'dev-a', 'dev-b').char;
      __m2 = __q.merge(__sub(__base), __sub(__on), __sub(__born), 2000, 3000, 'dev-b', 'dev-a').char;`);
    for (const k of ['__m1', '__m2']){
      const m = JSON.parse(A.ev('JSON.stringify(' + k + ')'));
      check('M ' + k + ' level 1 with what the other device earned meanwhile', m.lvl === 1 && m.xp === 30 && m.gold === 205 && m.cls === 'Bard', m);
    }
    // base, one side, other side -> the same result from both ends
    const both = (name, b, x, y, ok, gone) => {
      A.sb.__in = JSON.stringify([b, x, y]);
      A.ev(`__i = JSON.parse(__in).map(__sub); ${gone ? `__i[2].deletions = [{id:'char',at:${gone}}];` : ''}
        __r = [__q.merge(__i[0], __i[1], __i[2], 3000, 2000, 'dev-a', 'dev-b').char, __q.merge(__i[0], __i[2], __i[1], 2000, 3000, 'dev-b', 'dev-a').char];`);
      for (const m of JSON.parse(A.ev('JSON.stringify(__r)'))) check('M ' + name, ok(m), m);
    };
    const old = JSON.parse(A.ev('JSON.stringify(__base)')), born = Object.assign({}, old, { cls: 'Bard', lvl: 1, xp: 0, hp: 50, gold: 200, updatedAt: 3000, reborn: 3000 });
    const has = (m, cls) => m.lvl === 1 && m.cls === cls && m.reborn >= 3000;
    both('a later tick elsewhere does not bring the old class back', old, born, Object.assign({}, old, { xp: 57, updatedAt: 9000 }), m => has(m, 'Bard') && m.xp === 7);
    both('all gold spent: still no new installation', old, Object.assign({}, born, { gold: 0 }), old, m => has(m, 'Bard') && m.gold === 0);
    both('two rebirths: the later class', old, Object.assign({}, born, { gold: 0 }), Object.assign({}, born, { cls: 'Ranger', reborn: 2500, updatedAt: 5000, gold: 0 }), m => has(m, 'Bard'));
    both('reborn there, and the clock here was ahead', Object.assign({}, old, { updatedAt: 9000 }), born, Object.assign({}, old, { updatedAt: 9000 }), m => has(m, 'Bard') && m.xp === 0);
    both('two rebirths: the XP earned after them counts', old, Object.assign({}, born, { xp: 100 }), Object.assign({}, born, { cls: 'Ranger', xp: 20, reborn: 3500, updatedAt: 5000 }), m => has(m, 'Ranger') && m.xp === 120);
    both('the same rebirth on both: its XP counts once', old, Object.assign({}, born, { xp: 100 }), Object.assign({}, born, { xp: 60, updatedAt: 5000 }), m => has(m, 'Bard') && m.xp === 100);
    both('nothing to add up (too much XP for the level): the reborn one', Object.assign({}, old, { xp: 99999 }), born, Object.assign({}, old, { xp: 99999, gold: 310, updatedAt: 9000 }), m => has(m, 'Bard'));
    both('no common base', {}, born, Object.assign({}, old, { updatedAt: 9000 }), m => has(m, 'Bard'));
    both('an older version dropped the mark', born, born, Object.assign({}, old, { lvl: 1, xp: 30, updatedAt: 9000 }), m => has(m, 'Bard') && m.xp === 30);
    const t = Date.now() - 1e6, ago = Object.assign({}, born, { updatedAt: t, reborn: t });
    both('a fresh start pushed by force still wins', ago, ago, { name: 'Adventurer', cls: 'Warrior', lvl: 1, xp: 5, hp: 50, maxHp: 50, mp: 0, gold: 2, updatedAt: t + 9 }, m => m.cls === 'Warrior' && !m.reborn, t);
  }],
  ['import', async () => {
    const A = await start();
    const file = await A.backup(['char']);
    await A.ev("doRebirth('Bard')");
    const at = char(A).reborn;
    const with_ = await A.backup(['char']);
    await A.apply(file, ['char'], 'merge');
    check('I1 merge keeps the reborn character', char(A).lvl === 1 && char(A).cls === 'Bard' && char(A).reborn === at, char(A));
    A.ev("syncCfgSave({ enabled: true, refreshToken: 't' })");
    await A.apply(file, ['char'], 'replace');
    check('I2 replace, connected: the older character counts as the newer one', char(A).lvl === 42 && char(A).cls === 'Mage' && char(A).reborn > at, char(A));
    const B = await start({ lvl: 7 });
    await B.apply(with_, ['char'], 'merge');
    check('I3 a rebirth that is only in the file is none here', char(B).lvl === 7 && !('reborn' in char(B)), char(B));
    await B.apply(with_, ['char'], 'replace');
    check('I4 replace takes it with the character', char(B).lvl === 1 && char(B).cls === 'Bard' && char(B).reborn === at, char(B));
  }],
  ['two devices', async () => {
    const c = cloud();
    const dev = async (id, on) => { const D = open(profile(), c, { lantern: on ? 'on' : true, id }); await wait(30); return D; };
    const sync = async D => { await D.ev('syncNow({})'); await wait(60); };
    const A = await dev('dev-a', false), B = await dev('dev-b', true);
    A.sb.__c0 = JSON.stringify({ name: 'P', cls: 'Mage', lvl: 42, xp: 50, hp: 20, maxHp: 50, mp: 7, gold: 300 });
    A.ev('Object.assign(S.char, JSON.parse(__c0)); S.tasks.push({id:"t1",type:"todo",title:"x",updatedAt:now(),value:0}); save()');
    B.sb.__g = JSON.stringify(GAME);
    await B.ev('LanternStore.change(() => ({ game: JSON.parse(__g), replaceBroken: true }))');
    await B.ev('lanternBook()');
    await sync(A); await sync(B); await sync(A);
    check('T1 both have the character', char(A).lvl === 42 && char(B).lvl === 42 && char(B).cls === 'Mage', [char(A), char(B)]);
    await A.ev("doRebirth('Bard')");   // the game is off here
    await wait(5);
    B.ev('gainXp(7); save()');         // and the other device goes on without knowing
    for (const D of [A, B, A, B]) await sync(D);
    const a = char(A), b = char(B), s = (await game(B)).story;
    check('T2 level 1 and the new class on both, and in the story', a.lvl === 1 && b.lvl === 1 && a.cls === 'Bard' && b.cls === 'Bard' && s.classId === 'Bard' && s.reborn[0] === a.reborn, [a, b, s]);
    // A rebirth while the game is being uploaded.
    B.ev(`S.char.gold = 500; save(); __up = _lanternDbx.upload; _lanternDbx.upload = async (...x) => { const r = await __up(...x); _lanternDbx.upload = __up; await doRebirth('Ranger'); __after = 1; return r; }`);
    await B.ev("LanternStore.change(h => { h.game.story.walked++; LanternStore.noteAction(h, Date.now(), 'dev-b'); return h; })");
    await sync(B);
    check('T3 a rebirth during a sync stays', B.ev('typeof __after') === 'number' && char(B).cls === 'Ranger' && (await game(B)).story.classId === 'Ranger', char(B));
    for (const D of [B, A]) await sync(D);
    check('T4 and reaches the other device', char(A).cls === 'Ranger' && char(A).lvl === 1, char(A));
    // An older state pushed by force: its level and class hold on the other device.
    A.ev("Object.assign(S.char, { cls: 'Mage', lvl: 42, xp: 1 }); delete S.char.reborn; save()");
    await A.ev('syncForcePush()'); await wait(60);
    for (const D of [B, A, B]) await sync(D);
    check('T5 a forced push of an older character holds', char(B).cls === 'Mage' && char(B).lvl === 42 && char(A).cls === 'Mage' && char(A).lvl === 42, [char(A), char(B)]);
    check('T6 and the story follows', (await game(B)).story.classId === 'Mage', (await game(B)).story);
  }],
  ['joined backups', async () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rebirth-'));
    const file = (name, char) => { fs.writeFileSync(path.join(dir, name), JSON.stringify({ version: 1, tasks: [], rewards: [], char, savedAt: char.updatedAt })); return path.join(dir, name); };
    const old = { name: 'P', cls: 'Mage', lvl: 42, xp: 5, hp: 50, maxHp: 50, mp: 0, gold: 9, updatedAt: 9000 };
    const files = [file('a.json', Object.assign({}, old, { cls: 'Bard', lvl: 1, reborn: 3000, updatedAt: 3000 })), file('b.json', old)];
    const run = require('child_process').spawnSync('python3', [path.join(__dirname, '..', 'tools', 'join_exports.py'), path.join(dir, 'out.json'), ...files], { encoding: 'utf8' });
    const out = fs.existsSync(path.join(dir, 'out.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'out.json'), 'utf8')) : null;
    check('J1 the reborn character, not the older one that was changed later', out && out.char.lvl === 1 && out.char.cls === 'Bard', out ? out.char : run.stderr + run.stdout);
    fs.rmSync(dir, { recursive: true });
  }]
]);
