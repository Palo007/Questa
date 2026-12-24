// analytics-views.test.js -- the real functions of app.js: charts, tips and drawing of the Analytics screen.
// Against another version: QUESTA_APP_JS=/path/app.js node tests/analytics-views.test.js
const { open, profile, task, check, run, wait, DAY } = require('./_app-sandbox.js');
const noon = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d.getTime(); };
const fresh = async () => { const t = open(profile(), null, {}); await wait(20); return t; };
const attr = (s, k) => { const m = s.match(new RegExp(' ' + k + '="([^"]*)"')); return m ? m[1] : null; };
// What a finger at (x,y) hits: the hit area drawn last.
const hitAt = (svg, x, y) => {
  const all = svg.match(/<(circle|rect) class="spkHit"[^>]*>/g) || []; let hit = null;
  all.forEach(e => {
    const n = k => parseFloat(attr(e, k));
    const inside = e.startsWith('<circle') ? Math.hypot(x - n('cx'), y - n('cy')) <= n('r')
      : x >= n('x') && x < n('x') + n('width') && y >= n('y') && y < n('y') + n('height');
    if(inside) hit = attr(e, 'data-tip');
  });
  return hit;
};
const tips = (html, cls) => (html.match(new RegExp('<(circle|rect) class="' + cls + '"[^>]*>', 'g')) || []).map(e => attr(e, 'data-tip'));

run([
  ['line chart: the tip is the one of the day under the finger', async () => {
    const t = await fresh();
    t.sb.__s = Array.from({ length: 90 }, (_, i) => ({ d: i, v: i % 5 })); t.sb.__t = t.sb.__s.map(s => 'day' + s.d);
    const svg = t.ev('svgSpark(__s,false,"red",80,__t)');
    const got = [0, 10, 45, 88, 89].map(i => hitAt(svg, Math.min(299.9, i / 89 * 300), 40));
    check('line chart: the tip of the day under the finger, at any height', got.join() === 'day0,day10,day45,day88,day89', got);
    t.sb.__s = [{ d: 1, v: 3 }]; t.sb.__t = ['only'];
    check('line chart: a single day answers over the whole width', hitAt(t.ev('svgSpark(__s,false,"red",80,__t)'), 5, 10) === 'only');
  }],
  ['comparison chart: nearest line of the day', async () => {
    const t = await fresh();
    t.sb.__c1 = { days: Array.from({ length: 60 }, (_, i) => noon(60 - i)), metrics: [{ id: 'a', name: 'High' }, { id: 'b', name: 'Low' }], per: { a: {}, b: {} } };
    t.sb.__c1.days.forEach(d => { t.sb.__c1.per.a[d] = 10; t.sb.__c1.per.b[d] = 1; });
    const svg = t.ev('svgCompare(__c1)'), x = 30 / 59 * 300, day = t.ev('fmtDate(__c1.days[30])');
    const hi = hitAt(svg, x, 20) || '', lo = hitAt(svg, x, 105) || '';
    check('comparison chart: day and line under the finger', hi.includes('High') && hi.includes(day) && lo.includes('Low') && lo.includes(day), [hi, lo, day]);
  }],
  ['a pinned point: the tip stands at the point', async () => {
    const t = await fresh();
    t.ev('showTip=(tip,x,y)=>{__at=[x,y]}; __at=null');
    const ring = { setAttribute(){}, getBoundingClientRect: () => ({ left: 50, top: 60, width: 8, height: 8 }) };
    t.sb.document.createElementNS = () => ring;
    t.sb.__el = { classList: { add(){}, remove(){}, contains: c => c === 'spkHit' }, dataset: { tip: 'x' }, getAttribute: () => '1',
      ownerSVGElement: { classList: { add(){}, remove(){} }, appendChild(){} }, getBoundingClientRect: () => ({ left: 40, top: 0, width: 28, height: 200 }) };
    t.ev('selectEl(__el,true)');
    check('a pinned point: the tip stands at the point, not at the top of the chart', t.ev('__at').join() === '54,60', t.ev('__at'));
  }],
  ['bars', async () => {
    const t = await fresh(), S = t.S;
    S.tags = [{ id: 'g1', name: 'Sport', color: '#48b677' }, { id: 'g2', name: 'Home', color: '#f74e52' }];
    S.tasks = [task('d1', 'daily', 'Run', { tags: ['g1'], history: [{ date: noon(3), completed: true, scored: true }] }),
      task('h1', 'habit', 'Push 10', { tags: ['g2'], history: [{ date: noon(2), scoredUp: 2, reps: 20, repCounted: true }] })];
    t.sb.__w = [noon(9), noon(0)];
    const view = (source, group, chart) => { t.sb.__v = { source, group, chart, tags: [], types: [] }; return t.ev('renderView(__v,__w[0],__w[1])'); };
    const done = tips(view('completed', 'type', 'bar'), 'barHit'), reps = tips(view('reps', 'type', 'bar'), 'barHit');
    check('bars: only reps are called reps', done.length > 0 && done.every(x => !/reps/.test(x)) && reps.length > 0 && reps.every(x => /20 reps/.test(x)), [done, reps]);
    check('tag summary bars: items are not reps', !/reps/.test(tips(t.ev('anTagSummaryBody(__w[0],__w[1])'), 'barHit').join()));
    const fills = (view('completed', 'tag', 'bar').match(/<path class="bar"[^>]*>/g) || []).map(e => attr(e, 'fill'));
    check('bars by tag have the colors of their legend', fills.includes('#48b677') && !fills.includes('var(--accent)'), fills);
    // empty days
    const line = tips(view('completed', 'day', 'line'), 'spkHit'), bar = tips(view('completed', 'day', 'bar'), 'barHit');
    const days = Array.from({ length: 10 }, (_, i) => t.ev('fmtDate(' + noon(9 - i) + ')'));
    check('line by day: every day of the window, the empty ones as 0', line.length === 10 && days.every((d, i) => line[i].includes(d) && line[i].endsWith(i === 6 ? '\n1' : '\n0')), line);
    check('bars by day: every day of the window', bar.length === 10 && days.every((d, i) => bar[i].includes(d)), bar);
    check('list by day: only days with something, as before', (view('completed', 'day', 'list').match(/anListRow/g) || []).length === 1);
    S.tasks = [];
    check('nothing in the window stays "No data"', /No data in this window/.test(view('completed', 'day', 'line')));
  }],
  ['comparison chart is placed by date', async () => {
    const t = await fresh();
    t.S.tasks = [task('h1', 'habit', 'Push 10', { history: [3, 8].map(n => ({ date: noon(n), scoredUp: 1, reps: 10, repCounted: true })) })];
    t.sb.__w = [noon(9), noon(0)];
    t.ev('anPrefs().metrics=[{id:"m",name:"Push",keyword:"push"}]; anPrefs().activeMetric="m"; __cmp=null; svgCompare=c=>{__cmp=c.days.length; return ""}; anDetailDashboard(__w[0],__w[1])');
    check('comparison chart: a break takes its room', t.ev('__cmp') === 10, t.ev('__cmp'));
  }],
  ['snapshot views', async () => {
    const t = await fresh();
    t.S.tasks = [task('x', 'todo', 'No date', { createdAt: 0, updatedAt: 0 })];
    t.sb.__w = [noon(9), noon(0)]; t.ev('createdMs=()=>0; __n=0; __next=nextLocalDay; nextLocalDay=d=>{__n++; return __next(d)}');
    const b = t.ev('anSnapshotHistoryBucket({source:"incomplete",group:"day",tags:[],types:[]},__w[0],__w[1])');
    check('an item without a date is not walked from 1970', t.ev('__n') < 60, t.ev('__n'));
    check('and it still counts on every day of the window', b.series.length === 10 && b.series.every(s => s.v === 1), b.series.map(s => s.v));
    // a streak from before the window is still carried in
    t.ev('createdMs=()=>' + noon(20));
    t.S.tasks = [task('d', 'daily', 'D', { history: Array.from({ length: 21 }, (_, i) => ({ date: noon(i), completed: true })) })];
    const s = t.ev('anSnapshotHistoryBucket({source:"streaks",group:"day",tags:[],types:[]},__w[0],__w[1])').series.map(x => x.v);
    check('a streak from before the window is carried in', s[0] === 12 && s[9] === 21, s);
  }],
  ['drawing the screen', async () => {
    const t = await fresh();
    t.S.tasks = [task('h1', 'habit', 'Push 10', { history: [{ date: noon(3), scoredUp: 1, reps: 10, repCounted: true }] })];
    let details = null; t.sb.document.querySelector = q => q === '.anDetails' ? details : null;
    t.ev('__dash=0; __lists=0; __d0=anDetailDashboard; anDetailDashboard=(a,b)=>{__dash++; return __d0(a,b)}; __r0=repsPerTap; repsPerTap=x=>{__lists++; return __r0(x)}');
    t.ev('refreshAnalytics()');
    check('closed detail part is not built', t.ev('__dash') === 0 && /<div class="anDetailWrap"><\/div>/.test(t.el('anBody').innerHTML), t.ev('__dash'));
    check('the history is gathered once per drawing', t.ev('__lists') <= 1, t.ev('__lists'));
    details = { hasAttribute: () => true }; t.ev('refreshAnalytics()');
    check('open detail part is built and stays open', t.ev('__dash') === 1 && /anDetails"[^>]* open/.test(t.el('anBody').innerHTML), t.ev('__dash'));
    t.sb.__box = { innerHTML: '' }; t.sb.__det = { open: true, querySelector: () => t.sb.__box };
    if(t.ev('typeof anDetailsToggle') === 'function') t.ev('anDetailsToggle(__det); anDetailsToggle(__det)');
    check('opening it builds it, once', /Streak leaderboard/.test(t.sb.__box.innerHTML) && t.ev('__dash') === 2, t.ev('__dash'));
    t.S.tasks[0].history.push({ date: noon(1), scoredUp: 1, reps: 10, repCounted: true });
    check('after the drawing the history is read afresh', t.ev('anAllEvents().length') === 2);
    t.ev('__saves=0; save=()=>{__saves++}; TAB="analytics"; initAnalytics()');
    check('looking at the screen saves nothing', t.ev('__saves') === 0, t.ev('__saves'));
  }],
  ['the view builder over the open page', async () => {
    const t = await fresh();
    t.ev('__sel=[]; bindTips=s=>__sel.push(s); bindHeatTooltips=w=>__sel.push((w||"")+"heat"); newView()');
    const sel = [...t.ev('__sel')];
    check('view builder: binds tips only in its own preview, not a second time on the page', sel.length === 3 && sel.every(s => s.startsWith('.vPreview ')), sel);
  }],
  ['the note about "Updated"', async () => {
    const t = await fresh();
    check('"Updated" says what it counts', /last used or edited/.test(t.ev('anLifecycleHTML(0,Date.now())')));
  }],
  ['heatmap: a tap pins the tip and leaves it', async () => {
    const t = await fresh(), L = {};
    const el = { dataset: { tip: 'x' }, addEventListener: (e, f) => { (L[e] = L[e] || []).push(f); }, classList: { add(){}, remove(){}, contains: () => false },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }) };
    t.sb.document.querySelectorAll = q => /anHeatCell/.test(q) ? [el] : [];
    t.ev('bindHeatTooltips()');
    const p = { clientX: 5, clientY: 5 }, fire = (e, o) => (L[e] || []).forEach(f => f(Object.assign({ stopPropagation(){}, preventDefault(){} }, o)));
    const tap = () => { fire('touchstart', { touches: [p] }); fire('touchend', { changedTouches: [p] }); fire('click', { pointerType: 'touch' }); };
    tap(); check('heatmap: a tap pins the tip', t.ev('_selEl') === el);
    tap(); check('heatmap: a second tap takes it away', t.ev('_selEl') === null);
  }]
]);
