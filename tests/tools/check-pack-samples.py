#!/usr/bin/env python3
"""Independent reader for .questapack: checks in the order of CONTRACT-PACKAGES.md 1.5 and
compares the outcome of every entry of samples.json (recipes included) with its `expect`.
Shares no code with make-pack-samples.py. Usage: check-pack-samples.py [samples dir]
"""
import copy, hashlib, io, json, re, struct, sys, zlib
from pathlib import Path
from PIL import Image

MB = 1048576
APP_ENGINE = 2


class Fail(Exception):
    def __init__(self, code, where=''):
        super().__init__(code, where)
        self.code, self.where = code, where


def need(ok, code, where=''):
    if not ok:
        raise Fail(code, where)


PATH = re.compile(r'(manifest\.json|hero\.json|CREDITS\.md|en/[a-z0-9][a-z0-9_-]{0,63}\.json|[a-z]{2}/text\.json|art/[a-z0-9][a-z0-9_]{0,63}\.webp)')


# ------------------------------------------------------------------ zip
def read_zip(data):
    need(len(data) <= 60 * MB, 'E_TOO_BIG')
    need(len(data) >= 22, 'E_ZIP', 'short')
    end = len(data) - 22
    sig, disk, cd_disk, here, total, cd_size, cd_off, comment = struct.unpack('<IHHHHIIH', data[end:])
    need(sig == 0x06054B50 and comment == 0, 'E_ZIP', 'end record')
    need(disk == 0 and cd_disk == 0 and here == total and 1 <= total <= 2001, 'E_ZIP', 'counts')
    need(total != 0xFFFF and cd_size != 0xFFFFFFFF and cd_off != 0xFFFFFFFF, 'E_ZIP', 'zip64')
    need(cd_off + cd_size == end, 'E_ZIP', 'directory position')
    entries, pos = [], cd_off
    for _ in range(total):
        need(pos + 46 <= end, 'E_ZIP', 'directory')
        f = struct.unpack('<IHHHHHHIIIHHHHHII', data[pos:pos + 46])
        need(f[0] == 0x02014B50, 'E_ZIP', 'directory signature')
        flags, method, crc, packed, size, n, x, c, offset = f[3], f[4], f[7], f[8], f[9], f[10], f[11], f[12], f[16]
        need(pos + 46 + n + x + c <= end, 'E_ZIP', 'directory')
        need(0xFFFFFFFF not in (packed, size, offset), 'E_ZIP', 'zip64')
        entries.append(dict(name=data[pos + 46:pos + 46 + n], flags=flags, method=method, crc=crc,
                            packed=packed, size=size, offset=offset))
        pos += 46 + n + x + c
    need(pos == end, 'E_ZIP', 'directory size')
    need(all(e['method'] == 0 for e in entries), 'E_ZIP_PACKED')
    at = 0
    for e in sorted(entries, key=lambda e: e['offset']):
        need(e['flags'] in (0, 0x0800) and e['packed'] == e['size'], 'E_ZIP', 'flags or sizes')
        o = e['offset']
        need(o == at and o + 30 <= cd_off, 'E_ZIP', 'gap or overlap')
        f = struct.unpack('<IHHHHHIIIHH', data[o:o + 30])
        sig, flags, method, crc, packed, size, n, x = f[0], f[2], f[3], f[6], f[7], f[8], f[9], f[10]
        need(sig == 0x04034B50 and data[o + 30:o + 30 + n] == e['name'] and
             (flags, method, crc, packed, size) == (e['flags'], e['method'], e['crc'], e['packed'], e['size']),
             'E_ZIP', 'local header')
        start = o + 30 + n + x
        at = start + size
        need(at <= cd_off, 'E_ZIP', 'data outside')
        e['data'] = data[start:at]
    need(at == cd_off, 'E_ZIP', 'gap before directory')
    for e in entries:
        e['path'] = e['name'].decode('utf-8', 'replace')
    entries.sort(key=lambda e: e['path'])   # the first bad path in path order is named
    for e in entries:
        need(PATH.fullmatch(e['path']), 'E_PATH', e['path'])
    files = {}
    for e in entries:
        need(e['path'] not in files, 'E_DUPLICATE', e['path'])
        files[e['path']] = e['data']
    return files


# ------------------------------------------------------------------ strict JSON
def strict_json(raw):
    """RFC 8259, UTF-8 without BOM, no double key, at most 32 nested containers."""
    need(not raw.startswith(b'\xef\xbb\xbf'), 'E_JSON', 'BOM')
    depth, in_str, esc = 0, False, False
    for b in raw:
        if in_str:
            if esc:
                esc = False
            elif b == 0x5C:
                esc = True
            elif b == 0x22:
                in_str = False
        elif b == 0x22:
            in_str = True
        elif b in b'[{':
            depth += 1
            need(depth <= 32, 'E_JSON', 'depth')
        elif b in b']}':
            depth -= 1

    def pairs(p):
        d = dict(p)
        need(len(d) == len(p), 'E_JSON', 'key twice')
        return d

    def no_constant(_):
        raise Fail('E_JSON', 'constant')
    try:
        return json.loads(raw.decode('utf-8'), object_pairs_hook=pairs, parse_constant=no_constant)
    except ValueError:
        raise Fail('E_JSON', 'syntax')


# ------------------------------------------------------------------ small types
def u16(s):
    return len(s.encode('utf-16-le', 'surrogatepass')) // 2


def clean(s):
    return not any((ord(c) < 0x20 and c != '\n') or 0x7F <= ord(c) <= 0x9F or 0x202A <= ord(c) <= 0x202E
                   or 0x2066 <= ord(c) <= 0x2069 or 0xD800 <= ord(c) <= 0xDFFF for c in s)


def is_int(v, lo=None, hi=None):
    if isinstance(v, bool) or not isinstance(v, int):
        return False
    return (lo is None or v >= lo) and (hi is None or v <= hi)


def is_text(v, hi, lo=1):
    return isinstance(v, str) and clean(v) and lo <= u16(v) <= hi


def fm(rx, v):
    return isinstance(v, str) and re.fullmatch(rx, v) is not None


# ------------------------------------------------------------------ manifest
def check_manifest(m, files):
    need(isinstance(m, dict), 'E_MANIFEST', 'not an object')
    for k in ('format', 'engine'):
        if is_int(m.get(k)):
            need(m[k] <= (1 if k == 'format' else APP_ENGINE), 'E_NEWER', k)
    pid = m.get('id')
    need(fm(r'[a-z0-9][a-z0-9-]{1,38}[a-z0-9]', pid) and pid != 'lantern-road', 'E_ID')

    def walk(v):
        if isinstance(v, str):
            need(clean(v), 'E_MANIFEST', 'text rule')
        elif isinstance(v, dict):
            for k, x in v.items():
                walk(k), walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)
    walk(m)

    def bad(ok, where):
        need(ok, 'E_MANIFEST', where)
    bad(is_int(m.get('format'), 1, 1), 'format')
    bad(is_int(m.get('engine'), 1), 'engine')
    bad(is_int(m.get('version'), 1, 1000000), 'version')
    bad(is_int(m.get('content'), 1, 1000000), 'content')
    for k, hi in (('title', 60), ('summary', 400), ('author', 80)):
        bad(is_text(m.get(k), hi), k)
    bad(m.get('licence') in ('CC0', 'CC BY 4.0', 'CC BY-SA 4.0'), 'licence')
    langs = m.get('languages')
    bad(isinstance(langs, list) and 1 <= len(langs) <= 20 and all(fm(r'[a-z]{2}', x) for x in langs)
        and langs[0] == 'en' and langs[1:] == sorted(set(langs[1:]) - {'en'}), 'languages')
    bad(is_int(m.get('age')) and m['age'] in (0, 6, 12, 16), 'age')
    bad(fm(r'art/[a-z0-9][a-z0-9_]{0,63}\.webp', m.get('cover')), 'cover')
    if 'accent' in m:
        bad(fm(r'#[0-9a-f]{6}', m['accent']), 'accent')
    if 'words' in m:
        w = m['words']
        bad(isinstance(w, dict) and set(w) <= {'ember', 'opponent', 'road'} and all(is_text(x, 20) for x in w.values()), 'words')
    fl = m.get('files')
    bad(isinstance(fl, list) and 1 <= len(fl) <= 2000, 'files')
    seen = set()
    for f in fl:
        bad(isinstance(f, dict) and set(f) >= {'path', 'size', 'sha256'} and isinstance(f['path'], str)
            and is_int(f['size'], 1) and fm(r'[0-9a-f]{64}', f['sha256']) and f['path'] not in seen, 'files row')
        seen.add(f['path'])
    if 'CREDITS.md' in files:
        try:
            text = files['CREDITS.md'].decode('utf-8')
        except UnicodeDecodeError:
            raise Fail('E_MANIFEST', 'CREDITS.md')
        bad(clean(text), 'CREDITS.md')


# ------------------------------------------------------------------ story shapes
# kind: ('t', max) text, 'id', ('i', lo, hi), 'b', ('l', kind, lo, hi), or a shape name. '?' = optional.
ID = r'[A-Za-z0-9][A-Za-z0-9_]{0,39}'
T1200, T300, T80 = ('t', 1200), ('t', 300), ('t', 80)


def L(k, lo=0, hi=10 ** 9):
    return ('l', k, lo, hi)


SHAPES = {
    'Condition': {'cls?': 'id', 'memory?': 'id', 'notMemory?': 'id', 'item?': 'id', 'virtue?': 'id', 'min?': ('i', 0, 20)},
    'Outcome': {'text': T1200, 'memories?': L('id'), 'items?': L('id')},
    'Roll': {'virtue': 'id', 'target': ('i', 6, 12)},
    'Choice': {'id': 'id', 'text': T300, 'requires?': 'Condition', 'lockedHint?': T300, 'roll?': 'Roll', 'result?': 'Outcome',
               'triumph?': 'Outcome', 'cost?': 'Outcome', 'setback?': 'Outcome', 'leans?': 'id'},
    'Input': {'key': 'id', 'prompt': T300, 'default': T300, 'maxLength?': ('i', 1, 60), 'pick?2': 'id'},
    'Also': {'requires': 'Condition', 'text': ('t', 600)},
    'Scene': {'id': 'id', 'title': T80, 'text': T1200, 'picture?': 'name', 'pictureAlt?': T300, 'inputs?': L('Input', 0, 4),
              'requires?': 'Condition', 'otherwise?': 'id', 'choices': L('Choice', 1, 6), 'also?2': L('Also', 0, 10), 'show?2': 'id'},
    'Stage': {'number': ('i', 1, 20), 'title': T80, 'scenes': L('id', 1, 40),
              'opening?2': 'name', 'openingAlt?2': T300, 'ward?2': 'id'},
    'ClassInfo': {'id': 'id', 'virtue': 'id', 'line': T300, 'fit': T300, 'skill': T300},
    'Item': {'id': 'id', 'name': T80, 'text': T300, 'picture?': 'name'},
    'Memory': {'id': 'id', 'line': T300, 'picture?2': 'name'},
    'Shade': {'stage': ('i', 1, 20), 'name': T80, 'picture?': 'name', 'pictureAlt?': T300, 'arrives': T1200, 'falls': T1200,
              'fallPicture?2': 'name', 'fallPictureAlt?2': T300},
    'Find': {'id': 'id', 'text': T300, 'picture?2': 'name'},
    'Village': {'at': ('i', 0, 1000000), 'picture': 'name', 'pictureAlt': T300},
    'Finder': {'memory': 'id', 'stage': ('i', 1, 20), 'line': T300, 'picture?': 'name', 'pictureAlt?': T300},
    'SagaTitle': {'scene': 'id', 'choice': 'id', 'title': T80},
    'Kept': {'label': T80, 'words': L('id', 1, 10)},
    'Gear': {'id': 'id', 'slot': 'id', 'virtue': 'id', 'rare?': 'b', 'name': T80, 'text': T300},
}
BOOK = {'title': T80, 'prologue': L('id'), 'stages': L('Stage'), 'scenes': L('Scene'), 'shades': L('Shade'),
        'comeback': 'id', 'welcomeBack': 'id', 'roadGoesOn': 'id', 'classes': L('ClassInfo'), 'items': L('Item'),
        'memories': L('Memory'), 'finds': L('Find'), 'gear': L('Gear')}
LATER = {'progress': L('Village'), 'finder': 'Finder', 'titles': L('SagaTitle'), 'kept': L('Kept')}   # engine 2
REQUIRED = ('title', 'prologue', 'stages', 'scenes', 'shades')


def shape(v, kind, where, engine):
    """'name?' is optional, 'name?2' also needs a package of engine 2."""
    def bad(ok):
        need(ok, 'E_SHAPE', where)
    if kind == 'id':
        bad(fm(ID, v))
    elif kind == 'name':
        bad(fm(r'[a-z0-9][a-z0-9_]{0,63}', v))
    elif kind == 'b':
        bad(isinstance(v, bool))
    elif isinstance(kind, tuple) and kind[0] == 't':
        bad(is_text(v, kind[1]))
    elif isinstance(kind, tuple) and kind[0] == 'i':
        bad(is_int(v, kind[1], kind[2]))
    elif isinstance(kind, tuple):
        bad(isinstance(v, list) and kind[2] <= len(v) <= kind[3])
        for i, x in enumerate(v):
            shape(x, kind[1], '%s[%d]' % (where, i), engine)
    else:
        s = SHAPES[kind]
        keys = {k.partition('?')[0]: ('?' in k, t) for k, t in s.items() if engine >= 2 or not k.endswith('2')}
        bad(isinstance(v, dict) and set(v) <= set(keys))
        for k, (optional, t) in keys.items():
            if k in v:
                shape(v[k], t, where + '.' + k, engine)
            else:
                bad(optional)


def make_book(parts, engine):
    book = {}
    known = dict(BOOK, **LATER) if engine >= 2 else BOOK
    for path, part in parts:
        need(isinstance(part, dict) and set(part) <= set(known), 'E_SHAPE', path)
        for k, v in part.items():
            shape(v, known[k], path + ':' + k, engine)
            if isinstance(known[k], tuple) and known[k][0] == 'l':
                book.setdefault(k, []).extend(v)
            else:
                need(k not in book, 'E_SHAPE', k + ' in two files')
                book[k] = v
    need(all(k in book for k in REQUIRED), 'E_SHAPE', 'missing field')
    for k, t in {**BOOK, **LATER}.items():
        if isinstance(t, tuple) and t[0] == 'l':
            book.setdefault(k, [])
    st = book['stages']   # in order already, nobody sorts them
    need([s['number'] for s in st] == list(range(1, len(st) + 1)) and 1 <= len(st) <= 20, 'E_SHAPE', 'stages')
    need(len(book['scenes']) <= 500 and 1 <= len(book['prologue']) <= 10, 'E_SHAPE', 'counts')
    need(sorted(s['stage'] for s in book['shades']) == list(range(1, len(st) + 1)), 'E_SHAPE', 'one shade per stage')
    need(len(book['gear']) == 0 or 4 <= len(book['gear']) <= 100, 'E_SHAPE', 'gear count')
    for k, hi in (('finds', 200), ('items', 100), ('memories', 200), ('progress', 20), ('titles', 50), ('kept', 10)):
        need(len(book[k]) <= hi, 'E_SHAPE', k)
    return book


# ------------------------------------------------------------------ references and play
CLASSES = ('Warrior', 'Mage', 'Ranger', 'Bard')
VIRTUES = ('might', 'wit', 'grit', 'heart')
SLOTS = ('hand', 'off', 'head', 'cloak')
OUTCOMES = ('result', 'triumph', 'cost', 'setback')


def check_refs(book, files):
    def bad(ok, where):
        need(ok, 'E_REF', where)

    def unique(rows, key='id'):
        ids = [r[key] for r in rows]
        bad(len(ids) == len(set(ids)), 'twice: ' + key)
        return set(ids)
    scenes = unique(book['scenes'])
    items, memories = unique(book['items']), unique(book['memories'])
    for k in ('finds', 'gear', 'classes'):
        unique(book[k])
    places = list(book['prologue']) + [x for s in book['stages'] for x in s['scenes']]
    places += [book[k] for k in ('comeback', 'welcomeBack', 'roadGoesOn') if k in book]
    by = {s['id']: s for s in book['scenes']}
    for s in book['scenes']:
        bad(('requires' in s) == ('otherwise' in s), s['id'])
        if 'otherwise' in s:
            bad(s['otherwise'] in scenes and 'otherwise' not in by[s['otherwise']], 'otherwise')
            places.append(s['otherwise'])
    bad(sorted(places) == sorted(scenes), 'each scene exactly once')

    def condition(c):
        bad(c.get('cls', CLASSES[0]) in CLASSES, 'cls')
        bad(all(c[k] in memories for k in ('memory', 'notMemory') if k in c), 'memory')
        bad('item' not in c or c['item'] in items, 'item')
        bad('virtue' not in c or c['virtue'] in VIRTUES, 'virtue')
        bad((c.get('min', 0) > 0) == ('virtue' in c), 'min')

    def picture(o, alt=True):
        if 'picture' in o:
            bad('art/%s.webp' % o['picture'] in files, 'picture')
            bad(not alt or 'pictureAlt' in o, 'alt')
    for s in book['scenes']:
        picture(s)
        unique(s['choices'])
        unique(s.get('inputs', []), 'key')
        if 'requires' in s:
            condition(s['requires'])
        for c in s['choices']:
            if 'requires' in c:
                condition(c['requires'])
            bad('roll' not in c or c['roll']['virtue'] in VIRTUES, 'roll virtue')
            bad('leans' not in c or c['leans'] in VIRTUES, 'leans')
            for o in OUTCOMES:
                if o in c:
                    bad(set(c[o].get('memories', [])) <= memories and set(c[o].get('items', [])) <= items, 'outcome ids')
    for x in book['shades']:
        picture(x)
    for x in book['items']:
        picture(x, alt=False)
    for x in book['classes']:
        bad(x['id'] in CLASSES and x['virtue'] in VIRTUES, 'class')
    for g in book['gear']:
        bad(g['slot'] in SLOTS and g['virtue'] in VIRTUES, 'gear')

    # CONTRACT-SAGA.md 7.1
    words = {i['key'] for s in book['scenes'] for i in s.get('inputs', [])}

    def art(o, field, alt=True):
        if field in o:
            bad('art/%s.webp' % o[field] in files, field)
            bad(not alt or field + 'Alt' in o, field + 'Alt')
    for s in book['stages']:
        art(s, 'opening')
        bad(s.get('ward') in words | {None}, 'ward')
    for s in book['scenes']:
        bad(all(i.get('pick', 'habits') in ('habits', 'rewards') for i in s.get('inputs', [])), 'pick')
        bad(s.get('show', 'items') in ('items', 'helpers', 'chronicle'), 'show')
        for a in s.get('also', []):
            condition(a['requires'])
    for s in book['shades']:
        art(s, 'fallPicture')
    for x in book['memories'] + book['finds']:
        art(x, 'picture', alt=False)
    steps = [p['at'] for p in book['progress']]
    bad(steps == sorted(set(steps)) and (not steps or steps[0] == 0), 'progress')
    for p in book['progress']:
        art(p, 'picture')
    if 'finder' in book:
        bad(book['finder']['memory'] in memories and book['finder']['stage'] <= len(book['stages']), 'finder')
        art(book['finder'], 'picture')
    ends = [(t['scene'], t['choice']) for t in book['titles']]
    bad(set(ends) <= {(s['id'], c['id']) for s in book['scenes'] for c in s['choices']} and len(set(ends)) == len(ends), 'titles')
    kept = [w for k in book['kept'] for w in k['words']]
    bad(set(kept) <= words and len(set(kept)) == len(kept), 'kept')


def all_texts(v):
    if isinstance(v, str):
        return [v]
    return [t for x in (v.values() if isinstance(v, dict) else v if isinstance(v, list) else ()) for t in all_texts(x)]


def check_play(book):
    keys = {i['key'] for s in book['scenes'] for i in s.get('inputs', [])}

    def bad(ok, where):
        need(ok, 'E_PLAY', where)
    for s in book['scenes']:
        bad(any('requires' not in c for c in s['choices']), s['id'] + ': all locked')
        for c in s['choices']:
            bad('requires' not in c or 'lockedHint' in c, 'lockedHint')
            if 'roll' in c:
                bad(all(o in c for o in OUTCOMES[1:]) and 'result' not in c, 'roll outcomes')
            else:
                bad('result' in c and not any(o in c for o in OUTCOMES[1:]), 'result only')
            bad('leans' not in c or s['id'] in book['prologue'], 'leans')

    def braces(v, extra):
        if isinstance(v, str):
            rest = re.sub(r'\{(%s)\}' % ID, lambda m: '' if m[1] in keys | extra else m[0], v)
            bad('{' not in rest, 'brace')
        elif isinstance(v, dict):
            for k, x in v.items():
                as_is = k in ('stages', 'gear', 'finds', 'inputs', 'skill', 'pictureAlt', 'fallPictureAlt', 'titles', 'kept') or (v is book and k == 'title')
                bad(not as_is or not any('{' in t for t in all_texts(x)), k)
                braces(x, extra | ({'task'} if k == 'falls' else set()))
        elif isinstance(v, list):
            for x in v:
                braces(x, extra)
    braces(book, set())


# ------------------------------------------------------------------ other languages (1.6)
def english_texts(book, m=None):
    """key -> (English text, limit, holder, field); holder[field] is the place in the book (None: manifest)."""
    out = {}

    def put(prefix, row, limits):
        for field, hi in limits.items():
            if field in row:
                out[prefix + field] = (row[field], hi, row, field)
    if m is not None:
        out['manifest/title'] = (m['title'], 60, None, 'title')
        out['manifest/summary'] = (m['summary'], 400, None, 'summary')
    put('book/', book, {'title': 80})
    for s in book['stages']:
        put('stages/%d/' % s['number'], s, {'title': 80, 'openingAlt': 300})
    for s in book['scenes']:
        at = 'scenes/%s/' % s['id']
        put(at, s, {'title': 80, 'text': 1200, 'pictureAlt': 300})
        for n, a in enumerate(s.get('also', [])):
            put('%salso/%d/' % (at, n), a, {'text': 600})
        for i in s.get('inputs', []):
            put('%sinputs/%s/' % (at, i['key']), i, {'prompt': 300, 'default': i.get('maxLength', 40)})
        for c in s['choices']:
            put('%schoices/%s/' % (at, c['id']), c, {'text': 300, 'lockedHint': 300})
            for o in OUTCOMES:
                if o in c:
                    put('%schoices/%s/%s/' % (at, c['id'], o), c[o], {'text': 1200})
    for name, limits in (('classes', {'line': 300, 'fit': 300, 'skill': 300}), ('items', {'name': 80, 'text': 300}),
                         ('memories', {'line': 300}), ('finds', {'text': 300}), ('gear', {'name': 80, 'text': 300})):
        for x in book[name]:
            put('%s/%s/' % (name, x['id']), x, limits)
    for x in book['shades']:
        put('shades/%d/' % x['stage'], x, {'name': 80, 'pictureAlt': 300, 'arrives': 1200, 'falls': 1200, 'fallPictureAlt': 300})
    put('finder/', book.get('finder', {}), {'line': 300, 'pictureAlt': 300})
    for name, limits in (('progress', {'pictureAlt': 300}), ('titles', {'title': 80}), ('kept', {'label': 80})):
        for n, x in enumerate(book.get(name, [])):
            put('%s/%d/' % (name, n), x, limits)
    return out


def check_language(tree, book, m=None):
    """True when the tree of LL/text.json is complete and fits the English book."""
    if not (isinstance(tree, dict) and set(tree) == {'v', 'texts'} and is_int(tree['v'], 1, 1) and isinstance(tree['texts'], dict)):
        return False
    texts, english = tree['texts'], english_texts(book, m)
    words = m.get('words', {}) if m else {}
    forms = {'manifest/words/%s/%s' % (w, f): f in ('one', 'other') for w in words for f in ('one', 'few', 'many', 'other')}
    if set(english) - set(texts) or {k for k, needed in forms.items() if needed} - set(texts):
        return False
    for k, t in texts.items():
        if k in forms:
            if not is_text(t, 20):
                return False
            continue
        if k not in english or not is_text(t, english[k][1]):
            return False
        if not k.startswith('manifest/'):
            inside = lambda v: set(re.findall(r'\{(%s)\}' % ID, v))
            if inside(t) != inside(english[k][0]) or '{' in re.sub(r'\{%s\}' % ID, '', t):
                return False
    return True


def lay(book, texts):
    """A copy of the book that shows the given texts."""
    new = copy.deepcopy(book)
    for k, (_, _, holder, field) in english_texts(new).items():
        holder[field] = texts[k]
    return new


# ------------------------------------------------------------------ hero and pictures
ARITY = dict(M=2, L=2, H=1, V=1, C=6, S=4, Q=4, T=2, A=7, Z=0)
TOKEN = re.compile(r'[MLHVCSQTAZmlhvcsqtaz]|-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)|[ ,]+|(.)', re.S)


def path_ok(d):
    if not (isinstance(d, str) and 1 <= u16(d) <= 4000):
        return False
    groups = []
    for m in TOKEN.finditer(d):
        t = m[0]
        if m[1] is not None:
            return False
        if t[0] in ' ,':
            continue
        if t.isalpha():
            groups.append((t.upper(), []))
        elif not groups or abs(float(t)) > 2000:
            return False
        else:
            groups[-1][1].append(t)
    if not groups or groups[0][0] != 'M':
        return False
    for letter, nums in groups:
        n = ARITY[letter]
        if (n == 0 and nums) or (n and (not nums or len(nums) % n)):
            return False
        if letter == 'A' and any(x not in ('0', '1') for i, x in enumerate(nums) if i % 7 in (3, 4)):
            return False
    return True


def check_hero(h, gear_ids):
    def bad(ok, where):
        need(ok, 'E_HERO', where)

    def num(v, lo, hi):
        return type(v) in (int, float) and lo <= v <= hi
    bad(isinstance(h, dict) and set(h) == {'v', 'layers'} and type(h['v']) is int and h['v'] == 1
        and isinstance(h['layers'], dict), 'top')
    for k, layer in h['layers'].items():
        bad(k in gear_ids, 'layer ' + k)
        bad(isinstance(layer, dict) and set(layer) <= {'box', 'back', 'front', 'trim'} and len(set(layer)) >= 2, 'layer')
        box = layer.get('box')
        bad(isinstance(box, list) and len(box) == 4 and all(num(v, -500, 500) for v in box) and box[2] > 0 and box[3] > 0, 'box')
        lists = [layer[x] for x in ('back', 'front', 'trim') if x in layer]
        bad(lists and all(isinstance(x, list) and 1 <= len(x) <= 200 for x in lists), 'lists')
        for s in (s for x in lists for s in x):
            bad(isinstance(s, dict) and set(s) <= {'d', 'f', 's', 'w', 'o'} and path_ok(s.get('d')), 'shape')
            for c in ('f', 's'):
                bad(c not in s or fm(r'#[0-9a-fA-F]{6}|(skin|hair|v)[0-2]', s[c]), 'colour')
            bad(('w' not in s or num(s['w'], 0, 50)) and ('o' not in s or num(s['o'], 0, 1)), 'w or o')


def check_picture(path, data):
    def bad(ok):
        need(ok, 'E_PICTURE', path)
    bad(len(data) >= 20 and data[:4] == b'RIFF' and data[8:12] == b'WEBP' and struct.unpack('<I', data[4:8])[0] + 8 == len(data))
    first = data[12:16]
    bad(first in (b'VP8 ', b'VP8L', b'VP8X'))
    pos = 12
    while pos + 8 <= len(data):
        kind, n = data[pos:pos + 4], struct.unpack('<I', data[pos + 4:pos + 8])[0]
        bad(kind != b'ANIM')
        pos += 8 + n + (n & 1)
    body = data[20:]
    if first == b'VP8X':
        bad(len(body) >= 10 and not body[0] & 2)
        w, h = 1 + int.from_bytes(body[4:7], 'little'), 1 + int.from_bytes(body[7:10], 'little')
    elif first == b'VP8L':
        bad(len(body) >= 5 and body[0] == 0x2F)
        bits = int.from_bytes(body[1:5], 'little')
        w, h = 1 + (bits & 0x3FFF), 1 + (bits >> 14 & 0x3FFF)
    else:
        bad(len(body) >= 10 and body[3:6] == b'\x9d\x01\x2a')
        w, h = (v & 0x3FFF for v in struct.unpack('<HH', body[6:10]))
    bad(1 <= w <= 2400 and 1 <= h <= 2400)
    try:
        Image.open(io.BytesIO(data)).load()
    except Exception:
        bad(False)


# ------------------------------------------------------------------ the whole check
def check(data, installed):
    """installed: None or what a former call returned. Returns (outcome, package)."""
    files = read_zip(data)
    order = sorted(files, key=lambda p: p.encode('utf-16-be'))
    for p in order:
        if p.endswith('.json') or p == 'CREDITS.md':
            need(len(files[p]) <= MB, 'E_LIMIT', p)
        elif p.endswith('.webp'):
            need(len(files[p]) <= 500 * 1024, 'E_LIMIT', p)
    need(sum(len(d) for p, d in files.items() if p.endswith('.json')) <= 4 * MB, 'E_LIMIT', 'JSON total')
    need('manifest.json' in files, 'E_NO_MANIFEST')
    m = strict_json(files['manifest.json'])
    check_manifest(m, files)
    listed = {f['path']: f for f in m['files']}
    need(set(listed) == set(files) - {'manifest.json'}, 'E_FILES', 'names')
    for p in order:
        need(p == 'manifest.json' or listed[p]['size'] == len(files[p]), 'E_FILES', p)
    for p in order:
        need(p == 'manifest.json' or listed[p]['sha256'] == hashlib.sha256(files[p]).hexdigest(), 'E_HASH', p)
    story = [p for p in order if p.startswith('en/')]
    parsed = {p: strict_json(files[p]) for p in order if p.endswith('.json') and p != 'manifest.json'}
    need(story, 'E_SHAPE', 'no en/ file')
    book = make_book([(p, parsed[p]) for p in story], m['engine'])
    check_refs(book, files)
    need(m['cover'] in files, 'E_REF', 'cover')
    check_play(book)
    langs = {}
    for lang in sorted(set(m['languages']) | {p[:2] for p in order if p.endswith('/text.json')} - {'en'}):
        if lang != 'en':
            p = lang + '/text.json'
            need(lang in m['languages'] and p in files and check_language(parsed[p], book, m), 'E_LANG', p)
            langs[lang] = parsed[p]['texts']
    if 'hero.json' in parsed:
        check_hero(parsed['hero.json'], {g['id'] for g in book['gear']})
    for p in order:
        if p.startswith('art/'):
            check_picture(p, files[p])
    pkg = {'id': m['id'], 'version': m['version'], 'content': m['content'],
           'sha': hashlib.sha256(files['manifest.json']).hexdigest(), 'book': book, 'langs': langs}
    if installed is None or installed['id'] != pkg['id']:
        return 'installs', pkg
    need(pkg['version'] >= installed['version'], 'E_OLDER')
    if pkg['version'] == installed['version']:
        need(pkg['sha'] == installed['sha'], 'E_SAME')
    check_removed(installed, pkg)
    return ('repair' if pkg['version'] == installed['version'] else 'update'), pkg


def check_removed(old, new):
    def bad(ok, where):
        need(ok, 'E_REMOVED', where)
    bad(new['content'] >= old['content'], 'content')
    a, b = old['book'], new['book']

    def ids(book, k, key='id'):
        return {r[key] for r in book[k]}
    for k in ('scenes', 'gear', 'finds', 'items', 'memories'):
        bad(ids(a, k) <= ids(b, k), k)
    bad(ids(a, 'stages', 'number') <= ids(b, 'stages', 'number'), 'stages')
    choices = lambda book: {(s['id'], c['id']) for s in book['scenes'] for c in s['choices']}
    bad(choices(a) <= choices(b), 'choices')
    bad(a['prologue'] == b['prologue'], 'prologue')
    lists = {s['number']: s['scenes'] for s in b['stages']}
    bad(all(lists[s['number']] == s['scenes'] for s in a['stages']), 'stage scene list')


# ------------------------------------------------------------------ recipes
def build_recipe(folder, make):
    known = {'base', 'add', 'padWithSpaces', 'growWebp'}
    assert set(make) <= known, make
    files = read_zip((folder / make['base']).read_bytes())
    for name, text in make.get('add', {}).items():
        files[name] = text.encode('ascii')
    for name, n in make.get('padWithSpaces', {}).items():
        files[name] += b' ' * (n - len(files[name]))
    for name, n in make.get('growWebp', {}).items():
        old = files[name]
        extra = n - len(old) - 8
        new = old + b'JUNK' + struct.pack('<I', extra) + bytes(extra)
        files[name] = new[:4] + struct.pack('<I', n - 8) + new[8:]
    m = json.loads(files['manifest.json'])
    m['files'] = [{'path': p, 'size': len(d), 'sha256': hashlib.sha256(d).hexdigest()}
                  for p, d in files.items() if p != 'manifest.json']
    files['manifest.json'] = json.dumps(m).encode()
    body, cd = bytearray(), bytearray()
    for name, d in files.items():
        n, crc = name.encode(), zlib.crc32(d)
        cd += struct.pack('<IHHHHHHIIIHHHHHII', 0x02014B50, 20, 20, 0, 0, 0, 33, crc, len(d), len(d), len(n),
                          0, 0, 0, 0, 0, len(body)) + n
        body += struct.pack('<IHHHHHIIIHH', 0x04034B50, 20, 0, 0, 0, 33, crc, len(d), len(d), len(n), 0) + n + d
    return bytes(body + cd + struct.pack('<IHHHHIIH', 0x06054B50, 0, 0, len(files), len(files), len(cd), len(body), 0))


def run_one(folder, s):
    installed = None
    try:
        for name in s['after']:
            out, installed = check((folder / name).read_bytes(), installed)
    except Fail as e:
        return 'setup failed: %s %s' % (e.code, e.where), ''
    data = build_recipe(folder, s['make']) if s['file'] is None else (folder / s['file']).read_bytes()
    try:
        return check(data, installed)[0], ''
    except Fail as e:
        return e.code, e.where


def main():
    default = Path(__file__).resolve().parents[1] / 'fixtures/lantern/samples'
    args = [a for a in sys.argv[1:] if a != '-v']
    folder = Path(args[0]) if args else default
    samples = json.loads((folder / 'samples.json').read_text())['samples']
    wrong = 0
    for s in samples:
        got, where = run_one(folder, s)
        if got != s['expect']:
            wrong += 1
        if got != s['expect'] or '-v' in sys.argv:
            print('%-22s expected %-13s got %s %s' % (s['name'], s['expect'], got, where))
    named = {s['file'] for s in samples if s['file']}
    stray = sorted({p.name for p in folder.glob('*.questapack')} ^ named)
    if stray:
        print('files and samples.json differ:', stray)
    print('%d samples, %d as expected, %d wrong' % (len(samples), len(samples) - wrong, wrong))
    sys.exit(1 if wrong or stray else 0)


if __name__ == '__main__':
    main()
