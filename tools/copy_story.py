#!/usr/bin/env python3
"""Copies the story of the Android app into story/.  Usage: python3 tools/copy_story.py <Questa-Android folder>"""
import hashlib
import json
import pathlib
import shutil
import sys

SAGA = "app/src/main/assets/saga"
SETS = [(SAGA + "/en", "*.json", "story/en"),
        (SAGA, "hero-art.json", "story"),
        ("app/src/main/res/drawable-nodpi", "art_*.webp", "story/art")]


def main(source):
    root = pathlib.Path(__file__).resolve().parent.parent
    found = [(sorted((pathlib.Path(source) / src).glob(pattern)), pattern, dst) for src, pattern, dst in SETS]
    if not all(files for files, _, _ in found):
        sys.exit("no story files under " + source)
    # The other languages: saga/LL/text.json, one folder each.
    langs = sorted(f.parent.name for f in (pathlib.Path(source) / SAGA).glob("[a-z][a-z]/text.json") if f.parent.name != "en")
    for old in (root / "story").glob("[a-z][a-z]/text.json"):
        if old.parent.name != "en" and old.parent.name not in langs:
            old.unlink()
            old.parent.rmdir()
    found += [([pathlib.Path(source) / SAGA / code / "text.json"], "text.json", "story/" + code) for code in langs]
    listed = []
    for files, pattern, dst in found:
        target = root / dst
        target.mkdir(parents=True, exist_ok=True)
        for old in target.glob(pattern):
            old.unlink()
        for f in files:
            shutil.copyfile(f, target / f.name)
            data = f.read_bytes()
            listed.append({"path": dst + "/" + f.name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    (root / "story" / "files.json").write_text(json.dumps({"files": listed}, indent=1) + "\n", encoding="utf-8")
    print(len(listed), "files copied")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
