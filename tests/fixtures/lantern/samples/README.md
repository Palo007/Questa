# Sample story packages (CONTRACT-PACKAGES.md 6.2)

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
