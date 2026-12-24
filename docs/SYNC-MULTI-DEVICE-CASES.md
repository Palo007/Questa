# SYNC-MULTI-DEVICE-CASES.md

**Single- and Multi-Device Use-Case / Edge-Case Map for Questa Sync**

Generated as part of `sync-eventlog-hardening-v2` (T5/C4). All `file:line` citations verified against the codebase at time of writing.

---

## 1. Device Model & Identity

| # | Scenario | Current Behavior (`file:line`) | Risk | Gap | Status |
|---|----------|-------------------------------|------|-----|--------|
| 1.1 | Device identity (`deviceId`) stored in localStorage `questa.sync.v1` | `sync.js:59-67` (`syncDeviceId`) | If localStorage wiped, new `deviceId` minted; old device's month files become "other device" files | Identity survival matrix (see 1.3) | Documented |
| 1.2 | Per-device month files in Dropbox: `<deviceId>-<YYYYMM>.json` | `sync.js:1765` (`dbxUploadText` path) | Single-writer assumption; no rev handshake | No concurrency protocol | Documented |
| 1.3 | **Identity-survival matrix (K2)** — localStorage intact + IDB lost = own-file skip blocks recovery (C1 applies); localStorage wiped = new id, old files import via normal path, C1 is no-op | `sync.js:59-67`, `sync.js:1826` | Partial gap leaves non-empty store, so emptiness test never notices | C1 (push shrink guard) addresses the ratchet; recovery pull deferred | Documented |
| 1.4 | Dropbox conflict copies `" (1)"` deliberately unparsed | `sync.js:1605-1616` (`evtParseFileName`) | Browser/OS download-collision pattern, not Dropbox's `(conflicted copy)` | Unparsed files silently skipped | Documented |

---

## 2. Single-Device Flows

| # | Scenario | Current Behavior (`file:line`) | Risk | Gap | Status |
|---|----------|-------------------------------|------|-----|--------|
| 2.1 | Normal save → scheduleSync → syncNow → push+pull | `sync.js:1928-1933`, `sync.js:1014` | — | — | Working |
| 2.2 | Reconnect after offline (online/visibilitychange) | `sync.js:2087-2091` | — | — | Working |
| 2.3 | Restore from backup (snapshot) | `app.js:5970-6002` | `clearAllEvents` + `bulkAddEvents` used to destroy local events not in backup (fixed by union-insert) | Fixed in T3 (honest reporting) | Fixed |
| 2.4 | Boot recovery (NEW, T1) — once per 24h, `includeOwn` pull | `sync.js:2092` (2s boot sync), `sync.js:4000` (4s recovery hook) | Push runs before recovery (N1); purge race (M4) | Push-block ordering gate added; `_evtPurgeInFlight` flag | Fixed |
| 2.5 | Force push (state only) | `sync.js:1975-2000` (`confirmForcePush`) | Only pushes state, not events | Event force-push added in T1 (`syncEventsForcePush`) | Fixed |
| 2.6 | Force pull (state + events) | `sync.js:1253-1274` (`_syncForcePullAttempt`) | Passes `force:true` only; now also `includeOwn:true` (R2) | — | Fixed |
| 2.7 | Reset local (disconnect + clear) | `sync.js:188-194` (`syncHandleRedirect`) | Deletes own month files via `syncEventsDeleteDevice` | Purge race with recovery (M4) | Documented |

---

## 3. Multi-Device Flows

| # | Scenario | Current Behavior (`file:line`) | Risk | Gap | Status |
|---|----------|-------------------------------|------|-----|--------|
| 3.1 | 2 devices, same account, simultaneous edits | `sync.js:681` (`mergeCollection`), `sync.js:905` (`merge`) | Recency guard (`_ua`/`_ca`) with 120s skew clamp | Skew clamp bypassed at 8 sites (P10a) | Backlog |
| 3.2 | N devices, same account | Same as 3.1 | — | — | Working |
| 3.3 | Device replacement (old device reset, new device added) | `sync.js:1901-1908` (`syncEventsDeleteDevice`) | Old device's files deleted; new device gets new `deviceId` | — | Working |
| 3.4 | Device deletion/reset | `sync.js:188-194` | `pendingPurgeDev` stashed; on reconnect, own files deleted | Recovery could race purge (M4) | `_evtPurgeInFlight` flag added |
| 3.5 | Timezone/day-stamp travel | `sync.js:1672` (`evtMonthOlderThan`), `app.js:1403` (`runCron`) | Day-stamp based on local calendar day | Cross-TZ day boundaries can cause missed resets | Documented |
| 3.6 | Shared `deviceId` (two devices, same id) | `sync.js:1749-1765` | Both `mode:overwrite` same `<dev>-<YYYYMM>.json`; last writer wins | No detection/handling | Backlog |

---

## 4. Edge-Case Table (≥15 rows)

| # | Scenario | Current Behavior (`file:line`) | Risk | Gap | Status |
|---|----------|-------------------------------|------|-----|--------|
| 4.1 | Own-file skip in pull | `sync.js:1826` (`parsed.dev === myDev`) | Blocks recovery of own events if local store truncated | C1 (push shrink guard) addresses ratchet; recovery pull deferred | Documented |
| 4.2 | `evtIncomingFilter` own-reject | `sync.js:1662` (`if(r.dev === myDev) return;`) | Same as 4.1 | — | Documented |
| 4.3 | Age-gate clock skew | `sync.js:1663` (`nowMs - r.ts > ageLimitMs`) | Device clock wildly wrong → age gate rejects everything | Recovery silently does nothing; manual force-pull fallback | Documented |
| 4.4 | ~18-month hard limit | `sync.js:1802` (fallback), `sync.js:1672` (`evtMonthOlderThan`) | Events older than ~18 months never synced | By design; documented in C4 | Documented |
| 4.5 | **2026-07-28 UPLOAD gap** — events never reached Dropbox, unrecoverable, cause unknown | `tools/reconstruct_events_jul28.md:9-16` | **Explicitly NOT fixed by T1** — upload-side loss | Tracked in `.omo/plans/sync-event-push-gap.md` | **NOT FIXED** |
| 4.6 | Dropbox `" (1)"` unparsed | `sync.js:1605-1616` | Conflict copies silently skipped | Browser/OS pattern, not Dropbox's | Documented |
| 4.7 | Shared-deviceId race | `sync.js:1749-1765` | Two devices, same id, both overwrite same file; last writer wins | No detection | Backlog |
| 4.8 | `uid` index `{unique:false}` | `app.js:802` | Dedup is pre-insert only; duplicates from lost race never repaired | Backlog row in C4 | Backlog |
| 4.9 | `conflictResolved` log volume | `sync.js:778, 986, 996, 999` | One entry per merge invocation; re-invoked by `_pushWithConflictRetry` | T4 throttles to one per (kind, entityId) per round | **Fixed by T4** |
| 4.10 | Window-floor clamp (incl. `snap==='all'`) | `app.js:2533-2534` | Feed clamped to earliest task date; "All" range still clamped | T2 adds `noFloor` to `anWindow` | **Fixed by T2** |
| 4.11 | `bulkAddEvents` false success (incl. outer catch) | `app.js:1229-1231` | Returns bare number on all 4 failure paths; callers show false success | T3 returns `{added, failed, aborted}` on all paths | **Fixed by T3** |
| 4.12 | Tokenized export schema 2 | `app.js:1213` (`buildBackupFile`), `tools/join_exports.py` | Schema 2 envelope with tokenization; `join_exports.py` detokenizes to schema 1 | Untouched this round | Documented |
| 4.13 | 60s pull throttle | `sync.js:1790` (`EVT_PULL_MIN_INTERVAL_MS`) | Pulls throttled to 60s; `force:true` bypasses | — | Working |
| 4.14 | Rev-cache wedging | `sync.js:1803-1815` | Stale/corrupt rev pins file out of pull forever | Full re-scan every 7 days ignores rev cache (self-heals) | Working |
| 4.15 | `resetEverything` deletes own files + `pendingPurgeDev` vs recovery ordering | `app.js:5287-5305` → `sync.js:188-192` → `sync.js:1901-1908` | Recovery could re-download files mid-deletion (M4) | `_evtPurgeInFlight` flag added in T1 | **Fixed** |
| 4.16 | Push-after-reimport idempotence | `sync.js:1765`, commit `b3371bb` | Re-imported own events re-push next cycle, idempotent | — | Working |
| 4.17 | Upload watermark poisoning (P1) | `sync.js:1766-1768` | Wrong-clock event pins `evtLastUploadTs` in future; upload stops silently | T0 clamps watermark, self-heals at boot, adds 24h full re-push | **Fixed by T0** |
| 4.18 | Sub-watermark invisibility (P2) | `sync.js:1756` (`from: since + 1`) | Events below watermark never uploadable; no push-side full re-scan | T0 adds 24h full re-push mirroring pull side | **Fixed by T0** |
| 4.19 | Two-store durability split (P3) | `sync.js:45-57` (localStorage) vs `app.js:795-810` (IDB) | `deviceId`, watermark, rev cache, refresh token in localStorage; events in IDB | Four roll-back combos possible; C1's baseline read is load-bearing | Documented |
| 4.20 | Count-vs-content loss detector (P4) | C1 design (count comparison only) | Equal counts hide equal-sized swaps (5 lost, 5 gained) | T1 stores sorted-uid hash beside count | **Fixed by T1** |
| 4.21 | Device-relative conflict labels (P5) | `sync.js:778/986/996/999` → `app.js:3833` | `winner:'local'|'remote'` reads as opposite on other devices | T4/T7: entries carry `winnerDev`/`loserDev`/`reason`; renderer resolves relative to reading device | **Fixed by T4/T7** |
| 4.22 | Same conflict logged twice (P6) | Both devices merge independently | Mirror-image labels; feed appears to contradict itself | T4: emit only from device where `authorDev === winnerDev` | **Fixed by T4** |
| 4.23 | Conflict entries from pure merge for discarded outcomes (P7) | `sync.js:1134-1162` (`_pushWithConflictRetry` re-merges) | Log records decisions that were discarded | T4: `merge()` returns decisions; caller emits once after commit | **Fixed by T4** |
| 4.24 | `conflictResolved` classified as feed noise (P8) | `app.js:3568` (`isFeedNoise`), `app.js:3635` (`hideSyncDiag`) | Hidden when `hideSyncDiag` on; default value of `hideSyncDiag` is `true` | T7: separate `hideConflictDecisions` default `false` | **Fixed by T7** |
| 4.25 | No per-device event sequence (P9) | `app.js:825-827` (record shape) | Gaps undetectable by construction; every loss silent | Highest-value G2 item for next round | Backlog |
| 4.26 | Merge skew clamp bypassed at 8 sites (P10a) — **CLOSED by F1 (`f952f7a`, 2026-08-19)**, re-verified K5 2026-09-11 | Clamped, by symbol: `resolveDailyConflict` `sync.js:590`; `mergeChecklist` text/done tiebreaks `sync.js:680`/`:691` (operands minted `:669`); `mergeCollection` both-changed `sync.js:958`; char F6 tiebreak `sync.js:1471`. Raw **by design**: `mergeChecklist`'s `Math.max(lt, rt)` `sync.js:693` (failure mode at `:663-668`) and the survivor-vs-deletion test `sync.js:707-711` ("Site 1 of 4") | Device stuck in future wins every conflict | K5 D13: **zero accidental bypasses remain.** All five `_clampFuture` call sites were introduced by `f952f7a` per `git log -S`; `_uaRaw` (K1) came later in `2e346ac`, so **K1 is orthogonal** — it hardened the deliberately-raw sites, it did not add clamps. The two raw sites are the inverted-polarity class governed by D2/D5, **not** bypasses. Do not re-audit the 8. Evidence: `.omo/evidence/K5-sync-backlog/cycle-1-findings.md` §1 | **CLOSED** |
| 4.27 | Subtask deletion inferred from absence (P10b) | `sync.js:593-671`, `app.js:132` (`delMark`) | `tombstoneMap` never given to `mergeChecklist`; `touchedAt===0` dropped | `.omo/plans/merge-hardening-v1.md` | Backlog |
| 4.28 | Char merges as whole-object LWW (P10c) — **FIXED by K3 (2026-09-11)** | `sync.js:1209` (`_charAccumulate`), applied at `sync.js:1414` (`char:`) | Two devices earning xp/gold offline lost one side's rewards | Total xp / gold / mp now accumulate three-way on top of the LWW winner; `lvl`+`xp` re-derived from the total; idempotent across the conflict-retry path because the last remote merged in becomes the base at once (`_syncMergeIn`; since 2026-12-23 `char.abs` and `cAbs` are only written for older versions, not read; tests: `tests/sync-totals.test.js`). Stands down to the old LWW when base is missing/empty, a side is non-canonical, or a device id is absent. Habit `cUp`/`cDown` accumulate too (`sync.js:1271`). `hp`/`maxHp`/`name`/`face`/`cls`/`streak` deliberately stay LWW. Design + rejected event-log replay: `.omo/plans/K3-earnings-design.md`. Tests: `tests/earnings-accumulate.test.js` | **FIXED** |
| 4.29 | Rev cache written only after successful insert (P11) | `sync.js:1867` | Corrupt payloads go to `evtBadRevs` sentinel | Confirmed sound | Documented |
| 4.30 | `evtBadRevs` never pins a file (P11) | `sync.js:1869-1875` | Slower retry, never pins | Confirmed sound | Documented |
| 4.31 | 7-day full re-scan self-heals cache skips (P11) | `sync.js:1813-1815` + `1890-1891` | Ignores rev cache once in 7 days | Confirmed sound | Documented |
| 4.32 | `navigator.storage.persist()` requested (P11) | `app.js:6163` | — | Confirmed sound | Documented |
| 4.33 | Char deviceId tiebreak fired when it must not (K4) — **FIXED 2026-09-11** | `sync.js:1471` (`_lUa`/`_rUa` hoist), `sync.js:1489` (gated tiebreak) | The both-changed char arm tested only "remote is strictly newer" and then fell straight into the deviceId tiebreak, so the tiebreak also fired when **local** was strictly newer. Each device adopted the other's `name`/`face`/`cls`/`hp`/`maxHp`/`id`/`updatedAt` and the pair swapped them on every sync round, forever. `hp` is the non-cosmetic one: a damaged device kept having its HP restored by a peer that took no damage. Post-K3 this was scalar-only — `xp`/`gold`/`mp` already converged via `_charAccumulate`. | Gated on an exact clamped tie (`_lUa === _rUa`), matching the three other tiebreak sites (`resolveDailyConflict` `sync.js:596`, `mergeCollection` non-daily arm `sync.js:962`, `mergeDevices` `sync.js:1109`). Local-strictly-newer now falls through to the local return, the exact mirror of the strictly-newer-remote branch. Both operands are clamped **once** and reused, because `_futureCeil()` is `Date.now()`-derived and two calls can disagree across a tick. No new clamp introduced (both were already clamped by F1). The conflict-log `reason` at the fall-through is now conditional, since two paths reach it. All four char guards unchanged: `untouched()`, the died-character carve-out, the deliberately unclamped one-sided branch, and the tiebreak itself. Tests: `tests/char-tiebreak-convergence.test.js` | **FIXED** |
| 4.34 | Cross-timezone daily echo un-completed a still-current daily (K5) — **FIXED 2026-09-11** | `_isCronEchoReset()`, used for `localChanged` / `remoteChanged` in `mergeCollection` | `normalizeDailyResets` builds `Object.assign({}, t, {done:false})`: it **keeps `doneAt`** and **never bumps `updatedAt`**. A device in a later timezone crossed local midnight first, reset the daily, and uploaded a record differing from base by the `done` flag alone. On a device whose own day had **not** rolled over, `localChanged` was false and `remoteChanged` true, so the one-sided branch fired; GUARD 1 only rescues local when `_uaRaw(l) > _uaRaw(r)`, and the echo carries the **same** `updatedAt`, so it slipped through. A completion the user really made today was erased, along with every subtask tick, and the XP/gold already granted was not re-granted. K1 fixed the sibling case (a remote `lastCron` in this device's future) in `mergedLastCron`; the echo arrives on the record itself and never reaches that rule. | Since 2026-12-24 (F4) the echo counts as **no change** of the other device, so a local edit made meanwhile keeps the earlier subtask ticks too (before, GUARD 2 covered only the one-sided case). It is an echo when all of: either side is a `daily`; `l.done === true && r.done === false`; `_uaRaw(l) === _uaRaw(r)`; `r.doneAt` is present; and `doneDayOf(r) >= dayStampOf(Date.now())`. A deliberate un-tick is a different shape — `uncompleteDaily`/`uncompleteTodo` (`app.js:1818-1821`, `1829-1831`) **both** `delete t.doneAt` **and** bump `updatedAt` — so a real retraction still wins. **No F4 checklist splice** on this path: `normalizeDailyResets` clears the entire checklist when it resets, so the remote side is all-false by construction and splicing it would re-clear the ticks the guard exists to save. Inverted polarity — a false destroys local data — so every operand reads RAW and the day test is `>=`; **no new clamp site**, D5 untouched. Convergence holds: the device that *has* crossed midnight still resets (K5-F). No schema change; D11 re-run only. Tests: `tests/daily-crosstz-echo-k5.test.js` (K5-A/B `[K5-NEW]`, K5-C/D/E/F `[GUARD]`) | **FIXED** |

---

## 5. Known-Incidents Chronology

| # | Incident | Description | Root Cause | Status |
|---|----------|-------------|------------|--------|
| 5.1 | 2026-07-28 event-log gap (20 events missing) | Upload-side loss; events never recorded on investigated device; arrived as merged state | Unknown; device that performed completions unidentified (`mrg0grhu3mozs` leads by elimination) | Tracked in `.omo/plans/sync-event-push-gap.md` |
| 5.2 | 2026-07-29 event-feed-empty-pages | Feed showed empty pages due to window-floor clamp in "All" range | `anWindow` clamp at `app.js:2533-2534` applied before `snap==='all'` assignment | Fixed by T2 (`noFloor` bypasses both floors) |
| 5.3 | 2026-07-29 auto-backup tiers dead | `_bkNextBoundary` broken; no snapshots captured | Fixed in commit `798aa4c` | Fixed |
| 5.4 | 2026-07-12 sync-architect review verdict | Incremental, verified behavior stays; no structural merge rework | Respected as guardrail this round | Documented |

---

## 6. Future Recommendations (Backlog — NOT this plan)

| # | Recommendation | Related Plan |
|---|----------------|--------------|
| 6.1 | Upload-side gap investigation (which device lost 2026-07-28 events and why) | `.omo/plans/sync-event-push-gap.md` |
| 6.2 | Duplicate-uid repair / add `unique` constraint to `uid` index | Backlog row in C4 |
| 6.3 | Shared-deviceId handling (detect/prevent two devices with same id) | Backlog row in C4 |
| 6.4 | Event tombstone (to support own-event deletion without resurrection) | Gates T1-DEFERRED (N2) |
| 6.5 | Per-device event sequence number (detect gaps) | P9 — highest-value G2 item for next round |
| 6.6 | Merge-engine fixes: ~~skew clamp at all sites~~, subtask tombstones, ~~char per-field merge~~ — **char per-field merge SHIPPED in K3 (2026-09-11)**, see row 4.28; **skew clamp CLOSED by F1 (`f952f7a`, 2026-08-19)**, see row 4.26 and K5 D13. Still open here: subtask tombstones, and a three-way `charHistory` (K3 changed only its day bucket from UTC to local — `Math.max` per key means a decrease, e.g. spent gold or a death loss, still cannot propagate into the history series) | `.omo/plans/merge-hardening-v1.md`, `.omo/plans/K3-earnings-design.md` |
| 6.7 | Store `evtFileCounts` in IndexedDB alongside events (mitigate P3 two-store split) | P3 mitigation |
| 6.8 | Rev handshake on upload (replace `mode:overwrite` with conditional write) | Larger design; not this round |

---

## 7. Citation Spot-Check Log (5 random citations)

| # | Citation | Resolved Snippet |
|---|----------|------------------|
| 1 | `sync.js:1826` | `if(parsed.dev === myDev){ _qDiagPush('evtPullSkip', { name: ent.name, reason: 'ownDevice' }); continue; }` |
| 2 | `app.js:2533-2534` | `if(p.snap==='all'){ from=mn; to=now; } if(from<mn) from=mn;` |
| 3 | `sync.js:1766-1768` | `recs.forEach(e => { if(e.ts > maxTs) maxTs = e.ts; }); syncCfgSave({ evtLastUploadTs: maxTs });` |
| 4 | `sync.js:778` | `logEvent({kind:'conflictResolved', taskType:(winner&&winner.type)||'task', taskId:id, taskTitle:(winner&&winner.title)||'', winner:(winner===l)?'local':'remote', loser:(winner===l)?'remote':'local'});` |
| 5 | `app.js:3833` | `desc = 'Sync conflict resolved · ' + _ct + ' · kept ' + (e.winner === 'remote' ? 'remote' : 'local');` |

---

*End of SYNC-MULTI-DEVICE-CASES.md*