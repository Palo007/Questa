#!/usr/bin/env python3
"""Writes packs-lang.json (CONTRACT-PACKAGES.md 1.6), the same bytes for both repositories.
pick, words and tasks are written by hand; lay comes from the reference in check-pack-samples.py.
"""
import importlib.util, json, re
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('ref', HERE / 'check-pack-samples.py')
ref = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ref)
WEB = HERE.parents[1]
SAMPLES = WEB / 'tests/fixtures/lantern/samples'
TARGETS = [WEB / 'tests/fixtures/lantern', WEB.parent / 'Questa-Android/app/src/test/resources/lantern']


def pick(name, choice, device, has, out):
    return {'name': name, 'choice': choice, 'device': device, 'has': has, 'out': out}


BOTH = ['en', 'sk']
PICK = [
    pick('as the device', '', ['sk-SK', 'en-US'], BOTH, 'sk'),
    pick('underscore', '', ['sk_SK'], BOTH, 'sk'),
    pick('capitals', '', ['SK'], BOTH, 'sk'),
    pick('English first in the device list', '', ['en-GB', 'sk-SK'], BOTH, 'en'),
    pick('second language of the device', '', ['cs-CZ', 'sk-SK', 'en-US'], BOTH, 'sk'),
    pick('a language nobody has', '', ['cs-CZ'], BOTH, 'en'),
    pick('three letters do not match two', '', ['skr-IN', 'slk'], BOTH, 'en'),
    pick('empty device list', '', [], BOTH, 'en'),
    pick('empty entry', '', ['', 'sk'], BOTH, 'sk'),
    pick('chosen English on a Slovak device', 'en', ['sk-SK'], BOTH, 'en'),
    pick('chosen Slovak on an English device', 'sk', ['en-US'], BOTH, 'sk'),
    pick('the story lacks the chosen one: device list', 'cs', ['sk-SK'], BOTH, 'sk'),
    pick('the story has English only', 'sk', ['sk-SK'], ['en'], 'en'),
    pick('a made-up choice', 'constructor', ['en'], BOTH, 'en'),
]


def words(name, saved, en, shown, out):
    return {'name': name, 'saved': saved, 'en': en, 'shown': shown, 'out': out}


A, B = {'keepsake': 'a brass button'}, {'keepsake': 'mosadzný gombík'}
WORDS = [
    words('saved default', A, A, B, B),
    words('own word', {'keepsake': 'a spoon'}, A, B, {'keepsake': 'a spoon'}),
    words('capital letters are another word', {'keepsake': 'A brass button'}, A, B, {'keepsake': 'A brass button'}),
    words('no translation of the default', A, A, {}, A),
    words('a word of an input the book does not know', {'old': 'x'}, A, B, {'old': 'x'}),
    words('two inputs, each by itself', {'a': 'one', 'b': 'one'}, {'a': 'one', 'b': 'two'}, {'a': 'jeden', 'b': 'dva'},
          {'a': 'jeden', 'b': 'one'}),
    words('shown in English', A, A, A, A),
    words('key constructor', {'constructor': 'Old Creak'}, {'constructor': 'Old Creak'}, {'constructor': 'Starý vrzgoš'},
          {'constructor': 'Starý vrzgoš'}),
]
TASKS = [{'title': t, 'lang': lang, 'out': out} for t, lang, out in (
    ('Every daily of the day', 'sk', 'Všetky denné úlohy dňa'), ('A task', 'sk', 'Úloha'),
    ('Every daily of the day', 'en', 'Every daily of the day'), ('A task', 'en', 'A task'),
    ('A task', 'cs', 'A task'), ('a task', 'sk', 'a task'), ('Buy milk', 'sk', 'Buy milk'), ('', 'sk', ''))]


def shown(file, lang):
    data = (SAMPLES / file).read_bytes()
    files = ref.read_zip(data)
    m = json.loads(files['manifest.json'])
    book = ref.make_book([(p, json.loads(files[p])) for p in sorted(files) if p.startswith('en/')], m['engine'])
    texts = json.loads(files[lang + '/text.json'])['texts']
    assert ref.check_language({'v': 1, 'texts': texts}, book, m)
    return {'file': file, 'lang': lang, 'title': texts['manifest/title'], 'summary': texts['manifest/summary'],
            'book': ref.lay(book, texts)}


doc = {'about': 'CONTRACT-PACKAGES.md 1.6; made by tests/tools/make-lang-vectors.py. `book` has every list field, if only empty.',
       'pick': PICK, 'words': WORDS, 'tasks': TASKS,
       'lay': [shown('good-moss-sk.questapack', 'sk'), shown('good-lang-braces.questapack', 'sk')]}
data = (json.dumps(doc, ensure_ascii=True, indent=1) + '\n').encode('ascii')
for d in TARGETS:
    if d.is_dir():
        (d / 'packs-lang.json').write_bytes(data)
        print(len(data), 'bytes', d)
