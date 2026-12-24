// rep-sheet-input.test.js
// 2026-12-24, the "Log reps" sheet:
//   1. Tapping the number selects it, so typing 5 over the 0 gives 5, not 50.
//   2. In a minus sheet a typed 5 counts as -5: number keyboards may have no
//      "-" key, and the 5 used to become 0 with Confirm disabled.
//   3. At most 9999 either way; above it the field shows the number that will
//      be logged.
// The Android app follows the same rules (RepDraft in Overlays.kt).
//
// Fails before the change: a minus sheet turns 5 into 0, 123456 stays, the
// field has no onfocus.
const path = require('path');
const { readSource, extractFunction, extractLine } = require('./_extract.js');

const src = readSource(path.join(__dirname, '../app.js'));
let failures = 0;
function assert(desc, cond) {
  if (cond) console.log('[PASS] ' + desc);
  else { console.error('[FAIL] ' + desc); failures++; }
}

let maxLine = '';
try { maxLine = extractLine(src, /^const REP_MAX\s*=/, 'REP_MAX'); } catch (e) { assert('REP_MAX exists', false); }
const code = maxLine + '\n' +
  extractFunction(src, /^function repAdjust\(delta\)\{/, 'repAdjust') + '\n' +
  extractFunction(src, /^function repInput\(v\)\{/, 'repInput') + '\n' +
  extractFunction(src, /^function drawRepSheet\(\)\{/, 'drawRepSheet');

// The real functions against a minimal mock page.
function open(sign, value) {
  const els = { sheet: { innerHTML: '' }, repInput: { value: '' }, repConfirm: { disabled: true } };
  const REP = { id: 't1', sign, value: value || 0 };
  const api = new Function('REP', 'S', 'document', 'esc',
    code + '\nreturn { repAdjust, repInput, drawRepSheet };')(
    REP, { tasks: [{ id: 't1', title: 'Push-ups' }] },
    { getElementById: id => els[id] || null }, s => String(s));
  const type = v => { els.repInput.value = v; api.repInput(v); };
  return { REP, els, type, adjust: api.repAdjust, draw: api.drawRepSheet };
}

let s = open(1);
s.type('5');
assert('plus sheet: 5 is 5', s.REP.value === 5 && s.els.repConfirm.disabled === false);
s.type('-5');
assert('plus sheet takes no minus', s.REP.value === 0 && s.els.repConfirm.disabled === true);

s = open(-1);
s.type('5');
assert('minus sheet: 5 is -5 and can be confirmed', s.REP.value === -5 && s.els.repConfirm.disabled === false);
assert('the typed text stays as typed', s.els.repInput.value === '5');
s.type('-7');
assert('minus sheet: -7 is -7', s.REP.value === -7);
s.type('');
assert('empty is 0 and cannot be confirmed', s.REP.value === 0 && s.els.repConfirm.disabled === true);

s = open(1);
s.type('123456');
assert('at most 9999', s.REP.value === 9999);
assert('the field shows the capped number', String(s.els.repInput.value) === '9999');
s.adjust(1);
assert('+ stops at 9999', s.REP.value === 9999);
s = open(-1);
s.type('123456');
assert('at least -9999', s.REP.value === -9999 && String(s.els.repInput.value) === '-9999');
s.adjust(-1);
assert('- stops at -9999', s.REP.value === -9999);

s = open(1);
s.draw();
assert('tapping the number selects it', /id="repInput"[^>]*onfocus="this\.select\(\)"/.test(s.els.sheet.innerHTML));

if (failures) { console.error(failures + ' failure(s)'); process.exit(1); }
console.log('All rep-sheet-input tests passed.');
