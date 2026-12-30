#!/usr/bin/env python3
"""Story text out for a translation, checked, and back in. For an AI agent; the rules are in tools/storytext.md.

  storytext.py out   STORY LANG WORK.json            write or refresh the work file
  storytext.py check WORK.json [STORY]               errors stop, warnings are for judging
  storytext.py in    WORK.json STORY [NEW.questapack] put the texts into the story
  storytext.py preview WORK.json STORY OUT.json      LANG/text.json with gaps filled in English, for test builds only

STORY is a .questapack or a folder that holds en/ (The Lantern Road). Plain Python, no libraries.
"""
import hashlib
import json
import os
import re
import struct
import sys
import zlib
from pathlib import Path

ID = r'[A-Za-z0-9][A-Za-z0-9_]{0,39}'
KEY = re.compile(r'\{(%s)\}' % ID)
OUTCOMES = ('result', 'triumph', 'cost', 'setback')
# Number forms a language needs besides one and other.
FORMS = {'sk': ['few'], 'cs': ['few'], 'pl': ['few', 'many'], 'uk': ['few', 'many'], 'ru': ['few', 'many']}
FORMS_ALL = ('one', 'few', 'many', 'other')
# Slovak and Czech forms that tell whether the player is a man or a woman.
GENDER = {'sk': [r'\b\w{2,}(?:l|la) (?:si|by si)\b', r'\bsi (?:\w+ )?\w{2,}(?:l|la)\b',
                 r'\b(?:s\u00e1m|sama|r\u00e1d|rada)\b'],
          'cs': [r'\b\w{2,}(?:l|la) (?:jsi|bys)\b', r'\b(?:jsi|bys) (?:\w+ )?\w{2,}(?:l|la)\b',
                 r'\b(?:s\u00e1m|sama|r\u00e1d|r\u00e1da)\b']}


class Stop(Exception):
    pass


def need(ok, why):
    if not ok:
        raise Stop(why)


def u16(s):
    return len(s.encode('utf-16-le', 'surrogatepass')) // 2


def dirty(s):
    return any((ord(c) < 0x20 and c != '\n') or 0x7F <= ord(c) <= 0x9F or 0x202A <= ord(c) <= 0x202E
               or 0x2066 <= ord(c) <= 0x2069 or 0xD800 <= ord(c) <= 0xDFFF for c in s)


def dump(obj):
    return (json.dumps(obj, ensure_ascii=False, indent=1) + '\n').encode('utf-8')


def sha(data):
    return hashlib.sha256(data).hexdigest()


# ---------------------------------------------------------------- reading a story

def unzip(data):
    """name -> bytes in the order of the directory. The apps check a package in full; here only what is needed to read it."""
    need(len(data) >= 22 and data[-22:-18] == b'PK\5\6', 'not a story package')
    count, _, at = struct.unpack('<HII', data[-12:-2])
    files = {}
    for _ in range(count):
        need(data[at:at + 4] == b'PK\1\2', 'the package is damaged')
        method = struct.unpack('<H', data[at + 10:at + 12])[0]
        size = struct.unpack('<I', data[at + 24:at + 28])[0]
        n, x, c = struct.unpack('<HHH', data[at + 28:at + 34])
        local = struct.unpack('<I', data[at + 42:at + 46])[0]
        name = data[at + 46:at + 46 + n].decode('utf-8')
        need(method == 0 and name not in files, 'the package is compressed or holds a file twice')
        n2, x2 = struct.unpack('<HH', data[local + 26:local + 30])
        start = local + 30 + n2 + x2
        files[name] = data[start:start + size]
        need(len(files[name]) == size, 'the package is damaged')
        at += 46 + n + x + c
    return files


def zipped(files):
    """The layout of an export (CONTRACT-PACKAGES.md 1.1, Writing)."""
    body, directory = bytearray(), bytearray()
    for name, data in files.items():
        n = name.encode('ascii')
        crc = zlib.crc32(data)
        directory += struct.pack('<IHHHHHHIIIHHHHHII', 0x02014B50, 20, 20, 0, 0, 0, 0x5C21, crc, len(data), len(data), len(n),
                                 0, 0, 0, 0, 0, len(body)) + n
        body += struct.pack('<IHHHHHIIIHH', 0x04034B50, 20, 0, 0, 0, 0x5C21, crc, len(data), len(data), len(n), 0) + n + data
    return bytes(body + directory + struct.pack('<IHHHHIIH', 0x06054B50, 0, 0, len(files), len(files), len(directory), len(body), 0))


class Story:
    def __init__(self, where):
        self.path = Path(where)
        self.folder = self.path.is_dir()
        if self.folder:
            found = sorted((self.path / 'en').glob('*.json'))
            need(found, 'no en/*.json in %s' % where)
            self.files = {'en/' + p.name: p.read_bytes() for p in found}
            for p in sorted(self.path.glob('[a-z][a-z]/text.json')):
                if p.parent.name != 'en':
                    self.files[p.parent.name + '/text.json'] = p.read_bytes()
            self.manifest, self.id = None, 'lantern-road'
        else:
            self.files = unzip(self.path.read_bytes())
            need('manifest.json' in self.files, 'no manifest.json in %s' % where)
            self.manifest = json.loads(self.files['manifest.json'])
            self.id = self.manifest['id']
            for row in self.manifest['files']:
                need(row['path'] in self.files and sha(self.files[row['path']]) == row['sha256'],
                     'damaged file in the package: %s' % row['path'])
        self.book = {}
        for name in sorted(n for n in self.files if n.startswith('en/')):
            for k, v in json.loads(self.files[name]).items():
                self.book[k] = self.book.get(k, []) + v if isinstance(v, list) else v

    def texts(self, lang):
        data = self.files.get(lang + '/text.json')
        return json.loads(data)['texts'] if data else {}


def rows_of(story, lang):
    """Every text in the order of play: key, en, max, where. Same keys and limits as CONTRACT-PACKAGES.md 1.6."""
    book, m, rows = story.book, story.manifest, []

    def put(key, en, limit, where):
        rows.append({'key': key, 'en': en, 'max': limit, 'where': where})

    def fields(prefix, row, spec):
        for name, limit, where in spec:
            if name in row:
                put(prefix + name, row[name], limit, where)

    scenes = {s['id']: s for s in book['scenes']}
    done = set()

    def scene(sid, kind):
        if sid not in scenes or sid in done:
            return
        done.add(sid)
        s, at = scenes[sid], 'scenes/%s/' % sid
        fields(at, s, [('title', 80, kind + ', title'), ('text', 1200, kind), ('pictureAlt', 300, 'what the picture shows, read aloud')])
        for i, more in enumerate(s.get('also', [])):
            put('%salso/%d/text' % (at, i), more['text'], 600, kind + ', added to the text for some players')
        for i in s.get('inputs', []):
            fields('%sinputs/%s/' % (at, i['key']), i, [
                ('prompt', 300, 'asks the player for {%s}' % i['key']),
                ('default', i.get('maxLength', 40), 'used for {%s} when the player writes nothing' % i['key'])])
        for c in s['choices']:
            r = c.get('roll')
            label = 'choice, dice: %s %d' % (r['virtue'], r['target']) if r else 'choice'
            fields('%schoices/%s/' % (at, c['id']), c, [('text', 300, label), ('lockedHint', 300, 'why this choice is locked')])
            for o in OUTCOMES:
                if o in c:
                    put('%schoices/%s/%s/text' % (at, c['id'], o), c[o]['text'], 1200, 'what follows: ' + o)
        if 'otherwise' in s:
            scene(s['otherwise'], kind + ', instead of ' + sid)

    if m:
        put('manifest/title', m['title'], 60, 'title on the Stories page')
        put('manifest/summary', m['summary'], 400, 'summary on the Stories page')
        for word, en in sorted(m.get('words', {}).items()):
            for form in FORMS_ALL:
                if form in ('one', 'other') or form in FORMS.get(lang, []):
                    put('manifest/words/%s/%s' % (word, form), en if form == 'one' else en + 's', 20,
                        'the word for %s, number form %s' % (word, form))
    fields('book/', book, [('title', 80, 'title of the book')])
    for sid in book['prologue']:
        scene(sid, 'prologue')
    for c in book.get('classes', []):
        fields('classes/%s/' % c['id'], c, [('line', 300, 'class ' + c['id']), ('fit', 300, 'class, who it suits'),
                                            ('skill', 300, 'class, name of the skill')])
    shades = {s['stage']: s for s in book['shades']}
    for st in book['stages']:
        n = st['number']
        put('stages/%d/title' % n, st['title'], 80, 'title of stage %d' % n)
        fields('stages/%d/' % n, st, [('openingAlt', 300, 'what the picture shows, read aloud')])
        if n in shades:
            fields('shades/%d/' % n, shades[n], [('name', 80, 'opponent of stage %d' % n), ('pictureAlt', 300, 'what the picture shows, read aloud'),
                                                 ('arrives', 1200, 'the opponent arrives')])
        for sid in st['scenes']:
            scene(sid, 'stage %d' % n)
        if n in shades:
            put('shades/%d/falls' % n, shades[n]['falls'], 1200, 'the opponent falls; {task} is a task title in quotation marks')
            fields('shades/%d/' % n, shades[n], [('fallPictureAlt', 300, 'what the picture shows, read aloud')])
    for k in ('comeback', 'welcomeBack', 'roadGoesOn'):
        scene(book.get(k), k)
    for name, spec in (('items', [('name', 80, 'item'), ('text', 300, 'item')]), ('memories', [('line', 300, 'line in the chronicle')]),
                       ('finds', [('text', 300, 'a small find')]), ('gear', [('name', 80, 'gear'), ('text', 300, 'gear')])):
        for x in book.get(name, []):
            fields('%s/%s/' % (name, x['id']), x, spec)
    for i, x in enumerate(book.get('progress', [])):
        fields('progress/%d/' % i, x, [('pictureAlt', 300, 'the village, read aloud')])
    fields('finder/', book.get('finder', {}), [('line', 300, 'above a find that somebody brings'),
                                               ('pictureAlt', 300, 'what the picture shows, read aloud')])
    for i, x in enumerate(book.get('titles', [])):
        fields('titles/%d/' % i, x, [('title', 80, 'title of the finished story')])
    for i, x in enumerate(book.get('kept', [])):
        fields('kept/%d/' % i, x, [('label', 80, 'above words of the player, in the summary of the story')])
    need(len(done) == len(scenes), 'a scene has no place in the story: check the package in the app first')
    return rows


# ---------------------------------------------------------------- the work file

def read_work(path):
    w = json.loads(Path(path).read_text('utf-8'))
    need(isinstance(w, dict) and w.get('work') == 1 and re.fullmatch('[a-z]{2}', w.get('lang', '')) and w['lang'] != 'en', 'not a work file: %s' % path)
    need(isinstance(w.get('rows'), list) and all(isinstance(r, dict) and isinstance(r.get('key'), str) for r in w['rows']), 'rows are damaged')
    keys = [r['key'] for r in w['rows']]
    need(len(keys) == len(set(keys)), 'a key stands twice in the work file')
    return w


def out(where, lang, path):
    need(re.fullmatch('[a-z]{2}', lang) and lang != 'en', 'the language is two small letters, not en')
    story, target = Story(where), Path(path)
    old = read_work(target) if target.exists() else None
    if old:
        need(old['story'] == story.id and old['lang'] == lang, 'the work file belongs to %s in %s' % (old['story'], old['lang']))
    before = {r['key']: r for r in old['rows']} if old else {}
    inside, rows, count = story.texts(lang), [], {'new': 0, 'changed': 0, 'ok': 0}
    for r in rows_of(story, lang):
        was = before.pop(r['key'], None)
        text = (was or {}).get(lang) or inside.get(r['key'], '')
        row = {'key': r['key'], 'en': r['en'], lang: text, 'max': r['max'], 'where': r['where']}
        if not text:
            row['state'] = 'new'
        elif was and was['en'] != r['en']:
            row.update(state='changed', enBefore=was['en'])
        elif was and was.get('state') == 'changed':
            row.update(state='changed', enBefore=was.get('enBefore', ''))
        else:
            row['state'] = 'ok'
        count[row['state']] += 1
        rows.append(row)
    glossary = old.get('glossary', {}) if old else {}
    gone = [k for k, r in before.items() if r.get(lang)]
    write(target, dump({'work': 1, 'story': story.id, 'lang': lang, 'glossary': glossary, 'rows': rows}))
    words = sum(len(r['en'].split()) for r in rows)
    print('%s: %d texts, %d words; %d new, %d changed, %d ok' % (target, len(rows), words, count['new'], count['changed'], count['ok']))
    for k in gone:
        print('left out, no longer in the story: ' + k)


def problems(w, story=None):
    lang, errors, warnings = w['lang'], [], []
    for r in w['rows']:
        need(isinstance(r.get('en'), str) and isinstance(r.get('max'), int), 'row is damaged: ' + r['key'])
    if story:
        now = {r['key']: r for r in rows_of(story, lang)}
        have = {r['key']: r for r in w['rows']}
        need(w['story'] == story.id, 'the work file belongs to the story %s' % w['story'])
        errors += [(k, 'missing in the work file, run out again') for k in now if k not in have]
        errors += [(k, 'not in the story, run out again') for k in have if k not in now]
        errors += [(k, 'the English text or limit is another one now, run out again') for k in now
                   if k in have and (now[k]['en'], now[k]['max']) != (have[k]['en'], have[k]['max'])]
    rules = [re.compile(g, re.I) for g in GENDER.get(lang, [])]
    glossary = [(re.compile(r'\b%s(?:s|es)?\b' % re.escape(en), re.I), en, [stems] if isinstance(stems, str) else stems)
                for en, stems in w.get('glossary', {}).items()]
    for r in w['rows']:
        key, en, text = r['key'], r['en'], r.get(lang)
        if not isinstance(text, str) or not text.strip():
            errors.append((key, 'no text'))
            continue
        if r.get('state') == 'changed':
            errors.append((key, 'the English changed: look at it again, then set state to ok'))
        if u16(text) > r['max']:
            errors.append((key, '%d characters, at most %d' % (u16(text), r['max'])))
        if dirty(text):
            errors.append((key, 'forbidden control character'))
        if not key.startswith('manifest/'):
            want, got = set(KEY.findall(en)), set(KEY.findall(text))
            if want != got:
                errors.append((key, 'inserted names: English has %s, here %s' % (sorted(want) or 'none', sorted(got) or 'none')))
            if '{' in KEY.sub('', text):
                errors.append((key, 'a { that belongs to no inserted name'))
        if text != text.strip() or '  ' in text:
            warnings.append((key, 'space at an end or twice'))
        if text == en and len(en) > 3:
            warnings.append((key, 'same as the English'))
        if len(en) > 20 and len(text) > 1.4 * len(en):
            warnings.append((key, '%.1f times as long as the English' % (len(text) / len(en))))
        if en.count('\n') != text.count('\n'):
            warnings.append((key, 'other number of line breaks'))
        for rx, word, stems in glossary:
            if rx.search(KEY.sub('', en)) and not any(s.lower() in text.lower() for s in stems):
                warnings.append((key, 'glossary: %s = %s' % (word, ' / '.join(stems))))
        for rx in rules:
            hit = rx.search(text)
            if hit:
                warnings.append((key, 'may give the player a gender: "%s"' % hit[0]))
                break
    return errors, warnings


def report(errors, warnings):
    for kind, rows in (('ERROR', errors), ('look at', warnings)):
        for key, why in rows:
            print('%s  %s: %s' % (kind, key, why))
    print('%d errors, %d warnings' % (len(errors), len(warnings)))


def write(path, data):
    """Through a second file, so a stop halfway leaves the old one."""
    part = Path(str(path) + '.part')
    part.write_bytes(data)
    os.replace(part, path)


def language_file(w):
    return dump({'v': 1, 'texts': {r['key']: r[w['lang']] for r in w['rows']}})


def put_in(work, where, new=None):
    w, story = read_work(work), Story(where)
    errors, warnings = problems(w, story)
    report(errors, warnings)
    need(not errors, 'nothing written')
    lang, name = w['lang'], w['lang'] + '/text.json'
    data = language_file(w)
    if story.folder:
        need(new is None, 'a folder takes no third name')
        (story.path / lang).mkdir(exist_ok=True)
        write(story.path / name, data)
        print('written: %s' % (story.path / name))
        return
    need(new, 'name the new package, the old one is never overwritten')
    target = Path(new)
    need(not target.exists(), '%s exists already' % target)
    if story.files.get(name) == data:
        raise Stop('the story holds exactly these texts already')
    m = story.manifest
    need(m['version'] < 1000000, 'the version number is at its end')
    m['version'] += 1
    m['languages'] = ['en'] + sorted(set(m['languages'][1:]) | {lang})
    listed = {f['path']: f for f in m['files']}
    row = {'path': name, 'size': len(data), 'sha256': sha(data)}
    if name in listed:
        listed[name].update(row)
    else:
        behind = [i for i, f in enumerate(m['files']) if f['path'] > name]
        m['files'].insert(behind[0] if behind else len(m['files']), row)
    story.files[name] = data
    manifest = (json.dumps(m, ensure_ascii=True, indent=1) + '\n').encode('ascii')
    files = {'manifest.json': manifest}
    files.update((f['path'], story.files[f['path']]) for f in m['files'])
    write(target, zipped(files))
    print('written: %s, version %d, languages %s' % (target, m['version'], ', '.join(m['languages'])))


def preview(work, where, target):
    w, story = read_work(work), Story(where)
    errors, _ = problems(w, story)
    bad = [e for e in errors if e[1] != 'no text']
    report(bad, [])
    need(not bad, 'nothing written')
    empty = [r for r in w['rows'] if not r[w['lang']].strip()]
    for r in empty:
        r[w['lang']] = r['en']
    write(target, language_file(w))
    print('written: %s, %d texts still in English. For a test build only.' % (target, len(empty)))


def main(args):
    try:
        if len(args) == 4 and args[0] == 'out':
            out(*args[1:])
        elif args and args[0] == 'check' and len(args) in (2, 3):
            errors, warnings = problems(read_work(args[1]), Story(args[2]) if len(args) == 3 else None)
            report(errors, warnings)
            return 1 if errors else 0
        elif args and args[0] == 'in' and len(args) in (3, 4):
            put_in(*args[1:])
        elif len(args) == 4 and args[0] == 'preview':
            preview(*args[1:])
        else:
            print(__doc__)
            return 2
    except (Stop, OSError, ValueError, KeyError) as e:
        print('STOP: %s' % (e if not isinstance(e, KeyError) else 'field missing: %s' % e))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
