// Review of sync.js, 2026-12-25: pictures after a change of the account, a force pull while a second tab
// saves or with damaged rows, a backup whose time cannot be stored, old blocked months, error texts.
const { open, profile, cloud, wait, task, check, run } = require('./_app-sandbox.js');
const ID = 'a'.repeat(12);
const row = c => JSON.parse(c.files.get('/state.json').text).state;
run([
['pictures go to a new account', async () => {
  const c1 = cloud(), c2 = cloud(), A = open(profile(), c1, { id: ID }); await wait(30);
  const sha = 'ab'.repeat(32), box = new Map(); A.sb.__box = box; let ups = 0; A.sb.__up = () => ups++;
  // only the picture database, the upload of a picture and the token request are pretend
  A.ev("attGet=async k=>{const r=__box.get(k);return r?Object.assign({},r):null};attPut=async(k,b,p)=>{__box.set(k,{key:k,blob:b,pending:!!p})};"
    + "attRequeueAll=async()=>{__box.forEach(r=>{r.pending=true})};"
    + "dbxUploadBlob=async(p,b)=>{__up();__c.files.set(p,{text:'blob',rev:'b1'});return 'ok'}");
  const login = async (c, account) => {
    A.sb.__c = c; A.sb.__login = account;
    A.ev("var _f0=_f0||_dbxFetch;_dbxFetch=async(u,o)=>/oauth2\\/token/.test(u)?{ok:true,status:200,json:async()=>({access_token:'at',refresh_token:'rt-'+__login,expires_in:14400,account_id:__login})}:_f0(u,o);"
      + "syncNow=async()=>{};localStorage.setItem(PKCE_KEY,JSON.stringify({v:'v',r:'http://x/'}));location.search='?code=1'");
    await A.ev('syncHandleRedirect()'); A.ev("location.search=''");
    await A.ev('syncUploadPendingAttachments(S)');
  };
  await A.ev("attPut('" + sha + "',{},true)"); await A.ev("attPut('" + sha + "_t',{},true)");
  A.S.tasks = [task('t', 'todo', 'with picture', { attachments: [{ id: 'i', sha, name: 'p.jpg' }] })]; A.ev('save()');
  await login(c1, 'one');
  check('the first account has both files', ups === 2, ups);
  await A.ev('syncUploadPendingAttachments(S)');
  check('they go up once', ups === 2, ups);
  A.ev('syncDisconnect()'); await login(c1, 'one');
  check('the same account again: nothing goes up twice', ups === 2, ups);
  A.ev('syncDisconnect()'); await login(c2, 'two');
  check('the new account gets them', [...c2.files.keys()].filter(k => k.includes(sha)).length === 2, [...c2.files.keys()]);
}],
['force pull while a second tab saves', async () => {
  const c = cloud(), one = profile();
  const B = open(profile(), c, { id: 'b'.repeat(12) }); await wait(30);
  B.S.tasks = [task('t', 'todo', 'good')]; B.S.char.gold = 5; B.ev('save()'); await B.ev('syncForcePush()');
  const A = open(one, c, { id: ID, frozen: true }); await wait(30);
  A.S.tasks = [task('t', 'todo', 'stale')]; A.S.char.gold = 100; A.ev('save()'); await wait(5);
  const A2 = open(one, c, { id: ID, frozen: true }); await wait(30);
  A.sb.__h = () => { A2.ev("S.tasks[0].notes='x';S.tasks[0].updatedAt=now();S.char.gold=101;save()"); };
  A.ev('const _ws=writeSnapshot; writeSnapshot=async(...a)=>{const r=await _ws(...a); __h(); return r}');
  A.D.length = 0;
  await A.ev('confirmForcePull()'); await wait(80);
  check('it is told', /another tab/i.test(A.ev('syncCfg().lastError') || ''), A.ev('syncCfg().lastError'));
  check('no message of success', !A.D.some(x => /matches Dropbox/.test(JSON.stringify(x))), A.D);
  A.sb.__h = () => {};
  await A.ev('confirmForcePull()'); await wait(80);
  check('a second try works', A.S.tasks[0].title === 'good' && A.S.char.gold === 5 && !A.ev('syncCfg().lastError'), [A.S.tasks[0].title, A.S.char.gold, A.ev('syncCfg().lastError')]);
  check('Dropbox keeps the good copy', row(c).tasks[0].title === 'good');
}],
['force pull with damaged rows', async () => {
  for(const p of [{ tasks: [null] }, { rewards: [null] }, { tags: [null] }]){
    const c = cloud(), pr = profile(), A = open(pr, c, { id: ID }); await wait(30);
    A.S.tasks = [task('t', 'todo', 'mine')]; A.ev('save()'); await A.ev('syncNow()'); await wait(5);
    const w = JSON.parse(c.files.get('/state.json').text); w.state.tasks[0].title = 'theirs';
    if(p.tasks) w.state.tasks = w.state.tasks.concat(p.tasks); else Object.assign(w.state, p);
    c.files.set('/state.json', { text: JSON.stringify(w), rev: 'z9' });
    await A.ev('syncForcePull()');
    const k = Object.keys(p)[0];
    check(k + ': the damaged row stays out', A.S.tasks[0].title === 'theirs' && !A.S[k].includes(null), A.S[k]);
  }
}],
['a backup whose time cannot be stored', async () => {
  const c = cloud(), A = open(profile(), c, { id: ID }); await wait(30);
  A.S.tasks = [task('t', 'todo', 'm')]; A.S.prefs.autoBackupEnabled = { daily: true }; A.ev('save()');
  const real = A.ls.setItem; let ups = 0; A.sb.__up = () => ups++;
  A.ls.setItem = (k, v) => { if(k === A.ev('_BK_LOCAL_KEY')) throw new Error('QuotaExceededError'); return real(k, v); };
  A.ev("const _u=dbxUploadText; dbxUploadText=async(p,t)=>{ if(/backups/.test(p)) __up(); return _u(p,t)}");
  for(let i = 0; i < 4; i++){ await A.ev('_bkRunDue()'); await wait(10); A.off.v += 16 * 60e3; }
  check('it goes up once, not in every round', ups === 1, ups);
  check('it is told', /storage/.test(A.ev('syncCfg().lastBackupError') || ''), A.ev('syncCfg().lastBackupError'));
}],
['a blocked month past the age limit', async () => {
  const A = open(profile(), cloud(), { id: ID }); await wait(30);
  const mk = A.ev('evtMonthKey(Date.now())');
  A.ev("syncCfgSave({evtPushBlocked:{'" + ID + "-202301.json':{at:1,local:1,known:2},'" + 'c'.repeat(12) + '-' + mk + ".json':{at:1,local:1,known:2}}});logEvent({kind:'habit',taskId:'t'})"); await wait(20);
  await A.ev('syncEventsPush()');
  check('the old one goes, this month stays', JSON.stringify(Object.keys(A.ev('syncCfg().evtPushBlocked'))) === JSON.stringify(['c'.repeat(12) + '-' + mk + '.json']), A.ev('syncCfg().evtPushBlocked'));
}],
['no answer in time is told in words', async () => {
  const A = open(profile(), cloud(), { id: ID }); await wait(30);
  // the sandbox switches the history sync off: here the real function
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'sync.js'), 'utf8').match(/function syncEventsSync\(\)\{[\s\S]*?\r?\n\}/)[0];
  A.ev(src.replace('function syncEventsSync()', 'syncEventsSync=function()'));
  A.ev("syncEventsPush=async()=>{const e=new Error('signal timed out');e.name='TimeoutError';throw e};syncEventsPull=async()=>{};syncEventsSync()"); await wait(20);
  check('events', /did not answer in time/.test(A.ev('syncCfg().lastError') || ''), A.ev('syncCfg().lastError'));
}],
['test notification without a worker in control', async () => {
  const A = open(profile(), cloud(), { id: ID }); await wait(30);
  const said = [], shown = []; A.sb.__said = said; A.sb.__shown = shown;
  A.ev("toast=m=>__said.push(m);Notification=function(){throw new TypeError('Illegal constructor')};Notification.permission='granted';"
    + "navigator.serviceWorker={controller:null,getRegistration:async()=>({active:{},showNotification:async t=>{__shown.push(t)}})}");
  await A.ev('testNotification()'); await wait(5);
  check('it is shown by the worker', shown.length === 1 && /sent/.test(said.join()), [shown, said]);
  said.length = 0; A.ev("navigator.serviceWorker.getRegistration=async()=>undefined");
  await A.ev('testNotification()'); await wait(5);
  check('a refusal is told', /could not/.test(said.join()), said);
}],
]);
