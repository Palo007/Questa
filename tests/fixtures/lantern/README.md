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
