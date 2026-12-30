#!/usr/bin/env python3
"""Build the sample story packages of CONTRACT-PACKAGES.md section 6.2.

Deterministic: fixed zip dates, fixed order. Standard library and Pillow only.
Writes into tests/fixtures/lantern/samples/ and, if the Android worktree lies beside this
one, a byte-identical copy there. Another target: --android DIR.
"""
import copy, hashlib, io, json, struct, sys, zipfile, zlib
from pathlib import Path
from PIL import Image

WEB = Path(__file__).resolve().parents[2]
OUT = WEB / 'tests/fixtures/lantern/samples'
SK = json.loads((Path(__file__).resolve().parent / 'moss-sk.json').read_text('utf-8'))   # Slovak texts of moss v2
ANDROID = WEB.parent / 'Questa-Android/app/src/test/resources/lantern/samples'
DOS_TIME, DOS_DATE = 0, (2026 - 1980) << 9 | 1 << 5 | 1


def sha(b):
    return hashlib.sha256(b).hexdigest()


def j(obj):
    return (json.dumps(obj, ensure_ascii=True, indent=1) + '\n').encode('ascii')


# ---------------------------------------------------------------- pictures

def image(w, h, top, bottom):
    im = Image.new('RGB', (w, h), top)
    im.paste(bottom, (0, h // 2, w, h))
    return im


def webp(w, h, top, bottom):
    b = io.BytesIO()
    image(w, h, top, bottom).save(b, 'WEBP', lossless=True)
    return b.getvalue()


def png():
    b = io.BytesIO()
    image(40, 60, (40, 70, 50), (90, 130, 70)).save(b, 'PNG')
    return b.getvalue()


def animated():
    b = io.BytesIO()
    image(16, 16, (200, 0, 0), (0, 0, 0)).save(
        b, 'WEBP', save_all=True, lossless=True, duration=100, loop=0,
        append_images=[image(16, 16, (0, 200, 0), (255, 255, 255))])
    return b.getvalue()


def webp_with_chunk(data, payload):
    """data plus one extra RIFF chunk JUNK; returns (bytes, offset of payload)."""
    pad = b'\0' if len(payload) & 1 else b''
    body = data[8:] + b'JUNK' + struct.pack('<I', len(payload)) + payload + pad
    return b'RIFF' + struct.pack('<I', len(body)) + body, len(data) + 8


# ---------------------------------------------------------------- zip (stored)

class Ent:
    def __init__(self, name, data, flags=0, local_name=None, zip64=False):
        self.name, self.data, self.flags, self.zip64 = name, data, flags, zip64
        self.local_name = local_name or name


def local_record(e):
    n = e.local_name.encode('utf-8')
    size = len(e.data)
    extra = b''
    if e.zip64:
        extra = struct.pack('<HHQQ', 1, 16, size, size)
        size = 0xFFFFFFFF
    return struct.pack('<IHHHHHIIIHH', 0x04034B50, 45 if e.zip64 else 20, e.flags, 0, DOS_TIME,
                       DOS_DATE, zlib.crc32(e.data), size, size, len(n), len(extra)) + n + extra + e.data


def central_record(e, offset):
    n = e.name.encode('utf-8')
    size = len(e.data)
    extra = b''
    if e.zip64:
        extra = struct.pack('<HHQQ', 1, 16, size, size)
        size = 0xFFFFFFFF
    v = 45 if e.zip64 else 20
    return struct.pack('<IHHHHHHIIIHHHHHII', 0x02014B50, v, v, e.flags, 0, DOS_TIME, DOS_DATE,
                       zlib.crc32(e.data), size, size, len(n), len(extra), 0, 0, 0, 0, offset) + n + extra


def end_record(count, cd_size, cd_off, comment=b''):
    return struct.pack('<IHHHHIIH', 0x06054B50, 0, 0, count, count, cd_size, cd_off, len(comment)) + comment


def zipped(entries, comment=b''):
    body, cd = b'', b''
    for e in entries:
        cd += central_record(e, len(body))
        body += local_record(e)
    return body + cd + end_record(len(entries), len(cd), len(body), comment)


def zipped_overlap(entries, host, guest):
    """The whole local record of `guest` lies inside a JUNK chunk of the picture `host`."""
    by = {e.name: e for e in entries}
    inner = local_record(by[guest])
    host_data, at = webp_with_chunk(by[host].data, inner)
    body, offs = b'', {}
    for e in entries:
        if e.name == guest:
            continue
        if e.name == host:
            e = Ent(host, host_data)
            offs[guest] = len(body) + 30 + len(host.encode()) + at
        offs[e.name] = len(body)
        body += local_record(e)
    cd = b''
    for e in entries:
        cd += central_record(Ent(host, host_data) if e.name == host else e, offs[e.name])
    return body + cd + end_record(len(entries), len(cd), len(body)), host_data


def deflated(entries):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        for e in entries:
            info = zipfile.ZipInfo(e.name, (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = 0o644 << 16
            z.writestr(info, e.data, compresslevel=9)
    return b.getvalue()


# ---------------------------------------------------------------- the story "moss"

def choice(cid, text, result=None, **kw):
    c = {'id': cid, 'text': text}
    if result is not None:
        c['result'] = {'text': result}
    c.update(kw)
    return c


def base_pack():
    book = {
        'title': 'The Moss Stair',
        'prologue': ['p1'],
        'stages': [{'number': 1, 'title': 'The Green Steps',
                    'scenes': ['s1_gate', 's1_well', 's1_hollow', 's1_top']}],
        'scenes': [
            {'id': 'p1', 'title': 'A Damp Morning', 'text': 'A stair of old stones climbs into the fog. Moss has covered every step but the first. What do you carry?',
             'inputs': [{'key': 'keepsake', 'prompt': 'Name a small thing you carry', 'default': 'a brass button'}],
             'choices': [
                 choice('brush', 'Brush the first step clean', 'You kneel and brush. The {keepsake} knocks against the stone.', leans='grit'),
                 choice('listen', 'Listen to the stair', 'Water drips somewhere above. You start to climb.', leans='wit')]},
            {'id': 's1_gate', 'title': 'The Leaning Gate', 'text': 'A gate leans across the steps, held by one green hinge.',
             'picture': 'moss_gate', 'pictureAlt': 'A crooked gate on a mossy stair',
             'choices': [
                 choice('lift', 'Lift the gate', roll={'virtue': 'might', 'target': 8},
                        triumph={'text': 'The gate swings wide and stays.'},
                        cost={'text': 'It opens, and you scrape your hand.'},
                        setback={'text': 'It will not move. You climb over, slowly.'}),
                 choice('round', 'Walk round it', 'The long way is wet but safe.')]},
            {'id': 's1_well', 'title': 'The Quiet Well', 'text': 'A well full of rainwater sits on the landing.',
             'choices': [
                 choice('drink', 'Drink', 'Cold and clean.'),
                 choice('read', 'Read the carving', 'It says: one step is still a step.',
                        requires={'virtue': 'wit', 'min': 1}, lockedHint='The letters are worn. More wit would help.')]},
            {'id': 's1_hollow', 'title': 'The Hollow Stone', 'text': 'One stone sounds hollow under your boot.',
             'choices': [
                 choice('open', 'Pry it up', 'Inside lies a dry, folded leaf.'),
                 choice('leave', 'Leave it be', 'Some things can wait.')]},
            {'id': 's1_top', 'title': 'The Last Green Step', 'text': 'The Moss King sits at the top and yawns. "Tomorrow," he says. "Climb tomorrow."',
             'choices': [
                 choice('today', 'Say: today', 'He frowns, and moves aside.'),
                 choice('step', 'Just take the step', 'You pass him before he has finished yawning.')]},
        ],
        'shades': [{'stage': 1, 'name': 'The Moss King', 'picture': 'moss_king', 'pictureAlt': 'A round king made of moss',
                    'arrives': 'Something soft and heavy settles on the stair above you.',
                    'falls': 'You finished {task}, and the Moss King slumps into a harmless green heap.'}],
    }
    gear = {'gear': [
        {'id': 'trowel', 'slot': 'hand', 'virtue': 'might', 'name': 'Garden Trowel', 'text': 'Small, bent and very stubborn.'},
        {'id': 'lid', 'slot': 'off', 'virtue': 'grit', 'name': 'Well Lid', 'text': 'A round oak lid that serves as a shield.'},
        {'id': 'hat', 'slot': 'head', 'virtue': 'wit', 'name': 'Rain Hat', 'text': 'Keeps the drip out of your eyes.'},
        {'id': 'shawl', 'slot': 'cloak', 'virtue': 'heart', 'rare': True, 'name': 'Green Shawl', 'text': 'Somebody knitted it for the climb.'}]}

    def layer(box, key, d, fill):
        return {'box': box, key: [{'d': d, 'f': fill, 's': '#203020', 'w': 2}]}

    hero = {'v': 1, 'layers': {
        'trowel': layer([140, 140, 30, 60], 'front', 'M150 150L165 150L157.5 190Z', '#8a8f98'),
        'lid': layer([30, 130, 50, 50], 'front', 'M35 155A20 20 0 1 1 75 155A20 20 0 1 1 35 155Z', '#8b5a2b'),
        'hat': layer([60, 30, 80, 40], 'front', 'M60 70Q100 20 140 70Z', 'v0'),
        'shawl': layer([55, 120, 90, 100], 'back', 'M70 120C40 180 60 220 100 220S160 180 130 120Z', 'v1')}}
    manifest = {'format': 1, 'engine': 1, 'id': 'moss', 'version': 1, 'content': 1, 'title': 'The Moss Stair',
                'summary': 'A short climb up a mossy stair.', 'author': 'Questa samples', 'licence': 'CC0',
                'languages': ['en'], 'age': 0, 'cover': 'art/cover.webp', 'accent': '#5a7f3c',
                'words': {'ember': 'spore', 'opponent': 'sleeper', 'road': 'stair'}}
    return {
        'manifest': manifest, 'book': book, 'gear': gear, 'hero': hero,
        'credits': b'# Credits\n\nText and pictures of this sample: public domain (CC0).\n',
        'art': {'art/cover.webp': webp(40, 60, (40, 70, 50), (90, 130, 70)),
                'art/moss_gate.webp': webp(48, 32, (150, 160, 150), (70, 110, 60)),
                'art/moss_king.webp': webp(32, 32, (80, 130, 60), (50, 90, 40))}}


def v2_pack():
    p = base_pack()
    p['manifest'].update(version=2, content=2)
    p['book']['stages'].append({'number': 2, 'title': 'The Fern Landing', 'scenes': ['s2_ferns', 's2_bench']})
    p['book']['scenes'] += [
        {'id': 's2_ferns', 'title': 'Ferns', 'text': 'Ferns taller than you close over the stair.',
         'choices': [choice('push', 'Push through', 'They swish shut behind you.'),
                     choice('wait', 'Wait for wind', 'The wind parts them like a curtain.')]},
        {'id': 's2_bench', 'title': 'The Bench', 'text': 'A bench faces the view. It is very comfortable.',
         'choices': [choice('rest', 'Rest briefly', 'Briefly means briefly. You get up.'),
                     choice('pass', 'Walk past', 'You wave at the bench.')]}]
    p['book']['shades'].append({'stage': 2, 'name': 'The Long Nap', 'arrives': 'A warm heaviness drifts over the landing.',
                                'falls': 'With {task} done, the nap floats away.'})
    return p


def tools_pack():
    """Every field that needs engine 2 (CONTRACT-SAGA.md 7.1)."""
    p = v2_pack()
    p['manifest'].update(id='moss-tools', version=1, content=1, engine=2)
    b = p['book']
    scene = {s['id']: s for s in b['scenes']}
    b['memories'] = [{'id': 'LEAF', 'line': 'You keep a dry leaf.', 'picture': 'moss_leaf'}, {'id': 'FROG', 'line': 'A frog walks with you.'}]
    b['items'] = [{'id': 'leaf', 'name': 'Dry Leaf', 'text': 'It still smells of summer.'}]
    b['finds'] = [{'id': 'pebble', 'text': 'A round pebble.', 'picture': 'moss_leaf'}, {'id': 'feather', 'text': 'A grey feather.'}]
    scene['s1_hollow']['choices'][0]['result'].update(memories=['LEAF'], items=['leaf'])
    scene['s1_well']['choices'][0]['result'].update(memories=['FROG'])
    scene['p1']['inputs'] += [{'key': 'helper', 'prompt': 'What helps you?', 'default': 'a short walk', 'pick': 'habits'},
                              {'key': 'reward', 'prompt': 'What do you promise yourself?', 'default': 'tea', 'pick': 'rewards'}]
    b['stages'][0].update(opening='moss_map', openingAlt='A map of the stair, one lamp lit')
    b['stages'][1].update(opening='moss_map', openingAlt='A map of the stair, two lamps lit', ward='helper')
    scene['s2_ferns'].update(show='helpers', also=[
        {'requires': {'memory': 'LEAF'}, 'text': 'The leaf from the {keepsake} days rustles in your pocket.'},
        {'requires': {'notMemory': 'LEAF'}, 'text': 'Your pocket is empty.'},
        {'requires': {'virtue': 'grit', 'min': 1}, 'text': 'Your legs know the way.'}])
    scene['s2_ferns']['choices'].insert(0, choice('part', 'Part them', roll={'virtue': 'grit', 'target': 8},
        triumph={'text': 'They bow.'}, cost={'text': 'They bow, and drip.'}, setback={'text': 'They stay. You go round.'}))
    scene['s2_bench']['show'] = 'chronicle'
    scene['s1_top']['show'] = 'items'
    b['shades'][0].update(fallPicture='moss_heap', fallPictureAlt='A harmless green heap')
    b['progress'] = [{'at': 0, 'picture': 'moss_garden_0', 'pictureAlt': 'A bare garden'},
                     {'at': 3, 'picture': 'moss_garden_1', 'pictureAlt': 'A garden in bloom'}]
    b['finder'] = {'memory': 'FROG', 'stage': 2, 'picture': 'moss_heap', 'pictureAlt': 'A frog with a parcel', 'line': 'The frog brings something for your {keepsake}:'}
    b['titles'] = [{'scene': 's2_bench', 'choice': 'rest', 'title': 'The One Who Sat'}, {'scene': 's2_bench', 'choice': 'pass', 'title': 'The One Who Waved'}]
    b['kept'] = [{'label': 'In your pocket', 'words': ['keepsake']}, {'label': 'Good company', 'words': ['helper', 'reward']}]
    for n, name in enumerate(('moss_leaf', 'moss_map', 'moss_heap', 'moss_garden_0', 'moss_garden_1')):
        p['art']['art/%s.webp' % name] = webp(48, 32, (60 + 30 * n, 120, 60), (40, 60 + 20 * n, 40))
    return p


# What the texts above add to those of v2_pack.
TOOLS_SK = {
    'memories/LEAF/line': 'Nechávaš si suchý list.', 'memories/FROG/line': 'Ide s tebou žaba.',
    'items/leaf/name': 'Suchý list', 'items/leaf/text': 'Ešte vonia letom.',
    'finds/pebble/text': 'Okrúhly kamienok.', 'finds/feather/text': 'Sivé pierko.',
    'scenes/p1/inputs/helper/prompt': 'Čo ti pomáha?', 'scenes/p1/inputs/helper/default': 'krátka prechádzka',
    'scenes/p1/inputs/reward/prompt': 'Čo si sľúbiš?', 'scenes/p1/inputs/reward/default': 'čaj',
    'stages/1/openingAlt': 'Mapa schodov, svieti jedna lampa', 'stages/2/openingAlt': 'Mapa schodov, svietia dve lampy',
    'scenes/s2_ferns/also/0/text': 'Vo vrecku šuchoce list. {keepsake} je pri ňom.',
    'scenes/s2_ferns/also/1/text': 'Vrecko máš prázdne.', 'scenes/s2_ferns/also/2/text': 'Nohy poznajú cestu.',
    'scenes/s2_ferns/choices/part/text': 'Rozhrň ich', 'scenes/s2_ferns/choices/part/triumph/text': 'Uklonia sa.',
    'scenes/s2_ferns/choices/part/cost/text': 'Uklonia sa a kvapkajú.', 'scenes/s2_ferns/choices/part/setback/text': 'Zostanú. Obídeš ich.',
    'shades/1/fallPictureAlt': 'Neškodná zelená kôpka',
    'progress/0/pictureAlt': 'Holá záhrada', 'progress/1/pictureAlt': 'Rozkvitnutá záhrada',
    'finder/pictureAlt': 'Žaba s balíčkom', 'finder/line': 'Žaba niečo priniesla, {keepsake} sa poteší:',
    'titles/0/title': 'Kto si sadol', 'titles/1/title': 'Kto zamával',
    'kept/0/label': 'Vo vrecku', 'kept/1/label': 'Dobrá spoločnosť'}


def files_of(p):
    """name -> bytes of everything but the manifest, in path order."""
    f = {'CREDITS.md': p['credits'], 'en/book.json': j(p['book']), 'en/gear.json': j(p['gear'])}
    if p['hero'] is not None:
        f['hero.json'] = j(p['hero'])
    f.update(p['art'])
    f.update({lang + '/text.json': j(tree) for lang, tree in p.get('langs', {}).items()})
    return dict(sorted(f.items()))


def manifest_of(p, files):
    m = dict(p['manifest'])
    m['files'] = [{'path': n, 'size': len(d), 'sha256': sha(d)} for n, d in files.items()]
    return m


def entries(p, files=None, listed=None, manifest_bytes=None):
    """files: what goes into the zip; listed: what the manifest names (default: the same)."""
    files = files_of(p) if files is None else files
    mb = manifest_bytes if manifest_bytes is not None else j(manifest_of(p, files if listed is None else listed))
    return [Ent('manifest.json', mb)] + [Ent(n, d) for n, d in files.items()]


def pack(p, **kw):
    return zipped(entries(p, **kw))


def changed(fn, base=base_pack):
    p = base()
    fn(p)
    return p


# ---------------------------------------------------------------- the samples

ROWS = [
    'good-moss', 'good-moss-v2; good-moss-v3', 'moss again; v1 over v2; other bytes; v3 gear id; v3 new scene',
    'broken zip', 'deflated by a normal zip tool', 'paths', 'two en/book.json', 'size limits',
    'manifest: missing, BOM, key twice, depth', 'format 2; engine 3', 'bad id', 'licence; accent',
    'files list and hashes', 'shape', 'references', 'play', 'awkward ids', 'hero.json', 'pictures', 'html as text',
    'other languages', 'story tools of engine 2']

samples, packages = [], {}


def add(row, name, expect, why, data=None, make=None, file=None, after=()):
    if data is not None:
        file = name + '.questapack'
        packages[file] = data
    s = {'name': name, 'file': file, 'row': row, 'rowText': ROWS[row - 1], 'expect': expect,
         'after': list(after), 'why': why}
    if make:
        s['make'] = make
    samples.append(s)


def mod(row, name, expect, why, fn, **kw):
    add(row, name, expect, why, pack(changed(fn)), **kw)


def build():
    good = pack(base_pack())
    add(1, 'good-moss', 'installs', 'prologue, one stage of 4 scenes, one opponent, 4 gear, cover; no finds, comeback or classes', good)

    v2 = v2_pack()
    add(2, 'good-moss-v2', 'update', 'version 2, content 2, one stage more, old stage and prologue unchanged',
        pack(v2), after=['good-moss.questapack'])
    v3 = v2_pack()
    v3['manifest']['version'] = 3
    v3['art']['art/cover.webp'] = webp(40, 60, (30, 50, 80), (90, 130, 70))
    v3['art']['art/moss_king.webp'] = webp(32, 32, (110, 150, 60), (50, 90, 40))
    add(2, 'good-moss-v3', 'update', 'version 3, content still 2: only pictures (and so the file list) changed',
        pack(v3), after=['good-moss-v2.questapack'])

    add(3, 'moss-again', 'repair', 'the same file over itself: same version, same manifest',
        file='good-moss.questapack', after=['good-moss.questapack'])
    add(3, 'moss-v1-over-v2', 'E_OLDER', 'version 1 while version 2 is installed',
        file='good-moss.questapack', after=['good-moss-v2.questapack'])
    mod(3, 'moss-v1-other-bytes', 'E_SAME', 'version 1 with another summary: manifest sha256 differs',
        lambda p: p['manifest'].update(summary='A short climb up a very mossy stair.'), after=['good-moss.questapack'])

    def gone_gear(p):
        p['manifest'].update(version=3, content=3)
        p['gear']['gear'][0]['id'] = 'spade'
        p['hero']['layers']['spade'] = p['hero']['layers'].pop('trowel')
    add(3, 'moss-v3-gear-gone', 'E_REMOVED', 'gear id trowel of the installed v2 is now spade (still 4 gear, as fewer is not allowed)',
        pack(changed(gone_gear, v2_pack)), after=['good-moss-v2.questapack'])

    def new_scene(p):
        p['manifest'].update(version=3, content=3)
        p['book']['stages'][0]['scenes'].append('s1_extra')
        p['book']['scenes'].append({'id': 's1_extra', 'title': 'One More Step', 'text': 'There was one more step after all.',
                                    'choices': [choice('go', 'Take it', 'Done.')]})
    add(3, 'moss-v3-new-scene', 'E_REMOVED', 'the scene list of old stage 1 is not exactly the same',
        pack(changed(new_scene, v2_pack)), after=['good-moss-v2.questapack'])

    ents = entries(base_pack())
    names = [e.name for e in ents]
    add(4, 'zip-cut', 'E_ZIP', 'good-moss cut in half: no end record', good[:len(good) // 2])
    add(4, 'zip-prefix', 'E_ZIP', '64 bytes before the zip, offsets not adjusted', b'#' * 64 + good)
    add(4, 'zip-comment', 'E_ZIP', 'end record with a comment', zipped(ents, comment=b'hello'))
    e2 = copy.deepcopy(ents)
    e2[names.index('en/book.json')].zip64 = True
    add(4, 'zip-zip64', 'E_ZIP', 'one entry has sizes 0xFFFFFFFF and a zip64 extra field', zipped(e2))
    e2 = copy.deepcopy(ents)
    e2[names.index('en/book.json')].local_name = 'en/bouk.json'
    add(4, 'zip-local-name', 'E_ZIP', 'local header says en/bouk.json, directory says en/book.json', zipped(e2))
    # the manifest must list the grown cover, so that the overlap stays the only fault
    p = base_pack()
    inner = local_record(ents[names.index('art/moss_gate.webp')])
    listed = files_of(p)
    listed['art/cover.webp'] = webp_with_chunk(listed['art/cover.webp'], inner)[0]
    e2 = entries(p, listed=listed)
    add(4, 'zip-overlap', 'E_ZIP', 'the local entry of art/moss_gate.webp lies inside the data of art/cover.webp',
        zipped_overlap(e2, 'art/cover.webp', 'art/moss_gate.webp')[0])
    e2 = copy.deepcopy(ents)
    e2[names.index('en/book.json')].flags = 1
    add(4, 'zip-encrypted', 'E_ZIP', 'flag bit 0 (encrypted) on one entry, local and central', zipped(e2))

    add(5, 'zip-deflated', 'E_ZIP_PACKED', 'good-moss written by Python zipfile with deflate', deflated(ents))

    def with_path(name, path, data, listed=True):
        p = base_pack()
        f = files_of(p)
        all_files = dict(f)
        all_files[path] = data
        add(6, name, 'E_PATH', 'one more entry named ' + json.dumps(path) + (', listed in files' if listed else ', not listed (size 0 cannot be)'),
            pack(p, files=all_files, listed=all_files if listed else f))

    pic = webp(8, 8, (0, 0, 0), (255, 255, 255))
    with_path('path-dotdot', '../x.json', b'{}\n')
    with_path('path-absolute', '/x.json', b'{}\n')
    with_path('path-backslash', 'art\\x.webp', pic)
    with_path('path-case', 'Art/x.webp', pic)
    with_path('path-folder', 'art/', b'', listed=False)
    with_path('path-html', 'x.html', b'<p>x</p>\n')
    with_path('path-svg', 'art/x.svg', b'<svg xmlns="http://www.w3.org/2000/svg"/>\n')

    e2 = entries(base_pack())
    e2.append(copy.deepcopy(e2[[e.name for e in e2].index('en/book.json')]))
    add(7, 'duplicate-book', 'E_DUPLICATE', 'en/book.json is in the zip twice', zipped(e2))

    add(8, 'limit-json-1mb', 'E_LIMIT', 'one JSON file of 1,048,577 bytes',
        make={'base': 'good-moss.questapack', 'padWithSpaces': {'en/book.json': 1048577}})
    add(8, 'limit-json-total', 'E_LIMIT', 'five story files of 921,600 bytes: 4,608,000 together, each under 1 MB',
        make={'base': 'good-moss.questapack', 'add': {'en/pad1.json': '{}', 'en/pad2.json': '{}', 'en/pad3.json': '{}'},
              'padWithSpaces': {n: 921600 for n in ('en/book.json', 'en/gear.json', 'en/pad1.json', 'en/pad2.json', 'en/pad3.json')}})
    add(8, 'limit-picture', 'E_LIMIT', 'a picture of 512,001 bytes (500 KB + 1)',
        make={'base': 'good-moss.questapack', 'growWebp': {'art/cover.webp': 512001}})

    p = base_pack()
    add(9, 'no-manifest', 'E_NO_MANIFEST', 'manifest.json left out', zipped(entries(p)[1:]))
    text = j(manifest_of(p, files_of(p)))
    add(9, 'manifest-bom', 'E_JSON', 'manifest starts with a UTF-8 BOM', pack(p, manifest_bytes=b'\xef\xbb\xbf' + text))
    twice = text.replace(b' "title":', b' "title": "The Moss Stair",\n "title":', 1)
    assert twice != text
    add(9, 'manifest-key-twice', 'E_JSON', 'the key title stands twice', pack(p, manifest_bytes=twice))
    deep = text.replace(b'{\n', b'{\n "deep": ' + b'[' * 32 + b']' * 32 + b',\n', 1)
    add(9, 'manifest-depth-33', 'E_JSON', 'an unknown (so ignored) key holds 32 nested arrays: depth 33 with the outer object',
        pack(p, manifest_bytes=deep))

    def man(row, name, expect, why, **kw):
        mod(row, name, expect, why, lambda p: p['manifest'].update(**kw))

    man(10, 'newer-format', 'E_NEWER', 'format 2', format=2)
    man(10, 'newer-engine', 'E_NEWER', 'engine 3', engine=3)
    man(11, 'id-lantern-road', 'E_ID', 'the built-in id', id='lantern-road')
    man(11, 'id-capital', 'E_ID', 'capital letter', id='Moss')
    man(11, 'id-short', 'E_ID', 'only 2 characters', id='ab')
    man(12, 'licence-unknown', 'E_MANIFEST', 'licence not in the list', licence='all rights')
    man(12, 'accent-word', 'E_MANIFEST', 'accent is not #rrggbb', accent='red')

    p = base_pack()
    f = files_of(p)
    more = dict(f)
    more['en/extra.json'] = b'{}\n'
    add(13, 'files-extra', 'E_FILES', 'en/extra.json is in the zip but not listed', pack(p, files=more, listed=f))
    less = {n: d for n, d in f.items() if n != 'CREDITS.md'}
    add(13, 'files-missing', 'E_FILES', 'CREDITS.md is listed but not in the zip', pack(p, files=less, listed=f))
    m = manifest_of(p, f)
    m['files'][0]['size'] += 1
    add(13, 'files-size', 'E_FILES', 'listed size of CREDITS.md is one too big', pack(p, manifest_bytes=j(m)))
    bad = dict(f)
    bad['en/book.json'] = f['en/book.json'].replace(b'A stair of old', b'A stair of odd', 1)
    assert bad['en/book.json'] != f['en/book.json'] and len(bad['en/book.json']) == len(f['en/book.json'])
    add(13, 'hash-byte', 'E_HASH', 'one byte of en/book.json changed after hashing', pack(p, files=bad, listed=f))

    scene = lambda p, i: p['book']['scenes'][i]
    mod(14, 'shape-target', 'E_SHAPE', 'roll target 13', lambda p: scene(p, 1)['choices'][0]['roll'].update(target=13))
    mod(14, 'shape-long-text', 'E_SHAPE', 'scene text of 1201 characters', lambda p: scene(p, 2).update(text='x' * 1201))
    mod(14, 'shape-unknown-field', 'E_SHAPE', 'scene has a field mood', lambda p: scene(p, 2).update(mood='calm'))
    mod(14, 'shape-bidi', 'E_SHAPE', 'U+202E in a scene text', lambda p: scene(p, 2).update(text='A well \u202e of rain.'))
    mod(14, 'shape-proto-id', 'E_SHAPE', 'a choice id is __proto__', lambda p: scene(p, 2)['choices'][0].update(id='__proto__'))

    mod(15, 'ref-unknown-scene', 'E_REF', 'stage 1 names a scene that does not exist',
        lambda p: p['book']['stages'][0]['scenes'].append('s1_nowhere'))
    mod(15, 'ref-gear-twice', 'E_REF', 'a fifth gear repeats the id trowel',
        lambda p: p['gear']['gear'].append(dict(p['gear']['gear'][0])))
    mod(15, 'ref-scene-twice', 'E_REF', 's1_hollow stands in stage 1 and in the prologue',
        lambda p: p['book']['prologue'].append('s1_hollow'))
    mod(15, 'ref-no-alt', 'E_REF', 'a scene has picture but no pictureAlt', lambda p: scene(p, 1).pop('pictureAlt'))

    mod(16, 'play-all-locked', 'E_PLAY', 'both choices of s1_hollow have requires (with lockedHint)',
        lambda p: [c.update(requires={'virtue': 'might', 'min': 1}, lockedHint='Too heavy.') for c in scene(p, 3)['choices']])
    mod(16, 'play-unknown-key', 'E_PLAY', '{nobody} is no input key', lambda p: scene(p, 2).update(text='The well waits for {nobody}.'))

    mod(16, 'play-key-in-gear', 'E_PLAY', 'a gear name has {keepsake}: the apps show it as it is',
        lambda p: p['gear']['gear'][0].update(name='The {keepsake}'))

    def odd_ids(p):
        p['manifest']['id'] = 'constructor'
        b = p['book']
        b['stages'][0]['scenes'][:2] = ['constructor', 'toString']
        b['scenes'][1]['id'] = 'constructor'
        b['scenes'][2]['id'] = 'toString'
        b['scenes'][1]['choices'][0]['id'] = 'constructor'
        b['scenes'][1]['choices'][1]['id'] = 'toString'
        b['scenes'][1]['inputs'] = [{'key': 'constructor', 'prompt': 'Name the gate', 'default': 'Old Creak'}]
        b['scenes'][1]['text'] = 'The gate called {constructor} leans across the steps.'
        b['memories'] = [{'id': 'constructor', 'line': 'You met the gate.'}, {'id': 'toString', 'line': 'You met the well.'}]
        b['items'] = [{'id': 'constructor', 'name': 'Hinge', 'text': 'A green hinge.'},
                      {'id': 'toString', 'name': 'Cup', 'text': 'A tin cup.'}]
        b['scenes'][1]['choices'][1]['result'].update(memories=['constructor', 'toString'], items=['constructor', 'toString'])
        for g, new in ((0, 'constructor'), (1, 'toString')):
            old = p['gear']['gear'][g]['id']
            p['gear']['gear'][g]['id'] = new
            p['hero']['layers'][new] = p['hero']['layers'].pop(old)
    mod(17, 'good-odd-ids', 'installs', 'pack, scene, choice, input, memory, item and gear ids constructor and toString', odd_ids)

    def body_gear(p):
        p['manifest']['id'] = 'moss-body'
        p['gear']['gear'][3].update(id='body', name='Moss Coat')
        p['hero']['layers']['body'] = p['hero']['layers'].pop('shawl')
    mod(17, 'good-gear-body', 'installs', "a gear id body with a layer; it must not replace or cover the engine's body layer (ref moss-body:body)", body_gear)

    layers = lambda p: p['hero']['layers']
    mod(18, 'hero-path', 'E_HERO', 'path "M1 2 L3": L with one number', lambda p: layers(p)['hat']['front'][0].update(d='M1 2 L3'))
    mod(18, 'hero-arc-flag', 'E_HERO', 'arc flag 7', lambda p: layers(p)['lid']['front'][0].update(d='M35 155A20 20 0 7 1 75 155Z'))
    mod(18, 'hero-colour', 'E_HERO', 'colour url(x)', lambda p: layers(p)['hat']['front'][0].update(f='url(x)'))
    mod(18, 'hero-layer-body', 'E_HERO', 'a layer body, but no gear has that id',
        lambda p: layers(p).update(body=copy.deepcopy(layers(p)['shawl'])))

    def cover(name, why, data):
        mod(19, name, 'E_PICTURE', why, lambda p: p['art'].update({'art/cover.webp': data}))

    cover('picture-png', 'art/cover.webp is a PNG', png())
    cover('picture-wide', '2401 x 1 pixels', webp(2401, 1, (0, 0, 0), (0, 0, 0)))
    cover('picture-animated', 'animated WebP, two frames', animated())

    def html(p):
        tag = '<img src=x onerror=alert(1)>'
        p['manifest'].update(id='moss-html', summary='Summary ' + tag)
        p['book']['scenes'][0]['text'] = 'Scene text ' + tag
        p['book']['scenes'][0]['choices'][0]['text'] = 'Choice ' + tag
        p['gear']['gear'][0]['name'] = 'Gear ' + tag
    mod(20, 'good-html-text', 'installs', 'HTML in summary, scene text, choice and gear name is shown as text', html)

    def moss_sk():
        p = v2_pack()
        p['manifest'].update(version=4, languages=['en', 'sk'])
        p['art'] = dict(v3['art'])
        p['langs'] = {'sk': {'v': 1, 'texts': dict(sorted(SK.items()))}}
        return p

    add(21, 'good-moss-sk', 'update', 'version 4, content still 2: Slovak texts beside the English book',
        pack(moss_sk()), after=['good-moss-v3.questapack'])

    def gone(p):
        p['manifest'].update(version=5, languages=['en'])
        del p['langs']
    add(21, 'good-moss-sk-gone', 'update', 'version 5 without Slovak: a language may be taken out',
        pack(changed(gone, moss_sk)), after=['good-moss-sk.questapack'])

    def en_text(p):
        p['manifest']['id'] = 'moss-en-text'
        f = files_of(p)
        f['en/text.json'] = f.pop('en/gear.json')
        return dict(sorted(f.items()))
    p = base_pack()
    add(21, 'good-en-text', 'installs', 'en/text.json is an ordinary story file (here the gear)', pack(p, files=en_text(p)))

    def lang(name, expect, why, fn):
        """fn gets the pack and its Slovak texts."""
        p = moss_sk()
        p['manifest']['id'] = 'moss-lang'
        fn(p, p['langs']['sk']['texts'])
        add(21, name, expect, why, pack(p))

    well, brush = 'scenes/s1_well/text', 'scenes/p1/choices/brush/result/text'
    lang('lang-missing-key', 'E_LANG', 'one text is missing', lambda p, t: t.pop(well))
    lang('lang-unknown-key', 'E_LANG', 'a text for a scene that does not exist', lambda p, t: t.update({'scenes/s9/text': 'x'}))
    lang('lang-proto-key', 'E_LANG', 'an extra key constructor', lambda p, t: t.update({'constructor': 'x'}))
    lang('lang-optional-key', 'E_LANG', 'pictureAlt for a scene that has none in English',
         lambda p, t: t.update({'scenes/s1_well/pictureAlt': 'x'}))
    lang('lang-empty', 'E_LANG', 'an empty text', lambda p, t: t.update({well: ''}))
    lang('lang-number', 'E_LANG', 'a number instead of a text', lambda p, t: t.update({well: 7}))
    lang('lang-long-title', 'E_LANG', 'a scene title of 81 characters', lambda p, t: t.update({'scenes/s1_well/title': 'x' * 81}))
    lang('lang-long-default', 'E_LANG', 'an input default of 41 characters, maxLength is 40',
         lambda p, t: t.update({'scenes/p1/inputs/keepsake/default': 'x' * 41}))
    lang('lang-bidi', 'E_LANG', 'U+202E in a text', lambda p, t: t.update({well: 'Stud\u202e\u0148a.'}))
    lang('lang-lost-brace', 'E_LANG', '{keepsake} is missing in the translation', lambda p, t: t.update({brush: 'Klopne to.'}))
    lang('lang-other-brace', 'E_LANG', '{task} in a text whose English has none', lambda p, t: t.update({well: 'Studna {task}.'}))
    lang('lang-open-brace', 'E_LANG', 'a lone { after the right key', lambda p, t: t.update({brush: '{keepsake} klopne {.'}))
    lang('lang-word-form', 'E_LANG', 'the word road has no form other', lambda p, t: t.pop('manifest/words/road/other'))
    lang('lang-word-long', 'E_LANG', 'a word form of 21 characters', lambda p, t: t.update({'manifest/words/road/few': 'x' * 21}))
    lang('lang-version', 'E_LANG', 'v is 2', lambda p, t: p['langs']['sk'].update(v=2))
    lang('lang-field', 'E_LANG', 'an unknown field beside texts', lambda p, t: p['langs']['sk'].update(author='x'))
    lang('lang-no-file', 'E_LANG', 'cs is listed, but cs/text.json is missing',
         lambda p, t: p['manifest'].update(languages=['en', 'cs', 'sk']))
    lang('lang-not-listed', 'E_LANG', 'sk/text.json is there, but languages is only en',
         lambda p, t: p['manifest'].update(languages=['en']))
    lang('lang-order', 'E_MANIFEST', 'languages not in rising order', lambda p, t: p['manifest'].update(languages=['en', 'sk', 'cs']))
    lang('lang-without-en', 'E_MANIFEST', 'en is not the first language', lambda p, t: p['manifest'].update(languages=['sk']))
    lang('lang-region', 'E_MANIFEST', 'a code with a region', lambda p, t: p['manifest'].update(languages=['en', 'sk-SK']))
    lang('lang-twice', 'E_MANIFEST', 'sk stands twice', lambda p, t: p['manifest'].update(languages=['en', 'sk', 'sk']))
    lang('good-lang-braces', 'installs', 'a key used twice and { in the summary, which is not filled in',
         lambda p, t: (p['manifest'].update(id='moss-braces'),
                       t.update({brush: '{keepsake}! Klope {keepsake}.', 'manifest/summary': 'Schody {a}.'})))
    p = moss_sk()
    f = files_of(p)
    f['sk/book.json'] = f.pop('sk/text.json')
    add(21, 'lang-path', 'E_PATH', 'sk/book.json: another language has text.json only', pack(p, files=f))
    p = moss_sk()
    f = files_of(p)
    f['sk/text.json'] = f['sk/text.json'].replace(b' "v": 1,', b' "v": 1,\n "v": 1,', 1)
    add(21, 'lang-key-twice', 'E_JSON', 'the key v stands twice in sk/text.json', pack(p, files=f))

    # ---- the story tools
    add(22, 'good-tools', 'installs', 'every field of engine 2 once', pack(tools_pack()))

    def tools(name, expect, why, fn):
        def edit(p):
            fn(p, p['book'], {s['id']: s for s in p['book']['scenes']})
        add(22, name, expect, why, pack(changed(edit, tools_pack)))

    def slovak(p):
        p['manifest']['languages'] = ['en', 'sk']
        p['langs'] = {'sk': {'v': 1, 'texts': dict(sorted({**SK, **TOOLS_SK}.items()))}}
        return p['langs']['sk']['texts']
    tools('good-tools-sk', 'installs', 'the same in Slovak', lambda p, b, s: slovak(p))
    tools('tools-lang-kept', 'E_LANG', 'the label of a kept row is missing', lambda p, b, s: slovak(p).pop('kept/1/label'))
    tools('tools-lang-also', 'E_LANG', 'an also text of 601 characters', lambda p, b, s: slovak(p).update({'scenes/s2_ferns/also/1/text': 'x' * 601}))
    tools('tools-engine-1', 'E_SHAPE', 'the new fields, but engine 1', lambda p, b, s: p['manifest'].update(engine=1))
    for field in ('progress', 'finder', 'titles', 'kept'):
        def only(p, field=field):
            p['book'][field] = tools_pack()['book'][field]
        add(22, 'tools-engine-1-' + field, 'E_SHAPE', field + ' alone, engine 1', pack(changed(only)))
    mod(22, 'tools-engine-1-show', 'E_SHAPE', 'show alone, engine 1', lambda p: scene(p, 3).update(show='items'))
    mod(22, 'tools-engine-2-plain', 'installs', 'engine 2 without a new field', lambda p: p['manifest'].update(id='moss-two', engine=2))
    tools('tools-also-open', 'E_SHAPE', 'an also without requires', lambda p, b, s: s['s2_ferns']['also'][0].pop('requires'))
    tools('tools-also-eleven', 'E_SHAPE', 'eleven also texts', lambda p, b, s: s['s2_ferns'].update(also=[s['s2_ferns']['also'][1]] * 11))
    tools('tools-at-text', 'E_SHAPE', 'at is a text', lambda p, b, s: b['progress'][1].update(at='3'))
    tools('tools-kept-empty', 'E_SHAPE', 'a kept row without words', lambda p, b, s: b['kept'][0].update(words=[]))
    tools('tools-many-kept', 'E_SHAPE', 'eleven kept rows', lambda p, b, s: b.update(kept=[b['kept'][0]] * 11))
    tools('tools-opening-no-alt', 'E_REF', 'opening without openingAlt', lambda p, b, s: b['stages'][0].pop('openingAlt'))
    tools('tools-opening-gone', 'E_REF', 'the opening picture is not in the package', lambda p, b, s: p['art'].pop('art/moss_map.webp'))
    tools('tools-ward', 'E_REF', 'ward is no input of the story', lambda p, b, s: b['stages'][1].update(ward='shield'))
    tools('tools-pick', 'E_REF', 'pick is todos', lambda p, b, s: s['p1']['inputs'][1].update(pick='todos'))
    tools('tools-show', 'E_REF', 'show is map', lambda p, b, s: s['s1_top'].update(show='map'))
    tools('tools-also-memory', 'E_REF', 'an also asks for an unknown memory', lambda p, b, s: s['s2_ferns']['also'][0].update(requires={'memory': 'OWL'}))
    tools('tools-fall-no-alt', 'E_REF', 'fallPicture without fallPictureAlt', lambda p, b, s: b['shades'][0].pop('fallPictureAlt'))
    tools('tools-memory-picture', 'E_REF', 'the picture of a memory is missing', lambda p, b, s: b['memories'][0].update(picture='moss_owl'))
    tools('tools-find-picture', 'E_REF', 'the picture of a find is missing', lambda p, b, s: b['finds'][0].update(picture='moss_owl'))
    tools('tools-progress-start', 'E_REF', 'progress starts at 1', lambda p, b, s: b['progress'][0].update(at=1))
    tools('tools-progress-same', 'E_REF', 'two pictures at 0', lambda p, b, s: b['progress'][1].update(at=0))
    tools('tools-finder-memory', 'E_REF', 'the finder has an unknown memory', lambda p, b, s: b['finder'].update(memory='OWL'))
    tools('tools-finder-stage', 'E_REF', 'the finder starts in stage 3 of 2', lambda p, b, s: b['finder'].update(stage=3))
    tools('tools-finder-no-alt', 'E_REF', 'the finder picture has no text', lambda p, b, s: b['finder'].pop('pictureAlt'))
    tools('tools-title-choice', 'E_REF', 'a title for a choice of another scene', lambda p, b, s: b['titles'][0].update(choice='brush'))
    tools('tools-title-twice', 'E_REF', 'two titles for one choice', lambda p, b, s: b['titles'][1].update(choice='rest'))
    tools('tools-kept-word', 'E_REF', 'kept names a word nobody asks for', lambda p, b, s: b['kept'][0].update(words=['shield']))
    tools('tools-kept-twice', 'E_REF', 'a word stands in two kept rows', lambda p, b, s: b['kept'][1].update(words=['helper', 'keepsake']))
    tools('tools-also-brace', 'E_PLAY', '{nobody} in an also', lambda p, b, s: s['s2_ferns']['also'][1].update(text='Hello {nobody}.'))
    tools('tools-finder-brace', 'E_PLAY', '{nobody} in the line of the finder', lambda p, b, s: b['finder'].update(line='For {nobody}:'))
    tools('tools-title-brace', 'E_PLAY', 'a title has {keepsake}: shown as it is', lambda p, b, s: b['titles'][0].update(title='The {keepsake}'))
    tools('tools-kept-brace', 'E_PLAY', 'a label has {keepsake}: shown as it is', lambda p, b, s: b['kept'][0].update(label='The {keepsake}'))
    tools('tools-fall-brace', 'E_PLAY', 'fallPictureAlt has {keepsake}: shown as it is', lambda p, b, s: b['shades'][0].update(fallPictureAlt='A {keepsake}'))


README = """# Sample story packages (CONTRACT-PACKAGES.md 6.2)

Same bytes in the web and the Android repository. Do not edit by hand:
`python3 tests/tools/make-pack-samples.py` (web repository) writes both copies,
`python3 tests/tools/check-pack-samples.py` checks them against samples.json.

## samples.json
- `file`: the package (null for a recipe). Several samples may use one file.
- `expect`: `installs`, `update`, `repair`, or the error code of 1.5.
- `after`: start from an empty app, install these files in order, then the sample. `good-moss-v2` comes
  after `good-moss`; an app test that needs v2 installed may install it directly.
- `row`: row of the table in 6.2, counted from 1; `rowText` is a short name of it.

## Recipes (`make`): the three size-limit packages are built in memory
1. Read all entries of `base`, keeping their order.
2. `add`: append entries (name: ASCII content), in the given order.
3. `padWithSpaces` (name: n): append bytes 0x20 to the entry until it has exactly n bytes (still strict JSON).
4. `growWebp` (name: n): append the chunk `JUNK`, a 4-byte little-endian length L = n - old size - 8, and L zero
   bytes (no pad byte, also if L is odd); then set bytes 4..7 to n - 8, little-endian. The result has n bytes.
5. Rewrite manifest.json so that `files` names every other entry in zip order with its new size and sha256.
6. Write a stored zip: flags 0, method 0, right CRC, no extra fields or comments, no gaps.

## Notes
- `good-gear-body` also needs a drawing test: the check only says that it installs.
- `good-odd-ids` has the package id `constructor`.
- `zip-deflated` depends on the zlib of the machine that built it; the committed bytes are what counts.
"""


def main():
    android = Path(sys.argv[sys.argv.index('--android') + 1]) if '--android' in sys.argv else ANDROID
    build()
    out = dict(packages)
    doc = {'about': 'Sample packages of CONTRACT-PACKAGES.md 6.2; see README.md', 'samples': samples}
    out['samples.json'] = j(doc)
    out['README.md'] = README.encode('ascii')
    targets = [OUT] + ([android] if android.parents[4].is_dir() else [])
    for d in targets:
        d.mkdir(parents=True, exist_ok=True)
        for old in d.glob('*.questapack'):
            old.unlink()
        for name, data in sorted(out.items()):
            (d / name).write_bytes(data)
    print(len(samples), 'samples,', len(packages), 'files,', sum(map(len, packages.values())), 'bytes of packages;',
          'written to', ', '.join(map(str, targets)))


if __name__ == '__main__':
    main()
