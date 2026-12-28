// confirmDialog and alertDialog share one overlay: a new one must answer the open one, or its caller waits forever.
require('./_words.js');
const fs = require('fs'), path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const from = app.indexOf('let _closeDialog = null;'), to = app.indexOf('function longPressMs(');
let failed = 0;
const check = (name, ok, got) => { console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (ok ? '' : ' -- got ' + JSON.stringify(got))); if (!ok) failed++; };

(async () => {
  const els = {}, shown = new Set();
  const document = { getElementById: id => els[id] || (els[id] = { style: {}, focus(){}, textContent: '', onclick: null,
    classList: { add: c => shown.add(id + c), remove: c => shown.delete(id + c) } }) };
  const D = new Function('document', app.slice(from, to) + '; return { confirmDialog, alertDialog };')(document);
  const open = () => shown.has('confirmOverlayshow');
  const now = p => Promise.race([p.then(v => ['done', v]), new Promise(r => setTimeout(() => r(['waiting']), 20))]);
  const yes = els => els.confirmYesBtn.onclick();

  const ask = D.confirmDialog('Buy?', '40 gold');
  check('a question waits', (await now(ask))[0] === 'waiting' && open());
  const note = D.alertDialog('Clock ahead', 'x');
  check('a notice over it answers it with no', JSON.stringify(await now(ask)) === '["done",false]', await now(ask));
  check('the notice stands, with one button', open() && els.confirmTitle.textContent === 'Clock ahead' && els.confirmNoBtn.style.display === 'none');
  yes(els);
  check('OK closes the notice', (await now(note))[0] === 'done' && !open());

  const note2 = D.alertDialog('A', 'a'), ask2 = D.confirmDialog('B', 'b');
  check('a question over a notice: the notice is done, both buttons are there',
    (await now(note2))[0] === 'done' && open() && els.confirmNoBtn.style.display === '' && els.confirmYesBtn.textContent === 'Yes');
  yes(els);
  check('yes is still yes', JSON.stringify(await now(ask2)) === '["done",true]' && !open());
  process.exit(failed ? 1 : 0);
})();
