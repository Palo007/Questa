// complete-event-value.test.js -- the three complete events carry the value after the change.
// Run: node tests/complete-event-value.test.js   (also run by node tests/run.js)
const { open, profile, task, check, run, wait } = require('./_app-sandbox.js');

async function completed(t, call){
  const tab = open(profile(), null, {});
  await wait(20);
  tab.sb.__t = t;
  tab.ev('S.tasks=[__t]; ' + call + '(S.tasks[0])');
  await wait(20);
  return { e: tab.events().find(x => x.kind === 'complete'), value: tab.ev('S.tasks[0].value') };
}

run([
  ['daily, todo and late daily', async () => {
    const cases = [['daily', 'completeTask'], ['todo', 'completeTask'], ['daily', 'creditYesterday']];
    for (const [type, call] of cases){
      const r = await completed(task('a', type, 'A', { value: -3 }), call);
      const name = (call === 'creditYesterday' ? 'late ' : '') + type;
      check(name + ' complete event has the new value', !!r.e && r.e.value === r.value && r.value > -3,
        { event: r.e && r.e.value, task: r.value });
    }
  }]
]);
