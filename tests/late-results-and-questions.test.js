// late-results-and-questions.test.js -- a late upload does not close another sheet, keys do not pass
// a question, a reminder that could not be shown is tried again, the Dropbox code leaves the address
// before the wait, and a reset says when snapshots or pictures stayed.
const fs = require('fs'), path = require('path');
const { extractFunction } = require('./_extract');
const { open, profile, task, check, run, wait } = require('./_app-sandbox.js');
const APP = fs.readFileSync(process.env.QUESTA_APP_JS || path.join(__dirname, '../app.js'), 'utf8');
const start = async p => { const t = open(p || profile()); await wait(20); t.said = r => t.D.some(x => r.test(x)); return t; };
const live = (t, id) => { const el = t.el(id), s = el.cls = new Set(); el.classList = { add: c => s.add(c), remove: c => s.delete(c), toggle(){}, contains: c => s.has(c) }; return el; };
const real = (t, re, name) => { t.sb.__src = extractFunction(APP, re, name); t.ev(name + '=(0,eval)("("+__src+")")'); };   // the sandbox replaces it
const gate = () => { let go; const p = new Promise(r => { go = r; }); return { p, go }; };
run([
  ['upload to Dropbox', async () => {
    const t = await start(), scrim = live(t, 'scrim'), g = []; let title = 'Export';
    t.sb.document.querySelector = q => /#sheet h/.test(q) ? { textContent: title } : null;
    real(t, /^function closeSheet\(/, 'closeSheet');
    t.sb.__up = () => { const x = gate(); g.push(x); return x.p; }; t.ev('syncUploadBackupBlob=()=>__up()');
    scrim.classList.add('show'); t.ev('exportSaveDropbox({},"f",1)'); g[0].go(); await wait(10);
    check('the end of the upload closes the export sheet', !scrim.cls.has('show'));
    scrim.classList.add('show'); t.ev('exportSaveDropbox({},"f",1)'); t.ev('closeSheet()');
    t.S.tasks = [task('a', 'todo', 'a')]; title = 'Edit To-Do'; t.ev('openEdit("a","todo")'); t.ev('EDIT.title="typed"');
    g[1].go(); await wait(10);
    check('an editor opened meanwhile stays, with its text', scrim.cls.has('show') && (t.ev('EDIT') || {}).title === 'typed', t.ev('EDIT'));
  }],
  ['keys while a question is open', async () => {
    const t = await start(), ask = live(t, 'confirmOverlay'), no = t.el('confirmNoBtn'); let focus = 0, saved = 0;
    real(t, /^function confirmDialog\(/, 'confirmDialog');
    no.focus = () => { if(ask.cls.has('show')) focus++; };
    t.sb.__save = () => saved++; t.ev('saveTask=()=>__save();EDIT={title:"x"}');
    const enter = () => { t.sb.__e = { key: 'Enter', target: { tagName: 'INPUT' }, preventDefault(){} }; t.ev('onSheetKeydown(__e)'); };
    let answer; t.ev('confirmDialog("Discard changes?","")').then(a => { answer = a; });
    check('the question takes the focus, on No', focus === 1, focus);
    enter(); check('Enter does not save behind the question', saved === 0, saved);
    no.onclick(); await wait(5); saved = 0; enter();
    check('after No, Enter saves again', answer === false && saved === 1, [answer, saved]);
  }],
  ['a reminder that could not be shown', async () => {
    const t = await start(); let ok = false, shown = 0;
    t.sb.Notification = Object.assign(function(){ if(!ok) throw new TypeError('Illegal constructor'); shown++; }, { permission: 'granted' });
    const fresh = () => { t.S.tasks = [task('a', 'todo', 'a', { reminders: [{ id: 'r', enabled: true, time: '08:00', lastFiredKey: '' }] })]; };
    t.ev('S.prefs.notificationsEnabled=true;isReminderDue=(t,r,n)=>r.lastFiredKey!==reminderFireKey(r,n);isReminderMissed=()=>false'); fresh();
    let threw = false; try{ t.ev('checkReminders()'); }catch(e){ threw = true; }
    check('the first try fails', threw && shown === 0);
    ok = true; t.ev('checkReminders()'); check('the next minute shows it', shown === 1, shown);
    fresh(); t.ev('checkReminders()'); check('a synced copy without the mark does not ring again', shown === 1, shown);
  }],
  ['back from Dropbox', async () => {
    for(const works of [true, false]){
      const t = await start(), g = gate(), urls = []; let sync = 0;
      t.sb.history.replaceState = (s, x, u) => urls.push(u); t.sb.__sync = () => sync++; t.ev('syncNow=()=>__sync()');
      t.sb.location.search = '?code=abc'; t.ls.setItem(t.ev('PKCE_KEY'), JSON.stringify({ v: 'v', r: 'https://x/' }));
      t.sb.__res = () => g.p; t.ev('_dbxFetch=()=>__res()');
      const p = t.ev('syncHandleRedirect()');
      check('the code is out of the address before the answer', urls.join() === '/', urls);
      g.go({ ok: works, status: works ? 200 : 400, json: async () => works ? { access_token: 'a', refresh_token: 'r', expires_in: 100 } : { error: 'bad' } }); await p;
      check('a later history entry is left alone', urls.length === 1, urls);
      check(works ? 'the exchange still connects' : 'a failure is still noted', works ? sync === 1 && t.ev('syncCfg().refreshToken') === 'r' : sync === 0 && /connect failed/.test(t.ev('syncCfg().lastError')));
    }
  }],
  ['reset that fails half way', async () => {
    const left = /snapshots or pictures could not be deleted/;
    for(const bad of ['', 'backups', 'blobs']){
      const p = profile(), t = await start(p); t.S.tasks = [task('a', 'todo', 'a')]; t.ev('save()'); await wait(20);
      p.idb.stores.backups.m.set(77, { id: 77, ts: 1, state: '{}' }); await t.ev('attPut("s", "pic", true)');
      p.idb.fail = n => !!bad && n.includes(bad); t.ev('resetEverything()'); await wait(150);
      check((bad || 'nothing') + ' fails: ' + (bad ? 'it says so' : 'no message'), t.said(left) === !!bad, t.D);
      check((bad || 'nothing') + ' fails: the rest is deleted', t.S.tasks.every(x => x.id !== 'a')
        && (bad === 'backups' || !p.idb.stores.backups.m.size) && (bad === 'blobs' || !p.idb.stores.blobs.m.size));
    }
  }]
]);
