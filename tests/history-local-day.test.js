// F17: a history point belongs to the LOCAL day. The old day was floor(ms/86400000), UTC.
// The Android app has the same cases (HistoryLocalDayTest).
//
// Run: node tests/history-local-day.test.js   (also run by `node tests/run.js`)
const path = require('path'), vm = require('vm');
const X = require('./_extract.js');
const APP = X.readSource(process.env.QUESTA_APP_JS || path.join(__dirname, '..', 'app.js'));

let failures = 0;
function eq(desc, got, want) {
  if (got === want) console.log('[PASS] ' + desc);
  else { console.error('[FAIL] ' + desc + ' -- got ' + got + ', want ' + want); failures++; }
}

const sb = vm.createContext({});
vm.runInContext(['dayStamp', 'logHistory'].map(n => X.extractFunction(APP, new RegExp('^function ' + n + '\\('), n)).join('\n'), sb);
const at = (d, h, m) => new Date(2026, 9, d, h, m || 0).getTime();
const points = list => {
  const t = { history: [] };
  list.forEach(([patch, ms]) => sb.logHistory(t, patch, ms));
  return t.history;
};

process.env.TZ = 'Europe/Berlin';
eq('Berlin: the zone is set', new Date(2026, 9, 7, 0, 30).toISOString(), '2026-10-06T22:30:00.000Z');
let h = points([[{ completed: false }, at(6, 12)], [{ completed: true }, at(7, 0, 30)]]);
eq('Berlin: a tick at 00:30 keeps the miss of yesterday', h.length, 2);
eq('Berlin: yesterday stays missed', h[0].completed, false);
h = points([[{ scoredUp: 1 }, at(7, 0, 30)], [{ scoredUp: 1 }, at(7, 9)]]);
eq('Berlin: two taps of one day make one point', h.length, 1);
eq('Berlin: with both taps', h[0].scoredUp, 2);

process.env.TZ = 'America/New_York';
eq('New York: the zone is set', new Date(2026, 9, 7, 20).toISOString(), '2026-10-08T00:00:00.000Z');
const days = [];
for (let d = 1; d <= 14; d++) days.push([{ completed: true }, at(d, d % 2 ? 20 : 8)]);
eq('New York: 14 done days, evening and morning in turn, are 14 points', points(days).length, 14);

if (failures) { console.error(failures + ' FAILURES'); process.exit(1); }
console.log('ALL PASS');
