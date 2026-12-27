# storytext.py: a story in another language

The English story keeps the rules, the dice and the pictures. A translation is one file of texts, `LL/text.json`.
The apps take it only when it is complete.

1. `python3 tools/storytext.py out STORY sk WORK.json`
   STORY is a `.questapack` or the folder with `en/` (The Lantern Road: `story`). The work file holds one row per text in the order of play:
   `en` the English, `sk` your text, `max` the longest length, `where` what it is, `state`. Edit only `sk`, `glossary` and, after a second look, `state`.
2. Optional: `"glossary": {"ember": ["iskr", "iskier"]}`: English word, then the beginnings of the words that translate it. `check` then warns where none is used.
3. `python3 tools/storytext.py check WORK.json STORY`: every ERROR must go; "look at" is for your judgement.
4. `python3 tools/storytext.py in WORK.json STORY NEW.questapack` writes a new package with the next version. For a folder leave the last name out.
   STORY must be the newest version you gave to others, or two different packages get the same number.

When the English story changes, run `out` again on the same work file: it keeps your texts and marks what is `new` or `changed`
(`enBefore` shows the old English). A `changed` text counts as an error until you set its state to `ok`.

`preview WORK.json STORY OUT.json` fills gaps with English. Only for a test build, never for a release.

Work files of our own stories lie in `tools/translations/`.
