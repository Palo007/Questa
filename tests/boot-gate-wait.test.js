// boot-gate-wait.test.js -- F72: the first start of the day waits for a slow first round, up
// to 30 s, with a button "Start now"; without a running round it starts after 8 s as before.
const { open, profile, cloud, task, check, run, wait } = require('./_app-sandbox.js');
// Yesterday evening "Read" was finished on device a. Device b starts today with its old copy,
// and its first download lasts until release().
async function morning(){
  const c = cloud(), base = { missedOn: 0, history: [], checklist: [] };
  const put = (t, o) => { t.sb.__t = [task('d', 'daily', 'Read', Object.assign({}, base, o))];
    t.ev(`S.tasks=structuredClone(__t); S.prefs.paused=false; S.lastCron=dayStamp(new Date(localDayDateAtOffset(Date.now(),-1))); save();`); };
  const a = open(profile(), c, { id: 'a' }), b = open(profile(), c, { id: 'b' });
  const y = b.ev('localDayDateAtOffset(Date.now(),-1)'), day = b.ev(`dayStamp(new Date(${y}))`);
  put(a, { streak: 10, done: true, doneAt: y, doneDay: day, updatedAt: y });
  put(b, { streak: 9, done: false, updatedAt: y - 864e5 });
  await a.ev('syncNow()');
  const timers = []; b.sb.setTimeout = (f, ms) => { timers.push({ f, ms }); return timers.length; };
  b.fire = ms => timers.filter(x => x.ms === ms).forEach(x => x.f());
  b.sb.__gate = new Promise(r => { b.release = r; });
  b.ev(`__dl=dbxDownload; dbxDownload=async p=>{ await __gate; return __dl(p); };
    _yesterDay=0; _yesterMissed=[]; _dayRolloverDone=false; _bootRolloverPending=false; bootStartDay();`);
  b.asked = () => b.ev('_yesterDay') !== 0;
  b.banner = () => b.ev('_bootGateBanner()');
  return b;
}
run([
  ['a slow round', async () => {
    const b = await morning(), round = b.ev('syncNow()');
    check('at first it says syncing', /syncing/.test(b.banner()));
    await wait(20); b.fire(8000);
    check('after 8 s it still waits', b.ev('_bootRolloverPending') === true && !b.asked());
    check('and says for what, with a button', /Waiting for your other devices/.test(b.banner()) && /Start now/.test(b.banner()), b.banner());
    b.release(); await round; await wait(20);
    check('no question about the daily the other device finished', !b.asked() && b.S.char.hp === 50 && b.S.tasks[0].streak === 10, [b.S.char.hp, b.S.tasks[0].streak]);
    check('the new day has started', b.ev('_dayRolloverDone && S.lastCron===dayStamp(new Date())') && b.banner() === '');
    b.fire(22000);
    check('the later timer changes nothing', !b.asked());
  }],
  ['Start now', async () => {
    const b = await morning(); b.ev('syncNow()'); await wait(20); b.fire(8000);
    b.ev(/onclick="([^"]+)"/.exec(b.banner())[1]);
    check('the question comes at once', b.asked() && b.banner() === '');
  }],
  ['30 s at most', async () => {
    const b = await morning(); b.ev('syncNow()'); await wait(20); b.fire(8000);
    b.fire(22000);
    check('then it starts with what is here', b.asked() && b.ev('_bootRolloverPending') === false);
  }],
  ['the day is already open', async () => {
    const b = await morning(); b.ev('_dayRolloverDone=false; S.lastCron=dayStamp(new Date()); save(); bootStartDay()'); await wait(20);
    check('the cards are free at once, no question', b.ev('bootGateBlocksInput()') === false && b.banner() === '' && !b.asked());
    b.ev('syncNow()'); b.release(); await wait(20); b.fire(8000); b.fire(22000);
    check('and stay free', b.ev('bootGateBlocksInput()') === false && b.banner() === '' && !b.asked());
  }],
  ['damaged data, the mirror is from yesterday', async () => {
    const p = profile(), a = open(p, null, { id: 'a' }); await wait(20);
    a.sb.__t = [task('d', 'daily', 'Read', { streak: 9, history: [] })];
    a.ev('S.tasks=structuredClone(__t); S.lastCron=dayStamp(new Date(localDayDateAtOffset(Date.now(),-1))); save()'); await wait(20);
    p.ls.set('questa.save.v1', '{damaged'); const b = open(p); await wait(30);
    check('the new day still waits for the sync', b.S.tasks.length === 1 && b.ev('bootGateBlocksInput()') === true && b.ev('_yesterDay') === 0, b.S.tasks.length);
  }],
  ['no round is running', async () => {
    const b = await morning(); b.fire(8000);
    check('it starts after 8 s', b.asked());
    const o = await morning(); o.ev('syncNow()'); o.sb.navigator.onLine = false; await wait(20); o.fire(8000);
    check('offline too', o.asked());
  }],
]);
