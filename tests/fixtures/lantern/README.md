# Shared Lantern Road vectors (CONTRACT section 9)
Same bytes in both repos. Each file: {"about", "cases":[{"name","in","out"}]}; games are objects, canonical texts strings. App content version = 1.
- canon.json: in {game} or {text}; out {result: ok|newer|damaged, canon: text, null unless ok}.
- merge.json: in {a: own, b: other, mode: SYNC|FIRST|IMPORT}; out game. "both":true on a case: swapping a and b gives the same.
- replace.json: in {own: game|null, copy, now}; out game. own null: gameId is random (not the copy's); set it to "NEW" before comparing.
- count.json, count-shades.json: in {game, ctx}; out {game, report}. Count twice must change nothing.
- progress.json: in {a, b}; out -1, 0 or 1.
- dice.json: in {seed: text, target, bonus}; out {dice:[a,b], tier: triumph|cost|setback}.
- embers.json: in {game}; out {balance, virtues}. virtues = number of tasks in days from startDay per virtue id, key "" = class virtue, no zero entries.
- legacy.json: in {save: the save file as TEXT, zone, now, dev, gameId}; out game.
- gear.json: hero and gear, one list per rule: rank, offer, bonus, waiting, act, merge, replace, canon, damaged; every case holds its inputs and "expect".
- backup-with-game.json: one plain (not tokenized, no _backup) backup; "lantern" stands directly before "events".

Compare games by canonical text with saved set to 0 in count (merge, replace, legacy and canon compare saved too).
ctx = {events:[E], history:[E], now: ms, zone: device zone, pausedDays:[day], pausedNow, virtueOf:{taskId: virtue} (missing = ""),
  stages:[{number, scenes:[id], shade}] (road = all scenes in order), finds:[id] in book order, random:[decimal TEXT of a signed 64-bit number, used in order],
  fullLantern: ms|null, fitShade}.
E = {uid, at, kind, task, dir: int|null, type: text|null, title, streak: int|null, value: number|null, logOnly, late}.
report = {embers, strikes, fell, find, fullLantern, newestAt}; a key absent from out is not compared. embers = gain in earned days; strikes = sum added;
newestAt = latest "at" of an event that added a task to a day or a strike, else 0.

## packs-*.json: story packages, saved game version 2
From CONTRACT-PACKAGES 6.1. Made by `tests/tools/make-packs-vectors.js` in the web repo: change it there, never the files. Checked by `tests/tools/check-packs-vectors.js`.
`row` = the row of 6.1 (`count-rules` = the other changes of count in section 3), `why` = how the answer follows from the contract. LR = `lantern-road`.
Compare games by canonical text (2.1; keys in the files stand in that order, an empty `hero` is left out). `saved` counts only after up, merge, join and replace; after all other steps set it to 0 on both sides.

- **packs-up.json**: {file, at, out}. The v1 game stands in `file` (a vector file beside this one) under the path `at`; a text there is JSON. parse -> up, then out = {earned, spent, damage: [[stage, n]] of every Shade of LR, covered: [[day, task, number of hits]] of every strike row}.
- **packs-laws.json**: in {a, b, c}, out {ab, abc}, all SYNC. Test a+b = b+a = ab, (a+b)+c = a+(b+c) = abc, a+a = a.
- **packs-steps.json, packs-count.json, packs-gear.json**: {games, steps, out, ask}. `games` = named start games. Every step names its input games and `to`, the name of its result; the expected result is `out[to]`.
  Take the inputs of a step from `games` and `out`, not from your own result, so one mistake shows once. A step must not change its input. A game with `v` 1 goes only into the step `up`.
- **packs-small.json**: `do` parse: in {game}, out {result}. `do` newGame: in {now, zone, dev, gameId}, out {canon: text, started}. started false = no key `lantern` in a backup, which stays byte for byte as before.

Steps (`op`): up {game}. merge {own, other, mode}, `both` true = swapped gives the same. install {game, id, version, title, author, content, now}. uninstall, activate, forget {game, id, now}.
restart {game, id, now, dev}. replace {own: name or null, copy, now, newId}: newId = the new gameId, used only when own is null. raise {own, remote}.
join = the sync step of 2.7 without the network: {own, known, pending, remote, marks} -> game, and the notes after it are knownAfter and pendingAfter.
count {game, ctx, report}: ctx and report as above, but `stages` and `finds` are those of the active story's book, both null = no active story or no book on this device. Count the result again with the same ctx: nothing may change.
pick {game, item, now, books}: takes `item` (bare id) from the first waiting pick.

`ask` = [{fn, game: name, args, is, books?}]: questions to a game in `games` or `out`; `is` = the answer. `books` = ids of the packs whose book is on this device; the books stand in `books` of packs-gear.json, the one of LR is the app's own.
- earned, spent (all packs), balance; damage [pack, stage] (live); covered [day, task]; hits [day, task]; activeNow = the active story in effect or "".
- top [key], pack [pack, key], story [pack, key]: the value of that key. sameBut [other game, path]: both games are the same except the value at that path.
- worn = refs in the order hand, off, head, cloak, "" = empty. gearBonus [virtue]. offer [pack, stage] = bare ids. waitingPick = [pack, stage, offer] or null. canPlay [pack] = ok, off, noFiles or update.
