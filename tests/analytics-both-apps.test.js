// analytics-both-apps.test.js -- numbers that the web app and the Android app must show alike.
// The test data (fixtures/analytics-both-apps.json) is the same file as the Android app's
// app/src/test/resources/analytics/both-apps.json (AnalyticsBothAppsTest.kt).
// Against another version: QUESTA_APP_JS=/path/app.js node tests/analytics-both-apps.test.js
const fs = require('fs'), path = require('path');
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'analytics-both-apps.json'), 'utf8'));
process.env.TZ = fx.tz;
Date.now = () => fx.now;   // the sandbox takes its clock from here
const { open, profile, check, run, wait } = require('./_app-sandbox.js');
const X = fx.expected, same = (what, got, want) => check(what, JSON.stringify(got) === JSON.stringify(want), got);
const fresh = async () => {
  const t = open(profile(), null, {}); await wait(20);
  t.S.tasks = structuredClone(fx.tasks); t.S.tags = structuredClone(fx.tags); t.S.prefs.pausedDays = fx.pausedDays.slice();
  t.sb.__m = structuredClone(fx.metrics); t.ev('Object.assign(anPrefs(),{metrics:__m,activeMetric:"push"})');
  t.sb.__w = [fx.from, fx.to];
  return t;
};
run([
  ['range', async () => {
    const t = await fresh();
    X.windows.forEach(w => { t.sb.__p = { fromOff: w.fromOff, toOff: w.toOff, snap: null }; t.ev('Object.assign(anPrefs(),__p)');
      same('range: the left handle ' + w.fromOff + ' days back', t.ev('anWindow(true)'), [w.from, w.to]); });
  }],
  ['days', async () => {
    const t = await fresh();
    same('activity days: also days with reps from the rep sheet, not a mere correction', t.ev('anActivitySeries(__m[0],__w[0],__w[1]).map(fmtDate)'), X.activityDays);
    same('and as many as the milestones card says', t.ev('(m=>[m.activityDays,m.repDays])(anMilestones(__m[0]))'), [X.activityDays.length, X.repDays]);
    const inten = t.ev('Object.entries(anIntensity(__w[0],__w[1])).map(([d,v])=>[fmtDate(+d),v])').sort((a, b) => a[0] < b[0] ? -1 : 1);
    same('heatmap: reps without taps weigh 1', inten, Object.entries(X.intensity));
    same('adherence: a day that was not due is not missed', t.ev('anAdherenceSeries(__w[0],__w[1]).map(a=>[fmtDate(a.d),a.done,a.tot])'), X.adherence);
  }],
  ['views', async () => {
    const t = await fresh();
    X.views.forEach(v => { t.sb.__v = { source: v.source, group: v.group, chart: 'bar', tags: [], types: [], metricId: v.metricId };
      const b = t.ev('V_SNAPSHOT.includes(__v.source)?anSnapshotHistoryBucket(__v,__w[0],__w[1]):anBucket(anSourceEvents(__v),__v.group,__w[0],__w[1])');
      same('view ' + v.source + ' by ' + v.group, b.kind === 'day' ? b.series.map(s => [t.ev('fmtDate(' + s.d + ')'), s.v]) : b.rows.map(r => [r.label, r.v]), v.rows); });
  }]
]);
