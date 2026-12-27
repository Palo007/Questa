// tools/storytext.py takes the texts of a story out for a translation and puts them back. The oracle is
// tests/tools/check-pack-samples.py, which shares no code with it.
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const TOOL = path.join(ROOT, 'tools', 'storytext.py');
const SAMPLES = path.join(__dirname, 'fixtures', 'lantern', 'samples');
const PY = ['python3', 'python', 'py'].find(p => cp.spawnSync(p, ['-c', 'import sys']).status === 0);
if (!PY) { console.log('[SKIP] no python interpreter on PATH - storytext tests not run'); process.exit(0); }

let pass = 0, fail = 0;
function ok(cond, msg){ if (cond) { console.log('[PASS] ' + msg); pass++; } else { console.log('[FAIL] ' + msg); fail++; } }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'questa-storytext-'));
const at = name => path.join(dir, name);
const sample = name => path.join(SAMPLES, name + '.questapack');
function run(...args){
  const r = cp.spawnSync(PY, ['-B', TOOL, ...args], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  return { ok: r.status === 0, log: r.stdout + r.stderr };
}
const read = name => JSON.parse(fs.readFileSync(at(name), 'utf8'));
const write = (name, w) => fs.writeFileSync(at(name), JSON.stringify(w));
const SK = JSON.parse(fs.readFileSync(path.join(__dirname, 'tools', 'moss-sk.json'), 'utf8'));
const row = (w, key) => w.rows.find(r => r.key === key);
const WELL = 'scenes/s1_well/text', BRUSH = 'scenes/p1/choices/brush/result/text';

try {
  // ---- a whole package, there and back
  ok(run('out', sample('good-moss-v3'), 'sk', at('w.json')).ok, 'out writes a work file');
  let w = read('w.json');
  ok(w.rows.length === Object.keys(SK).length && w.rows.every(r => r.key in SK && r.state === 'new' && r.sk === ''), 'every text once, all new');
  ok(!run('check', at('w.json')).ok, 'an empty work file has errors');
  ok(!run('in', at('w.json'), sample('good-moss-v3'), at('no.questapack')).ok && !fs.existsSync(at('no.questapack')), 'an empty one is not put in');
  w.rows.forEach(r => { r.sk = SK[r.key]; });
  write('w.json', w);
  const checked = run('check', at('w.json'), sample('good-moss-v3'));
  ok(checked.ok && /0 errors, 0 warnings/.test(checked.log), 'the Slovak test story has no errors and no warnings');
  const before = fs.readFileSync(sample('good-moss-v3'));
  ok(run('in', at('w.json'), sample('good-moss-v3'), at('good-made.questapack')).ok, 'in writes a new package');
  ok(before.equals(fs.readFileSync(sample('good-moss-v3'))), 'the source package is not touched');
  ok(!run('in', at('w.json'), sample('good-moss-v3'), at('good-made.questapack')).ok, 'a package that exists is not overwritten');

  // the independent checker reads it as an update, with these texts and the same English files
  const probe = `
import importlib.util, json, sys
s = importlib.util.spec_from_file_location('ref', sys.argv[1]); ref = importlib.util.module_from_spec(s); s.loader.exec_module(ref)
old = open(sys.argv[2], 'rb').read(); new = open(sys.argv[3], 'rb').read()
_, installed = ref.check(old, None)
kind, pkg = ref.check(new, installed)
a, b = ref.read_zip(old), ref.read_zip(new)
same = all(b[k] == v for k, v in a.items() if k != 'manifest.json') and set(b) - set(a) == {'sk/text.json'}
print(json.dumps([kind, pkg['version'], pkg['content'], same, pkg['langs']['sk']]))`;
  const r = cp.spawnSync(PY, ['-B', '-c', probe, path.join(__dirname, 'tools', 'check-pack-samples.py'), sample('good-moss-v3'), at('good-made.questapack')], { encoding: 'utf8' });
  if (r.status !== 0 && /No module named 'PIL'/.test(r.stderr)) console.log('[SKIP] no Pillow: the independent checker did not run');
  else {
    const got = r.status === 0 ? JSON.parse(r.stdout) : [];
    ok(got[0] === 'update' && got[1] === 4 && got[2] === 2, 'the checker takes it as an update: version up, content the same');
    ok(got[3] === true, 'every other file has the same bytes');
    ok(JSON.stringify(Object.entries(got[4] || {}).sort()) === JSON.stringify(Object.entries(SK).sort()), 'the texts are the ones of the work file');
  }
  ok(run('out', at('good-made.questapack'), 'sk', at('again.json')).ok && read('again.json').rows.every(x => x.state === 'ok' && x.sk === SK[x.key]),
    'out reads the texts of a translated package');
  ok(!run('in', at('again.json'), at('good-made.questapack'), at('no.questapack')).ok, 'the same texts again make no new version');

  // ---- errors and warnings
  const wrong = (name, key, text, rx) => {
    const c = JSON.parse(JSON.stringify(w));
    row(c, key).sk = text;
    write('bad.json', c);
    const got = run('check', at('bad.json'));
    ok(rx.test(got.log) && got.ok === /^look at/.test(rx.source), name);
  };
  wrong('a lost {key}', BRUSH, 'Klopne to.', /ERROR .*inserted names/);
  wrong('a strange {key}', WELL, 'Studna {task}.', /ERROR .*inserted names/);
  wrong('a lone {', BRUSH, '{keepsake} klopne {.', /ERROR .*belongs to no/);
  wrong('too long', 'scenes/s1_well/title', 'x'.repeat(81), /ERROR .*81 characters, at most 80/);
  wrong('a default longer than its input', 'scenes/p1/inputs/keepsake/default', 'x'.repeat(41), /ERROR .*at most 40/);
  wrong('a control character', WELL, 'Stud\u202E\u0148a.', /ERROR .*control/);
  wrong('the same as the English', WELL, row(w, WELL).en, /look at .*same as/);
  wrong('much longer than the English', WELL, 'Studňa. '.repeat(12).trim(), /look at .*times as long/);
  wrong('a form with a gender', WELL, 'Prišiel si k studni.', /look at .*gender/);
  wrong('a form with a gender, turned round', WELL, 'K studni si dnes prišla.', /look at .*gender/);
  const g = JSON.parse(JSON.stringify(w));
  g.glossary = { well: ['prameň'], stone: ['kame'] };
  write('g.json', g);
  const gl = run('check', at('g.json')).log;
  ok(/look at .*s1_well\/title: glossary: well = prameň/.test(gl) && !/stone = /.test(gl), 'the glossary warns only where a word is not used');

  // ---- the English changes
  const story = at('story');
  fs.cpSync(path.join(ROOT, 'story', 'en'), path.join(story, 'en'), { recursive: true });
  ok(run('out', story, 'sk', at('lr.json')).ok, 'out reads a folder');
  let lr = read('lr.json');
  ok(!lr.rows.some(x => x.key.startsWith('manifest/')), 'The Lantern Road has no manifest texts');
  lr.rows.forEach(x => { x.sk = x.en; });
  write('lr.json', lr);
  ok(run('in', at('lr.json'), story).ok && fs.existsSync(path.join(story, 'sk', 'text.json')), 'in writes the text file into the folder');
  const p = path.join(story, 'en', 'prologue.json');
  const book = JSON.parse(fs.readFileSync(p, 'utf8'));
  const id = book.scenes[0].id, key = 'scenes/' + id + '/title', old = book.scenes[0].title;
  book.scenes[0].title = 'Another title';
  fs.writeFileSync(p, JSON.stringify(book));
  ok(!run('check', at('lr.json'), story).ok, 'check with the story sees that the English changed');
  run('out', story, 'sk', at('lr.json'));
  run('out', story, 'sk', at('lr.json'));
  lr = read('lr.json');
  ok(row(lr, key).state === 'changed' && row(lr, key).enBefore === old && row(lr, key).sk === old
    && lr.rows.filter(x => x.state === 'changed').length === 1, 'out marks just that text and keeps its translation, also when run twice');
  ok(!run('in', at('lr.json'), story).ok, 'a changed text is not put in unseen');
  row(lr, key).state = 'ok';
  write('lr.json', lr);
  ok(run('in', at('lr.json'), story).ok, 'looked at and set to ok, it is put in');

  // ---- a test build with gaps
  row(lr, key).sk = '';
  write('lr.json', lr);
  ok(run('preview', at('lr.json'), story, at('text.json')).ok && read('text.json').texts[key] === 'Another title', 'preview fills a gap in English');
  ok(!run('in', at('lr.json'), story).ok, 'in refuses the same gap');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
