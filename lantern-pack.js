// lantern-pack.js - reads and checks a story package NAME.questapack (no DOM, no storage)
// build: v2026.12.30-1021   (the version stamp; sw.js refuses another one)
// Every byte comes from a stranger. CONTRACT-PACKAGES.md 1; the Android twin is in saga/packs.
// Nothing here shows text to the player: an error is a code and a path.
var LanternPack = (function(){   // var: after a failed load typeof LanternPack is still safe
  const KB = 1024, MB = 1024 * 1024;
  const MAX_BYTES = 60 * MB;
  const MAX_ENTRIES = 2001;
  const MAX_DEPTH = 32;
  const MAX_SIDE = 2400;
  const MANIFEST = 'manifest.json', HERO = 'hero.json', CREDITS = 'CREDITS.md';
  const LANG_FILE = /^([a-z]{2})\/text\.json$/;   // en/text.json is a story file

  // E_SPACE is thrown by the installer, not by the check.
  const CODES = Object.freeze(['E_TOO_BIG', 'E_ZIP', 'E_ZIP_PACKED', 'E_PATH', 'E_DUPLICATE', 'E_LIMIT',
    'E_NO_MANIFEST', 'E_JSON', 'E_NEWER', 'E_ID', 'E_MANIFEST', 'E_FILES', 'E_HASH', 'E_SHAPE', 'E_REF',
    'E_PLAY', 'E_LANG', 'E_HERO', 'E_PICTURE', 'E_OLDER', 'E_SAME', 'E_REMOVED', 'E_SPACE']);

  class PackError extends Error {
    constructor(code, path = ''){
      super(code + ' ' + path);
      this.name = 'PackError';
      this.code = code;
      this.path = path;   // a file of the package or ''
    }
  }
  function need(ok, code, path){
    if (!ok) throw new PackError(code, path);
  }

  // A path from a stranger, made safe to show.
  const shownPath = path => path.slice(0, 100).replace(/[^ -~]/g, '?');

  const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;   // UTF-16 order
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // ---------------------------------------------------------------- zip (1.1): stored entries only

  const PATH = /^(?:manifest\.json|hero\.json|CREDITS\.md|en\/[a-z0-9][a-z0-9_-]{0,63}\.json|[a-z]{2}\/text\.json|art\/[a-z0-9][a-z0-9_]{0,63}\.webp)$/;

  // Map of path -> own copy of the bytes, in path order.
  function readZip(data){
    need(data instanceof Uint8Array, 'E_ZIP');
    need(data.length <= MAX_BYTES, 'E_TOO_BIG');
    need(data.length >= 22, 'E_ZIP');
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const u16 = at => view.getUint16(at, true);
    const u32 = at => view.getUint32(at, true);   // unsigned
    const end = data.length - 22;
    need(u32(end) === 0x06054B50 && u16(end + 20) === 0, 'E_ZIP');
    const total = u16(end + 10);
    need(u16(end + 4) === 0 && u16(end + 6) === 0 && u16(end + 8) === total, 'E_ZIP');
    need(total >= 1 && total <= MAX_ENTRIES, 'E_ZIP');
    const dirSize = u32(end + 12), dir = u32(end + 16);
    need(dirSize !== 0xFFFFFFFF && dir !== 0xFFFFFFFF && dir + dirSize === end, 'E_ZIP');

    // The directory. From here dir is within 0..end.
    const entries = [];
    let pos = dir;
    for (let i = 0; i < total; i++){
      need(pos <= end - 46 && u32(pos) === 0x02014B50, 'E_ZIP');
      const nameLength = u16(pos + 28);
      const length = 46 + nameLength + u16(pos + 30) + u16(pos + 32);
      need(length <= end - pos, 'E_ZIP');
      const e = { nameAt: pos + 46, nameLength, flags: u16(pos + 8), method: u16(pos + 10), crc: u32(pos + 16),
        packed: u32(pos + 20), size: u32(pos + 24), offset: u32(pos + 42), dataAt: 0 };
      need(e.packed !== 0xFFFFFFFF && e.size !== 0xFFFFFFFF && e.offset !== 0xFFFFFFFF, 'E_ZIP');
      entries.push(e);
      pos += length;
    }
    need(pos === end, 'E_ZIP');
    need(entries.every(e => e.method === 0), 'E_ZIP_PACKED');

    // The local entries fill the file up to the directory, without gap or overlap.
    let at = 0;
    for (const e of entries.slice().sort((a, b) => a.offset - b.offset)){
      need((e.flags === 0 || e.flags === 0x0800) && e.packed === e.size, 'E_ZIP');
      need(e.offset === at && at + 30 <= dir, 'E_ZIP');
      need(u32(at) === 0x04034B50, 'E_ZIP');
      need(u16(at + 6) === e.flags && u16(at + 8) === e.method, 'E_ZIP');
      need(u32(at + 14) === e.crc && u32(at + 18) === e.packed && u32(at + 22) === e.size, 'E_ZIP');
      const nameLength = u16(at + 26);
      const start = at + 30 + nameLength + u16(at + 28);
      need(nameLength === e.nameLength && start + e.size <= dir, 'E_ZIP');
      for (let i = 0; i < nameLength; i++) need(data[at + 30 + i] === data[e.nameAt + i], 'E_ZIP');
      e.dataAt = start;
      at = start + e.size;
    }
    need(at === dir, 'E_ZIP');

    // One char per byte; allowed paths are plain ASCII, so nothing else matches.
    const named = entries.map(e => {
      let name = '';
      for (let i = 0; i < e.nameLength; i++) name += String.fromCharCode(data[e.nameAt + i]);
      return [name, e];
    }).sort((a, b) => cmp(a[0], b[0]));
    for (const [path] of named) if (!PATH.test(path)) throw new PackError('E_PATH', shownPath(path));
    const files = new Map();
    for (const [path, e] of named){
      need(!files.has(path), 'E_DUPLICATE', path);
      // new Uint8Array(view) copies; slice() of a node Buffer would not.
      files.set(path, new Uint8Array(data.subarray(e.dataAt, e.dataAt + e.size)));
    }
    return files;
  }

  let crcTable = null;
  function crc32(bytes){
    if (!crcTable) crcTable = Int32Array.from({ length: 256 }, (_, n) => {
      for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1;
      return n;
    });
    let c = -1;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ c >>> 8;
    return ~c >>> 0;
  }

  // The zip of a package, as a list of pieces for new Blob(). files: [[path, bytes]]. Nothing in it depends on the
  // clock or the device, so phone and web make the same bytes from the same files.
  function writeZip(files){
    const u16 = v => [v & 255, v >>> 8 & 255];
    const u32 = v => u16(v).concat(u16(v >>> 16));
    const pieces = [], directory = [];
    let at = 0;
    for (const [path, bytes] of files){
      const name = Array.from(path, c => c.charCodeAt(0));   // plain ASCII
      // Version 2.0, no flags, stored, 2026-01-01 00:00; then the lengths of the name and of no extra field.
      const head = [].concat(...[20, 0, 0, 0, 0x5C21].map(u16), ...[crc32(bytes), bytes.length, bytes.length].map(u32),
        u16(name.length), u16(0));
      directory.push(...u32(0x02014B50), ...u16(20), ...head, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(at), ...name);
      pieces.push(Uint8Array.from(u32(0x04034B50).concat(head, name)), bytes);
      at += 30 + name.length + bytes.length;
    }
    pieces.push(Uint8Array.from(directory), Uint8Array.from([].concat(u32(0x06054B50), u16(0), u16(0), u16(files.length),
      u16(files.length), u32(directory.length), u32(at), u16(0))));
    return pieces;
  }

  // ---------------------------------------------------------------- strict JSON

  // A number with a fraction or an exponent (1.0, 1e0). So typeof 'number' means: a whole number.
  // A whole number too big for a double is rounded or Infinity, which keeps every limit check right.
  class Real {
    constructor(value){ this.value = value; }
  }

  const NOT_JSON = {};
  const SPACE = /[ \t\n\r]*/y;
  const PLAIN = /[^"\\\x00-\x1F]*/y;
  const NUMBER = /-?(?:0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/y;
  const WORDS_OF_JSON = [['true', true], ['false', false], ['null', null]];
  const ESCAPES = new Map([['"', '"'], ['\\', '\\'], ['/', '/'], ['b', '\b'], ['f', '\f'], ['n', '\n'],
    ['r', '\r'], ['t', '\t']]);

  // The text of well formed UTF-8 (a BOM stays in it), or undefined.
  function utf8(bytes){
    try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch (e) { return undefined; }
  }

  // The tree, or undefined when the bytes are not strict JSON. Objects have no prototype.
  function parseJson(bytes){
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return undefined;
    const text = utf8(bytes);
    if (text === undefined) return undefined;
    try { return scan(text); }
    catch (e) {
      if (e === NOT_JSON) return undefined;
      throw e;
    }
  }

  // No recursion: the open containers are kept in a list.
  function scan(s){
    let at = 0;
    const fail = () => { throw NOT_JSON; };
    const skip = () => { SPACE.lastIndex = at; SPACE.exec(s); at = SPACE.lastIndex; };
    const take = c => { if (s[at] !== c) return false; at++; return true; };

    function string(){
      if (!take('"')) fail();
      let out = '';
      for (;;){
        PLAIN.lastIndex = at;
        out += PLAIN.exec(s)[0];
        at = PLAIN.lastIndex;
        if (take('"')) return out;
        if (!take('\\')) fail();   // a control character or the end
        const c = s[at++];
        if (c === 'u'){
          const hex = s.slice(at, at + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail();
          out += String.fromCharCode(parseInt(hex, 16));
          at += 4;
        } else {
          if (!ESCAPES.has(c)) fail();
          out += ESCAPES.get(c);
        }
      }
    }
    function scalar(){
      if (s[at] === '"') return string();
      for (const [word, value] of WORDS_OF_JSON){
        if (s.startsWith(word, at)){ at += word.length; return value; }
      }
      NUMBER.lastIndex = at;
      const m = NUMBER.exec(s);
      if (!m) fail();
      at = NUMBER.lastIndex;
      return m[1] === undefined && m[2] === undefined ? Number(m[0]) : new Real(Number(m[0]));
    }
    function key(into){
      const k = string();
      if (k in into.value) fail();   // no prototype: only own keys
      into.key = k;
      skip();
      if (!take(':')) fail();
    }

    const open = [];
    for (;;){
      skip();
      let value;
      const c = s[at];
      if (c === '{' || c === '['){
        at++;
        if (open.length >= MAX_DEPTH) fail();
        const next = { value: c === '{' ? Object.create(null) : [], key: '' };
        skip();
        if (!take(c === '{' ? '}' : ']')){
          open.push(next);
          if (c === '{') key(next);
          continue;
        }
        value = next.value;
      } else {
        value = scalar();
      }
      // Put the value into its container and close every container that ends here.
      for (;;){
        if (!open.length){
          skip();
          if (at !== s.length) fail();
          return value;
        }
        const top = open[open.length - 1], list = Array.isArray(top.value);
        if (list) top.value.push(value);
        else top.value[top.key] = value;   // __proto__ is a plain key here
        skip();
        if (take(',')){
          if (!list){ skip(); key(top); }
          break;
        }
        if (!take(list ? ']' : '}')) fail();
        open.pop();
        value = top.value;
      }
    }
  }

  // ---------------------------------------------------------------- reading values

  const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Real);
  const isWhole = v => typeof v === 'number';

  // The text rules of 1.3. With the u flag the surrogate range matches lone surrogates only.
  const DIRTY = /[\x00-\x09\x0B-\x1F\x7F-\x9F\u202A-\u202E\u2066-\u2069\uD800-\uDFFF]/u;
  const clean = s => !DIRTY.test(s);
  const isText = (v, max) => typeof v === 'string' && v.length >= 1 && v.length <= max;

  // Text rules for every key and text; the depth is at most 32.
  function cleanTree(v){
    if (typeof v === 'string') return clean(v);
    if (Array.isArray(v)) return v.every(cleanTree);
    if (isObject(v)) return Object.keys(v).every(k => clean(k) && cleanTree(v[k]));
    return true;
  }

  // ---------------------------------------------------------------- manifest and files (1.2)

  const ID = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
  const COVER = /^art\/[a-z0-9][a-z0-9_]{0,63}\.webp$/;
  const ACCENT = /^#[0-9a-f]{6}$/;
  const SHA = /^[0-9a-f]{64}$/;
  const LICENCES = new Set(['CC0', 'CC BY 4.0', 'CC BY-SA 4.0']);
  const WORDS = new Set(['ember', 'opponent', 'road']);
  const MANIFEST_MAX = { title: 60, summary: 400 };

  function checkLimits(files){
    let json = 0;
    for (const [path, bytes] of files){
      need(bytes.length <= (path.endsWith('.webp') ? 500 * KB : MB), 'E_LIMIT', path);
      if (path.endsWith('.json')) json += bytes.length;
    }
    need(json <= 4 * MB, 'E_LIMIT');
  }

  // m is the tree of manifest.json. No key of it can be inherited (no prototype).
  function checkManifest(m, engine, files){
    const bad = (ok, where = MANIFEST) => need(ok, 'E_MANIFEST', where);
    bad(isObject(m));
    need(!((isWhole(m.format) && m.format > 1) || (isWhole(m.engine) && m.engine > engine)), 'E_NEWER', MANIFEST);
    need(typeof m.id === 'string' && ID.test(m.id) && m.id !== 'lantern-road', 'E_ID', MANIFEST);

    bad(cleanTree(m));
    bad(m.format === 1);
    bad(isWhole(m.engine) && m.engine >= 1);
    for (const k of ['version', 'content']) bad(isWhole(m[k]) && m[k] >= 1 && m[k] <= 1000000);
    bad(isText(m.title, MANIFEST_MAX.title) && isText(m.summary, MANIFEST_MAX.summary) && isText(m.author, 80));
    bad(LICENCES.has(m.licence));
    const langs = m.languages;   // 'en' first, the others in rising order
    bad(Array.isArray(langs) && langs.length >= 1 && langs.length <= 20 && langs[0] === 'en' &&
      langs.every((l, i) => typeof l === 'string' && /^[a-z]{2}$/.test(l) && (i === 0 || l !== 'en' && (i === 1 || l > langs[i - 1]))));
    bad([0, 6, 12, 16].includes(m.age));
    bad(typeof m.cover === 'string' && COVER.test(m.cover));
    if ('accent' in m) bad(typeof m.accent === 'string' && ACCENT.test(m.accent));
    const words = Object.create(null);
    if ('words' in m){
      bad(isObject(m.words));
      for (const k of Object.keys(m.words)){
        bad(WORDS.has(k) && isText(m.words[k], 20));
        words[k] = m.words[k];
      }
    }
    bad(Array.isArray(m.files) && m.files.length >= 1 && m.files.length <= 2000);
    const listed = new Map();
    for (const f of m.files){
      bad(isObject(f));
      bad(typeof f.path === 'string' && isWhole(f.size) && f.size >= 1 &&
        typeof f.sha256 === 'string' && SHA.test(f.sha256) && !listed.has(f.path));
      listed.set(f.path, { size: f.size, sha256: f.sha256 });
    }
    const credits = files.get(CREDITS);
    if (credits){
      const text = utf8(credits);
      bad(text !== undefined && clean(text), CREDITS);
    }
    const manifest = { format: 1, engine: m.engine, id: m.id, version: m.version, content: m.content,
      title: m.title, summary: m.summary, author: m.author, licence: m.licence, languages: langs.slice(), age: m.age,
      cover: m.cover, accent: 'accent' in m ? m.accent : null, words };
    return { manifest, listed };
  }

  async function sha256(bytes){
    const subtle = globalThis.crypto && globalThis.crypto.subtle
      ? globalThis.crypto.subtle : require('crypto').webcrypto.subtle;
    const hash = new Uint8Array(await subtle.digest('SHA-256', bytes));
    return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
  }

  async function checkFiles(listed, files){
    const entries = [...files.keys()].filter(p => p !== MANIFEST);
    const odd = entries.filter(p => !listed.has(p))
      .concat([...listed.keys()].filter(p => p === MANIFEST || !files.has(p))).sort();
    if (odd.length) throw new PackError('E_FILES', shownPath(odd[0]));
    for (const p of entries) need(listed.get(p).size === files.get(p).length, 'E_FILES', p);
    for (const p of entries) need(listed.get(p).sha256 === await sha256(files.get(p)), 'E_HASH', p);
  }

  // ---------------------------------------------------------------- story shapes (1.3)

  const text = max => ({ type: 'text', max });
  const num = (min, max) => ({ type: 'num', min, max });
  const many = (of, min = 0, max = Infinity) => ({ type: 'many', of, min, max });
  // Maps: a key like 'constructor' is not found by accident.
  // later = optional fields that need a package of engine 2 (CONTRACT-SAGA.md 7.1).
  const shape = (required, optional = {}, later = {}) => ({ type: 'shape',
    fields: new Map([[required, false, 1], [optional, true, 1], [later, true, 2]]
      .flatMap(([fields, free, engine]) => Object.entries(fields).map(([k, kind]) => [k, { kind, optional: free, engine }]))) });

  const LOCAL_ID = /^[A-Za-z0-9][A-Za-z0-9_]{0,39}$/;
  const NAME = /^[a-z0-9][a-z0-9_]{0,63}$/;
  const id = { type: 'id' }, pictureName = { type: 'picture' }, bool = { type: 'bool' };
  const long = text(1200), line = text(300), short = text(80), ids = many(id);

  const condition = shape({}, { cls: id, memory: id, notMemory: id, item: id, virtue: id, min: num(0, 20) });
  const outcome = shape({ text: long }, { memories: ids, items: ids });
  const roll = shape({ virtue: id, target: num(6, 12) });
  const choice = shape({ id, text: line }, { requires: condition, lockedHint: line, roll,
    result: outcome, triumph: outcome, cost: outcome, setback: outcome, leans: id });
  const input = shape({ key: id, prompt: line, default: line }, { maxLength: num(1, 60) }, { pick: id });
  const alsoShape = shape({ requires: condition, text: text(600) });
  const scene = shape({ id, title: short, text: long, choices: many(choice, 1, 6) },
    { picture: pictureName, pictureAlt: line, inputs: many(input, 0, 4), requires: condition, otherwise: id },
    { also: many(alsoShape, 0, 10), show: id });
  const stage = shape({ number: num(1, 20), title: short, scenes: many(id, 1, 40) }, {},
    { opening: pictureName, openingAlt: line, ward: id });
  const classInfo = shape({ id, virtue: id, line, fit: line, skill: line });
  const item = shape({ id, name: short, text: line }, { picture: pictureName });
  const memory = shape({ id, line }, {}, { picture: pictureName });
  const shadeShape = shape({ stage: num(1, 20), name: short, arrives: long, falls: long },
    { picture: pictureName, pictureAlt: line }, { fallPicture: pictureName, fallPictureAlt: line });
  const find = shape({ id, text: line }, {}, { picture: pictureName });
  const gearShape = shape({ id, slot: id, virtue: id, name: short, text: line }, { rare: bool });
  const village = shape({ at: num(0, 1000000), picture: pictureName, pictureAlt: line });
  const finderShape = shape({ memory: id, stage: num(1, 20), line }, { picture: pictureName, pictureAlt: line });
  const titleShape = shape({ scene: id, choice: id, title: short });
  const keptShape = shape({ label: short, words: many(id, 1, 10) });
  const BOOK = shape(
    { title: short, prologue: ids, stages: many(stage), scenes: many(scene), shades: many(shadeShape) },
    { comeback: id, welcomeBack: id, roadGoesOn: id, classes: many(classInfo), items: many(item),
      memories: many(memory), finds: many(find), gear: many(gearShape) },
    { progress: many(village), finder: finderShape, titles: many(titleShape), kept: many(keptShape) });

  // engine: that of the package; a field that needs a later one is unknown.
  function fits(v, kind, engine){
    switch (kind.type){
      case 'text': return isText(v, kind.max) && clean(v);
      case 'id': return typeof v === 'string' && LOCAL_ID.test(v);
      case 'picture': return typeof v === 'string' && NAME.test(v);
      case 'bool': return typeof v === 'boolean';
      case 'num': return isWhole(v) && v >= kind.min && v <= kind.max;
      case 'many': return Array.isArray(v) && v.length >= kind.min && v.length <= kind.max &&
        v.every(x => fits(x, kind.of, engine));
      default: return isObject(v) && Object.keys(v).every(k => kind.fields.has(k)) &&
        [...kind.fields].every(([k, f]) => k in v ? f.engine <= engine && fits(v[k], f.kind, engine) : f.optional);
    }
  }

  // Joins the story files, in path order. fileOf remembers the file of every row and single field.
  function joinBook(parts, engine){
    const bad = (ok, where) => need(ok, 'E_SHAPE', where);
    bad(parts.length > 0);
    const lists = new Map(), singles = new Map(), rowFile = new WeakMap(), singleFile = new Map();
    for (const [path, part] of parts){
      bad(isObject(part), path);
      for (const key of Object.keys(part)){
        const field = BOOK.fields.get(key), value = part[key];
        bad(field !== undefined && field.engine <= engine && fits(value, field.kind, engine), path);
        if (field.kind.type === 'many'){
          if (!lists.has(key)) lists.set(key, []);
          for (const row of value){
            if (isObject(row)) rowFile.set(row, path);
            lists.get(key).push(row);
          }
        } else {
          bad(!singles.has(key), path);
          singles.set(key, value);
          singleFile.set(key, path);
        }
      }
    }
    bad([...BOOK.fields].every(([k, f]) => f.optional || singles.has(k) || lists.has(k)));
    const book = Object.create(null);
    for (const [k, v] of singles) book[k] = v;
    for (const [k, f] of BOOK.fields) if (f.kind.type === 'many') book[k] = lists.get(k) || [];
    const fileOf = row => rowFile.get(row) || '';

    const stages = book.stages;
    bad(stages.length >= 1 && stages.length <= 20);
    stages.forEach((s, i) => bad(s.number === i + 1, fileOf(s)));
    bad(book.scenes.length <= 500);
    bad(book.prologue.length >= 1 && book.prologue.length <= 10);
    bad(book.shades.length === stages.length &&
      book.shades.map(s => s.stage).sort((a, b) => a - b).every((n, i) => n === i + 1));
    bad(book.gear.length === 0 || (book.gear.length >= 4 && book.gear.length <= 100));
    bad(book.progress.length <= 20 && book.titles.length <= 50 && book.kept.length <= 10);
    bad(book.finds.length <= 200 && book.items.length <= 100 && book.memories.length <= 200);
    return { book, fileOf, singleFile };
  }

  // ---------------------------------------------------------------- references and play

  const CLASSES = new Set(['Warrior', 'Mage', 'Ranger', 'Bard']);
  const VIRTUES = new Set(['might', 'wit', 'grit', 'heart']);
  const SLOTS = new Set(['hand', 'off', 'head', 'cloak']);
  const PICKS = new Set(['habits', 'rewards']);
  const SHOWS = new Set(['items', 'helpers', 'chronicle']);
  const OUTCOMES = ['result', 'triumph', 'cost', 'setback'];

  // The book has passed its shape here.
  function checkRefs(book, files, fileOf, singleFile){
    const bad = (ok, row) => need(ok, 'E_REF', row ? fileOf(row) : '');
    // 'at' is the row whose file is named; rows inside a scene have none of their own.
    function unique(rows, key = 'id', at){
      const set = new Set();
      for (const row of rows){
        bad(!set.has(row[key]), at || row);
        set.add(row[key]);
      }
      return set;
    }
    const scenes = book.scenes;
    const sceneIds = unique(scenes);
    const items = unique(book.items);
    const memories = unique(book.memories);
    unique(book.finds);
    unique(book.gear);
    unique(book.classes);

    const places = [...book.prologue];
    for (const s of book.stages) places.push(...s.scenes);
    for (const k of ['comeback', 'welcomeBack', 'roadGoesOn']) if (k in book) places.push(book[k]);
    const byId = new Map(scenes.map(s => [s.id, s]));
    for (const s of scenes){
      bad(('requires' in s) === ('otherwise' in s), s);
      if (!('otherwise' in s)) continue;
      bad(sceneIds.has(s.otherwise) && !('otherwise' in byId.get(s.otherwise)), s);
      places.push(s.otherwise);
    }
    // Every scene stands in exactly one place.
    bad(places.length === sceneIds.size && new Set(places).size === places.length && places.every(p => sceneIds.has(p)));

    function cond(c, at){
      if ('cls' in c) bad(CLASSES.has(c.cls), at);
      if ('memory' in c) bad(memories.has(c.memory), at);
      if ('notMemory' in c) bad(memories.has(c.notMemory), at);
      if ('item' in c) bad(items.has(c.item), at);
      if ('virtue' in c) bad(VIRTUES.has(c.virtue), at);
      bad(((c.min || 0) > 0) === ('virtue' in c), at);
    }
    function picture(o, alt = true, field = 'picture'){
      if (!(field in o)) return;
      const path = 'art/' + o[field] + '.webp';
      need(files.has(path), 'E_REF', path);
      bad(!alt || field + 'Alt' in o, o);
    }
    for (const s of scenes){
      picture(s);
      unique(s.choices, 'id', s);
      unique(s.inputs || [], 'key', s);
      if (s.requires) cond(s.requires, s);
      for (const c of s.choices){
        if (c.requires) cond(c.requires, s);
        if (c.roll) bad(VIRTUES.has(c.roll.virtue), s);
        if ('leans' in c) bad(VIRTUES.has(c.leans), s);
        for (const name of OUTCOMES){
          const o = c[name];
          if (!o) continue;
          bad((o.memories || []).every(m => memories.has(m)), s);
          bad((o.items || []).every(i => items.has(i)), s);
        }
      }
    }
    for (const s of book.shades) picture(s);
    for (const i of book.items) picture(i, false);
    for (const c of book.classes) bad(CLASSES.has(c.id) && VIRTUES.has(c.virtue), c);
    for (const g of book.gear) bad(SLOTS.has(g.slot) && VIRTUES.has(g.virtue), g);

    // The fields of engine 2 (CONTRACT-SAGA.md 7.1).
    const words = new Set(scenes.flatMap(s => (s.inputs || []).map(i => i.key)));
    for (const s of book.stages){
      picture(s, true, 'opening');
      bad(!('ward' in s) || words.has(s.ward), s);
    }
    for (const s of scenes){
      for (const i of s.inputs || []) bad(!('pick' in i) || PICKS.has(i.pick), s);
      bad(!('show' in s) || SHOWS.has(s.show), s);
      for (const a of s.also || []) cond(a.requires, s);
    }
    for (const s of book.shades) picture(s, true, 'fallPicture');
    for (const row of [...book.memories, ...book.finds]) picture(row, false);
    book.progress.forEach((p, i) => {
      bad(i === 0 ? p.at === 0 : p.at > book.progress[i - 1].at, p);
      picture(p);
    });
    if ('finder' in book){
      const f = book.finder, path = singleFile.get('finder');
      need(memories.has(f.memory) && f.stage <= book.stages.length, 'E_REF', path);
      if ('picture' in f){
        const art = 'art/' + f.picture + '.webp';
        need(files.has(art), 'E_REF', art);
        need('pictureAlt' in f, 'E_REF', path);
      }
    }
    const ends = new Set(), kept = new Set();
    for (const t of book.titles){
      const at = byId.get(t.scene), end = t.scene + '/' + t.choice;
      bad(at !== undefined && at.choices.some(c => c.id === t.choice) && !ends.has(end), t);
      ends.add(end);
    }
    for (const row of book.kept) for (const key of row.words){
      bad(words.has(key) && !kept.has(key), row);
      kept.add(key);
    }
  }

  // Lists and fields whose texts the apps do not fill in.
  const AS_IS = new Set(['stages', 'gear', 'finds', 'inputs', 'skill', 'pictureAlt', 'fallPictureAlt', 'titles', 'kept']);

  function checkPlay(book, fileOf, singleFile){
    const bad = (ok, path) => need(ok, 'E_PLAY', path);
    const keys = new Set();
    for (const s of book.scenes) for (const i of s.inputs || []) keys.add(i.key);
    const prologue = new Set(book.prologue);
    for (const s of book.scenes){
      const path = fileOf(s);
      bad(s.choices.some(c => !('requires' in c)), path);
      for (const c of s.choices){
        bad(!('requires' in c) || 'lockedHint' in c, path);
        if ('roll' in c) bad('triumph' in c && 'cost' in c && 'setback' in c && !('result' in c), path);
        else bad('result' in c && !('triumph' in c) && !('cost' in c) && !('setback' in c), path);
        bad(!('leans' in c) || prologue.has(s.id), path);
      }
    }
    // Every "{" starts "{key}" of an input of this story; a Shade's falls may also say {task}.
    // The apps show some texts as they are: no "{" there.
    const nothing = new Set(), withTask = new Set(keys).add('task');
    const keysIn = (k, above) => AS_IS.has(k) ? nothing : k === 'falls' ? withTask : above;
    function braces(v, allowed, path){
      if (typeof v === 'string'){
        let from = v.indexOf('{');
        while (from >= 0){
          // An id has at most 40 characters, so there is no need to look further.
          let to = from + 1;
          while (to < v.length && to - from <= 41 && v[to] !== '}') to++;
          bad(v[to] === '}', path);
          const key = v.slice(from + 1, to);
          bad(allowed.has(key), path);
          from = v.indexOf('{', to);
        }
      } else if (Array.isArray(v)){
        for (const x of v) braces(x, allowed, path);
      } else if (isObject(v)){
        for (const k of Object.keys(v)) braces(v[k], keysIn(k, allowed), path);
      }
    }
    for (const k of Object.keys(book)){
      const v = book[k];
      if (Array.isArray(v)) for (const row of v) braces(row, keysIn(k, keys), isObject(row) ? fileOf(row) : '');
      else braces(v, k === 'finder' ? keys : nothing, singleFile.get(k) || '');
    }
  }

  // ---------------------------------------------------------------- other languages (1.6)

  const list = v => Array.isArray(v) ? v : [];

  // Every text a translation has, key -> {en, max, row, field}; row[field] is its place in the book (no row: the
  // manifest). Takes the joined story files and also a book of makeBook, where a text that is not set is null or ''.
  function textSlots(book, manifest){
    const out = new Map();
    function put(prefix, row, kind, fields){
      for (const field of fields){
        if (row && typeof row[field] === 'string' && row[field] !== ''){
          out.set(prefix + field, { en: row[field], max: kind.fields.get(field).kind.max, row: row, field: field });
        }
      }
    }
    if (manifest){
      for (const [k, max] of Object.entries(MANIFEST_MAX)) out.set('manifest/' + k, { en: manifest[k], max: max, row: null });
    }
    put('book/', book, BOOK, ['title']);
    for (const s of list(book.stages)) put('stages/' + s.number + '/', s, stage, ['title', 'openingAlt']);
    for (const s of list(book.scenes)){
      const at = 'scenes/' + s.id + '/';
      put(at, s, scene, ['title', 'text', 'pictureAlt']);
      list(s.also).forEach((a, i) => put(at + 'also/' + i + '/', a, alsoShape, ['text']));
      for (const i of list(s.inputs)){
        const to = at + 'inputs/' + i.key + '/';
        put(to, i, input, ['prompt', 'default']);
        if (out.has(to + 'default')) out.get(to + 'default').max = i.maxLength || 40;
      }
      for (const c of s.choices){
        const to = at + 'choices/' + c.id + '/';
        put(to, c, choice, ['text', 'lockedHint']);
        for (const name of OUTCOMES) put(to + name + '/', c[name], outcome, ['text']);
      }
    }
    for (const [name, kind, fields] of [['classes', classInfo, ['line', 'fit', 'skill']], ['items', item, ['name', 'text']],
      ['memories', memory, ['line']], ['finds', find, ['text']], ['gear', gearShape, ['name', 'text']]]){
      for (const row of list(book[name])) put(name + '/' + row.id + '/', row, kind, fields);
    }
    for (const s of list(book.shades)) put('shades/' + s.stage + '/', s, shadeShape, ['name', 'pictureAlt', 'arrives', 'falls', 'fallPictureAlt']);
    list(book.progress).forEach((p, i) => put('progress/' + i + '/', p, village, ['pictureAlt']));
    put('finder/', book.finder, finderShape, ['pictureAlt', 'line']);
    list(book.titles).forEach((t, i) => put('titles/' + i + '/', t, titleShape, ['title']));
    list(book.kept).forEach((k, i) => put('kept/' + i + '/', k, keptShape, ['label']));
    return out;
  }

  // The {key}s of a text as one string; null when it has another "{".
  function braceKeys(v){
    const found = new Set();
    const rest = v.replace(/\{([A-Za-z0-9][A-Za-z0-9_]{0,39})\}/g, (all, key) => { found.add(key); return ''; });
    return rest.includes('{') ? null : [...found].sort().join();
  }

  /* The texts of the tree of one LL/text.json as a Map, or null when it does not fit the English book.
     manifest: of a package; The Lantern Road has none. */
  function checkTexts(tree, book, manifest = null){
    if (!isObject(tree) || Object.keys(tree).sort().join() !== 'texts,v' || tree.v !== 1 || !isObject(tree.texts)) return null;
    const slots = textSlots(book, manifest);
    const forms = new Map();   // key of a word of the story -> needed
    for (const word of Object.keys(manifest && manifest.words || {})){
      for (const f of ['one', 'few', 'many', 'other']) forms.set('manifest/words/' + word + '/' + f, f === 'one' || f === 'other');
    }
    const out = new Map();
    for (const [k, v] of Object.entries(tree.texts)){
      const slot = slots.get(k);
      const max = slot ? slot.max : forms.has(k) ? 20 : 0;
      if (!isText(v, max) || !clean(v)) return null;
      // A title or summary of the manifest is never filled in.
      if (slot && slot.row){
        const keys = braceKeys(v);
        if (keys === null || keys !== braceKeys(slot.en)) return null;
      }
      out.set(k, v);
    }
    if ([...slots.keys()].some(k => !out.has(k)) || [...forms].some(([k, needed]) => needed && !out.has(k))) return null;
    return out;
  }

  // A language for each file and a file for each language, in rising order. Gives Map code -> texts.
  function checkLanguages(manifest, files, parsed, book){
    const codes = new Set(manifest.languages.slice(1));
    for (const path of files.keys()){
      const m = LANG_FILE.exec(path);
      if (m && m[1] !== 'en') codes.add(m[1]);
    }
    const langs = new Map();
    for (const code of [...codes].sort()){
      const path = code + '/text.json';
      const texts = manifest.languages.includes(code) && parsed.has(path) ? checkTexts(parsed.get(path), book, manifest) : null;
      need(texts !== null, 'E_LANG', path);
      langs.set(code, texts);
    }
    return langs;
  }

  function copy(v){
    if (Array.isArray(v)) return v.map(copy);
    if (v === null || typeof v !== 'object') return v;
    const out = Object.create(Object.getPrototypeOf(v));
    for (const k of Object.keys(v)) out[k] = copy(v[k]);
    return out;
  }

  // A copy of the English book that shows these texts (a Map); what they don't name stays English.
  function lay(book, texts){
    const out = copy(book);
    for (const [k, { row, field }] of textSlots(out, null)){
      if (texts.has(k)) row[field] = texts.get(k);
    }
    return out;
  }

  // The language to show: the chosen one if the story has it, else the first of the device's list it has.
  function pick(choice, device, has){
    const there = new Set(has);
    if (there.has(choice)) return choice;
    for (const entry of device){
      const lang = String(entry).split(/[-_]/)[0].toLowerCase();
      if (there.has(lang)) return lang;
    }
    return 'en';
  }

  // ---------------------------------------------------------------- hero (1.4)

  const COLOUR = /^(?:#[0-9a-fA-F]{6}|(?:skin|hair|v)[0-2])$/;
  const LAYER_KEYS = new Set(['box', 'back', 'front', 'trim']);
  const SHAPE_KEYS = new Set(['d', 'f', 's', 'w', 'o']);
  const ARITY = new Map([['M', 2], ['L', 2], ['H', 1], ['V', 1], ['C', 6], ['S', 4], ['Q', 4], ['T', 2], ['A', 7], ['Z', 0]]);
  const TOKEN = /[ ,]+|([MLHVCSQTAZmlhvcsqtaz])|(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))/y;

  // The path rule of 1.4.
  function pathOk(d){
    if (d.length < 1 || d.length > 4000) return false;
    let letter = '', count = 0;
    const complete = () => letter === '' || (ARITY.get(letter) === 0 ? count === 0 : count > 0 && count % ARITY.get(letter) === 0);
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < d.length){
      const m = TOKEN.exec(d);
      if (!m) return false;
      if (m[1]){
        if (!complete() || (letter === '' && m[1] !== 'M' && m[1] !== 'm')) return false;
        letter = m[1].toUpperCase();
        count = 0;
      } else if (m[2]){
        if (letter === '' || Math.abs(Number(m[2])) > 2000) return false;
        if (letter === 'A' && (count % 7 === 3 || count % 7 === 4) && m[2] !== '0' && m[2] !== '1') return false;
        count++;
      }
    }
    return letter !== '' && complete();
  }

  const value = v => v instanceof Real ? v.value : v;
  function within(v, min, max){
    const n = value(v);
    return typeof n === 'number' && n >= min && n <= max;
  }

  function checkHero(hero, gear){
    const bad = ok => need(ok, 'E_HERO', HERO);
    bad(isObject(hero) && Object.keys(hero).sort().join() === 'layers,v' && hero.v === 1 && isObject(hero.layers));
    for (const ref of Object.keys(hero.layers)){
      bad(gear.has(ref));
      const layer = hero.layers[ref];
      bad(isObject(layer) && Object.keys(layer).every(k => LAYER_KEYS.has(k)));
      const box = layer.box;
      bad(Array.isArray(box) && box.length === 4 && box.every(n => within(n, -500, 500)));
      bad(value(box[2]) > 0 && value(box[3]) > 0);
      const lists = ['back', 'front', 'trim'].filter(k => k in layer).map(k => layer[k]);
      bad(lists.length > 0);
      for (const list of lists){
        bad(Array.isArray(list) && list.length >= 1 && list.length <= 200);
        for (const s of list){
          bad(isObject(s) && Object.keys(s).every(k => SHAPE_KEYS.has(k)));
          bad(typeof s.d === 'string' && pathOk(s.d));
          for (const k of ['f', 's']) if (k in s) bad(typeof s[k] === 'string' && COLOUR.test(s[k]));
          if ('w' in s) bad(within(s.w, 0, 50));
          if ('o' in s) bad(within(s.o, 0, 1));
        }
      }
    }
  }

  // The checked hero with ordinary numbers again.
  function plain(v){
    if (v instanceof Real) return v.value;
    if (Array.isArray(v)) return v.map(plain);
    if (!isObject(v)) return v;
    const out = Object.create(null);
    for (const k of Object.keys(v)) out[k] = plain(v[k]);
    return out;
  }

  // ---------------------------------------------------------------- pictures (1.4)

  // The header of a WebP picture, without the platform.
  function headerOk(data){
    const size = data.length;
    const le = (at, count) => {
      let v = 0;
      for (let i = count - 1; i >= 0; i--) v = v * 256 + data[at + i];
      return v;
    };
    const tag = at => String.fromCharCode(data[at], data[at + 1], data[at + 2], data[at + 3]);
    if (size < 20 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP' || le(4, 4) + 8 !== size) return false;
    const first = tag(12);
    if (first !== 'VP8 ' && first !== 'VP8L' && first !== 'VP8X') return false;
    for (let pos = 12; pos + 8 <= size;){
      if (tag(pos) === 'ANIM') return false;
      const length = le(pos + 4, 4);
      pos += 8 + length + length % 2;
    }
    // The first chunk's content starts at byte 20.
    let width, height;
    if (first === 'VP8X'){
      if (size < 30 || (data[20] & 2) !== 0) return false;
      width = 1 + le(24, 3);
      height = 1 + le(27, 3);
    } else if (first === 'VP8L'){
      if (size < 25 || data[20] !== 0x2F) return false;
      const bits = le(21, 4);
      width = 1 + (bits & 0x3FFF);
      height = 1 + ((bits >>> 14) & 0x3FFF);
    } else {
      if (size < 30 || data[23] !== 0x9D || data[24] !== 0x01 || data[25] !== 0x2A) return false;
      width = le(26, 2) & 0x3FFF;
      height = le(28, 2) & 0x3FFF;
    }
    return width >= 1 && width <= MAX_SIDE && height >= 1 && height <= MAX_SIDE;
  }

  // The decoder of the browser, for check().
  async function browserDecodes(bytes){
    try {
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
      bitmap.close();
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------------------------------------------------------------- against the installed one

  // The installed book may come from storage, so nothing here assumes a shape.
  function checkRemoved(old, content, book){
    const bad = ok => need(ok, 'E_REMOVED');
    const list = (o, k) => isObject(o) && own(o, k) && Array.isArray(o[k]) ? o[k] : [];
    const rows = (o, k) => list(o, k).filter(isObject);
    const get = (o, k) => own(o, k) ? o[k] : undefined;
    const has = (now, before) => { const set = new Set(now); return before.every(x => set.has(x)); };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    bad(content >= old.content);
    const a = old.book;
    for (const k of ['scenes', 'gear', 'finds', 'items', 'memories']){
      const ids = b => rows(b, k).map(r => get(r, 'id'));
      bad(has(ids(book), ids(a)));
    }
    const choices = b => [].concat(...rows(b, 'scenes')
      .map(s => rows(s, 'choices').map(c => JSON.stringify([get(s, 'id'), get(c, 'id')]))));
    bad(has(choices(book), choices(a)));
    bad(same(list(a, 'prologue'), list(book, 'prologue')));
    const stages = new Map(rows(book, 'stages').map(s => [s.number, list(s, 'scenes')]));
    for (const s of rows(a, 'stages')){
      const now = stages.get(get(s, 'number'));
      bad(now !== undefined && same(now, list(s, 'scenes')));
    }
  }

  // ---------------------------------------------------------------- the whole check

  // For the size alone, before the file is read.
  function checkSize(size){
    need(size <= MAX_BYTES, 'E_TOO_BIG');
  }

  /* The check in the order of 1.5: the first error stops, as a PackError.
     data: Uint8Array. engine: the app's engine number. installed: null or
     {id, version, content, sha256, book}. decodes: bytes -> Promise<boolean>.
     Gives {manifest, book, langs, hero, files, sha256, kind: 'NEW' | 'UPDATE' | 'REPAIR'}; book is English,
     langs is Map code -> Map key -> text of the other languages. */
  async function check(data, engine, installed, decodes){
    const files = readZip(data);
    checkLimits(files);

    const manifestBytes = files.get(MANIFEST);
    need(manifestBytes !== undefined, 'E_NO_MANIFEST');
    const tree = parseJson(manifestBytes);
    need(tree !== undefined, 'E_JSON', MANIFEST);
    const { manifest, listed } = checkManifest(tree, engine, files);
    await checkFiles(listed, files);

    const parsed = new Map();
    for (const [path, bytes] of files){
      if (!path.startsWith('en/') && path !== HERO && !LANG_FILE.test(path)) continue;
      const part = parseJson(bytes);
      need(part !== undefined, 'E_JSON', path);
      parsed.set(path, part);
    }
    const { book, fileOf, singleFile } = joinBook([...parsed].filter(([path]) => path.startsWith('en/')), manifest.engine);
    checkRefs(book, files, fileOf, singleFile);
    need(files.has(manifest.cover), 'E_REF', manifest.cover);
    checkPlay(book, fileOf, singleFile);
    const langs = checkLanguages(manifest, files, parsed, book);
    let hero = null;
    if (parsed.has(HERO)){
      checkHero(parsed.get(HERO), new Set(book.gear.map(g => g.id)));
      hero = plain(parsed.get(HERO));
    }
    for (const [path, bytes] of files){   // one picture at a time
      if (!path.startsWith('art/')) continue;
      let ok = false;
      if (headerOk(bytes)){
        try { ok = (await decodes(bytes)) === true; }
        catch (e) { ok = false; }
      }
      need(ok, 'E_PICTURE', path);
    }

    const sha = await sha256(manifestBytes);
    let kind = 'NEW';
    if (installed && installed.id === manifest.id){
      need(manifest.version >= installed.version, 'E_OLDER');
      need(manifest.version !== installed.version || sha === installed.sha256, 'E_SAME');
      checkRemoved(installed, manifest.content, book);
      kind = manifest.version === installed.version ? 'REPAIR' : 'UPDATE';
    }
    return { manifest, book, langs, hero, files, sha256: sha, kind };
  }

  return { check, checkTexts, lay, pick, checkSize, browserDecodes, headerOk, parseJson, readZip, writeZip, shownPath, PackError, Real, CODES, MAX_BYTES };
})();
if(typeof module!=="undefined") module.exports=LanternPack;
