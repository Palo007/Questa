// analytics-range.test.js -- a chosen range chip is not stored shortened when there is little data,
// and the heatmap has the same limit of days as the other charts.
// Run: node tests/analytics-range.test.js (also run by node tests/run.js)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { extractFunction } = require('./_extract.js');
const src = fs.readFileSync(process.env.QUESTA_APP_JS || path.join(__dirname, '..', 'app.js'), 'utf8');
let bad = 0;
const eq = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if(!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + what + (ok ? '' : ': ' + JSON.stringify(got) + ', wanted ' + JSON.stringify(want))); };
const DAY = 86400000;
const box = vm.createContext({ DAY, AN_FILL_MAX_DAYS: 3700, clamp: (v, a, b) => Math.max(a, Math.min(b, v)), esc: x => x, attr: x => x,
  localDayKey: ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); },
  nextLocalDay: ms => { const d = new Date(ms); d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); return d.getTime(); },
  fmtDate: ms => String(ms), heatColor: () => '#000' });
vm.runInContext(['anNormRange', 'anHeatmapHTML'].map(n => extractFunction(src, new RegExp('^function ' + n + '\\('), n)).join('\n'), box);
const norm = (p, days) => { box.anNormRange(p, days); return [p.fromOff, p.toOff]; };
eq('1y with 40 days of data stays 365', norm({ snap: '365d', fromOff: 365, toOff: 0 }, 40), [365, 0]);
eq('a value stored shortened is mended', norm({ snap: '365d', fromOff: 40, toOff: 0 }, 400), [365, 0]);
eq('All follows the data', norm({ snap: 'all', fromOff: 10, toOff: 0 }, 40), [40, 0]);
eq('a range set by hand is kept inside the data', norm({ snap: null, fromOff: 90, toOff: 3 }, 40), [40, 3]);
eq('and its ends are put in order', norm({ snap: null, fromOff: 2, toOff: 9 }, 40), [9, 2]);
const now = Date.now(), cells = h => (h.match(/📅/g) || []).length;
eq('a normal window is complete', cells(box.anHeatmapHTML(now - 20 * DAY, now, {}, 1)) >= 21, true);
const n = cells(box.anHeatmapHTML(0, now, {}, 1));
eq('a window from 1970 is cut to 3700 days', n >= 3700 && n <= 3710, true);
process.exit(bad ? 1 : 0);
