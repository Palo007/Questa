// app-text.test.js -- the wording of the app: tr()/trn() in app.js, app-text/sk.json, the choice of language.
// Run: node tests/app-text.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
let failed = 0;
const check = (name, ok, extra) => { console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (ok || !extra ? '' : ': ' + extra)); if (!ok) failed++; };

const app = read('app.js'), sk = JSON.parse(read('app-text/sk.json')), html = read('index.html');
const from = app.indexOf('/* APP_TEXT */'), to = app.indexOf('/* END_APP_TEXT */');
const block = app.slice(from, to);

// ---------------------------------------------------------------- every text has its Slovak
const LIT = `'(?:[^'\\\\\\n]|\\\\.)*'|"(?:[^"\\\\\\n]|\\\\.)*"`;
const keys = new Map(), wrong = [];
for (const [file, src] of [['app.js', app.slice(0, from) + app.slice(to)], ['sync.js', read('sync.js')]]){
  for (const m of src.matchAll(new RegExp(`(?<![\\w.$])(tr|trn|trKey)\\(\\s*(${LIT})(?:\\s*,\\s*(${LIT}))?(\\s*\\+)?`, 'g'))){
    const at = file + ' ' + m[0].slice(0, 70);
    if (m[1] === 'trn' && !m[3]) wrong.push(at + ' needs two literals');
    if (m[4]) wrong.push(at + ' is joined');
    const key = new Function('return ' + (m[1] === 'trn' ? m[3] || m[2] : m[2]))();
    if (m[1] === 'trn') keys.set(key, true); else if (!keys.has(key)) keys.set(key, false);
  }
}
const plain = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
for (const m of html.matchAll(/<\w+([^>]*\sdata-tr[^>]*)>([^<]*)/g)){
  const own = /\sdata-tr(?!-)(?:="([^"]*)")?/.exec(m[1]), attrs = /data-tr-attr="([^"]*)"/.exec(m[1]);
  if (own) keys.set(plain(own[1] || m[2].trim()), false);
  for (const a of attrs ? attrs[1].split(',') : []) keys.set(plain(new RegExp('\\s' + a + '="([^"]*)"').exec(m[1])[1]), false);
}
const places = t => [...new Set(t.match(/\{[^{}]+\}/g) || [])].sort().join();
const missing = [], bad = [];
for (const [key, counted] of keys){
  const t = sk.texts[key];
  if (t === undefined){ missing.push(key); continue; }
  if (counted !== (typeof t === 'object')) bad.push(key + ': forms');
  if (typeof t === 'object' && Object.keys(t).sort().join() !== 'few,one,other') bad.push(key + ': forms');
  for (const form of typeof t === 'object' ? Object.values(t) : [t])
    if (places(form) !== places(key) && places(form + '{n}') !== places(key + '{n}')) bad.push(key + ' -> ' + form);
}
check('the texts were found', keys.size > 700, keys.size);
check('no text is joined or built', !wrong.length, wrong.join('; '));
check('every text has its Slovak', !missing.length, missing.join(' | '));
check('... with the same places and all forms', !bad.length, bad.join(' | '));
check('approved words: zvyk, no Czech letters', !/návyk|[ěřůĚŘŮ]/i.test(JSON.stringify(sk)));
check('the folder is published: named in .gitignore', /^!\/app-text\/\r?$/m.test(read('.gitignore')));
check('stored for offline use', read('sw.js').includes('"./app-text/" + l + ".json"'));

// ---------------------------------------------------------------- the lookup and the choice
function start(device, stored, fetchText){
  const page = { style: {}, lang: 'en' }, kept = {}, later = [];
  if (stored) kept['questa.storyLang.v1'] = stored;
  const nodes = [];
  const doc = { documentElement: page, querySelectorAll: () => nodes };
  const seen = { renders: 0, told: [] };
  const w = new Function('document', 'fetch', 'navigator', 'localStorage', 'setTimeout', 'render', 'LanternUI', 'console',
    block + '\nreturn { tr, trn, trKey, appLang, appLocale, appLangChoice, setAppLang };')(doc,
    fetchText || (async () => ({ ok: true, json: async () => sk })), { languages: device },
    { getItem: k => kept[k] || null, setItem: (k, v) => { kept[k] = v; } }, f => later.push(f),
    () => { seen.renders++; }, { choose: c => seen.told.push(c) }, { warn(){} });
  return Object.assign(w, { page, kept, seen, nodes, later });
}
const settled = () => new Promise(r => setTimeout(r, 5));
(async () => {
  const en = start(['en-US']);
  await settled();
  check('an English device: English, never hidden', en.appLang() === 'en' && en.tr('Cancel') === 'Cancel' && !('visibility' in en.page.style));
  check('dates as the device without a choice', en.appLocale() === undefined);
  check('a context is not shown', en.tr('difficulty|Log') === 'Log' && en.tr('Nobody|has this') === 'Nobody|has this');
  check('places', en.tr('{a} and {b}, {c}', { a: 1, b: '{a}' }) === '1 and {a}, {c}');
  check('English numbers', en.trn('{n} day', '{n} days', 1) === '1 day' && en.trn('{n} day', '{n} days', { n: 0 }) === '0 days');

  const slovak = start(['sk-SK', 'en']);
  check('a Slovak device: hidden until the texts are here', slovak.page.style.visibility === 'hidden');
  await settled();
  check('... then shown in Slovak', slovak.page.style.visibility === '' && slovak.appLang() === 'sk' && slovak.tr('Cancel') === 'Zrušiť' &&
    slovak.seen.renders === 1 && slovak.page.lang === 'sk');
  check('a text without Slovak stays English', slovak.tr('x|Not there {n}', { n: 2 }) === 'Not there 2');
  const [counted, forms] = Object.entries(sk.texts).find(([k, v]) => typeof v === 'object' && v.one !== v.few && v.few !== v.other);
  const say = n => slovak.trn(counted, counted, { n, count: n });
  const as = (f, n) => f.replace(/\{n\}/g, n);
  check('1, 2-4 and 5: three forms', say(1) === as(forms.one, 1) && say(2) === as(forms.few, 2) && say(4) === as(forms.few, 4) &&
    say(5) === as(forms.other, 5) && say(0) === as(forms.other, 0) && say(22) === as(forms.other, 22));

  await slovak.setAppLang('en');
  check('English chosen: at once, kept on this device, told to the stories', slovak.tr('Cancel') === 'Cancel' && slovak.appLocale() === 'en' &&
    slovak.kept['questa.storyLang.v1'] === 'en' && slovak.seen.told.join() === 'en' && slovak.seen.renders === 2);
  await slovak.setAppLang('');
  check('as the device again', slovak.tr('Cancel') === 'Zrušiť' && slovak.appLocale() === undefined);

  const chosen = start(['en-US'], 'sk');
  await settled();
  check('Slovak chosen on an English device', chosen.appLang() === 'sk' && chosen.appLocale() === 'sk');
  const british = start(['sk', 'en_GB', 'en-US'], 'en');
  await settled();
  check('English chosen: dates in the English of the device', british.appLocale() === 'en-GB');
  const other = start(['de', 'en'], 'cs');
  await settled();
  check('a language only a story has: the app as the device', other.appLang() === 'en');
  const broken = start(['sk'], '', async () => { throw new Error('offline'); });
  await settled();
  check('no file: English, and the page is shown', broken.appLang() === 'en' && broken.page.style.visibility === '');
  const slow = start(['sk'], '', () => new Promise(() => {}));
  slow.later.forEach(f => f());
  check('a slow file does not hide the page for long', slow.page.style.visibility === '');

  const code = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const part = (from, to) => code.slice(code.indexOf(from), code.indexOf(to, code.indexOf(from)));
  check('the language choice is on the settings sheet', part('function openSettings(){', 'function openCat(').includes('h+=langRow();'));
  check('and not in a category', !part('function openCat(', 'function chooseAppLang(').includes('chooseAppLang('));

  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
