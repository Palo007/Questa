// lantern-pack.test.js -- the check of story packages against the shared samples.
// Run: node tests/lantern-pack.test.js   (also run by node tests/run.js)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const P = require('../lantern-pack.js');

const dir = path.join(__dirname, 'fixtures/lantern/samples');
const read = name => new Uint8Array(fs.readFileSync(path.join(dir, name)));
const samples = JSON.parse(fs.readFileSync(path.join(dir, 'samples.json'), 'utf8')).samples;

let failed = 0, passed = 0;
async function test(name, run){
  let problem = '';
  try { problem = await run() || ''; } catch (e) { problem = e.stack; }
  if (problem) failed++; else passed++;
  console.log((problem ? 'FAIL ' : 'PASS ') + name + (problem ? '\n    ' + problem : ''));
}
const same = (got, want) => JSON.stringify(got) === JSON.stringify(want) ? ''
  : 'got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want);

// The header is checked before the decoder is asked.
const decodes = async () => true;
const check = (data, installed, dec) => P.check(data, 1, installed, dec || decodes);
const installedFrom = c => ({ id: c.manifest.id, version: c.manifest.version, content: c.manifest.content,
  sha256: c.sha256, book: c.book });
const NAMES = { NEW: 'installs', UPDATE: 'update', REPAIR: 'repair' };

// 'installs', 'update', 'repair', or 'CODE path'. Anything else thrown is rethrown.
async function outcome(data, installed, dec){
  try { return NAMES[(await check(data, installed, dec)).kind]; }
  catch (e) {
    if (!(e instanceof P.PackError) || !P.CODES.includes(e.code) || typeof e.path !== 'string') throw e;
    return (e.code + ' ' + e.path).trim();
  }
}

// ---------------------------------------------------------------- building packages

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(data){
  let c = 0xFFFFFFFF;
  for (const b of data) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// entries: [name, bytes] in order; names are strings (utf-8).
function zip(entries){
  const body = [], cd = [];
  let offset = 0;
  for (const [name, data] of entries){
    const n = Buffer.from(name), crc = crc32(data);
    const l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034B50, 0); l.writeUInt16LE(20, 4);
    l.writeUInt32LE(crc, 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(data.length, 22);
    l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014B50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    body.push(l, n, data);
    cd.push(c, n);
    offset += 30 + n.length + data.length;
  }
  const size = cd.reduce((a, b) => a + b.length, 0), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054B50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10);
  e.writeUInt32LE(size, 12); e.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...body, ...cd, e]));
}

// The entries of a good stored zip in zip order.
function unzip(data){
  const b = Buffer.from(data), end = b.length - 22, out = new Map();
  let pos = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++){
    const n = b.readUInt16LE(pos + 28), size = b.readUInt32LE(pos + 24), at = b.readUInt32LE(pos + 42);
    const name = b.toString('utf8', pos + 46, pos + 46 + n);
    const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    out.set(name, Buffer.from(b.subarray(start, start + size)));
    pos += 46 + n + b.readUInt16LE(pos + 30) + b.readUInt16LE(pos + 32);
  }
  return out;
}

const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const rowsOf = files => [...files].filter(([p]) => p !== 'manifest.json')
  .map(([p, d]) => ({ path: p, size: d.length, sha256: sha(d) }));

// good-moss changed. edit(files, manifest) may change both; the file list is rewritten
// unless it returns 'keep'.
function moss(edit){
  const files = unzip(read('good-moss.questapack'));
  const m = JSON.parse(files.get('manifest.json').toString());
  const keep = edit && edit(files, m) === 'keep';
  if (!keep) m.files = rowsOf(files);
  if (files.has('manifest.json')) files.set('manifest.json', Buffer.from(JSON.stringify(m)));
  return zip([...files]);
}
// Changes one JSON file of the package.
function change(files, name, edit){
  const tree = JSON.parse(files.get(name).toString());
  edit(tree);
  files.set(name, Buffer.from(JSON.stringify(tree)));
}
const rewrite = (files, name, from, to) => {
  const text = files.get(name).toString();
  if (!text.includes(from)) throw new Error('not in ' + name + ': ' + from);
  files.set(name, Buffer.from(text.replace(from, () => to)));
};

// The recipes of the samples' README.
function recipe(make){
  const known = ['base', 'add', 'padWithSpaces', 'growWebp'];
  if (Object.keys(make).some(k => !known.includes(k))) throw new Error('unknown recipe step');
  const files = unzip(read(make.base));
  for (const [n, t] of Object.entries(make.add || {})) files.set(n, Buffer.from(t, 'ascii'));
  for (const [n, size] of Object.entries(make.padWithSpaces || {})){
    const old = files.get(n);
    files.set(n, Buffer.concat([old, Buffer.alloc(size - old.length, 0x20)]));
  }
  for (const [n, size] of Object.entries(make.growWebp || {})){
    const old = files.get(n), grown = Buffer.alloc(size);
    old.copy(grown);
    grown.write('JUNK', old.length);
    grown.writeUInt32LE(size - old.length - 8, old.length + 4);
    grown.writeUInt32LE(size - 8, 4);
    files.set(n, grown);
  }
  const m = JSON.parse(files.get('manifest.json').toString());
  m.files = rowsOf(files);
  files.set('manifest.json', Buffer.from(JSON.stringify(m)));
  return zip([...files]);
}

// ----------------------------------------------------------------

(async () => {
  for (const s of samples) await test('sample ' + s.name, async () => {
    let installed = null;
    for (const name of s.after) installed = installedFrom(await check(read(name), installed));
    const got = await outcome(s.file === null ? recipe(s.make) : read(s.file), installed);
    return same(got.split(' ')[0], s.expect);
  });

  const good = read('good-moss.questapack');

  await test('the result of a good package', async () => {
    const c = await check(good);
    const hat = c.hero.layers.hat;
    return same([c.kind, c.manifest.id, c.manifest.accent, c.manifest.words.ember, c.sha256.length, c.book.finds,
      c.files.has('manifest.json'), [...c.files.keys()][0], hat.box, Object.getPrototypeOf(c.book)],
      ['NEW', 'moss', '#5a7f3c', 'spore', 64, [], true, 'CREDITS.md', [60, 30, 80, 40], null]);
  });

  await test('a view with a byteOffset, and the result does not alias it', async () => {
    const big = Buffer.alloc(good.length + 20);
    big.set(good, 7);
    const c = await check(big.subarray(7, 7 + good.length));
    big.fill(0);
    return same(P.headerOk(c.files.get('art/cover.webp')), true);
  });

  await test('something else than bytes is E_ZIP', async () => {
    for (const x of [null, undefined, 'abc', 5, {}, [1, 2, 3], new ArrayBuffer(100)]){
      const got = await outcome(x);
      if (got !== 'E_ZIP') return same(got, 'E_ZIP');
    }
  });

  await test('too big: the size alone, and the bytes', async () => {
    P.checkSize(P.MAX_BYTES);
    let code = '';
    try { P.checkSize(P.MAX_BYTES + 1); } catch (e) { code = e.code; }
    return same([code, await outcome(new Uint8Array(P.MAX_BYTES + 1))], ['E_TOO_BIG', 'E_TOO_BIG']);
  });

  await test('every cut of good-moss is refused with a code', async () => {
    for (let n = 0; n < good.length; n++){
      const got = await outcome(good.slice(0, n));
      if (!got.startsWith('E_')) return 'cut at ' + n + ': ' + got;
    }
  });

  await test('2000 flipped bytes give a good result or a code', async () => {
    let seed = 20261226;
    const next = n => {   // mulberry32
      seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) % n;
    };
    for (let i = 0; i < 2000; i++){
      const data = good.slice(), at = next(data.length);
      data[at] ^= 1 + next(255);
      await outcome(data);   // throws on anything but a PackError
    }
  });

  // Flips inside the files with a right file list reach the later checks.
  await test('flips inside each file, listed rightly, give a good result or a code', async () => {
    for (const [name, content] of unzip(good)){
      if (name === 'CREDITS.md') continue;
      for (let i = 0; i < 300; i++){
        const at = (i * 7919) % content.length, bit = i % 2 ? 1 : 1 + (i % 255);
        if (name === 'manifest.json'){
          const files = unzip(good);
          files.get(name)[at] ^= bit;
          await outcome(zip([...files]));
        } else await outcome(moss(files => { files.get(name)[at] ^= bit; }));
      }
    }
  });

  await test('the rebuilt good-moss still installs', async () => same(await outcome(moss()), 'installs'));

  // ---- strict JSON

  const parse = text => P.parseJson(Buffer.from(text));
  await test('strict JSON', async () => {
    const t = parse(' [1,-2,1.0,1e0,"a\\u0041\\n"] ');
    const got = [typeof t[0], typeof t[1], t[2] instanceof P.Real, t[3] instanceof P.Real, t[4]];
    const wrong = same(got, ['number', 'number', true, true, 'aA\n']);
    if (wrong) return wrong;
    if (parse('['.repeat(32) + ']'.repeat(32)) === undefined) return 'depth 32 refused';
    if (parse('null') !== null) return 'null';
    for (const bad of ['['.repeat(33) + ']'.repeat(33), '{"a":'.repeat(33) + '1' + '}'.repeat(33), '', '{', '{}x',
      '[1,]', '{"a":1,}', '{"a":1,"a":2}', '{"a":1,"\\u0061":2}', '01', '1.', '.5', '+1', 'NaN', '"\t"', '\uFEFF{}',
      '"\\x"', '"\\u12"', '"abc', "'a'", '{a:1}', '[1 2]', '\u00a0[]'])
      if (parse(bad) !== undefined) return 'accepted ' + bad;
    for (const bytes of [[34, 0xC0, 0xAF, 34], [34, 0xED, 0xA0, 0x80, 34], [34, 0xFF, 34], [34, 0xE2, 0x82]])
      if (P.parseJson(new Uint8Array(bytes)) !== undefined) return 'accepted bytes ' + bytes;
  });

  await test('__proto__ and constructor are plain keys', async () => {
    const t = parse('{"__proto__":{"x":1},"constructor":2}');
    const wrong = same([Object.getPrototypeOf(t), Object.keys(t), t.x, t.constructor], [null, ['__proto__', 'constructor'], undefined, 2]);
    if (wrong) return wrong;
    if (parse('{"__proto__":1,"__proto__":2}') !== undefined) return '__proto__ twice accepted';
    if (Object.getPrototypeOf(parse('{}')) !== null) return 'prototype';
    const cases = [
      ['en/book.json', '{', '{"__proto__":[],', 'E_SHAPE en/book.json'],
      ['en/book.json', '{', '{"constructor":[],', 'E_SHAPE en/book.json'],
      ['hero.json', '"layers":{', '"layers":{"__proto__":{},', 'E_HERO hero.json'],
    ];
    for (const [file, from, to, want] of cases){
      const got = await outcome(moss(files => {
        change(files, file, () => {});
        rewrite(files, file, from, to);
      }));
      if (got !== want) return same(got, want);
    }
    // moss() writes the manifest from its own object, so this one is built by hand.
    const files = unzip(good);
    files.set('manifest.json', Buffer.from(files.get('manifest.json').toString()
      .replace('"words": {', '"words": {"__proto__": "x",')));
    return same(await outcome(zip([...files])), 'E_MANIFEST manifest.json');
  });

  // ---- Settled after A2

  await test('stage numbers must already run 1, 2 in the joined list', async () => {
    const v2 = unzip(read('good-moss-v2.questapack'));
    const book = JSON.parse(v2.get('en/book.json').toString());
    book.stages.reverse();
    v2.set('en/book.json', Buffer.from(JSON.stringify(book)));
    const m = JSON.parse(v2.get('manifest.json').toString());
    m.files = rowsOf(v2);
    v2.set('manifest.json', Buffer.from(JSON.stringify(m)));
    return same(await outcome(zip([...v2])), 'E_SHAPE en/book.json');
  });

  const manifestCase = async (edit, want, files) => same(await outcome(moss((f, m) => {
    if (files) files(f);
    m.files = rowsOf(f);
    edit(m);
    return 'keep';
  })), want);

  await test('unknown keys: ignored at the top and in files rows, not in words', async () =>
    await manifestCase(m => { m.extra = { a: [1.5] }; m.files[0].note = 'x'; }, 'installs')
    || await manifestCase(m => { m.words.other = 'x'; }, 'E_MANIFEST manifest.json'));

  await test('unknown texts still obey the text rules', async () =>
    await manifestCase(m => { m.extra = 'a\u202Eb'; }, 'E_MANIFEST manifest.json')
    || await manifestCase(m => { m.files[0].note = 'a\tb'; }, 'E_MANIFEST manifest.json')
    || await manifestCase(m => { m['a\u0000'] = 1; }, 'E_MANIFEST manifest.json')
    || await manifestCase(m => { m.extra = '\ud800'; }, 'E_MANIFEST manifest.json')
    || await manifestCase(m => { m.extra = '\ud83d\ude00\n'; }, 'installs'));

  await test('CREDITS.md obeys the text rules', async () => {
    for (const bad of [Buffer.from('a\r\n'), Buffer.from([0xC0])]){
      const got = await outcome(moss(f => { f.set('CREDITS.md', bad); }));
      if (got !== 'E_MANIFEST CREDITS.md') return same(got, 'E_MANIFEST CREDITS.md');
    }
  });

  await test('an empty back, front or trim list is E_HERO', async () => {
    for (const key of ['back', 'front', 'trim']){
      const got = await outcome(moss(f => change(f, 'hero.json', h => { h.layers.trowel[key] = []; })));
      if (got !== 'E_HERO hero.json') return key + ': ' + got;
    }
  });

  await test('E_PATH and E_DUPLICATE name the first bad path, cut and made safe', async () => {
    const add = names => moss(f => { for (const n of names) f.set(n, Buffer.from('x')); return 'keep'; });
    const long = 'a/' + '\u00e9'.repeat(5) + 'x'.repeat(4000);
    const twice = [...unzip(good)];
    twice.push(twice.find(e => e[0] === 'en/gear.json'), twice.find(e => e[0] === 'art/cover.webp'));
    return same([await outcome(add(['z.txt', 'b\u0007.txt'])), await outcome(add([long])), await outcome(zip(twice))],
      ['E_PATH b?.txt', 'E_PATH a/' + '?'.repeat(10) + 'x'.repeat(88), 'E_DUPLICATE art/cover.webp']);
  });

  await test('1.0 and 1e0 are no whole numbers', async () => {
    const top = async (key, token, want) => {
      const files = unzip(good);
      const text = files.get('manifest.json').toString();
      const from = new RegExp('"' + key + '": [0-9]+');
      files.set('manifest.json', Buffer.from(text.replace(from, '"' + key + '": ' + token)));
      return same(await outcome(zip([...files])), want);
    };
    const inBook = async (from, to) => same(await outcome(moss(f => rewrite(f, 'en/book.json', from, to))),
      'E_SHAPE en/book.json');
    return await top('format', '1.0', 'E_MANIFEST manifest.json')
      || await top('version', '1e0', 'E_MANIFEST manifest.json')
      || await top('age', '0.0', 'E_MANIFEST manifest.json')
      || await top('engine', '2.0', 'E_MANIFEST manifest.json')
      || await top('engine', '1' + '0'.repeat(400), 'E_NEWER manifest.json')
      || await top('version', '1' + '0'.repeat(400), 'E_MANIFEST manifest.json')
      || await inBook('"target": 8', '"target": 8.0')
      || await inBook('"number": 1', '"number": 1e0')
      || same(await outcome(moss(f => rewrite(f, 'hero.json', '"v": 1', '"v": 1.0'))), 'E_HERO hero.json');
  });

  await test('hero takes fractions and returns plain numbers', async () => {
    const c = await check(moss(f => change(f, 'hero.json', h => { h.layers.trowel.front[0].o = 0.5; })));
    return same(c.hero.layers.trowel.front[0].o, 0.5);
  });

  await test('errors after joining name the source file, else nothing', async () => {
    const got = [
      await outcome(moss(f => change(f, 'en/gear.json', g => { g.gear[1].id = g.gear[0].id; }))),
      await outcome(moss(f => change(f, 'en/gear.json', g => { g.gear.pop(); }))),
      await outcome(moss(f => rewrite(f, 'en/book.json', 'Brush the first', '{nobody} the first'))),
      await outcome(moss((f, m) => { m.cover = 'art/none.webp'; })),
    ];
    return same(got, ['E_REF en/gear.json', 'E_SHAPE', 'E_PLAY en/book.json', 'E_REF art/none.webp']);
  });

  await test('the decoder: false, a throw, and one picture at a time in path order', async () => {
    let busy = 0, most = 0, calls = 0;
    const slow = async () => {
      most = Math.max(most, ++busy);
      await new Promise(r => setImmediate(r));
      busy--;
      calls++;
      return true;
    };
    const boom = () => Promise.reject(new TypeError('boom'));
    return same([await outcome(good, null, slow), most, calls, await outcome(good, null, async () => false),
      await outcome(good, null, boom), await outcome(good, null, P.browserDecodes)],
      ['installs', 1, 3, 'E_PICTURE art/cover.webp', 'E_PICTURE art/cover.webp', 'E_PICTURE art/cover.webp']);
  });

  await test('an installed book of any shape gives only a code', async () => {
    const base = installedFrom(await check(good));
    for (const book of [null, 5, {}, { scenes: 'x', stages: [null, 1], prologue: {} }, JSON.parse(JSON.stringify(base.book))]){
      const got = await outcome(good, Object.assign({}, base, { book }));
      if (got !== 'repair' && got !== 'E_REMOVED') return got;
    }
  });

  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
