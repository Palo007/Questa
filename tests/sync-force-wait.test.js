// Web C (2026-12-23): F7 + F10 force push and pull wait for a running round and for other tabs,
// F65 a failed read of the merge base ends the round instead of losing gold, F95 time limits.
const { open, profile, cloud, wait, task, check, run } = require('./_app-sandbox.js');
const A_ID = 'a'.repeat(12), B_ID = 'b'.repeat(12);
const err = d => d.ev('syncCfg().lastError');
const state = c => JSON.parse(c.files.get('/state.json').text).state;
// Every wait has an end: a hanging round must fail the test, not stop it.
const within = (p, ms) => Promise.race([Promise.resolve(p).then(() => true), wait(ms || 400).then(() => false)]);
const gate = () => { let go; const p = new Promise(r => { go = r; }); return { p, go }; };
// Counts uploads and lets the first one wait for `g`.
function slowUploads(d, g){
  d.sb.__up = 0; d.sb.__gate = g ? g.p : Promise.resolve();
  d.ev('__send=dbxUpload; dbxUpload=async(p,w,r)=>{const n=++__up; if(n===1) await __gate; return __send(p,w,r)}');
}
async function device(p, c, id, gold, later){
  const d = open(p, c, { id, offset: { v: later || 0 } }); await wait(30);
  if(gold !== undefined){ d.S.tasks = [task('t', 'todo', 'one')]; d.S.char.gold = gold; d.ev('save()'); }
  return d;
}

run([
['F7: the lock is taken elsewhere', async () => {
  const c = cloud(), p = profile(), A = await device(p, c, A_ID, 100), hold = gate();
  await A.ev('syncNow()'); await wait(5);
  slowUploads(A); A.ev('__n=0; __at=_syncNowAttempt; _syncNowAttempt=x=>{__n++;return __at(x)}');
  p.locks.request('questa-sync', {}, () => hold.p);          // another tab is busy
  const calls = []; for(let i = 0; i < 10; i++) calls.push(A.ev('syncNow()'));
  const push = A.ev('syncForcePush()'); await wait(10);
  hold.go();
  check('force push ends', await within(push));
  check('ten waiting calls end', await within(Promise.all(calls))); await wait(20);
  check('ten waiting calls make at most two rounds', A.ev('__n') <= 2, A.ev('__n'));
  check('the lock is free again', await within(p.locks.request('questa-sync', {}, () => 1)));
  check('the force push did upload', A.ev('__up') >= 1 && !err(A), [A.ev('__up'), err(A)]);
}],
['F10: force push during a round', async () => {
  const c = cloud(), A = await device(profile(), c, A_ID, 100), g = gate(); slowUploads(A, g);
  const round = A.ev('syncNow()'); await wait(10);
  A.S.char.gold = 777; A.ev('S.char.updatedAt=now();save()');
  const push = A.ev('syncForcePush()'); await wait(10);
  check('nothing is refused', !err(A), err(A));
  g.go(); check('round and force push end', await within(Promise.all([round, push])));
  check('the force push uploads after the round', A.ev('__up') === 2 && state(c).char.gold === 777, [A.ev('__up'), state(c).char.gold]);
}],
['F10: force pull during a round', async () => {
  const c = cloud(), A = await device(profile(), c, A_ID, 100), g = gate(); slowUploads(A, g);
  const round = A.ev('syncNow()'); await wait(10);
  const pull = A.ev('syncForcePull()'); await wait(5);
  A.S.tasks[0].title = 'typed meanwhile'; A.ev('save()');
  g.go(); check('round and force pull end', await within(Promise.all([round, pull])));
  check('the pull ran: this device has the text of Dropbox', A.S.tasks[0].title === 'one' && !err(A), [A.S.tasks[0].title, err(A)]);
}],
['F10: the force pull dialog asks again after a wait', async () => {
  for(const again of [true, false]){
    const c = cloud(), A = await device(profile(), c, A_ID, 100), g = gate(); slowUploads(A, g); let n = 0;
    A.sb.__answer = () => ++n === 1 || again;
    A.ev('syncNow()'); await wait(10); A.ev('confirmForcePull()'); await wait(10);
    A.S.char.gold = 150; A.ev('S.char.updatedAt=now();save()'); g.go(); await wait(40);
    check('second answer ' + (again ? 'yes: pulled' : 'no: the new gold stays'), n === 2 && A.S.char.gold === (again ? 100 : 150), [n, A.S.char.gold]);
  }
}],
['F10: disconnected while waiting', async () => {
  const c = cloud(), A = await device(profile(), c, A_ID, 100), g = gate(); slowUploads(A, g);
  A.ev('syncNow()'); await wait(10); A.ev('confirmForcePush()'); await wait(10);
  A.ev('syncCfgSave({enabled:false})'); g.go(); await wait(40);
  check('no false success', A.said(/Force push failed: not connected/) && !A.said(/now matches/), A.D);
}],
['F10: a queued normal round comes after the force push', async () => {
  const c = cloud(), A = await device(profile(), c, A_ID, 100), g = gate(); slowUploads(A, g);
  A.ev('__order=[]; __at=_syncNowAttempt; _syncNowAttempt=x=>{__order.push("round");return __at(x)}; __fp=_syncForcePushAttempt; _syncForcePushAttempt=x=>{__order.push("push");return __fp(x)}');
  A.ev('syncNow()'); await wait(5); A.ev('syncNow()'); const push = A.ev('syncForcePush()'); await wait(5);
  g.go(); await within(push); await wait(20);
  check('order', A.ev('__order.join()') === 'round,push,round', A.ev('__order.join()'));
}],
['F7: the browser refuses the lock', async () => {
  const c = cloud(), p = profile(), A = await device(p, c, A_ID, 100), real = p.locks.request;
  for(const f of ['syncNow', 'syncForcePush', 'syncForcePull']){
    p.locks.request = () => Promise.reject(new Error('lock refused'));
    check(f + ' ends without a rejection', await within(A.ev(f + '()').then(() => 1, () => wait(9999))));
    check(f + ' says why', /lock refused/.test(err(A)), err(A));
    p.locks.request = real;
    check(f + ': the next sync runs', await within(A.ev('syncNow()')) && !err(A), err(A));
  }
}],
['F65: the merge base cannot be read', async () => {
  // `times`: how many reads of the base fail
  const both = async times => {
    const c = cloud(), pa = profile(), A = await device(pa, c, A_ID, 100), B = await device(profile(), c, B_ID);
    const sync = async (...l) => { for(const d of l){ await d.ev('syncNow()'); await wait(5); } };
    await sync(A, B, A, B);
    A.ev('S.char.gold+=20;S.char.updatedAt=now();save()'); B.ev('S.char.gold+=7;S.char.updatedAt=now();save()');
    await sync(B);
    let left = times; pa.idb.fail = n => n.includes('syncmeta') && left-- > 0;
    await sync(A); const said = err(A), gold = A.S.char.gold; pa.idb.fail = null;
    await sync(A, B, A);
    return { said, gold, end: [A.S.char.gold, B.S.char.gold], after: err(A) };
  };
  const once = await both(1), twice = await both(2);
  check('one failed read: tried again in the same round', !once.said && once.end.join() === '127,127', once);
  check('two failed reads: the round stops and says so', /could not read this device/.test(twice.said) && twice.gold === 120, twice);
  check('two failed reads: the next round has all the gold', twice.end.join() === '127,127' && !twice.after, twice);
}],
['F65: a browser whose database never worked', async () => {
  const c = cloud(), p = profile(); p.idb.fail = n => n.includes('syncmeta');
  const A = await device(p, c, A_ID, 100); await A.ev('syncNow()'); await wait(5);
  const again = open(p, c, { id: A_ID, offset: { v: 0 } }); await wait(30);      // a new start, nothing kept in memory
  again.ev('S.char.gold=140;S.char.updatedAt=now();save()'); await again.ev('syncNow()'); await wait(5);
  check('it still syncs after a new start', state(c).char.gold === 140, [state(c).char.gold, err(again)]);
}],
['F65: the database stays broken after it worked once', async () => {
  const c = cloud(), p = profile(); let A = await device(p, c, A_ID, 100); await A.ev('syncNow()'); await wait(5); await A.ev('syncNow()');
  p.idb.fail = n => n.includes('syncmeta'); const seen = [];
  for(let start = 1; start <= 5; start++){
    A = await device(p, c, A_ID, undefined, start * 120e3); A.ev('S.char.gold=' + (100 + start) + ';S.char.updatedAt=now();save()');
    for(let i = 0; i < 4; i++){ await A.ev('syncNow()'); await wait(2); }          // many rounds count once
    seen.push(state(c).char.gold);
  }
  check('two app starts wait for the database, then the device syncs again and goes on', seen.join() === '100,100,103,104,105', seen);
  p.idb.fail = null; A = await device(p, c, A_ID); await A.ev('syncNow()'); await wait(5);
  check('a good read starts the count again', A.ev('syncCfg().baseFails') === 0, A.ev('syncCfg().baseFails'));
}],
['F65: several tabs during one short fault', async () => {
  const c = cloud(), p = profile(), A = await device(p, c, A_ID, 100), B = await device(profile(), c, B_ID);
  const sync = async (...l) => { for(const d of l){ await d.ev('syncNow()'); await wait(5); } };
  await sync(A, B, A, B); const tabs = [A, await device(p, c, A_ID), await device(p, c, A_ID)];
  B.ev('S.char.gold+=20;S.char.updatedAt=now();save()'); await sync(B); A.ev('S.char.gold+=10;S.char.updatedAt=now();save()');
  p.idb.fail = n => n.includes('syncmeta'); await sync(...tabs, ...tabs); p.idb.fail = null; await sync(A, B, A);
  check('they do not use up the limit: all gold', A.S.char.gold === 130 && B.S.char.gold === 130, [A.S.char.gold, B.S.char.gold]);
}],
['F65: phone logs are not claimed by a round that cannot merge', async () => {
  const c = cloud(), p = profile(), A = await device(p, c, A_ID, 100); await A.ev('syncNow()'); await wait(5); await A.ev('syncNow()');
  A.ev('__claims=0; syncInboxConsume=async()=>{__claims++;return []}'); p.idb.fail = n => n.includes('syncmeta');
  await A.ev('syncNow()'); check('none claimed', A.ev('__claims') === 0, A.ev('__claims'));
}],
['F65: force push is the way out', async () => {
  const c = cloud(), p = profile(), A = await device(p, c, A_ID, 100); await A.ev('syncNow()'); await wait(5); await A.ev('syncNow()');
  p.idb.fail = n => n.includes('syncmeta');
  A.ev('S.char.gold=150;S.char.updatedAt=now();save()'); await A.ev('syncNow()'); await wait(5);
  check('the normal round is stopped', state(c).char.gold === 100 && /could not read/.test(err(A)), [state(c).char.gold, err(A)]);
  await A.ev('syncForcePush()'); A.ev('S.char.gold=160;S.char.updatedAt=now();save()'); await A.ev('syncNow()'); await wait(5);
  check('after a force push normal rounds run again', state(c).char.gold === 160, [state(c).char.gold, err(A)]);
}],
['F95: a connection that hangs', async () => {
  const c = cloud(), p = profile(), A = await device(p, c, A_ID, 100), limits = [];
  A.sb.AbortSignal = { timeout: ms => { limits.push(ms); return AbortSignal.timeout(30); } };
  A.sb.fetch = (u, o) => new Promise((ok, no) => { if(o.signal) o.signal.addEventListener('abort', () => no(o.signal.reason)); });
  A.ev('dbxUploadText=(p,t)=>_dbxFetch("https://content.dropboxapi.com/2/files/upload",{body:t})');
  A.ev('__down=dbxDownload; dbxDownload=()=>dbxDownloadBlob("/x")');
  check('the round ends', await within(A.ev('syncNow()')));
  check('with a message a user understands', /did not answer in time/.test(err(A)), err(A));
  check('the lock is free for other tabs', await within(p.locks.request('questa-sync', {}, () => 1)));
  await within(A.ev('dbxMove("/a","/b")').catch(() => {}));
  await within(A.ev('dbxUploadText("/x","\u4e2d".repeat(2e6))').catch(() => {}));
  check('limits: download 5 min, small call 1 min, 6 MB of Chinese text by its bytes', limits.length === 3 && limits[0] === 300000 && limits[1] < 61000 && limits[2] === 435000, limits);
  A.ev('dbxDownload=__down');
  check('the next sync works', await within(A.ev('syncNow()')) && !err(A) && state(c).char.gold === 100, err(A));
  delete A.sb.AbortSignal; A.sb.fetch = async () => ({ status: 200, ok: true });
  check('a browser without AbortSignal.timeout still sends', await A.ev('dbxUploadBlob("/x",{size:1})') === 'ok');
}]]);
