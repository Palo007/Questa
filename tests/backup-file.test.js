// A backup this app writes must be importable by this app. Real buildBackupFile,
// importData, applyInboxLog and now() (tests/_app-sandbox.js).
const { open, profile, wait, task, check, run } = require('./_app-sandbox.js');
const names = o => o && o.data.tasks.map(t => t.title).join();

run([
  ['short event fields', async () => {
    const A = open(profile()); await wait(20);
    A.S.tasks = [task('h', 'habit', 'water', { up: true, down: true })]; A.ev('save()');
    // One tap logged by the phone, and one corrected clock.
    const r = A.ev("applyInboxLog({id:'abc', habitId:'h', dir:1, ts:Date.now(), src:'android-widget'})");
    A.ev('lastIssued = Date.now() + 9e6; now()'); await wait(30);
    const fields = new Set(A.events().flatMap(e => Object.keys(e)));
    check('S1 the real writers logged src, was and to', fields.has('src') && fields.has('was') && fields.has('to'), [r, [...fields]]);
    const text = await A.backup();
    const o = await A.offer(text);
    check('S2 the backup is offered for import', !!o && o.detected.length > 5, A.D);
    check('S3 all events are in it', !!o && o.data.events.length === A.events().length);
    check('S4 the three fields are left out of the file, so older versions can read it', !/"(src|was|to)":/.test(text));

    // A file written before the fix holds them.
    const old = JSON.parse(text); Object.assign(old.E[0], { src: 'android-widget', was: 5, to: 4 }); delete old._backup.hash;
    const o2 = await A.offer(JSON.stringify(old));
    check('S5 a file that holds them is accepted', !!o2 && o2.data.events[0].src === 'android-widget' && o2.data.events[0].to === 4, A.D);
    old.E[0].zz = 1; A.D.length = 0;
    const o3 = await A.offer(JSON.stringify(old));
    check('S6 an unknown short code is still refused', o3 === null && A.said(/newer version of Questa/), A.D);
  }],
  ['every event field name in the source can be exported', async () => {
    const A = open(profile()); await wait(20);
    const fs = require('fs'), path = require('path');
    const known = new Set(A.ev('Object.keys(_EXPORT_FIELD_MAP).concat(["uid","dev","id"], typeof _EXPORT_KNOWN_LONG==="undefined"?[]:_EXPORT_KNOWN_LONG)'));
    const bad = [];
    ['app.js', 'sync.js'].forEach(f => {
      const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      for(const m of src.matchAll(/logEvent\(\{([^}]*)\}/g))
        for(const k of m[1].matchAll(/(?:^|[,{\s])([A-Za-z_]\w*)\s*:/g)) if(/^[a-z]{1,3}$/.test(k[1]) && !known.has(k[1])) bad.push(f + ':' + k[1]);
    });
    check('S7 no logEvent field has a short name that import would refuse', bad.length === 0, bad);
  }],
  ['a change while the hash is computed', async () => {
    const A = open(profile()); await wait(20);
    A.S.tasks = [task('t', 'todo', 'before')]; A.ev('save()');
    for(const keys of [null, ['todos', 'char']]){
      A.D.length = 0;
      A.sb.__k = keys;
      const building = A.ev('buildBackupFile([], __k)');   // now waiting for the digest
      A.S.tasks[0].title = 'after'; A.ev('now(); save()');
      const o = await A.offer(await (await building).blob.text());
      check('H1 ' + (keys ? 'partial' : 'full') + ' backup stays importable', !!o, A.D);
      check('H2 ' + (keys ? 'partial' : 'full') + ' backup holds the state from before the change', names(o) === 'before', names(o));
      A.S.tasks[0].title = 'before';
    }
  }],
  ['file size', async () => {
    const A = open(profile()); await wait(20);
    check('P1 the file is written without line breaks', !/\n/.test(await A.backup()));
  }]
]);
