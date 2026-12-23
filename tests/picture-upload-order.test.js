// F50: pictures are uploaded before the state is read. What the user does while a picture
// uploads must survive, a failed picture upload must not change any total, and no state in
// Dropbox may name a picture that is not there yet. Real sync round (tests/_app-sandbox.js).
const { open, profile, cloud, wait, task, check, run } = require('./_app-sandbox.js');
const sha = x => x.repeat(64);

async function two(){
  const c = cloud(), off = { v: 0 };
  const [A, B] = ['a', 'b'].map(x => open(profile(), c, { id: x.repeat(12), offset: off })); await wait(30);
  const sync = async (...l) => { for(const d of l){ await d.ev('syncNow()'); off.v += 60e3; } };
  A.S.tasks = [task('t1', 'todo', 't1'), task('t2', 'todo', 't2')]; A.S.char.gold = 100; A.ev('save()');
  await sync(A, B, A, B);
  // A phone that keeps its pictures in __pend and a Dropbox that notes the order of the uploads.
  c.log = []; c.missing = [];
  A.ev(`__pend={};__during=null;
    attPendingForShas=async l=>l.filter(s=>__pend[s]).map(s=>({sha:s,kind:'full',blob:{s}}));
    attMarkUploaded=async s=>{delete __pend[s]};
    dbxUploadBlob=async(p,b)=>{const f=__during;__during=null;if(f)f();__c.log.push(b.s[0])};
    addPicture=(id,s)=>{__pend[s]=1;const t=S.tasks.find(t=>t.id===id);t.attachments=(t.attachments||[]).concat({id:s.slice(0,8),sha:s,w:1,h:1,createdAt:now()});t.updatedAt=now();save()};
    (up=>{dbxUpload=async(p,w,rev)=>{const r=await up(p,w,rev);(w.state.tasks||[]).forEach(t=>(t.attachments||[]).forEach(a=>{if(!__c.log.includes(a.sha[0]))__c.missing.push(a.sha[0])}));__c.log.push('state');return r}})(dbxUpload);`);
  return { A, B, c, sync };
}
const gold = d => d.S.char.gold;

run([
  ['edits during the upload', async () => {
    const { A, B, sync } = await two();
    A.ev(`addPicture('t1','${sha('1')}');__during=()=>{S.char.gold+=5;const t=S.tasks.find(t=>t.id==='t2');t.done=true;t.updatedAt=now();S.tasks.push(Object.assign({},t,{id:'n',title:'new',done:false}));save()}`);
    await sync(A, B);
    for(const [n, d] of [['this', A], ['the other', B]]){
      check('P1 gold earned during the upload is on ' + n + ' device', gold(d) === 105, gold(d));
      check('P1 the tick too', d.S.tasks.find(t => t.id === 't2').done === true);
      check('P1 the new task too', d.S.tasks.some(t => t.id === 'n'));
    }
  }],
  ['failed upload', async () => {
    const { A, B, c, sync } = await two();
    B.ev('S.char.gold+=20;save()'); await sync(B);
    A.ev(`S.char.gold+=1;addPicture('t1','${sha('1')}');__during=()=>{throw new Error('upload failed')}`);
    const before = c.files.get('/state.json').rev; await sync(A);
    check('P2 a failed picture upload uploads no state', c.files.get('/state.json').rev === before && c.log.length === 0, c.log);
    check('P2 and says so', /upload failed/.test(A.ev('syncCfg().lastError')));
    await sync(A, B, A);
    check('P2 the next rounds count both gains once', gold(A) === 121 && gold(B) === 121, [gold(A), gold(B)]);
  }],
  ['picture added during the upload', async () => {
    const { A, B, c, sync } = await two();
    A.ev(`addPicture('t1','${sha('1')}');__during=()=>addPicture('t2','${sha('2')}')`);
    await sync(A, B);
    check('P3 both pictures go up before the state', c.log.join() === '1,2,state', c.log);
    check('P3 the state never names a missing picture', c.missing.length === 0, c.missing);
    check('P3 the other device has both', B.S.tasks.filter(t => (t.attachments || []).length === 1).length === 2);
  }],
  ['conflict', async () => {
    const { A, B, c, sync } = await two();
    // Another device uploads and the user adds a picture between A's read and A's upload.
    A.ev(`S.tasks[0].title='x';S.tasks[0].updatedAt=now();save();
      (up=>{dbxUpload=async(p,w,rev)=>{dbxUpload=up;addPicture('t2','${sha('3')}');throw new ConflictError('upload conflict: rev')}})(dbxUpload)`);
    await sync(A, B);
    check('P4 a retry uploads new pictures before the state', c.log.join() === '3,state' && !c.missing.length, [c.log, c.missing]);
    check('P4 the picture arrives', (B.S.tasks.find(t => t.id === 't2').attachments || []).length === 1);
  }],
]);
