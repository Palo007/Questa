// Questa app logic — extracted from index.html on 2026-06-24 18:48
// APP_VERSION is stamped on every edit; it is shown at the bottom of Settings. It must equal sw.js VERSION.
const APP_VERSION = "v2026.12.30-0951";
// Global diagnostic error ring buffer (2026-07-12): mobile has no console, so
// capture uncaught errors + promise rejections into a bounded buffer that the
// full diagnostic export (questaFullDiagnostic) includes. Last 50 only.
if(typeof window!=="undefined"){
  window.__qDiag = window.__qDiag || { errors: [] };
  var _qDiagPush = function(kind, data){ try{ window.__qDiag.errors.push(Object.assign({t:Date.now(), kind:kind}, data)); if(window.__qDiag.errors.length>50) window.__qDiag.errors.shift(); }catch(e){} };
  window.addEventListener("error", function(e){ _qDiagPush("error", {message:e.message, src:e.filename, line:e.lineno, col:e.colno, stack:(e.error&&e.error.stack)||null}); });
  window.addEventListener("unhandledrejection", function(e){ _qDiagPush("unhandledrejection", {reason:(e.reason&&(e.reason.stack||e.reason.message))||String(e.reason)}); });
}

/* APP_TEXT */
// The wording of the app. The English sentence in the code is the key of its translation in app-text/LL.json (the same
// file as in the Android app); without one the English is shown. A value of that file is a text, or {one, few, other} by
// the number {n}. One English word that needs two translations gets a context: tr("difficulty|Log") shows "Log".
// Anything that is saved, synced, exported, logged or compared stays English: never tr() there. A table that is built
// when the page loads holds trKey("...") and goes through tr() where it is shown: the translation comes a moment later.
// Values and texts are plain text: esc() them where they go into HTML.
const APP_LANG_KEY = "questa.storyLang.v1";   // this device only; also the language of the stories (lantern-ui.js)
const APP_LANGS = ["sk"];   // each has its app-text/LL.json, also in sw.js
let _appWords = null, _appLangChoice = null;
function appLangChoice(){
  if(_appLangChoice === null){
    try{ _appLangChoice = localStorage.getItem(APP_LANG_KEY) || ""; }catch(_){ _appLangChoice = ""; }
    if(!/^([a-z]{2})?$/.test(_appLangChoice)) _appLangChoice = "";
  }
  return _appLangChoice;
}
function _appLangDevice(){
  const n = typeof navigator === "undefined" ? {} : navigator;
  return (n.languages && n.languages.length ? Array.from(n.languages) : n.language ? [n.language] : []).map(l => String(l).replace(/_/g, "-"));
}
function _appLangOf(locale){ return locale.split("-")[0].toLowerCase(); }
function _appLangWanted(){
  const has = ["en"].concat(APP_LANGS), choice = appLangChoice();
  return has.includes(choice) ? choice : _appLangDevice().map(_appLangOf).find(l => has.includes(l)) || "en";
}
function appLang(){ return _appWords ? _appWords.lang : "en"; }
// For dates and numbers: undefined = as the device, unless the user chose a language; then the device's own kind of it (en-GB).
function appLocale(){
  const c = appLangChoice();
  return c === "en" || APP_LANGS.includes(c) ? _appLangDevice().find(l => _appLangOf(l) === c) || c : undefined;
}
function trKey(text){ return text; }
function _appSentence(one, other, values){
  const n = values.n, count = "count" in values ? values.count : n, entry = _appWords && _appWords.texts.get(other);
  let text = entry || (count === 1 ? one : other).replace(/^[a-z][a-z ]*\|/, "");
  if(typeof text !== "string") text = text[count === 1 ? "one" : count >= 2 && count <= 4 && count % 1 === 0 ? "few" : "other"] || text.other;
  return text.replace(/\{([^{}]+)\}/g, (all, name) => Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : all);
}
function tr(text, values){ return _appSentence(text, text, values || {}); }
// one, other: the English for 1 and for other numbers. {n} is the number; when it is shown in another way, count is it.
function trn(one, other, values){ return _appSentence(one, other, typeof values === "number" ? { n: values } : values); }
// index.html: data-tr = its text is a key, or the key is its value; data-tr-attr="title,placeholder" = these attributes are.
function _appStaticTexts(){
  if(typeof document === "undefined" || !document.querySelectorAll) return;
  if(document.documentElement) document.documentElement.lang = appLang();
  document.querySelectorAll("[data-tr],[data-tr-attr]").forEach(el => {
    const en = el._trEnglish || (el._trEnglish = { text: el.getAttribute("data-tr") || el.textContent.trim(), attrs: {} });
    if(el.hasAttribute("data-tr")) el.textContent = tr(en.text);
    (el.getAttribute("data-tr-attr") || "").split(",").filter(Boolean).forEach(a => {
      if(!(a in en.attrs)) en.attrs[a] = el.getAttribute(a) || "";
      el.setAttribute(a, tr(en.attrs[a]));
    });
  });
}
function _loadAppWords(){
  const lang = _appLangWanted();
  if(lang === appLang()) return Promise.resolve(false);
  const load = lang === "en" ? Promise.resolve(null)
    : fetch("app-text/" + lang + ".json").then(r => { if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  return load.then(got => {
    if(lang !== _appLangWanted()) return false;   // chosen anew meanwhile
    _appWords = got ? { lang: lang, texts: new Map(Object.entries(got.texts)) } : null;
    _appStaticTexts();
    return true;
  }).catch(e => { console.warn("app texts", e); return false; });
}
function setAppLang(code){
  _appLangChoice = code;
  try{ localStorage.setItem(APP_LANG_KEY, code); }catch(_){ /* it lasts until the app is closed */ }
  if(typeof LanternUI !== "undefined" && LanternUI.choose) LanternUI.choose(code);
  return _loadAppWords().then(() => { if(typeof render === "function") render(); });
}
// The first texts: the page stays hidden for a moment instead of showing English first.
if(typeof document !== "undefined" && typeof fetch === "function" && _appLangWanted() !== "en"){
  const page = document.documentElement, show = () => { if(page) page.style.visibility = ""; };
  if(page) page.style.visibility = "hidden";
  setTimeout(show, 1500);
  _loadAppWords().then(did => { try{ if(did && typeof render === "function") render(); }finally{ show(); } }).catch(e => console.warn("app texts", e));
}
/* END_APP_TEXT */

// Long-press delay (ms) before a stationary touch on a card is treated as a drag
// pickup rather than a scroll. Configurable in Settings (S.prefs.dragDelay), default 100.
// KEEP IT SMALL. Research + this project's own history show Chrome Android commits the
// touch stream to a SCROLL during a long stationary hold, BEFORE the timer fires; once
// committed, touchmove is non-cancelable and the card freezes lifted while the page
// scrolls. A short window (~200) beats that commit; raising it (e.g. 1000) makes the
// freeze MORE likely, not less. The setting exists so it can be tuned on a real device.
const DRAG_DELAY_DEFAULT = 200;
// One dialog for questions and notices: a new one answers the open one first (a question with no).
let _closeDialog = null;
function confirmDialog(title, text, yes, no, lang) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('confirmOverlay');
    const titleEl = document.getElementById('confirmTitle');
    const textEl = document.getElementById('confirmText');
    const yesBtn = document.getElementById('confirmYesBtn');
    const noBtn = document.getElementById('confirmNoBtn');
    if (!overlay || !titleEl || !textEl || !yesBtn || !noBtn) {
      // 2026-09-18: FAIL CLOSED. This gate fronts resetEverything(), confirmRestore(),
      // doImport() and republishImportedEvents(). Resolving true meant "the user said
      // yes" whenever the dialog markup was missing — e.g. a new app.js served against
      // a cached older index.html — so those destructive paths ran with no prompt.
      resolve(false);
      return;
    }

    if(_closeDialog) _closeDialog();
    titleEl.textContent = title || tr('Are you sure?');
    textEl.textContent = text || '';
    noBtn.style.display = ''; // Show cancel button
    yesBtn.textContent = yes || tr('Yes');
    noBtn.textContent = no || tr('Cancel');
    overlay.lang = lang || appLang();   // of a question of the story screens
    overlay.classList.add('show');
    try{ noBtn.focus(); }catch(e){}   // keys must not reach the field behind the question

    const cleanUp = (result) => {
      _closeDialog = null;
      overlay.classList.remove('show');
      yesBtn.onclick = null;
      noBtn.onclick = null;
      resolve(result);
    };

    yesBtn.onclick = () => cleanUp(true);
    noBtn.onclick = () => cleanUp(false);
    _closeDialog = () => cleanUp(false);
  });
}

function alertDialog(title, text, html) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('confirmOverlay');
    const titleEl = document.getElementById('confirmTitle');
    const textEl = document.getElementById('confirmText');
    const yesBtn = document.getElementById('confirmYesBtn');
    const noBtn = document.getElementById('confirmNoBtn');
    if (!overlay || !titleEl || !textEl || !yesBtn || !noBtn) {
      // Fallback if DOM not ready or elements missing
      resolve();
      return;
    }

    if(_closeDialog) _closeDialog();
    titleEl.textContent = title || tr('Info');
    // If an HTML body was provided (e.g. a structured import summary), render it
    // as markup; otherwise fall back to the safe plain-text path.
    if (html) { textEl.innerHTML = html; }
    else { textEl.textContent = text || ''; }
    noBtn.style.display = 'none'; // Hide cancel button
    yesBtn.textContent = tr('OK');
    overlay.lang = appLang();
    overlay.classList.add('show');
    try{ yesBtn.focus(); }catch(e){}   // keys must not reach the field behind the notice

    const cleanUp = () => {
      _closeDialog = null;
      overlay.classList.remove('show');
      noBtn.style.display = ''; // Restore default display
      yesBtn.textContent = tr('Yes');
      yesBtn.onclick = null;
      resolve();
    };

    yesBtn.onclick = _closeDialog = cleanUp;
  });
}
function longPressMs(){
  // 2026-09-18: actually honour the Settings slider. This returned a hard 200, so
  // S.prefs.dragDelay was stored, migrated, clamped and synced to other devices
  // while changing nothing. Clamp matches migrate()'s own 100-300 range.
  var d = (S && S.prefs && S.prefs.dragDelay != null) ? Number(S.prefs.dragDelay) : NaN;
  return isFinite(d) ? Math.min(300, Math.max(100, d)) : DRAG_DELAY_DEFAULT;
}
// repeat index 0=Sun..6=Sat (matches JS getDay() AND the [Su,M,T,W,Th,F,Sa] array)
function isDailyDueOn(t, dow){ return !t.repeat || !!t.repeat[dow]; }
function isDailyDueToday(t){ return isDailyDueOn(t, new Date().getDay()); }
const DOW_LABELS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
function nextDueWeekday(t){
  if(!t.repeat) return null;              // legacy daily: due every day, no pill
  const today=new Date().getDay();
  for(let i=1;i<7;i++){ const d=(today+i)%7; if(t.repeat[d]) return DOW_LABELS[d]; }
  return 'Never';                         // repeat all-false -> never due
}
const STORE_KEY = "questa.save.v1";
function freshState(){
  return {
    version:1,
    char:{ name:"Adventurer", face:"🧙", cls:"Warrior",
           lvl:1, xp:0, hp:50, maxHp:50, mp:0, gold:0 },
    tasks:[], rewards:[], tags:[], devices:[],
    lastCron: dayStamp(new Date()),
    history:[], charHistory:[],
    monthlyBackups: [],
    deletions: [],
    prefs:{ width:480, notesLines:3, lastTab:'habits', haptics:true, cardThick:0, saveBtnTop:false, autoBackupEnabled:{fourHour:false,daily:false,weekly:false,monthly:false}, hideConflictDecisions:false, hideSyncDiag:true, showStreaks:true }
  };
}
// F7 (2026-08-18): the SINGLE future-skew tolerance for the whole app. sync.js's
// MAX_FUTURE_SKEW_MS derives from this constant (app.js loads first and sync.js cannot
// be read from here, so the dependency runs this way round -- the same cross-file
// pattern EVENT_AGE_LIMIT_MS already uses). Before this, ratchetHlc tolerated a full
// hour while the merge clamp tolerated 2 minutes: a remote stamp between the two lost
// every arbitration yet still ratcheted the local clock and persisted to S.__hlcLast,
// and because the clamp measures against the ratcheted clock the error compounded.
// Accepting a value for the clock while rejecting it for merging is incoherent.
const HLC_RATCHET_TOLERANCE_MS = 120000; // future-skew tolerance; sync.js MAX_FUTURE_SKEW_MS derives from this
var lastIssued = 0;
let LOAD_FAILED = null;   // {key, error} when the stored state could not be read; load() sets it
let S = load();
lastIssued = (S && S.__hlcLast) || 0;
// K2: the poison is restored from S.__hlcLast; _hlcHeal() runs at the end of this file (F18:
// here its event was never stored, the database code is further down).
// K2 (2026-09-11): now() HEALS a poisoned clock. `lastIssued` used to move only
// forward, and it is persisted to S.__hlcLast, so ONE forward clock excursion (manual
// change, bad NTP, dual boot, dead RTC) pinned it in the future FOREVER -- surviving
// both the clock correction and a reboot. Every stamp this device minted afterwards
// read as 0 on every peer (sync.js _ua/_ca/_clampFuture zero anything past
// physical+120s), so the device was silently demoted to read-only in every conflict,
// with no UI signal, and only "Reset everything" cleared it.
// Detection is a proof, not a heuristic: above Date.now() + HLC_RATCHET_TOLERANCE_MS
// NO device in the fleet will honour the value -- ratchetHlc below refuses it, and
// sync.js's MAX_FUTURE_SKEW_MS derives from this same constant. There is no ordering
// authority left in it to preserve.
// The DROP is safe for that same reason, and only because of it: every value it
// discards reads as 0 everywhere INCLUDING on this device (as of K2 sync.js's
// _futureCeil is the PHYSICAL clock, not this HLC), so no already-issued stamp can
// out-compete the new lower one. The two halves must stay together -- see
// .omo/plans/K2-hlc-future-lock.md.
// The ratchet band (p < lastIssued <= p + tolerance) is deliberately UNTOUCHED: that
// is a legitimate peer inside tolerance, and this device must still out-stamp it.
// Factored out of now() so it has ONE copy and can be unit-tested on its own return
// value rather than only through a caller (AGENTS.md §4 corollary), and so boot can
// run it too: the poison arrives from S.__hlcLast, and healing it there means
// hlcSkewMs() is honest on the very first render instead of staying stale until the
// user's next edit. Returns true iff it actually healed.
// Tests: tests/hlc-future-lock.test.js (K2-B, K2-E, K2-F).
function _hlcHeal(){ var p=Date.now(); if(!(lastIssued > p + HLC_RATCHET_TOLERANCE_MS)) return false; var _was=lastIssued; lastIssued=p; try{ if(S) S.__hlcLast=lastIssued; }catch(e){} try{ logEvent({kind:'hlcReset', was:_was, to:p, driftMs:_was-p}); }catch(e){} return true; }
// How far this device's clock is AHEAD of wall time, in ms. Above
// HLC_RATCHET_TOLERANCE_MS no peer honours our stamps; that is what Settings warns on.
function hlcSkewMs(){ return lastIssued - Date.now(); }
function now(){ _hlcHeal(); var p=Date.now(); lastIssued=Math.max(p, lastIssued+1); try{ if(S) S.__hlcLast=lastIssued; }catch(e){} return lastIssued; }
function ratchetHlc(maxRemoteTs){ var p=Date.now(); if(maxRemoteTs > p + HLC_RATCHET_TOLERANCE_MS){ try{ logEvent({kind:'clockSkew', remoteTs:maxRemoteTs, localTs:p}); }catch(e){} return; } lastIssued = Math.max(lastIssued, maxRemoteTs); if(S) S.__hlcLast = lastIssued; }
// 2026-09-18 (round 2): a read failure used to be indistinguishable from a first
// run. The catch was empty — no toast, no logEvent, no _qDiagPush, and the raw
// string was not kept anywhere — so a truncated questa.save.v1 (or a migrate()
// throw on a malformed task) silently produced a level-1 character with no tasks,
// and the very next save() wrote that empty state over the recoverable bytes.
// Keep the original blob under a recovery key and make the failure visible.
function load(){
  let raw = null, out = null;
  try{ raw = localStorage.getItem(STORE_KEY); }catch(e){ raw = null; }
  if(raw){
    try{
      const o = JSON.parse(raw);
      if(!o || typeof o !== "object" || Array.isArray(o)) throw new Error("not a saved state");
      out = migrate(o);
      ['tasks','rewards','tags'].forEach(k=>{ if(k in o && _goodRows(o[k]) !== o[k]) throw new Error("damaged " + k); });
    }
    catch(e){
      // One key, so that repeated starts do not fill the storage; other damage replaces it.
      const key = STORE_KEY + ".corrupt.1";
      let kept = false;
      try{ if(localStorage.getItem(key) !== raw) localStorage.setItem(key, raw); kept = true; }catch(_){ /* nothing else we can do */ }
      LOAD_FAILED = { key: kept ? key : null, partial: !!out, error: String((e && e.message) || e) };
      try{ if(typeof _qDiagPush === "function") _qDiagPush('loadFailed', LOAD_FAILED); }catch(_){}
      try{ if(typeof console !== "undefined") console.error("load() failed; stored state kept at " + key, e); }catch(_){}
    }
  }
  return out || freshState();
}
// The list without rows that are no objects; the same list when nothing is wrong with it.
function _goodRows(a){
  if(!Array.isArray(a)) return [];
  const ok = x => !!x && typeof x === "object";
  return a.every(ok) ? a : a.filter(ok);
}
// Tombstone recorder (2026-07-12): deletion is a first-class, syncable fact.
// Every removal of a synced id-keyed entity (task/reward/tag/view/metric)
// records {id, at} in S.deletions so the sync merge can tell a REAL deletion
// apart from an entity merely absent in a stale/partial remote snapshot.
// Without this, mergeCollection could only guess from presence -- the bug that
// silently dropped 500+ day dailies. See sync.js tombstone overlay.
function delMark(id){
  if(id==null) return;
  try{
    if(!Array.isArray(S.deletions)) S.deletions=[];
    const at=now();
    const e=S.deletions.find(d=>d&&d.id===id);
    if(e){ if(at>(Number(e.at)||0)) e.at=at; } else S.deletions.push({id:id, at:at});
  }catch(e){}
}
// F4 (2026-07-11): deterministic id for legacy checklist items that predate
// per-item ids. MUST be pure (no Date.now()/Math.random()) so two devices
// independently backfilling the SAME legacy item converge on the SAME id
// instead of duplicating it at the next merge. Prefixed "lg-" so it can never
// collide with a uid()-generated id (uid() never contains a hyphen: it is
// Date.now().toString(36) concatenated directly with a base36 random suffix).
// Keyed on (taskId, text, occurrence) rather than array index (AMENDMENT
// 2026-07-11, after 452ad25 added subtask drag-reorder) so the id survives a
// pure reorder: occurrence counts same-text duplicates, not position.
function legacySubtaskId(taskId, text, occurrence){
  const s = String(taskId) + '\x1f' + String(text || '') + '\x1f' + String(occurrence);
  let h = 5381;
  for(let i=0;i<s.length;i++){ h = ((h*33) ^ s.charCodeAt(i)) >>> 0; }
  return 'lg-' + h.toString(36);
}
function migrate(s){ const f=freshState();
  const out=Object.assign(f,s,{char:Object.assign(f.char,s.char||{})});
  out.prefs=Object.assign({width:480, notesLines:3, lastTab:'habits', tipDelay:0, haptics:true, cardThick:0, notificationsEnabled:false, saveBtnTop:false, hideSyncDiag:true, hideConflictDecisions:false}, s.prefs||{});
  if(out.prefs.cardPad !== undefined){
    let cp = parseInt(out.prefs.cardPad, 10);
    if(isFinite(cp)){
      out.prefs.cardThick = Math.max(0, cp - 5);
    }
    delete out.prefs.cardPad;
  }
  // Tooltip delay is fixed at Instant; the control was removed, so normalize any saved value.
  out.prefs.tipDelay=0;
  // Card drag delay now lives on a 100-300 ms slider; clamp legacy values into range.
  if(out.prefs.dragDelay!=null){ let d=parseInt(out.prefs.dragDelay,10);
    out.prefs.dragDelay=isFinite(d)?Math.min(300,Math.max(100,d)):DRAG_DELAY_DEFAULT; }
  // SPLIT: events live in IndexedDB, never in localStorage/S. Drop any events
  // array carried in from a legacy save or an import file so it can't bloat the
  // localStorage blob or be mistaken for a live source.
  // Damaged rows are dropped: one null row used to stop the start of the app.
  ['tasks','rewards','tags','devices','deletions','charHistory'].forEach(k=>{ out[k]=_goodRows(out[k]); });
  if(!Array.isArray(out.history)) out.history=[];
  if(!Array.isArray(out.monthlyBackups)) out.monthlyBackups=[];
  if(out.prefs.an) ['views','metrics'].forEach(k=>{ if(out.prefs.an[k]) out.prefs.an[k]=_goodRows(out.prefs.an[k]); });
  if(!Array.isArray(out.prefs.pausedDays)) out.prefs.pausedDays = [];
  delete out.events;
  delete out.lantern;   // the story game has its own store
  delete out._backup;   // describes an imported file, not this state
  // Snapshot markers: no longer used here, kept for older versions that read this state.
  out.prefs.gfs = (out.prefs.gfs && typeof out.prefs.gfs==="object") ? out.prefs.gfs : {daily:0, weekly:0, monthly:0};
  out.prefs.gfs.daily   = Number(out.prefs.gfs.daily)   || 0;
  out.prefs.gfs.weekly  = Number(out.prefs.gfs.weekly)  || 0;
  out.prefs.gfs.monthly = Number(out.prefs.gfs.monthly) || 0;
  // autoBackupEnabled backfill from legacy exportIntervalDays (2026-07-23)
  if(!out.prefs.autoBackupEnabled){
    const _ebd = parseInt(out.prefs.exportIntervalDays, 10);
    const _ab = {fourHour:false, daily:false, weekly:false, monthly:false};
    if(_ebd===1 || _ebd===3) _ab.daily=true;
    else if(_ebd===7) _ab.weekly=true;
    else if(_ebd===14 || _ebd===30) _ab.monthly=true;
    out.prefs.autoBackupEnabled = _ab;
    if(_ebd===14 && !out.prefs.autoBackupMigratedToast){
      out.prefs.autoBackupMigratedToast = true;
      setTimeout(function(){ try{ toast(tr('Auto-backup upgraded to Monthly tier')); }catch(e){} }, 600);
    }
  }
  if(Array.isArray(out.tasks)){ out.tasks.forEach(normalizeTaskReminders); }
  // F4 (2026-07-11): backfill missing checklist-item ids deterministically so
  // two devices converge on the same id for the same legacy item instead of
  // duplicating it at the next sync (see .omo/plans/2026-07-11-subtask-granular-merge.md §3).
  // occurrence = 0-based count of prior items with identical text in this
  // checklist -- order-independent (a pure reorder of the checklist does not
  // change the SET of (text, occurrence) pairs, only which physical item ends
  // up holding which pair -- see the "same-text items swap ids" note below).
  (out.tasks||[]).forEach(t=>{
    const seenByText = new Map();
    if(t.checklist && !Array.isArray(t.checklist)) t.checklist = [];   // damaged data must not stop the start
    (t.checklist||[]).forEach(c=>{
      if(!c) return;
      const text = c.text || '';
      const occurrence = seenByText.get(text) || 0;
      seenByText.set(text, occurrence + 1);
      if(!c.id) c.id = legacySubtaskId(t.id, text, occurrence);
    });
  });
  // Sync groundwork: every synced entity needs a deterministic updatedAt so
  // three-way merge (see sync.js) can tiebreak consistently, even for data
  // saved before this field existed.
  (out.tasks||[]).forEach(t=>{ t.updatedAt = t.updatedAt || t.createdAt || 0; });
  (out.rewards||[]).forEach(r=>{ r.updatedAt = r.updatedAt || r.createdAt || 0; });
  (out.tags||[]).forEach(g=>{ g.updatedAt = g.updatedAt || g.createdAt || 0; });
  (out.devices||[]).forEach(d=>{ d.updatedAt = d.updatedAt || 0; });
  if(out.prefs && out.prefs.an){
    (out.prefs.an.views||[]).forEach(v=>{ v.updatedAt = v.updatedAt || v.createdAt || 0; });
    (out.prefs.an.metrics||[]).forEach(m=>{ m.updatedAt = m.updatedAt || m.createdAt || 0; });
  }
  if(out.char && (out.char.updatedAt == null)) out.char.updatedAt = now();
  return out; }
let IS_DIRTY = false;
let _flushPromise = null;
function _charSig(c){ if(!c) return ""; var o={}; for(var k in c){ if(k!=="updatedAt") o[k]=c[k]; } try{ return JSON.stringify(o); }catch(e){ return ""; } }
// 2026-09-18: prime from the LOADED state instead of starting at null. save() only
// stamps char.updatedAt when it already holds a signature, so the FIRST save of every
// session skipped the stamp. A boot that damages HP (runCron -> takeDamage -> save)
// therefore persisted the loss under the PREVIOUS session's updatedAt, lost the next
// both-changed merge arbitration, and the damage was silently undone by the peer.
// S is declared above this line, so the initializer can read it.
var _prevCharSig = _charSig(S && S.char);
// 2026-09-18 (round 2): call this after EVERY wholesale `S = ...` replacement (the
// multi-tab clobber path, the storage-event listener, reconcileDurableState). Those
// three sites swapped S without re-priming the two module-level values that track
// it, so the next save() compared the ADOPTED char against the DISCARDED state's
// signature, found a difference, and stamped char.updatedAt = now() for an edit the
// user never made. sync.js resolves char by newest edit ("char.updatedAt is reliably
// stamped per stat change, app.js save() chokepoint via _charSig"), so that phantom
// stamp beat a peer's real gold spend and silently reverted it. The HLC needs the
// same treatment: the adopted state may carry a higher __hlcLast than this tab has.
function _adoptStateStamps(){
  try{ _prevCharSig = _charSig(S && S.char); }catch(e){}
  // Only upwards: a restored backup carries the old time.
  try{ if(_stateIsNewer(S, _mirrorKnown)) _mirrorKnown = _stampOf(S); }catch(e){}
  try{ if(S && S.__hlcLast) lastIssued = Math.max(lastIssued, S.__hlcLast); }catch(e){}
}
/* BEGIN_DURABLE_STATE_HELPERS */
let _stateWritePromise = null;
// F69: nothing is written over the IndexedDB copy of S before that copy was read. It can be
// one step newer than localStorage; an early save (a reminder at the start) destroyed it.
let _mirrorRead = false;         // the copy was read, or there is none
let _mirrorLate = false;         // the first try failed: no answer, blocked, broken
let _mirrorUsed = false;         // S was taken from it
let _reconcilePromise = null;
// The state S comes from: load()'s, or the last one adopted. A damaged one counts as older
// than any good copy, whatever its number.
let _mirrorKnown = _stampOf(S);
const _loadBad = typeof LOAD_FAILED !== "undefined" && !!LOAD_FAILED;
const _loadedSeq = _mirrorKnown.__seq;   // the real number: S counts on from it
if(_loadBad) _mirrorKnown = { __seq: 0, __savedAt: 0 };
function _stampOf(s){ return { __seq: Number(s && s.__seq) || 0, __savedAt: Number(s && s.__savedAt) || 0 }; }
// D5 2026-09-26 (PWA-06, PWA-04): device-only durability readouts set by save().
// None of these live in S, so syncSubset() never copies them and the export token
// map (_EXPORT_FIELD_MAP) is untouched -- an older build can still import a backup.
//  - localEditAt: wall-clock Date.now() of the last USER save (never a syncApply
//    save), also kept in "questa.localEditAt.v1". The "not synced" badge compares it
//    with sync's lastSyncAt, which is also this device's Date.now(). It must NOT use
//    S.__savedAt: that is the HLC (now()), which a peer can push up to 120 s ahead.
//  - _lastSaveChars: length of the JSON save() just wrote (no second stringify).
let localEditAt = null;
let _lastSaveChars = 0;
let _storageWarnLevel = null;   // 0, 80 or 90: the last size warning shown (mirrors "questa.storageWarn.v1")
// Roughly the localStorage cap in UTF-16 code units in Chromium/Brave. An
// approximation, and it covers the state key only (not events, not IndexedDB).
const STATE_BUDGET_CHARS = 5000000;
// Called by _saveCommit right after the localStorage write (JSON length passed in:
// no second stringify). A USER edit only is stamped: a syncApply save (applying) is
// the merge being written back, not something this device still has to upload.
function _noteSaveCommitted(jsonLen, applying, quotaHit){
  _lastSaveChars = jsonLen;
  if(!applying){
    localEditAt = Date.now();   // Date.now(), not now(): see localEditAt above
    try{ localStorage.setItem("questa.localEditAt.v1", String(localEditAt)); }catch(_){}
  }
  if(!quotaHit) checkStorageWarning();
}
function storageUsage(){
  var chars = _lastSaveChars;
  if(!chars){ try{ var raw = localStorage.getItem(STORE_KEY); chars = raw ? raw.length : 0; }catch(_){ chars = 0; } }
  return { chars: chars, budget: STATE_BUDGET_CHARS, pct: Math.floor(chars / STATE_BUDGET_CHARS * 100) };
}
// Warn once at 80 %, once more at 90 %; re-armed only after dropping below 70 %.
// Runs via _noteSaveCommitted after setItem returned, inside a try: it can never
// throw into the save path and does not touch the quota-failure handling.
function checkStorageWarning(){
  var u = storageUsage();
  var level = _storageWarnLevel;
  if(level === null){ try{ level = Number(localStorage.getItem("questa.storageWarn.v1")) || 0; }catch(_){ level = 0; } }
  var next = level;
  if(u.pct < 70) next = 0;
  else if(u.pct >= 90 && level < 90) next = 90;
  else if(u.pct >= 80 && level < 80) next = 80;
  _storageWarnLevel = next;
  if(next < level){ try{ localStorage.setItem("questa.storageWarn.v1", String(next)); }catch(_){} }
  if(next > level){
    // S3 review M1: 80 % is a long toast, 90 % a dialog. The level is stored only once
    // the warning was seen (tapped, or 10 s visible), so an unseen one comes back on
    // the next launch. The module var above already stops a repeat in this session.
    var shown = next;
    var seen = function(){
      if(_storageWarnLevel !== shown) return;
      try{ localStorage.setItem("questa.storageWarn.v1", String(shown)); }catch(_){}
    };
    var msg = tr("Questa's saved data is {percent} % full ({used} of {total} MB). Export a backup now. If it fills up, new changes may not be saved.", {percent: u.pct, used: (u.chars/1e6).toFixed(1), total: u.budget/1e6});
    if(shown >= 90 && typeof alertDialog==="function"){
      var p = alertDialog(tr("Storage almost full"), msg);
      if(p && typeof p.then==="function") p.then(seen);
    } else if(typeof toastLong==="function") toastLong(msg, seen);
  }
}
// 2026-07-13 P0-1: save() must be fully SYNCHRONOUS. The previous design
// deferred the actual localStorage write into a navigator.locks.request()
// callback, so save() returned before anything persisted — the pagehide
// flush (flushState -> save) inherited this, and an OS kill between pagehide
// and lock grant lost the edit. Web Locks are removed from save() entirely
// (they remain in sync.js's syncNow runner election, untouched here). Instead,
// multi-tab clobber detection uses a tiny companion key (STORE_KEY + ".seq")
// that is cheap to read on every save without parsing the full stored blob;
// the full parse only happens in the rare case where another tab has already
// written a higher seq.
// The new stamp of the character after a change. The deletion mark of a fresh start that was pushed by force
// (sync.js CHAR_MARK) can come from a clock that was ahead: with now() alone all later progress counts as deleted.
function _charStamp(){
  var d = (S.deletions||[]).find(function(x){ return x && x.id==="char"; });
  return Math.max(now(), d ? (Number(d.at)||0) + 1 : 0);
}
function save(){
  var applying = (typeof syncIsApplying==="function" && syncIsApplying());
  // Stamp char.updatedAt only on a genuine user-driven char change (not while
  // sync is applying a merged state, which already carries its own updatedAt).
  if(!applying && S && S.char){
    var sig = _charSig(S.char);
    if(_prevCharSig !== null && sig !== _prevCharSig){ S.char.updatedAt = _charStamp(); }
    _prevCharSig = sig;
  } else if(S && S.char){
    _prevCharSig = _charSig(S.char);
  }
  IS_DIRTY = true;
  // #10 Multi-tab clobber protection: capture pre-bump __seq so we can detect
  // whether another tab wrote a newer state before this save() commits.
  var preBumpSeq = (S.__seq || 0);
  // Durable-state stamps (2026-07-11 persistence-loss fix, Phase A): a
  // monotonic __seq + wall-clock __savedAt on every S snapshot, so load()/
  // reconcileDurableState() can tell a genuinely newer copy (IndexedDB) from a
  // stale one (a localStorage write whose disk flush the OS never got to run
  // before a kill), and Phase B's merge guard can recognize a whole-state-
  // stale local. syncSubset() builds its own whitelisted-field object and
  // never copies these two keys, so they never leak into base/remote/Dropbox.
  function _saveCommit(){
    var _quotaHit = false;   // set by the localStorage catch; read by the mirror handlers
    S.__seq = preBumpSeq + 1;
    S.__savedAt = now();
    var _json = JSON.stringify(S);
    try{
      localStorage.setItem(STORE_KEY, _json);
      // Companion key, written right after the state itself so the next
      // save() (in this tab or another) can cheaply detect a newer writer
      // without parsing the full blob. Skipped if setItem above threw.
      try{ localStorage.setItem(STORE_KEY + ".seq", String(S.__seq)); }catch(_){}
    }catch(quotaErr){
      // #11a: QuotaExceededError aborts setItem but __seq already bumped.
      // IDB has its own larger quota; write the mirror so reconcileDurableState
      // (which prefers higher __seq) recovers the state on next boot.
      // 2026-09-18 (round 2): do NOT promise the backup before it exists. The toast
      // used to fire here, before _idbWriteState was even called, so when both
      // stores failed the user was told the opposite of the truth. The mirror's
      // outcome now drives the message (see the .then/.catch below).
      _quotaHit = true;
      try{ if(typeof logEvent==="function") logEvent({kind:"quotaError", message:String(quotaErr&&quotaErr.message||quotaErr)}); }catch(_){}
    }
    // D5 PWA-04/PWA-06: size meter, user-edit stamp, 80/90 % warning. typeof-guarded
    // and try-wrapped: slice tests eval save() without it, and it must never throw here.
    if(typeof _noteSaveCommitted==="function"){ try{ _noteSaveCommitted(_json.length, applying, _quotaHit); }catch(_){} }
    // Fire-and-forget durable mirror. IDB commits (oncomplete) far more
    // reliably than localStorage's batched flush; this is the actual fix, not
    // a backup of one. Exposed as _stateWritePromise so lifecycle handlers can
    // best-effort wait on it.
    // 2026-09-18 (round 2): the mirror's failure used to be a bare swallow — no
    // _qDiagPush, no logEvent, no toast — even though every other IndexedDB failure
    // path in this file records itself. So a device where BOTH stores were failing
    // produced a diagnostic bundle with no evidence at all.
    _stateWritePromise = _idbWriteState(_json).then(function(){
      if(_quotaHit){ try{ if(typeof toast==="function") toast(tr("Storage quota exceeded — saved to the backup store instead")); }catch(_){} }
      return true;
    }, function(mirrorErr){
      try{ if(typeof _qDiagPush==="function") _qDiagPush('stateMirrorFailed', {error:String((mirrorErr&&mirrorErr.message)||mirrorErr), quota:!!_quotaHit}); }catch(_){}
      if(_quotaHit){ try{ if(typeof toast==="function") toast(tr("Storage full — THIS CHANGE WAS NOT SAVED. Free up space or export a backup.")); }catch(_){} }
      return !_quotaHit;   // false: neither store has this state
    });
    if(typeof scheduleSync==="function" && !applying) scheduleSync();
    if(typeof updateSyncBadge==="function"){ try{ updateSyncBadge(); }catch(_){} }
  }
  // save() must return with localStorage already updated in the same JS turn
  // (2026-07-13 P0-1 — an Android kill lost the write while it waited for a lock).
  if(_adoptStoredIfNewer()){
    // Say so: this DISCARDS the caller's in-memory edit wholesale (completeTask's
    // XP/gold, a habit tap, a subtask toggle) and returns as if save() had persisted
    // it. multiTabClobberAvoided is in DIAGNOSTIC_KINDS, so the feed hides it too.
    try{ if(typeof toast==='function') toast(tr('Another tab saved first — your last change here was not kept')); }catch(_){}
    if(typeof render==='function') render();
    return;
  }
  _saveCommit();
}
// Another tab may have stored a newer state than S. If so, make it S and return true.
// Only the small companion key is read on the common path, not the whole state.
function _adoptStoredIfNewer(){
  try{
    var liveSeq = S.__seq || 0;
    if(!(Number(localStorage.getItem(STORE_KEY + ".seq")) > liveSeq)) return false;
    var stored = localStorage.getItem(STORE_KEY);
    if(!stored) return false;
    var storedObj = JSON.parse(stored);
    var storedSeq = Number(storedObj.__seq) || 0;
    S = migrate(storedObj);
    // Without this the next save() would compare the adopted char against the
    // signature of the discarded one and stamp an edit the user never made.
    if(typeof _adoptStateStamps==='function') _adoptStateStamps();
    if(typeof logEvent==='function') logEvent({kind:'multiTabClobberAvoided', preBumpSeq:liveSeq, storedSeq:storedSeq});
    return true;
  }catch(ex){ return false; }
}
// The highest number any stored copy of the state can have. A state that is put in
// place of S (restore, import, reset) counts on from here. Starting at 1 again made
// an open second tab, or an older IndexedDB copy at the next start, win against it.
function _topSeq(){
  var stored = 0;
  try{ stored = Number(localStorage.getItem(STORE_KEY + ".seq")) || 0; }catch(e){}
  return Math.max(Number(S && S.__seq) || 0, stored);
}
// #10 Layer (b): storage event listener — incoming __seq > live → adopt + render.
// Keeps idle tabs current so layer (a) rarely fires.
if(typeof window!=='undefined'){
  try{
    window.addEventListener('storage', function(e){
      if(e.key !== STORE_KEY) return;
      try{
        if(!e.newValue) return;
        var incoming = JSON.parse(e.newValue);
        var incomingSeq = Number(incoming.__seq) || 0;
        var liveSeq = Number(S.__seq) || 0;
        if(_stateIsNewer(incoming, S)){   // item 15: __seq, then __savedAt
          S = migrate(incoming);
          if(typeof _adoptStateStamps==='function') _adoptStateStamps();   // 2026-09-18 round 2 — see _adoptStateStamps
          if(typeof render==='function') render();
          refreshYesterCheck();
        }
      }catch(ex){}
    });
  }catch(ex){}
}
// ---- durable IDB mirror of S (Phase A, 2026-07-11 persistence-loss fix) ----
function _idbWriteState(json){
  if(json === null) _mirrorKnown = { __seq: Infinity, __savedAt: 0 };   // reset: an old copy must not come back
  else if(!_mirrorRead) return reconcileDurableState().then(function(){
    if(!_mirrorRead) throw new Error("the backup store could not be read yet");
    return _idbWriteState(JSON.stringify(S));   // S may be the copy that was just read
  });
  var write = function(db){
    return new Promise(function(resolve, reject){
      var tx = db.transaction("state", "readwrite"), store = tx.objectStore("state"), other = null;
      tx.oncomplete = function(){ resolve(other); };
      tx.onerror = function(){ reject(tx.error || new Error("state write failed")); };
      tx.onabort = function(){ reject(tx.error || new Error("state write aborted")); };
      if(json === null){ store.put(null, "S"); return; }
      var req = store.get("S");
      req.onsuccess = function(){
        var cur = _jsonStamp(req.result), mine = _jsonStamp(json);
        // F66: with a full localStorage this store is the only place where another tab's newer
        // state shows. It is not written over, see _adoptMirror.
        if(_stateIsNewer(cur, _mirrorKnown)){ other = req.result; return; }
        // S was replaced by a newer state while this write was waiting.
        if(_stateIsNewer(cur, mine) && _mirrorKnown.__seq !== Infinity) return;
        store.put(json, "S");
        _mirrorKnown = mine;
      };
    });
  };
  return idbOpen().then(function(db){
    return write(db).catch(function(e){ var again = _idbReopen(e); if(!again) throw e; return again.then(write); });
  }).then(function(other){ if(other) return _adoptMirror(other); });
}
// Before an import or a restore replaces S: the second copy is read first, and a newer state
// that another tab could only store there is taken. Else its number wins against the new data.
async function _adoptSecondCopy(){
  await reconcileDurableState();
  if(!_mirrorRead) return;
  try{
    const theirs = migrate(JSON.parse(await _idbReadState()));
    if(_stateIsNewer(theirs, S)){ S = theirs; _adoptStateStamps(); }
  }catch(e){}   // no copy, or not readable: go on with S
}
// The two stamps of a stored state, without parsing all of it.
function _jsonStamp(json){
  var num = function(k){ var m = new RegExp('"' + k + '":(\\d+)').exec(json || ""); return m ? Number(m[1]) : 0; };
  return { __seq: num("__seq"), __savedAt: num("__savedAt") };
}
// Another tab stored a newer state in IndexedDB only. Take it; the change made here is dropped,
// as save() does when it finds a newer state in localStorage. Rejects, or writes S again.
function _adoptMirror(raw){
  var top = _topSeq(), seq = _jsonStamp(raw).__seq, theirs;
  try{ theirs = migrate(JSON.parse(raw)); }
  catch(e){ _mirrorKnown = { __seq: Infinity, __savedAt: 0 }; return _idbWriteState(JSON.stringify(S)); }   // damaged: no use
  var mineStored = false;
  try{ mineStored = Number(localStorage.getItem(STORE_KEY + ".seq")) >= seq; }catch(e){}
  S = theirs;
  _adoptStateStamps();
  if(mineStored){ S.__seq = Math.max(top, seq); save(); }   // localStorage has the dropped state
  try{ toast(tr('Another tab saved first — your last change here was not kept')); }catch(_){}
  render();
  throw new Error("another tab has stored a newer state");
}
// Rejects when the store cannot be read: that is not the same as "there is no copy".
function _idbReadState(){
  return idbOpen().then(function(db){
    return new Promise(function(resolve, reject){
      var tx = db.transaction("state", "readonly");
      var req = tx.objectStore("state").get("S");
      req.onsuccess = function(){ resolve(req.result || null); };
      req.onerror = tx.onabort = function(){ reject(req.error || tx.error || new Error("state read failed")); };
    });
  });
}
// Reconciles the synchronous localStorage-based boot (load(), already run
// above) against the durable IDB mirror. MUST resolve before syncInit()'s
// first sync round captures `local` -- otherwise a stale reverted local can
// be uploaded and permanently overwrite good remote/base data (the amplifier
// documented in .omo/plans/2026-07-11-persistence-loss-fix-plan.md §1.2).
// Never resurrects an OLDER IDB copy over a newer localStorage one (equal
// __seq is a cheap no-op -- localStorage stays authoritative, no spurious
// re-render on the common path).
// 2026-09-19 (round 3, item 15): __seq is a PER-BRANCH counter, not a global
// one. Two tabs that diverged both bump the same preBumpSeq and both arrive at
// N+1 holding different content, so a strict `>` adopted neither and whichever
// copy happened to be written last silently won, with nothing recorded. Break
// the tie on __savedAt, the wall-clock stamp save() writes beside __seq on the
// same line -- same device, same clock, so it is comparable. Equal on both is
// genuinely indistinguishable: keep what we already have rather than churn.
// NOT used by save()'s own clobber check: a tie there means "no newer writer",
// and adopting on a tie would throw away the edit the user is mid-way through.
function _stateIsNewer(cand, cur){
  var cs = Number(cand && cand.__seq) || 0;
  var ls = Number(cur && cur.__seq) || 0;
  if(cs !== ls) return cs > ls;
  var ca = Number(cand && cand.__savedAt) || 0;
  var la = Number(cur && cur.__savedAt) || 0;
  return ca > la;
}
// One run for all callers. Always resolves; if the store could not be read, the next save
// tries again, and until then nothing is written to it.
function reconcileDurableState(){
  if(_mirrorRead) return Promise.resolve();
  if(!_reconcilePromise) _reconcilePromise = _reconcileOnce().then(function(){ _reconcilePromise = null; });
  return _reconcilePromise;
}
function _reconcileOnce(){
  return _idbReadState().then(function(raw){
    var idbS = null;
    try{ if(raw) idbS = migrate(JSON.parse(raw)); }catch(e){}
    if(!idbS){ _mirrorRead = true; return; }
    var idbSeq = Number(idbS.__seq) || 0;
    var liveSeq = Number(S.__seq) || 0;
    // Compared with the state S comes from, not with S: an early save has a higher number.
    var newer = _stateIsNewer(idbS, _mirrorKnown), saved = liveSeq !== _loadedSeq;
    if(newer && saved && _mirrorLate){
      // Read only now, and S was used meanwhile. Keep both: S stays, the other becomes a snapshot.
      return writeSnapshot("delta", null, idbS).then(function(id){
        if(!id) return;   // not kept, so it is not written over either
        _mirrorRead = true;
        _mirrorKnown = _stampOf(idbS);
        if(idbSeq >= S.__seq) S.__seq = idbSeq + 1;
        alertDialog(tr("A second copy of your data was found"), tr("The backup store of this device answered late and holds changes that are not in what you see now. That copy was kept: Settings, Restore Snapshot, the newest entry."));
      });
    }
    _mirrorRead = true;
    if(newer){
      var top = _topSeq(), early = S;
      S = idbS;
      _mirrorUsed = true;
      IS_DIRTY = true;   // localStorage gets it when the app is left
      if(typeof _adoptStateStamps==='function') _adoptStateStamps();   // 2026-09-18 round 2 — see _adoptStateStamps
      if(saved || _loadBad){   // localStorage holds the other state: repair it
        S.__seq = Math.max(top, idbSeq);
        if(saved) writeSnapshot("delta", null, early);
        save();
      }
      if(typeof logEvent==="function") logEvent({kind:'lifecycle', detail:'reconcile:idb-won', idbSeq:idbSeq, liveSeq:liveSeq});
      if(typeof render==="function") render();
    }
  }).catch(function(){ /* boot proceeds on the localStorage copy */ }).then(function(){ if(!_mirrorRead) _mirrorLate = true; });
}
/* END_DURABLE_STATE_HELPERS */
// --- TEMP debug overlay (2026-07-11 recency-guard on-device diagnosis) -----
// 5 taps on the version number in Settings within 3s opens an on-screen dump
// of BASE (IndexedDB syncmeta.base) vs LIVE (S) task/device state, so this can
// be read directly on a phone with no console/bookmarklet access.
// 2026-07-12: promoted to a permanent field-diagnostic tool. The "Download All"
// button gathers EVERYTHING a desktop devtools session could inspect into one
// JSON file -- all localStorage, every IndexedDB database+store (event log,
// snapshots, sync base, durable mirror), Cache Storage, service-worker state, a
// storage-quota estimate, the live in-memory S, runtime/environment facts, and a
// ring buffer of uncaught errors -- for phones with no dev console. dump() also
// carries type/streak/done so the on-screen copy shows daily streaks, not just ids.
var _versionTapCount = 0, _versionTapTimer = null;
function tapVersionDebug(){
  _versionTapCount++;
  clearTimeout(_versionTapTimer);
  _versionTapTimer = setTimeout(function(){ _versionTapCount = 0; }, 3000);
  if(_versionTapCount >= 5){
    _versionTapCount = 0;
    clearTimeout(_versionTapTimer);
    showSyncDebugOverlay();
  }
}
// --- Recent-errors block for the sync debug overlay (W2.5) ----------------
// Renders window.__qDiag.errors (the bounded ring pushed to by logEvent()'s
// IndexedDB failure paths and sync.js's syncEventsPull()) as a read-only,
// newest-first HTML block. Entries carry differing shapes (logEventTxError:
// kind/taskId/msg; evtPullSkip: name/reason; error: message/src/line/col; ...)
// so every own key except t/kind is rendered generically as "key=value" --
// this keeps an unrecognized entry shape useful instead of showing undefined.
// Every interpolated value goes through esc(): entries can contain arbitrary
// strings (exception messages, Dropbox filenames), so unescaped interpolation
// into this overlay's innerHTML would be an injection vector. Read-only --
// never mutates window.__qDiag.errors (copies via slice()/reverse() first).
function _qDiagErrorsHtml(){
  var errs = (typeof window!=="undefined" && window.__qDiag && window.__qDiag.errors) ? window.__qDiag.errors : [];
  var header = '<div style="font-weight:bold;margin-bottom:4px;">Recent errors (last 50)</div>';
  if(!errs.length) return header + '<div>No errors recorded</div>';
  var rows = errs.slice().reverse().map(function(e){
    e = e || {};
    var kind = (e.kind!==undefined && e.kind!==null) ? e.kind : "?";
    var when; try{ when = new Date(e.t).toLocaleString(); }catch(ex){ when = String(e.t); }
    var bits = [];
    try{
      Object.keys(e).forEach(function(k){
        if(k==="t" || k==="kind") return;
        var v = e[k];
        if(v===undefined || v===null) return;
        var vs; try{ vs = (typeof v==="object") ? JSON.stringify(v) : String(v); }catch(ex2){ vs = String(v); }
        bits.push(k + "=" + vs);
      });
    }catch(ex3){}
    return '<div style="border-bottom:1px solid #333;padding:4px 0;">' +
      '<b>[' + esc(String(kind)) + ']</b> ' + esc(when) +
      (bits.length ? ('<br>' + esc(bits.join(" "))) : '') +
      '</div>';
  }).join('');
  return header + rows;
}
// --- Per-device event divergence block for the sync debug overlay (W6.16) --
// Surfaces the failure mode that hid the 2026-07-28 event-sync outage for a
// full month: state sync converged (so the app LOOKED healthy) while
// /events files sat in Dropbox completely unpulled by the other device.
// Nothing in the normal UI would have shown that. For every known device
// (S.devices, plus any dev id only seen locally or only seen in the cached
// Dropbox file listing) this shows the LOCAL event count for that dev
// alongside what the last successful pull recorded for that dev's file(s)
// in Dropbox (cfg.evtFileRevs/evtBadRevs -- see sync.js's syncEventsPull()).
// Read-only and pure: every input (devices/localHist/cfg) is handed in by
// the caller (showSyncDebugOverlay(), below) from already-cached data --
// this function itself never touches IndexedDB, localStorage, or the
// network, so it can't perturb the very sync state it's diagnosing.
// THE SIGNAL: a device with ZERO local events for a dev whose file DOES
// exist in the cached Dropbox listing is exactly the July 28 failure mode.
// That row gets a "*** DIVERGENCE ***" text marker plus a red bordered/
// highlighted style so it's unmistakable at a glance, not something the
// user has to compute by comparing two numbers themselves.
// Every interpolated value goes through esc() -- device names are
// user-supplied and filenames come from Dropbox, so both are attacker-ish
// controlled strings from this app's threat-model perspective.
function _qDivFileDev(name){
  const m = /^(.+)-(\d{6})\.json$/.exec(name || "");
  return m ? m[1] : null;
}
function _qDivTs(ts){
  if(!ts) return "not set";
  try{ return new Date(ts).toLocaleString(); }catch(e){ return String(ts); }
}
function _qDivergenceHtml(devices, localHist, cfg){
  devices = Array.isArray(devices) ? devices : [];
  localHist = localHist || {};
  cfg = cfg || {};
  const fileRevs = cfg.evtFileRevs || {};
  const badRevs = cfg.evtBadRevs || {};
  const filesByDev = {};
  function addFile(name, info){
    const dev = _qDivFileDev(name);
    if(!dev) return;
    (filesByDev[dev] = filesByDev[dev] || []).push(Object.assign({name:name}, info));
  }
  Object.keys(fileRevs).forEach(name=>addFile(name, {rev:fileRevs[name], bad:false}));
  Object.keys(badRevs).forEach(name=>addFile(name, {rev:(badRevs[name]&&badRevs[name].rev)||null, bad:true}));

  const header = '<div style="font-weight:bold;margin-bottom:4px;">Per-device event divergence</div>';
  const connLine = '<div>Dropbox: ' + ((cfg.enabled && cfg.refreshToken) ? 'connected' : 'not connected') +
    ' | evtLastUploadTs: ' + esc(_qDivTs(cfg.evtLastUploadTs)) +
    ' | evtLastPullAt: ' + esc(_qDivTs(cfg.evtLastPullAt)) +
    ' | evtFullScanAt: ' + esc(_qDivTs(cfg.evtFullScanAt)) + '</div>';

  const ids = {};
  devices.forEach(d=>{ if(d && d.id) ids[d.id]=true; });
  Object.keys(localHist).forEach(id=>{ ids[id]=true; });
  Object.keys(filesByDev).forEach(id=>{ ids[id]=true; });
  const idList = Object.keys(ids).sort();
  if(!idList.length) return header + connLine + '<div>No known devices</div>';

  const myDev = cfg.deviceId || null;
  const rows = idList.map(function(id){
    const name = (typeof deviceDisplayName==="function") ? deviceDisplayName(devices, id) : String(id).slice(0,6);
    const localCount = (Object.prototype.hasOwnProperty.call(localHist, id)) ? localHist[id] : 0;
    const files = filesByDev[id] || [];
    const remoteKnown = files.length > 0;
    const flagged = localCount === 0 && remoteKnown;
    const fileBits = files.length
      ? files.map(function(f){ return esc(f.name) + (f.bad ? ' [quarantined]' : '') + ' size=not cached rev=' + esc(String(f.rev)); }).join('; ')
      : '(no file cached)';
    const meLabel = (myDev && id===myDev) ? ' (this device)' : '';
    const rowStyle = flagged
      ? 'border:2px solid #f33;background:#3a0000;padding:4px;margin-bottom:4px;'
      : 'border-bottom:1px solid #333;padding:4px 0;';
    const marker = flagged ? '<b style="color:#f66;">*** DIVERGENCE (local=0, remote file exists) *** </b><br>' : '';
    return '<div style="' + rowStyle + '">' +
      marker +
      '<b>' + esc(name) + '</b> (' + esc(String(id).slice(0,10)) + ')' + esc(meLabel) + '<br>' +
      'local events: ' + esc(String(localCount)) + '<br>' +
      'dropbox cache: ' + fileBits +
      '</div>';
  }).join('');
  return header + connLine + rows;
}
function showSyncDebugOverlay(){
  var cfg = {}; try{ cfg = JSON.parse(localStorage.getItem("questa.sync.v1") || "{}"); }catch(e){}
  function dump(a){ return (a && a.tasks) ? a.tasks.map(function(t){ return {id:t.id, type:t.type, title:t.title, streak:t.streak, done:t.done, updatedAt:t.updatedAt, createdAt:t.createdAt}; }) : "n/a"; }
  function renderOverlay(base, hist){
    var out = {
      APP_VERSION: (typeof APP_VERSION!=="undefined")?APP_VERSION:"?",
      baseReset: localStorage.getItem("questa.baseReset.v1"),
      cfg: {lastRev:cfg.lastRev, lastSyncAt:cfg.lastSyncAt, lastError:cfg.lastError, evtLastUploadTs:cfg.evtLastUploadTs, deviceId:cfg.deviceId, deviceName:cfg.deviceName},
      BASE_tasks: dump(base),
      LIVE_tasks: (typeof S!=="undefined")?dump(S):"no S",
      LIVE_devices: (typeof S!=="undefined" && S.devices)?S.devices:"n/a",
      BASE_devices: (base && base.devices)?base.devices:"n/a"
    };
    var text = JSON.stringify(out, null, 2);
    var ov = document.createElement("div");
    ov.style.cssText = "position:fixed;inset:0;background:#000;z-index:99999;display:flex;flex-direction:column;padding:10px;box-sizing:border-box;";
    var ta = document.createElement("textarea");
    ta.readOnly = true;
    ta.value = text;
    ta.style.cssText = "flex:1;width:100%;background:#111;color:#0f0;font-family:monospace;font-size:11px;border:1px solid #444;padding:8px;box-sizing:border-box;";
    var errBox = document.createElement("div");
    errBox.style.cssText = "flex-shrink:0;max-height:160px;overflow-y:auto;width:100%;background:#111;color:#0f0;font-family:monospace;font-size:11px;border:1px solid #444;padding:8px;box-sizing:border-box;margin-top:8px;";
    errBox.innerHTML = _qDiagErrorsHtml();
    // W6.16: per-device event divergence readout -- see _qDivergenceHtml()
    // above for the rationale (this is the check that would have caught the
    // 2026-07-28 silent event-sync outage). Built from cfg (already parsed
    // above, read-only from localStorage) + hist (the one-pass local
    // histogram computed below, never a network call) + S.devices.
    var divBox = document.createElement("div");
    divBox.style.cssText = "flex-shrink:0;max-height:200px;overflow-y:auto;width:100%;background:#111;color:#0f0;font-family:monospace;font-size:11px;border:1px solid #444;padding:8px;box-sizing:border-box;margin-top:8px;";
    var liveDevices = (typeof S!=="undefined" && Array.isArray(S.devices)) ? S.devices : [];
    divBox.innerHTML = (typeof _qDivergenceHtml==="function") ? _qDivergenceHtml(liveDevices, hist, cfg) : "divergence readout unavailable";
    // W5.9: one-off recovery control for the output of
    // tools/reconstruct_events_jul28.py ({"events":[...]}, 20 synthetic
    // records, no uid). Wired to importEventsBackfill() -- the only
    // events-only import entry point (never touches S) -- and kept HERE in
    // the debug overlay, deliberately NOT in Settings proper, so it cannot
    // be mistaken for the Settings restore/import pathway. Do not wire this
    // control to that other pathway.
    var backfillBox = document.createElement("div");
    backfillBox.style.cssText = "flex-shrink:0;width:100%;background:#111;color:#0f0;font-family:monospace;font-size:11px;border:1px solid #444;padding:8px;box-sizing:border-box;margin-top:8px;";
    backfillBox.innerHTML = '<div style="font-weight:bold;margin-bottom:4px;">' + esc(tr("Load reconstructed events (device-local, backfill)")) + '</div>';
    var backfillInput = document.createElement("input");
    backfillInput.type = "file";
    backfillInput.accept = "application/json,.json";
    backfillInput.style.cssText = "width:100%;color:#0f0;font-family:monospace;font-size:11px;";
    backfillInput.onchange = function(evt){
      if(typeof importEventsBackfill==="function") importEventsBackfill(evt);
    };
    backfillBox.appendChild(backfillInput);
    // W6.14: opt-in re-publish control for imported (Habitica backfill)
    // event history -- see republishImportedEvents() above for the full
    // rationale and the synthetic-exclusion guarantee. Kept HERE alongside
    // the other recovery controls (errors block, backfill input, divergence
    // readout), deliberately NOT in Settings proper.
    var republishBox = document.createElement("div");
    republishBox.style.cssText = "flex-shrink:0;width:100%;background:#111;color:#0f0;font-family:monospace;font-size:11px;border:1px solid #444;padding:8px;box-sizing:border-box;margin-top:8px;";
    republishBox.innerHTML = '<div style="font-weight:bold;margin-bottom:4px;">' + esc(tr("Republish imported history (opt-in)")) + '</div><div>' + esc(tr("Imported (Habitica backfill) events are excluded from sync by default. This re-publishes records owned by this device.")) + '</div>';
    var republishBtn = document.createElement("button");
    republishBtn.textContent = tr("Republish Imported Events");
    republishBtn.style.cssText = "width:100%;padding:12px;font-size:16px;margin-top:6px;";
    republishBtn.onclick = function(){
      if(typeof republishImportedEvents==="function") republishImportedEvents();
    };
    republishBox.appendChild(republishBtn);
    var btnRow = document.createElement("div");
    btnRow.style.cssText = "display:flex;gap:8px;margin-top:8px;";
    var copyBtn = document.createElement("button");
    copyBtn.textContent = tr("Copy");
    copyBtn.style.cssText = "flex:1;padding:12px;font-size:16px;";
    copyBtn.onclick = function(){
      ta.focus(); ta.select();
      var ok = function(){ copyBtn.textContent = tr("Copied!"); };
      var old = function(){
        var done = false; try{ done = document.execCommand("copy"); }catch(e){}
        if(done) ok(); else copyBtn.textContent = tr("Copy failed - select manually");
      };
      try{ navigator.clipboard.writeText(text).then(ok, old); }catch(e){ old(); }
    };
    var dlBtn = document.createElement("button");
    dlBtn.textContent = tr("Download All");
    dlBtn.style.cssText = "flex:1;padding:12px;font-size:16px;";
    dlBtn.onclick = function(){ downloadFullDiagnostic(dlBtn); };
    var closeBtn = document.createElement("button");
    closeBtn.textContent = tr("Close");
    closeBtn.style.cssText = "flex:1;padding:12px;font-size:16px;";
    closeBtn.onclick = function(){ ov.remove(); };
    btnRow.appendChild(copyBtn); btnRow.appendChild(dlBtn); btnRow.appendChild(closeBtn);
    ov.appendChild(ta); ov.appendChild(errBox); ov.appendChild(divBox); ov.appendChild(backfillBox); ov.appendChild(republishBox); ov.appendChild(btnRow);
    document.body.appendChild(ov);
    ta.focus(); ta.select();
  }
  function finish(base){
    var histFn = (typeof evtDevHistogram==="function") ? evtDevHistogram : function(){ return Promise.resolve({}); };
    Promise.resolve().then(histFn).then(function(hist){ renderOverlay(base, hist||{}); })
      .catch(function(){ renderOverlay(base, {}); });
  }
  try{
    var r = indexedDB.open("questa");
    r.onerror = function(){ finish(null); };
    r.onsuccess = function(){
      var finish0 = finish; finish = function(b){ try{ r.result.close(); }catch(e){} finish0(b); };
      try{
        var g = r.result.transaction("syncmeta","readonly").objectStore("syncmeta").get("base");
        g.onsuccess = function(){ finish(g.result ? JSON.parse(g.result) : null); };
        g.onerror = function(){ finish(null); };
      }catch(e){ finish(null); }
    };
  }catch(e){ finish(null); }
}
// --- FULL on-device diagnostic export (2026-07-12) --------------------------
// Everything a desktop devtools session could inspect, in one downloadable JSON.
// Async because IndexedDB / Cache Storage / SW / storage-estimate are all async.
function _diagIdbDumpAll(){
  function listDbs(){
    try{ if(indexedDB.databases) return indexedDB.databases().then(function(l){ return l.map(function(d){return d.name;}).filter(Boolean); }).catch(function(){ return ["questa"]; }); }catch(e){}
    return Promise.resolve(["questa"]);
  }
  return listDbs().then(function(names){
    return Promise.all(names.map(function(name){
      return new Promise(function(resolve){
        var out = {}; var req;
        try{ req = indexedDB.open(name); }catch(e){ resolve([name, {__error:String(e)}]); return; }
        req.onerror = function(){ resolve([name, {__error:"open failed"}]); };
        req.onsuccess = function(){
          var db = req.result;
          var stores = Array.prototype.slice.call(db.objectStoreNames);
          if(!stores.length){ try{db.close();}catch(e){} resolve([name, {}]); return; }
          var pending = stores.length;
          stores.forEach(function(sn){
            try{
              var g = db.transaction(sn,"readonly").objectStore(sn).getAll();
              g.onsuccess = function(){ out[sn] = g.result; if(--pending===0){ try{db.close();}catch(e){} resolve([name, out]); } };
              g.onerror = function(){ out[sn] = {__error:"getAll failed"}; if(--pending===0){ try{db.close();}catch(e){} resolve([name, out]); } };
            }catch(e){ out[sn] = {__error:String(e)}; if(--pending===0){ try{db.close();}catch(e){} resolve([name, out]); } }
          });
        };
      });
    })).then(function(pairs){ var o={}; pairs.forEach(function(p){ o[p[0]]=p[1]; }); return o; });
  }).catch(function(e){ return {__error:String(e)}; });
}
function _diagCacheDump(){
  try{
    if(!(window.caches && caches.keys)) return Promise.resolve("n/a");
    return caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        return caches.open(k).then(function(c){ return c.keys().then(function(reqs){ return [k, reqs.map(function(r){return r.url;})]; }); });
      })).then(function(pairs){ var o={}; pairs.forEach(function(p){o[p[0]]=p[1];}); return o; });
    }).catch(function(){ return "error"; });
  }catch(e){ return Promise.resolve("error"); }
}
function _diagSwDump(){
  try{
    if(!navigator.serviceWorker) return Promise.resolve("n/a");
    var getRegs = navigator.serviceWorker.getRegistrations ? navigator.serviceWorker.getRegistrations() : Promise.resolve([]);
    return getRegs.then(function(regs){
      return { controller: (navigator.serviceWorker.controller && navigator.serviceWorker.controller.scriptURL)||null,
        registrations: regs.map(function(r){ return {scope:r.scope, active:(r.active&&r.active.scriptURL)||null, waiting:(r.waiting&&r.waiting.scriptURL)||null, installing:(r.installing&&r.installing.scriptURL)||null}; }) };
    }).catch(function(){ return "error"; });
  }catch(e){ return Promise.resolve("error"); }
}
function _diagStorageEstimate(){
  try{ if(navigator.storage && navigator.storage.estimate) return navigator.storage.estimate().catch(function(){return "error";}); }catch(e){}
  return Promise.resolve("n/a");
}
function questaFullDiagnostic(){
  var ls = {};
  try{ for(var i=0;i<localStorage.length;i++){ var k=localStorage.key(i); ls[k]=localStorage.getItem(k); } }catch(e){ ls={__error:String(e)}; }
  // 2026-09-18: REDACT the Dropbox credentials. This bundle is what users are asked
  // to attach to a bug report, and questa.sync.v1 holds a long-lived refreshToken
  // plus a live accessToken — anyone who received the file could read and write the
  // user's Dropbox app folder indefinitely. docs/DIAGNOSTIC-FORMAT.md already
  // specifies "presence only" here, and showSyncDebugOverlay() already obeys that.
  try{
    if(ls["questa.sync.v1"]){
      var _sc = JSON.parse(ls["questa.sync.v1"]);
      _sc.refreshToken = !!_sc.refreshToken;   // presence only
      _sc.accessToken  = !!_sc.accessToken;    // presence only
      delete _sc.accessExpiresAt;
      ls["questa.sync.v1"] = JSON.stringify(_sc);
    }
  }catch(e){ ls["questa.sync.v1"] = "[redacted — unparseable]"; }
  try{ if(ls["questa.sync.pkce"]) ls["questa.sync.pkce"] = "[redacted]"; }catch(e){}
  var meta = {
    generatedAt: new Date().toISOString(),
    appVersion: (typeof APP_VERSION!=="undefined")?APP_VERSION:"?",
    userAgent: navigator.userAgent, platform: navigator.platform,
    language: navigator.language, languages: navigator.languages, onLine: navigator.onLine,
    displayMode: (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)?"standalone":"browser",
    viewport: {w:window.innerWidth, h:window.innerHeight, dpr:window.devicePixelRatio, screenW:(window.screen&&screen.width)||null, screenH:(window.screen&&screen.height)||null},
    visibilityState: (typeof document!=="undefined")?document.visibilityState:null,
    vibrate: typeof navigator.vibrate,
    notificationPermission: (typeof Notification!=="undefined")?Notification.permission:"n/a"
  };
  return Promise.all([_diagIdbDumpAll(), _diagCacheDump(), _diagSwDump(), _diagStorageEstimate()]).then(function(r){
    var idb = r[0], caches_ = r[1], sw = r[2], est = r[3];
    var errors = (window.__qDiag && window.__qDiag.errors) ? window.__qDiag.errors : [];
    var live = (typeof S!=="undefined") ? S : null;
    function bytes(x){ try{ return JSON.stringify(x).length; }catch(e){ return -1; } }
    var tbt = {daily:0, habit:0, todo:0, other:0};
    try{ ((live && live.tasks) || []).forEach(function(t){ if(t && tbt[t.type]!==undefined) tbt[t.type]++; else tbt.other++; }); }catch(e){}
    var idbCounts = {};
    try{ Object.keys(idb||{}).forEach(function(db){ idbCounts[db] = {}; var stores = idb[db]||{}; Object.keys(stores).forEach(function(sn){ var v = stores[sn]; idbCounts[db][sn] = Array.isArray(v) ? v.length : ((v && v.__error) ? ("err:"+v.__error) : "?"); }); }); }catch(e){}
    var manifest = {
      schemaVersion: 1,
      generatedAt: meta.generatedAt,
      appVersion: meta.appVersion,
      syncEventlogHardeningVersion: 2,
      note: "Read this block first to triage. Then slice the section you need with jq/python -- do NOT load the whole file into an LLM context. See DIAGNOSTIC-FORMAT.md in the repo.",
      sizesBytes: { meta:bytes(meta), localStorage:bytes(ls), indexedDB:bytes(idb), caches:bytes(caches_), serviceWorker:bytes(sw), storageEstimate:bytes(est), errors:bytes(errors), liveS:bytes(live) },
      counts: {
        tasksByType: tbt,
        deletionsTombstones: (live && Array.isArray(live.deletions)) ? live.deletions.length : 0,
        localStorageKeys: Object.keys(ls).length,
        errors: (errors && errors.length) || 0,
        indexedDB: idbCounts
      },
      keyDescriptions: {
        manifest: "This block: schema version, per-section byte sizes and record counts.",
        meta: "Runtime/environment: appVersion, userAgent, viewport, display-mode, online, permissions.",
        localStorage: "Every localStorage key/value. questa.save.v1 = full persisted state S; questa.sync.v1 = sync config; questa.baseReset.v1 = one-time base-purge flag.",
        indexedDB: "Every IndexedDB db+store. questa.backups = Tier-1 snapshots; questa.syncmeta (key 'base') = last synced baseline; the events store = append-only event log (streak/completion history); durable store = persistence mirror of S.",
        caches: "Cache Storage: cache name -> cached URLs. Diagnoses stale-shell / SW-update issues (look for questa-<appVersion>; builds before v2026.09.26 used questa-vNNN).",
        serviceWorker: "Active/waiting/installing SW script URLs + controller. Cache name other than questa-<appVersion> => update did not take.",
        storageEstimate: "Quota vs usage bytes.",
        errors: "Ring buffer (<=50) of uncaught errors + unhandled promise rejections, newest last.",
        liveS: "In-memory app state S at capture time (tasks incl. streak/done/repeat, char, prefs, deletions tombstones). Compare to localStorage.questa.save.v1 to spot divergence."
      }
    };
    return Object.assign({ manifest: manifest }, {
      meta: meta, storageEstimate: est, errors: errors,
      liveS: live, localStorage: ls, serviceWorker: sw, caches: caches_, indexedDB: idb
    });
  });
}
function downloadFullDiagnostic(btn){
  if(btn) btn.textContent = tr("Gathering...");
  questaFullDiagnostic().then(function(bundle){
    var json = JSON.stringify(bundle, null, 2);
    var blob = new Blob([json], {type:"application/json"});
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = "questa-fulldiag-" + new Date().toISOString().replace(/[:.]/g,"-") + ".json";
    document.body.appendChild(a); a.click();
    setTimeout(function(){ try{ document.body.removeChild(a); }catch(e){} URL.revokeObjectURL(url); }, 2000);
    if(btn) btn.textContent = tr("Downloaded!");
  }).catch(function(e){ if(btn) btn.textContent = tr("Failed - use Copy"); });
}
// --- append-only event log (IndexedDB-backed) ------------------------
// Unlike history (one merged point/day), events are NEVER merged: each tap,
// subtask toggle, completion and miss is its own timestamped record. This is
// the fidelity layer for time-of-day / per-subtask analytics.
//
// SPLIT ARCHITECTURE: the whole S object (tasks/char/prefs/per-day history/
// charHistory) still lives in localStorage via save()/load(). ONLY this
// append-only event log lives in IndexedDB, so it can grow far past the
// ~5 MB localStorage quota and be queried by time window / task / kind
// without loading the entire log into memory.
//
// One database ("questa"), one object store ("events"), keyed by an
// auto-increment id, with indexes on ts, kind and taskId.
const IDB_NAME = "questa";
const IDB_VERSION = 4;
const EVENTS_STORE = "events";
// Prune policy (see HISTORY-TRACKING.md): drop events older than this many
// months, with a generous hard-count backstop. localStorage's old 5 MB quota
// no longer applies to events; IDB origin storage is typically hundreds of MB
// to GB, so we keep a long, high-fidelity window and only prune to stay tidy.
const EVENT_AGE_LIMIT_MS = 18 * 30 * 86400000; // ~18 months
const EVENT_HARD_CAP = 200000;                 // backstop count, far above realistic use
let _idbPromise = null;          // cached open() promise (fire-and-forget callers reuse it)
let _idbPruned = false;          // prune runs at most once per session
function idbOpen(){
  if(_idbPromise) return _idbPromise;
  _idbPromise = new Promise((resolve,reject)=>{
    if(typeof indexedDB === "undefined"){ reject(new Error("IndexedDB unavailable")); return; }
    let req;
    try{ req = indexedDB.open(IDB_NAME, IDB_VERSION); }
    catch(e){ reject(e); return; }
    req.onupgradeneeded = ()=>{
      const db = req.result;
      let evStore;
      if(!db.objectStoreNames.contains(EVENTS_STORE)){
        evStore = db.createObjectStore(EVENTS_STORE, {keyPath:"id", autoIncrement:true});
        evStore.createIndex("ts", "ts", {unique:false});
        evStore.createIndex("kind", "kind", {unique:false});
        evStore.createIndex("taskId", "taskId", {unique:false});
      } else {
        evStore = req.transaction.objectStore(EVENTS_STORE);
      }
      if(!evStore.indexNames.contains("uid")){
        evStore.createIndex("uid", "uid", {unique:false});
      }
      if(!db.objectStoreNames.contains("backups")){
        db.createObjectStore("backups", {keyPath:"id", autoIncrement:true});
      }
      if(!db.objectStoreNames.contains("syncmeta")){
        db.createObjectStore("syncmeta");
      }
      // Phase A (2026-07-11 persistence-loss fix): durable mirror of S. See
      // .omo/plans/2026-07-11-persistence-loss-fix-plan.md §2.
      if(!db.objectStoreNames.contains("state")){
        db.createObjectStore("state");
      }
    };
    // 2026-09-18 (round 2): an open BLOCKED by an older connection fires neither
    // onsuccess nor onerror, and _idbPromise is memoized — so the promise never
    // settled and every later caller reused the same dead promise for the whole
    // session. Consequences were all silent: the durable state mirror was never
    // written again, logEvent appended nothing, and sync.js's
    // `reconcileDurableState().then(syncInit).catch(syncInit)` never ran EITHER arm
    // (.catch does not fire on a pending promise), so Dropbox sync was simply dead.
    // Reject instead, and clear the cache so a later call can retry.
    let late = false;
    const giveUp = msg => { if(late) return; late = true; _idbPromise = null; reject(new Error(msg)); };
    req.onblocked = ()=>giveUp("IndexedDB blocked by another tab — close other Questa tabs and reload");
    // F98: some browsers never answer at all. Then sync never started and "Sync now" hung.
    const limit = setTimeout(()=>giveUp("IndexedDB did not answer"), 5000);
    req.onsuccess = ()=>{
      const db=req.result;
      clearTimeout(limit);
      if(late && _idbPromise){ try{ db.close(); }catch(e){} return; }   // a later try is under way
      if(late) _idbPromise = Promise.resolve(db);
      if(typeof _mirrorLate !== "undefined" && _mirrorLate) setTimeout(reconcileDurableState, 0);   // take a newer copy before the next edit
      // Let a NEWER version in another tab upgrade instead of blocking it forever.
      try{ db.onversionchange = ()=>{ try{ db.close(); }catch(e){} _idbPromise = null; }; }catch(e){}
      db.onclose = ()=>{ _idbPromise = null; };   // F102: closed by the browser (data cleared, storage fault)
      resolve(db); schedulePrune(db);
    };
    req.onerror = ()=>{ clearTimeout(limit); if(!late) _idbPromise = null; reject(req.error || new Error("IndexedDB open failed")); };
  });
  return _idbPromise;
}
// F102: a connection the browser has closed throws InvalidStateError for ever. Returns a new one
// for that error, null for any other.
function _idbReopen(e){
  if(!e || e.name !== "InvalidStateError") return null;
  _idbPromise = null;
  return idbOpen();
}
// Fire-and-forget event append. Callers (toggleSub, scoreHabit, completeTask,
// runCron, creditYesterday) stay synchronous; all async + failure handling is
// internal here, so a missing/blocked IDB never breaks task scoring.
function logEvent(ev){
  if(ev && (ev.kind==="complete" || ev.kind==="habitTap" || ev.kind==="habitReps") && typeof lanternSoon==="function") lanternSoon();
  // 2026-09-18 (round 2): ALWAYS mint a uid. index.html loads app.js before
  // sync.js, so during app.js top-level init syncEventUid/syncDeviceId do not exist
  // yet and this used to store a record with no uid at all -- which
  // eventMergeFilter then rejects outright (`!r.uid` -> skipped) and evtUploadable
  // excludes from upload (`e && e.uid && ...`). Those records are precisely the
  // boot-time diagnostics you need when something goes wrong: hlcReset from
  // _hlcHeal(), storagePersist, the reconcile lifecycle pair. They could never be
  // restored from a backup and never left the device, and the import dialog
  // counted them as "already present, skipped".
  const rec = (typeof syncEventUid==="function" && typeof syncDeviceId==="function")
    ? Object.assign({ts:Date.now(), uid:syncEventUid(), dev:syncDeviceId()}, ev)
    : Object.assign({ts:Date.now(), uid:'loc-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9)}, ev);
  // 2026-07-29 hardening (W2.4): wire tx.onabort/tx.onerror so an async IndexedDB
  // transaction failure is no longer invisible -- previously only a synchronous
  // try/catch around the transaction+add call existed, with a silent swallow and
  // NO abort/error handlers at all. Retry happens ONCE, on a fresh transaction,
  // and ONLY from tx.onabort -- abort is a definitive "this transaction did NOT
  // commit" signal, so retrying here can never duplicate a record whose original
  // transaction actually committed late. A timer-based retry could not make that
  // guarantee (the original might commit after the timer fires) and was rejected
  // for that reason. attempt() recurses into the retry at most once: the only
  // call to attempt(db,true) is guarded by "!isRetry", and the isRetry===true
  // branch never calls attempt() again -- so this can never loop.
  // NOTE: this is defensive hardening against a failure mode that has NOT been
  // observed, not the fix for the 2026-07-28 event gap -- on that date this same
  // device successfully wrote 9 events (storagePersist, lifecycle x4, miss x3,
  // purchase) through this identical logEvent() -> IndexedDB path, so IndexedDB
  // was healthy and logEvent() was working that day. A future reader must not
  // mistake this hardening for that root-cause fix.
  function _logEventDiag(kind, data){
    if(typeof _qDiagPush === "function"){ try{ _qDiagPush(kind, data); }catch(e){} }
  }
  function attempt(db, isRetry){
    try{
      const tx = db.transaction(EVENTS_STORE, "readwrite");
      tx.objectStore(EVENTS_STORE).add(rec);
      tx.onabort = function(){
        if(isRetry){
          _logEventDiag('logEventRetryFailed', {kind:rec.kind, taskId:rec.taskId, msg:(tx.error&&tx.error.message)||String(tx.error)});
        } else {
          attempt(db, true);
        }
      };
      tx.onerror = function(){
        _logEventDiag('logEventTxError', {kind:rec.kind, taskId:rec.taskId, msg:(tx.error&&tx.error.message)||String(tx.error)});
      };
    }catch(e){
      const again = (!isRetry && typeof _idbReopen==="function") ? _idbReopen(e) : null;
      if(again){ again.then(db2=>attempt(db2, true)).catch(()=>{}); return; }
      _logEventDiag('logEventSync', {kind:rec.kind, taskId:rec.taskId, msg:String((e&&e.message)||e)});
    }
  }
  idbOpen().then(db=>attempt(db, false)).catch(()=>{ /* IDB unavailable (e.g. private mode) — silently skip logging */ });
}
/* BEGIN_EVENTS_HELPERS */
// Async read API: resolve to events in [from,to] (ms, inclusive) optionally
// filtered by kind and/or taskId. Uses the ts index range so we never load the
// whole store for a windowed query. Returns [] on any failure (never throws).
var DIAGNOSTIC_KINDS = ['lifecycle','storagePersist','webLocksUnavailable','clockSkew','hlcReset','multiTabClobberAvoided','quotaError'];
function getEvents(opts){
  opts = opts || {};
  const from = (opts.from!=null) ? opts.from : -Infinity;
  const to   = (opts.to!=null)   ? opts.to   : Infinity;
  const wantKind = opts.kind || null;
  const wantTask = opts.taskId || null;
  const includeDiag = !!opts.includeDiag;
  // 2026-09-19 (round 3, item 4): opt-in failure reporting. By default every IDB
  // failure here resolves [] -- or, on a mid-cursor error, the PARTIAL rows read so
  // far -- which is right for the read-only UI callers (an empty feed beats a
  // crash) but WRONG for a caller building a duplicate guard: a short list there
  // silently duplicates data. With `strict:true` every failure path resolves null
  // instead, so such a caller can tell "nothing stored" from "could not read".
  // The default [] is only for display.
  const strict = !!opts.strict;
  return idbOpen().then(db=>new Promise((resolve)=>{
    const out=[];
    let tx;
    try{ tx = db.transaction(EVENTS_STORE, "readonly"); }
    catch(e){ resolve(strict ? null : []); return; }
    const store = tx.objectStore(EVENTS_STORE);
    let range=null;
    try{
      if(from!==-Infinity && to!==Infinity) range = IDBKeyRange.bound(from,to);
      else if(from!==-Infinity) range = IDBKeyRange.lowerBound(from);
      else if(to!==Infinity) range = IDBKeyRange.upperBound(to);
    }catch(e){ range=null; }
    const cursorReq = store.index("ts").openCursor(range);
    cursorReq.onsuccess = ()=>{
      const cur = cursorReq.result;
      if(!cur){ resolve(out); return; }
      const v = cur.value;
      const isDiag = DIAGNOSTIC_KINDS.indexOf(v.kind) >= 0;
      if(!isDiag || includeDiag || wantKind === v.kind){
        if((!wantKind || v.kind===wantKind) && (!wantTask || v.taskId===wantTask)) out.push(v);
      }
      cur.continue();
    };
    cursorReq.onerror = ()=>resolve(strict ? null : out);
  })).catch(()=>strict ? null : []);
}
// Count of stored events (diagnostic / docs). Resolves null when it cannot be read.
function countEvents(){
  return idbOpen().then(db=>new Promise((resolve)=>{
    try{
      const req = db.transaction(EVENTS_STORE,"readonly").objectStore(EVENTS_STORE).count();
      req.onsuccess=()=>resolve(req.result||0); req.onerror=()=>resolve(null);
    }catch(e){ resolve(null); }
  })).catch(()=>null);
}
// One-pass per-`dev` local event histogram (W6.16 divergence readout). A
// single cursor scan over the WHOLE store, not a scan repeated per known
// device -- the store holds ~7,250 records, so one pass building a
// histogram here is cheap while a per-device rescan would not be. Counts
// EVERY stored record regardless of kind (including diagnostic kinds),
// because the quantity being compared against a Dropbox event file for
// that dev is "how many raw records does this device hold", not a
// UI-filtered subset. Read-only, no network I/O. Resolves {} on any
// failure (missing IDB, missing store, etc.) -- never throws.
function evtDevHistogram(){
  if(typeof idbOpen !== "function" || typeof EVENTS_STORE === "undefined") return Promise.resolve({});
  return idbOpen().then(db=>new Promise((resolve)=>{
    const counts = {};
    let tx;
    try{ tx = db.transaction(EVENTS_STORE,"readonly"); }catch(e){ resolve(counts); return; }
    let cur;
    try{ cur = tx.objectStore(EVENTS_STORE).openCursor(); }catch(e){ resolve(counts); return; }
    cur.onsuccess = ()=>{
      const c = cur.result;
      if(!c){ resolve(counts); return; }
      const dev = (c.value && c.value.dev!=null) ? String(c.value.dev) : "(no dev)";
      counts[dev] = (counts[dev]||0) + 1;
      c.continue();
    };
    cur.onerror = ()=>resolve(counts);
  })).catch(()=>({}));
}
// --- event backfill (synthesized from Habitica history) --------------
// The importer emits a separate file of synthetic events (each flagged
// synthetic:true). These let the event-driven dashboard show usable data right
// after import, even though Habitica never recorded per-tap/per-subtask events.
// Loading is idempotent: we first delete any previously-loaded SYNTHETIC events
// (live events the user generated by tapping are kept), then bulk-add the file.
function clearAllEvents(){
  return idbOpen().then(db=>new Promise((resolve)=>{
    let tx;
    try{ tx = db.transaction(EVENTS_STORE,"readwrite"); }catch(e){ resolve(false); return; }
    try{ tx.objectStore(EVENTS_STORE).clear(); }catch(e){}
    tx.oncomplete=()=>resolve(true); tx.onerror=()=>resolve(false); tx.onabort=()=>resolve(false);
  })).catch(()=>false);
}
// For the reset: the automatic snapshots and the task pictures of this device. Local only, Dropbox keeps its files.
// False when a part could not be deleted; the other part is still tried.
async function clearSnapshotsAndPictures(){
  let ok=true;
  try{
    const db=await idbOpen();
    await new Promise((resolve,reject)=>{ const tx=db.transaction("backups","readwrite"); tx.objectStore("backups").clear();
      tx.oncomplete=()=>resolve(); tx.onerror=tx.onabort=()=>reject(tx.error); });
  }catch(e){ ok=false; }
  try{ await attTx('readwrite', st=>{ st.clear(); }); }catch(e){ ok=false; }
  Object.keys(ATT_URLS).forEach(k=>{ try{ URL.revokeObjectURL(ATT_URLS[k]); }catch(e){} delete ATT_URLS[k]; });
  return ok;
}
function clearSyntheticEvents(){
  return idbOpen().then(db=>new Promise((resolve)=>{
    let removed=0, tx;
    try{ tx = db.transaction(EVENTS_STORE,"readwrite"); }catch(e){ resolve(0); return; }
    const cur = tx.objectStore(EVENTS_STORE).openCursor();
    cur.onsuccess = ()=>{ const c=cur.result;
      if(!c){ return; }
      if(c.value && c.value.synthetic){ try{c.delete();}catch(e){} removed++; }
      c.continue();
    };
    tx.oncomplete = ()=>resolve(removed);
    tx.onerror = ()=>resolve(removed);
    tx.onabort = ()=>resolve(removed);
  })).catch(()=>0);
}
// One-time purge of 'lifecycle' diagnostic events written by an earlier
// build of the Phase C instrumentation, which (bug, fixed 2026-07-11) logged
// on every save() -- including the 400ms-debounced scroll-driven save() --
// and flooded the user-facing Activity Feed with "System action" rows. Safe
// to run unconditionally: getEvents() now filters these out of every normal
// read regardless, so this is strictly a storage/hygiene cleanup, not a
// correctness fix on its own.
function clearLifecycleEvents(){
  return idbOpen().then(db=>new Promise((resolve)=>{
    let removed=0, tx;
    try{ tx = db.transaction(EVENTS_STORE,"readwrite"); }catch(e){ resolve(0); return; }
    const cur = tx.objectStore(EVENTS_STORE).openCursor();
    cur.onsuccess = ()=>{ const c=cur.result;
      if(!c){ return; }
      if(c.value && c.value.kind==="lifecycle"){ try{c.delete();}catch(e){} removed++; }
      c.continue();
    };
    tx.oncomplete = ()=>resolve(removed);
    tx.onerror = ()=>resolve(removed);
    tx.onabort = ()=>resolve(removed);
  })).catch(()=>0);
}
// --- opt-in re-publish of imported (Habitica backfill) event history -----
// (2026-07-29 W6.14) evtUploadable()/evtOwnMonthRecords() (sync.js) now
// exclude `imported` records (reparentEventsForImport(), above) the same
// way they have always excluded `synthetic` ones -- otherwise re-uploading
// an imported record republishes ANOTHER device's history under THIS
// device's uid, a duplicate no uid-based dedup can collapse (the concrete
// harm this task exists to remove). That default means imported history
// (5,629 records measured 2026-07-29, the pre-2026-07 Habitica backfill)
// will never reach another device via sync, with no migration bringing it
// across. This is the explicit, user-triggered opt-in escape hatch: it sets
// `republish: true` on every imported record OWNED BY THIS DEVICE, which
// flips the sync.js gate back to including them. It deliberately does NOT
// strip `imported` -- doing so would destroy provenance and re-create the
// exact upload ambiguity this task removes.
//
// GUARANTEE: a `synthetic` (reconstructed/backfilled, see
// importEventsBackfill()) record can NEVER become republishable. This
// function's own eligibility filter excludes `!e.synthetic` records only
// (never sets republish on a synthetic one), AND -- independently, as a
// second, unconditional line of defense -- evtUploadable()/
// evtOwnMonthRecords() in sync.js check `!e.synthetic` as a separate,
// unconditional filter term that is never combined with the republish
// clause. So even if a `republish:true` flag were ever set on a synthetic
// record by some other code path, sync.js would still refuse to upload it.
// See tests/no-republish-imported.test.js for the regression test.
//
// Gated behind confirmDialog() (Promise-based; toast() is fire-and-forget
// and cannot ask "Continue?") because this permanently expands what leaves
// the device -- it must never fire silently as a side effect of anything
// else. Exposed only from showSyncDebugOverlay() (below), not Settings
// proper, consistent with the other recovery controls added there.
function countRepublishEligible(myDev){
  return idbOpen().then(db=>new Promise((resolve)=>{
    let n=0, tx;
    try{ tx = db.transaction(EVENTS_STORE,"readonly"); }catch(e){ resolve(0); return; }
    const cur = tx.objectStore(EVENTS_STORE).openCursor();
    cur.onsuccess = ()=>{ const c=cur.result;
      if(!c){ resolve(n); return; }
      const v = c.value;
      if(v && v.imported===true && v.dev===myDev && !v.synthetic && !v.republish) n++;
      c.continue();
    };
    cur.onerror = ()=>resolve(n);
  })).catch(()=>0);
}
function republishImportedEvents(){
  const myDev = (typeof syncDeviceId==='function') ? syncDeviceId() : null;
  if(!myDev){ toast(tr('Cannot republish: no device id set.')); return Promise.resolve(0); }
  return countRepublishEligible(myDev).then(n=>{
    if(n===0){ toast(tr('No imported records on this device are eligible to republish.')); return 0; }
    const msg = trn('Republish {n} imported event to Dropbox sync? This will make them visible to your other devices.', 'Republish {n} imported events to Dropbox sync? This will make them visible to your other devices.', n);
    return confirmDialog(tr('Republish Imported History'), msg).then(ok=>{
      if(!ok){ toast(tr('Republish cancelled.')); return 0; }
      return idbOpen().then(db=>new Promise((resolve)=>{
        let updated=0, tx;
        try{ tx = db.transaction(EVENTS_STORE,"readwrite"); }catch(e){ resolve({updated:0, ok:false}); return; }
        const cur = tx.objectStore(EVENTS_STORE).openCursor();
        cur.onsuccess = ()=>{ const c=cur.result;
          if(!c){ return; }
          const v = c.value;
          if(v && v.imported===true && v.dev===myDev && !v.synthetic && !v.republish){
            v.republish = true;
            try{ c.update(v); }catch(e){}
            updated++;
          }
          c.continue();
        };
        tx.oncomplete = ()=>resolve({updated:updated, ok:true});
        // ROUND-1 FINDING 8 (2026-09-19), second half. All three handlers used to
        // resolve the SAME `updated` count, so an aborted transaction toasted a
        // success. An IndexedDB abort rolls the whole transaction back, so the
        // records the cursor walked were NOT flagged — the honest count is 0, and
        // the caller must not go on to push or claim anything happened. Same shape
        // as finding 7 (evtInsertNew) in a lower-stakes place.
        tx.onerror = ()=>resolve({updated:0, ok:false});
        tx.onabort = ()=>resolve({updated:0, ok:false});
      })).then(res=>{
        if(!res.ok){
          toast(tr('Republish failed: nothing was changed.'));
          return 0;
        }
        const updated = res.updated;
        if(updated===0){ toast(trn('Republished {n} imported event.', 'Republished {n} imported events.', updated)); return 0; }
        // ROUND-1 FINDING 8, first half: flagging is not publishing. These records
        // are historical, so they sit BELOW the sync watermark and no ordinary push
        // selects them; syncEventsRepublishPush() re-scans from zero. Everything is
        // `typeof`-guarded because sync.js is a separate script loaded AFTER app.js
        // (and tests/no-republish-imported.test.js extracts this function on its
        // own, with neither global defined) — an unguarded reference here is a
        // ReferenceError in exactly the path the user just opted into.
        const scfg = (typeof syncCfg==='function') ? (syncCfg()||{}) : {};
        const canPush = !!scfg.enabled && typeof syncEventsRepublishPush==='function';
        if(!canPush){
          toast(trn('Republished {n} imported event. They will go out when Dropbox sync is connected.', 'Republished {n} imported events. They will go out when Dropbox sync is connected.', updated));
          return updated;
        }
        toast(trn('Republished {n} imported event. Pushing to Dropbox…', 'Republished {n} imported events. Pushing to Dropbox…', updated));
        return Promise.resolve().then(()=>syncEventsRepublishPush()).then(()=>{
          toast(trn('Republished {n} imported event and pushed them to Dropbox.', 'Republished {n} imported events and pushed them to Dropbox.', updated));
          return updated;
        }).catch(e=>{
          // The flags are committed and durable, so the next ordinary round still
          // carries them. Say that instead of implying the opt-in was lost.
          if(typeof _qDiagPush==='function') _qDiagPush('republishPushFailed', { n: updated, err: (e && e.message) || String(e) });
          toast(trn('Republished {n} imported event, but the push failed. They will go out on the next sync.', 'Republished {n} imported events, but the push failed. They will go out on the next sync.', updated));
          return updated;
        });
      });
    });
  }).catch(()=>0);
}
// Merge-filter for incoming sync/import events: a pure union-insert used to
// decide which records from an incoming batch (a downloaded sync file, or an
// imported/reparented list) are genuinely new versus already known. Dedupes
// on TWO independent keys -- the stable event uid, AND a content signature --
// because reparentEventsForImport() (below) rewrites e.dev and rehashes
// e.uid via eventUidOf() on the import path, and eventUidOf() hashes dev as
// one of its input fields. So the SAME logical event can arrive once via
// import (reparented, new uid) and once via cross-device sync (original
// uid) -- two different uids for one real tap. uid-only dedup would let the
// duplicate through; the signature catches it. Modeled on evtIncomingFilter
// (sync.js) but pure: no IDB, no S, no globals, no mutation of inputs.
//
// Residual, accepted risk: sig() can in principle collide for two genuinely
// distinct taps on the same task, same direction, same rep count, in the
// same millisecond. That is not real user behaviour.
function eventMergeSig(r){
  // 2026-09-18 (round 2): include the fields that actually distinguish two records
  // logged in the same millisecond. The old five-field signature omitted `detail`,
  // `subId` and `done`, and the app emits same-ts pairs synchronously from ONE DOM
  // event: flushState() and the Tier-1 snapshot handler are both bound to
  // visibilitychange, and again to pagehide, so each backgrounding writes two
  // lifecycle records with the same Date.now() and different `detail`. On a restore
  // the second was dropped by the signature gate and counted as "already present",
  // which is also why the dialog could say "N already present" against an empty
  // store. The documented residual risk (two identical taps in one millisecond)
  // is unchanged.
  return [r.ts, r.kind, r.taskId || '', r.dir || 0, r.reps || 0,
          r.detail || '', r.subId || '', (r.done === undefined ? '' : (r.done ? 1 : 0))].join('|');
}
// Deterministic tie-breaker for a uid COLLISION -- two logically different
// events that hashed to the same 'rep-...' uid. Derived from the content
// signature, so the same colliding record always lands on the same re-minted
// uid: a second import of the same file dedupes normally instead of piling up
// a fresh uid per attempt. Kept out of eventUidOf()'s own hash space by the
// '~' separator, which eventUidOf() never emits.
function eventUidDisambiguate(uid, sig){
  let h = 0x811c9dc5;
  const s = String(sig);
  for(let i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return String(uid) + '~' + (h>>>0).toString(16);
}
// `existingUids` may be either a Set of uids (legacy callers, no collision
// handling) or a Map uid -> eventMergeSig(record). With a Map, a uid that is
// already known but whose CONTENT SIGNATURE differs is treated as a hash
// COLLISION, not a duplicate: the record is kept under a re-minted uid rather
// than dropped. Before 2026-09-18 the uid check ran first and returned
// immediately, so the content-signature safety net below never saw a colliding
// record and the event was lost permanently. eventUidOf()'s digest was widened
// to 64 bits in the same edit, which makes collisions vanishingly unlikely --
// this branch is the net for the ones that still happen, and for the legacy
// 32-bit uids already sitting in every existing store.
function eventMergeFilter(incoming, existingUids, existingSigSet){
  const add = []; let skipped = 0;
  const seenUid = new Set(); const seenSig = new Set();
  const uidSigs = (existingUids && typeof existingUids.get === 'function') ? existingUids : null;
  (Array.isArray(incoming) ? incoming : []).forEach(r=>{
    if(!r || typeof r !== "object" || !r.uid || typeof r.ts !== "number"){ skipped++; return; }
    const sig = eventMergeSig(r);
    if(existingSigSet && existingSigSet.has(sig)){ skipped++; return; }
    if(seenSig.has(sig)){ skipped++; return; }
    let uid = r.uid;
    if(existingUids && existingUids.has(uid)){
      // No Map => no signature to compare against => keep the old, lossy
      // behaviour rather than guess. With a Map, an equal signature is a real
      // duplicate and an unequal one is a collision.
      if(!uidSigs || uidSigs.get(uid) === sig){ skipped++; return; }
      uid = eventUidDisambiguate(uid, sig);
      if(existingUids.has(uid)){ skipped++; return; }
    }
    if(seenUid.has(uid)){
      uid = eventUidDisambiguate(uid, sig);
      if(seenUid.has(uid) || (existingUids && existingUids.has(uid))){ skipped++; return; }
    }
    seenUid.add(uid); seenSig.add(sig);
    add.push(uid === r.uid ? r : Object.assign({}, r, { uid: uid }));
  });
  return { add: add, skipped: skipped };
}
/* END_EVENTS_HELPERS */
// Stable, synchronous event uid derived from content. Used when re-parenting
// imported events so a re-import of the same merged file dedupes via the
// existing uploaded-uid set (evtIncomingFilter) instead of doubling. FNV-1a
// over the fields that define a unique event; a changed field => new uid.
function eventUidOf(rec, idx){
  if(!rec || typeof rec!=='object') return '';
  // Content hash, 64 bits. The ORIGINAL fields are included so the SAME record
  // always hashes the same (idempotent re-import), and enough distinct fields
  // are covered -- including the original record id and stable array position
  // -- that two logically different events are very unlikely to share a uid.
  //
  // 2026-09-18: this comment used to claim collisions were IMPOSSIBLE and the
  // digest was 32 bits. Measured on the real generator: 1 collision at 60k
  // events, 3 at 120k, against a 200k hard cap -- and a collision made
  // evtIncomingFilter/eventMergeFilter drop the losing event forever. Widened
  // to 64 bits (expected collisions at 200k: ~1e-9). "Very unlikely" is still
  // not "impossible", so both dedup filters now compare the content signature
  // on a uid hit and keep a colliding record under a re-minted uid.
  //
  // MIGRATION NOTE. Only re-parented import records carry a 'rep-' uid; real
  // taps get a random uid from syncEventUid(). Stores written by earlier builds
  // keep their 32-bit 'rep-xxxxxxxx' uids and are NOT rewritten -- nothing
  // reads a uid's width. A re-import of the same backup on this build mints a
  // wider uid for an event already stored under the old one; the content
  // signature catches that on both the import path (eventMergeFilter) and the
  // sync ingest path (evtIncomingFilter), so it dedupes instead of doubling.
  const ts = (typeof rec.ts==='number') ? rec.ts : 0;
  const kind = rec.kind || '';
  const taskId = rec.taskId || '';
  const taskTitle = rec.taskTitle || '';
  const dir = rec.dir || '';
  const dev = rec.dev || '';
  const uid = rec.uid || '';
  const value = (typeof rec.value==='number') ? rec.value : '';
  const reps = (typeof rec.reps==='number') ? rec.reps : '';
  const src = rec.source || '';
  const subId = rec.subId || '';
  const subText = rec.subText || '';
  const notes = rec.notes || '';
  const origId = rec.id || '';
  const pos = (typeof idx==='number') ? idx : -1;
  const str = [ts,kind,taskId,taskTitle,dir,dev,uid,value,reps,src,subId,subText,notes,origId,pos].join('\u0001');
  // Lane A: plain FNV-1a, forward. Lane B: a different constant set, walked
  // BACKWARDS with the position mixed in and an avalanche step per character,
  // so the two lanes do not move together on small input changes. Concatenated
  // as two fixed-width 8-hex-digit halves -- fixed width matters, otherwise a
  // short lane A would blur the boundary and cost real bits.
  let a = 0x811c9dc5;
  for(let i=0;i<str.length;i++){
    a ^= str.charCodeAt(i);
    a = Math.imul(a, 0x01000193);
  }
  let b = (0x9e3779b9 ^ str.length) >>> 0;
  for(let i=str.length-1;i>=0;i--){
    b ^= (str.charCodeAt(i) + (i & 0xff));
    b = Math.imul(b, 0x85ebca6b);
    b ^= b >>> 13;
  }
  b = Math.imul(b ^ (b >>> 16), 0xc2b2ae35);
  b ^= b >>> 16;
  // Padded inline rather than via a helper on purpose: several tests extract
  // eventUidOf() on its own with tests/_extract.js, and a new free-function
  // dependency would make every one of them throw ReferenceError.
  const hexA = ('00000000' + ((a>>>0).toString(16))).slice(-8);
  const hexB = ('00000000' + ((b>>>0).toString(16))).slice(-8);
  return 'rep-' + hexA + hexB;
}
// Re-parent imported events to THIS device so they pass the normal sync
// upload/ingest gates (evtUploadable / evtIncomingFilter) and propagate to
// other devices. Records already owned by this device (real taps) are left
// untouched. Synthetic / dev:null / dev:undefined / other-device records are
// stamped with this device id, given a stable content-hash uid, and cleared of
// the synthetic flag so they become first-class owned data. History content
// (ts/kind/taskId/taskTitle/value/reps/source/...) is preserved verbatim.
function reparentEventsForImport(list){
  if(!Array.isArray(list)) return list;
  const myDev = (typeof syncDeviceId==='function') ? syncDeviceId() : null;
  for(let i=0;i<list.length;i++){
    const e = list[i];
    if(!e || typeof e!=='object') continue;
    delete e.id;
    const owned = myDev && e.dev===myDev && e.uid;
    if(owned) continue; // preserve original uid/dev for my own real taps
    // F56: a real event of another device keeps its uid too (as in Questa-Android). With a new one, its
    // original from Dropbox came as a second copy.
    if(e.uid && e.dev && !e.synthetic){ delete e.republish; e.imported = true; continue; }
    // (2026-07-29 W6.14) Preserve provenance: origDev keeps the record's
    // PRE-reparenting dev (the device that actually generated it), captured
    // before e.dev is overwritten below, so the true origin stays
    // recoverable even though e.dev now reads as this device.
    e.origDev = e.dev;
    if(myDev) e.dev = myDev;
    e.uid = eventUidOf(e, i);
    if('synthetic' in e) delete e.synthetic;
    // 2026-09-18 (round 2): drop the republish opt-in too. evtUploadable lifts the
    // imported-exclusion only for `e.republish === true`, and that flag used to
    // survive export -> import onto a NEW device. Device C would then re-upload
    // device A's history under C's own device id -- "publishing ANOTHER device's
    // history under THIS device's uid, permanently duplicating it", exactly what
    // the guard exists to prevent -- with no opt-in ever given on C. The opt-in
    // must be re-given per device.
    if('republish' in e) delete e.republish;
    e.imported = true;
  }
  return list;
}
// Summarise a reparented event list so the import report can reconcile the
// stored count against what the Activity Feed will actually show. The feed
// hides DIAGNOSTIC_KINDS and applies a date window, so a raw 'N events'
// count can look like a discrepancy vs the visible feed. This makes the
// breakdown explicit: total stored, system/diagnostic hidden, user-visible,
// and a per-category split (habit/daily/todo/system).
function eventImportSummary(list){
  const arr = Array.isArray(list) ? list : [];
  let total = 0, diag = 0;
  const byCat = { habit: 0, daily: 0, todo: 0, system: 0 };
  for(const e of arr){
    if(!e || typeof e!=='object') continue;
    total++;
    const isDiag = DIAGNOSTIC_KINDS.indexOf(e.kind) >= 0;
    if(isDiag){ diag++; continue; }
    const cat = getEventCategory(e);
    if(byCat[cat] != null) byCat[cat]++; else byCat.system++;
  }
  const visible = total - diag;
  return { total: total, diagnostic: diag, visible: visible, byCat: byCat };
}
function eventImportSummaryText(sum){
  if(!sum) return '';
  const c = sum.byCat || {};
  return sum.total + ' stored total \u00b7 ' + sum.visible + ' visible in feed \u00b7 '
    + sum.diagnostic + ' system/diagnostic hidden \u00b7 '
    + 'Habits ' + (c.habit||0) + ', Dailies ' + (c.daily||0) + ', To-dos ' + (c.todo||0) + ', System ' + (c.system||0);
}
// Compact, mobile-friendly HTML summary for the import-completion dialog.
// Uses a small two-column table so the stored/visible/diagnostic split and the
// per-category counts are scannable at a glance, and explains why the feed
// count can be lower than the stored total without looking like a bug.
function eventImportSummaryHTML(sum){
  if(!sum) return '';
  const c = sum.byCat || {};
  const row = (k,v) => '<tr><td class="evsK">'+k+'</td><td class="evsV">'+v+'</td></tr>';
  return '<div class="evSummary">'
    + '<table class="evSummaryTbl">'
    + row(esc(tr('Stored total')), sum.total)
    + row(esc(tr('Visible in feed')), sum.visible)
    + row(esc(tr('System / diagnostic hidden')), sum.diagnostic)
    + '</table>'
    + '<div class="evSummaryCat">'
    + '<span>'+esc(tr('tab|Habits'))+' <b>'+(c.habit||0)+'</b></span>'
    + '<span>'+esc(tr('tab|Dailies'))+' <b>'+(c.daily||0)+'</b></span>'
    + '<span>'+esc(tr('tab|To-dos'))+' <b>'+(c.todo||0)+'</b></span>'
    + '<span>'+esc(tr('System'))+' <b>'+(c.system||0)+'</b></span>'
    + '</div>'
    + '<p class="evSummaryNote">'+esc(trn('The feed hides {n} system/diagnostic events and follows the date window, so its count (under “All”) may be lower than stored. Imported events stay on this device — they are not synced to your other devices unless you use “Republish imported events”, and events older than about 18 months are pruned.', 'The feed hides {n} system/diagnostic events and follows the date window, so its count (under “All”) may be lower than stored. Imported events stay on this device — they are not synced to your other devices unless you use “Republish imported events”, and events older than about 18 months are pruned.', sum.diagnostic))+'</p>'
    + '</div>';
}
function bulkAddEvents(list){
  // Always resolves {added, failed, aborted}. All or nothing: after one failed row IndexedDB
  // takes back the whole transaction, so a failure means added 0 (F77).
  const nothing = path => {
    if(typeof _qDiagPush === "function") _qDiagPush('bulkAddEventsFailed', { attempted: (list||[]).length, added: 0, failed: (list||[]).length, aborted: true, path });
    return {added:0, failed:(list||[]).length, aborted:true};
  };
  return idbOpen().then(db=>new Promise((resolve)=>{
    let added=0, tx;
    try{ tx = db.transaction(EVENTS_STORE,"readwrite"); }catch(e){ resolve(nothing('txThrow')); return; }
    const store = tx.objectStore(EVENTS_STORE);
    list.forEach(ev=>{
      if(!ev || typeof ev!=="object") return;
      const rec = Object.assign({}, ev); delete rec.id;
      if(typeof rec.ts!=="number") rec.ts = Date.now();
      const req = store.add(rec);
      req.onsuccess = ()=>{ added++; };
    });
    tx.oncomplete = ()=>resolve({added, failed:0, aborted:false});
    tx.onabort = ()=>resolve(nothing('txAbort'));   // also follows every failed request
  })).catch(()=>nothing('idbOpenReject'));
}
// SHA-256 hash for backup integrity verification. Falls back to a simple
// length-based digest when Web Crypto is unavailable (e.g. insecure context).
//
// 2026-09-19 (round 3, review item 6): the fallback used to be INVISIBLE. A
// backup written on a plain-HTTP origin (not a secure context, so no
// crypto.subtle) got the weak 32-bit digest, the file recorded only the digest
// and never which algorithm made it, and importing that same file over HTTPS
// re-hashed it with SHA-256, mismatched, and refused it as "corrupted or
// tampered with". The user's own backup became unrestorable. The algorithm is
// now a named, selectable thing: hashAlgoName() reports what THIS context can
// do, and computeHashWith() reproduces a named algorithm on demand.
//
// Best-effort digest. Behaviour is UNCHANGED on purpose: writeSnapshot() hashes
// and verifies inside one session, so it can never straddle two algorithms and
// needs no algorithm record.
async function computeHash(str){
  if(typeof crypto!=="undefined" && crypto.subtle && crypto.subtle.digest){
    try{
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
      return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,"0")).join("");
    }catch(e){ /* fall through */ }
  }
  // Fallback: deterministic string-length-based hash when crypto unavailable
  return _hashFallback32(str);
}
function _hashFallback32(str){
  let h = 0;
  for(let i=0; i<str.length; i++){ h = ((h<<5)-h)+str.charCodeAt(i); h |= 0; }
  return 'fallback-' + Math.abs(h).toString(16).padStart(8,'0');
}
// 'sha256' when this context has Web Crypto, otherwise 'fallback32'.
function hashAlgoName(){
  return (typeof crypto!=="undefined" && crypto.subtle && crypto.subtle.digest)
    ? 'sha256' : 'fallback32';
}
// Hash with a NAMED algorithm. Unlike computeHash() this never silently
// downgrades: asking for sha256 where Web Crypto is missing rejects, so the
// caller can decide (importData skips the integrity gate rather than calling a
// good backup corrupt). The gate is a corruption check, not a signature.
async function computeHashWith(str, algo){
  if(algo === 'fallback32') return _hashFallback32(str);
  if(algo !== 'sha256'){
    const e = new Error('Unknown hash algorithm "' + algo + '"');
    e.code = 'QUESTA_HASH_ALGO_UNKNOWN';
    throw e;
  }
  if(!(typeof crypto!=="undefined" && crypto.subtle && crypto.subtle.digest)){
    const e = new Error('SHA-256 is unavailable in this context (not a secure origin)');
    e.code = 'QUESTA_HASH_ALGO_UNAVAILABLE';
    throw e;
  }
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,"0")).join("");
}

// --- Backup snapshot read/list (Tier-1 core write/verify) --------------------
// All snapshots, newest first, without their payload: on a phone that is many megabytes, and
// this runs while the app goes to the background. readSnapshot(id) has the payload.
async function listSnapshots(){
  try{
    const db = await idbOpen();
    const tx = db.transaction("backups","readonly");
    const store = tx.objectStore("backups");
    return await new Promise((resolve,reject)=>{
      const out=[];
      const req = store.openCursor();
      req.onsuccess = ()=>{ const c=req.result;
        if(!c){ resolve(out.sort((a,b)=>b.ts-a.ts)); return; }
        const v = c.value;
        out.push({ id:v.id, ts:v.ts, type:v.type, tier:v.tier, verified:v.verified, counts:v.counts, size:(v.payload||"").length });
        c.continue(); };
      req.onerror = ()=>reject(req.error);
    });
  }catch(e){ console.error("listSnapshots failed:",e); return []; }
}
// F6 (2026-08-18): decide whether the startup snapshot is worth writing.
// Fires when ANY of: state changed since the last snapshot; OR no snapshot exists at all;
// OR the newest snapshot is older than 12 h. Matches docs/BACKUP-USER-GUIDE.md:30-34.
// The "no snapshots" clause is NOT about fresh installs — it is the once-per-session
// backstop for browsers where visibilitychange/pagehide never fire before the page is
// killed (iOS Safari class, AGENTS.md §5). Do not remove it as redundant.
// Cost: the "backups" store has no index and listSnapshots() cursors every record
// pushing the whole value, payload included — using it here would deserialise every
// snapshot on every boot. So read the newest ts with a REVERSE cursor and stop at the
// first record. No IDB_VERSION bump: a reverse cursor needs no new index.
async function _shouldStartupSnapshot(){
  if(IS_DIRTY) return true;
  try{
    const db = await idbOpen();
    const tx = db.transaction("backups","readonly");
    const store = tx.objectStore("backups");
    const newestTs = await new Promise((resolve,reject)=>{
      const req = store.openCursor(null,"prev");
      req.onsuccess = ()=>{ const c=req.result;
        if(!c){ resolve(null); return; }
        resolve(Number(c.value && c.value.ts) || 0); }; // first record only — never c.continue()
      req.onerror = ()=>reject(req.error);
    });
    if(newestTs === null) return true;            // empty store: once-per-session backstop
    return (Date.now() - newestTs) > 43200000;    // 12 h
  }catch(e){ return true; }                        // cannot tell: prefer having a backup
}
// ---- avatar de-duplication (2026-09-19, round 3, item 15) -----------------
// S.char.faceImg is a base64 data URL, and every snapshot used to carry its own
// full copy: one ~100 KB image multiplied by the whole GFS snapshot set, in the
// same IndexedDB the event log competes for. The image is now written ONCE per
// distinct hash into the syncmeta store and each snapshot carries only the hash.
//
// Why syncmeta and not a new object store: a new store needs an IDB_VERSION
// bump, and a bumped database cannot be opened by an older build at all -- a
// service-worker rollback would take the whole app down, not just the avatar.
// syncmeta already exists at version 4, so nothing about the schema changes.
//
// Forward/backward shape: the reference lives in a NEW top-level `avatarRef`
// field on the payload and `char.faceImg` is simply absent. An older build
// restoring a newer snapshot ignores the unknown field and finds no avatar, so
// the user sees a blank avatar and re-picks one -- it does not see a broken
// image, and nothing throws. A newer build restoring an OLDER snapshot finds
// faceImg inline exactly as before and never consults avatarRef.
const AVATAR_KEY_PREFIX = "avatar:";
// Below this, the indirection costs more than it saves.
const AVATAR_INLINE_MAX = 2048;
// Distinct avatars to retain. The user has one at a time; this is headroom for
// a few changes of mind so older snapshots stay restorable.
const AVATAR_KEEP_MAX = 5;

async function avatarPut(hash, dataUrl){
  try{
    const db = await idbOpen();
    if(!db) return false;
    const tx = db.transaction("syncmeta","readwrite");
    const store = tx.objectStore("syncmeta");
    store.put({ img: dataUrl, at: Date.now() }, AVATAR_KEY_PREFIX + hash);
    // Prune by age, oldest first, and ONLY our own keys -- syncmeta also holds
    // 'base', the last synced sync baseline, which must never be touched here.
    //
    // Both reads are issued in the SAME synchronous turn on purpose. Awaiting
    // getAllKeys() and then issuing a store.get() per key from the resulting
    // microtask is the classic way to meet TransactionInactiveError, and here it
    // would fail silently -- the catch returns false and the avatar just stays
    // inline. getAllKeys() and getAll() return their results in the same order
    // by spec, so one paired wait replaces N follow-up reads.
    const pairs = await new Promise(res=>{
      const rk = store.getAllKeys();
      const rv = store.getAll();
      let ks = null, vs = null;
      const settle = ()=>{ if(ks !== null && vs !== null) res({ keys: ks, vals: vs }); };
      rk.onsuccess = ()=>{ ks = rk.result || []; settle(); };
      rk.onerror   = ()=>{ ks = []; settle(); };
      rv.onsuccess = ()=>{ vs = rv.result || []; settle(); };
      rv.onerror   = ()=>{ vs = []; settle(); };
    });
    const mine = [];
    pairs.keys.forEach((k, i)=>{
      if(typeof k === "string" && k.indexOf(AVATAR_KEY_PREFIX) === 0){
        mine.push({ k: k, at: Number(pairs.vals[i] && pairs.vals[i].at) || 0 });
      }
    });
    if(mine.length > AVATAR_KEEP_MAX){
      mine.sort((a,b)=>a.at - b.at);
      mine.slice(0, mine.length - AVATAR_KEEP_MAX).forEach(e=>{
        // Never evict the one we just wrote, whatever its stamp says.
        if(e.k !== AVATAR_KEY_PREFIX + hash) store.delete(e.k);
      });
    }
    return await new Promise(res=>{ tx.oncomplete=()=>res(true); tx.onerror=()=>res(false); tx.onabort=()=>res(false); });
  }catch(e){ return false; }
}

async function avatarGet(hash){
  try{
    const db = await idbOpen();
    if(!db) return null;
    return await new Promise(res=>{
      const rq = db.transaction("syncmeta","readonly").objectStore("syncmeta").get(AVATAR_KEY_PREFIX + hash);
      rq.onsuccess = ()=>{ const v = rq.result; res(v && typeof v.img === "string" ? v.img : null); };
      rq.onerror = ()=>res(null);
    });
  }catch(e){ return null; }
}

async function readSnapshot(id){
  try{
    const db = await idbOpen();
    return await new Promise((resolve,reject)=>{
      const req = db.transaction("backups","readonly").objectStore("backups").get(id);
      req.onsuccess = ()=>resolve(req.result||null);
      req.onerror = ()=>reject(req.error);
    });
  }catch(e){ console.error("readSnapshot failed:",e); return null; }
}
// The newest full snapshot. One dated in the future (the clock was ahead) does not count, or
// the deltas after it would hold no events; an unverified one cannot be restored.
function _lastFull(snaps){ const t = Date.now(); return snaps.find(s => s.type === "full" && s.verified && s.ts <= t); }
async function writeSnapshot(type, tier, state){   // state: another one than S
  const S0 = state || S;
  try{
    const db = await idbOpen();
    let events = [];
    if(type === "full"){
      events = await getEvents({includeDiag:true, strict:true});
    } else {
      try{
        const lastBaseline = _lastFull(await listSnapshots());
        const since = lastBaseline ? lastBaseline.ts : 0;
        events = await getEvents({from: since, includeDiag:true, strict:true});
      }catch(e){
        console.warn("Delta snapshot fallback to full", e);
        events = await getEvents({includeDiag:true, strict:true});
        type = "full";
      }
    }
    // No snapshot is better than a "verified" one without its events: the marker
    // stays where it is and the next occasion tries again.
    if(!events) throw new Error("the event log could not be read");
    // 2026-09-19 (round 3, item 15): park the avatar instead of inlining it.
    // Two rules this must never break. (1) The live S is NEVER mutated -- the
    // faceImg is removed from a shallow clone, because writeSnapshot runs
    // alongside ordinary use and stripping the real object would blank the
    // user's avatar on screen. (2) If parking FAILS for any reason, the inline
    // copy stays. A fatter snapshot is a cost; a snapshot that silently lost the
    // avatar is data loss.
    let _snapState = S0;
    let _avatarRef = null;
    const _face = (S0 && S0.char && typeof S0.char.faceImg === "string") ? S0.char.faceImg : "";
    if(_face && _face.length > AVATAR_INLINE_MAX){
      try{
        const _h = await computeHash(_face);
        if(_h && await avatarPut(_h, _face)){
          _avatarRef = _h;
          _snapState = Object.assign({}, S0, { char: Object.assign({}, S0.char) });
          delete _snapState.char.faceImg;
        }
      }catch(e){ _avatarRef = null; _snapState = S0; }
    }
    const body = {stateSnapshot: _snapState, events, avatarRef: _avatarRef};
    const game = typeof lanternSnapshotText==="function" ? await lanternSnapshotText() : null;
    if(game) body.lantern = game;
    const payload = JSON.stringify(body);
    const hash = await computeHash(payload);
    const rec = {
      payload, hash, type, tier: tier || null,
      appVersion: typeof APP_VERSION!=="undefined"?APP_VERSION:"unknown",
      ts: Date.now(),
      counts: {
        tasks: (S0.tasks||[]).length, rewards: (S0.rewards||[]).length,
        tags: (S0.tags||[]).length,
        views: ((S0.prefs&&S0.prefs.an&&S0.prefs.an.views)||[]).length,
        events: events.length
      },
      verified: false
    };
    const tx = db.transaction("backups","readwrite");
    const store = tx.objectStore("backups");
    const id = await new Promise((resolve,reject)=>{
      const req = store.add(rec);
      req.onsuccess = ()=>resolve(req.result);
      req.onerror = ()=>reject(req.error);
    });
    // 2026-09-18 (round 2): distinguish COMMIT from abort. This used to resolve the
    // same way on oncomplete, onerror and onabort, so an add that succeeded at
    // request level but failed at commit (quota) still reached `return id` below.
    // The caller then rotated older baselines away for one that was never stored.
    const _committed = await new Promise(r=>{ tx.oncomplete=()=>r(true); tx.onerror=()=>r(false); tx.onabort=()=>r(false); });
    if(!_committed){ console.error("writeSnapshot: transaction did not commit", id); return null; }
    // Write-then-verify: read back, recompute hash, mark verified or delete
    try{
      const tx2 = db.transaction("backups","readonly");
      const store2 = tx2.objectStore("backups");
      const saved = await new Promise((resolve,reject)=>{
        const req = store2.get(id);
        req.onsuccess = ()=>resolve(req.result);
        req.onerror = ()=>reject(req.error);
      });
      if(saved){
        const check = await computeHash(saved.payload);
        if(check === saved.hash){
          const tx3 = db.transaction("backups","readwrite");
          const store3 = tx3.objectStore("backups");
          saved.verified = true; store3.put(saved);
        } else {
          const tx3 = db.transaction("backups","readwrite");
          const store3 = tx3.objectStore("backups");
          store3.delete(id);
          console.error("Snapshot verification failed - hash mismatch, deleted record", id);
          return null;   // 2026-09-18 round 2: the record is gone, so this is a failure
        }
      } else {
        console.error("Snapshot verification failed - record not found after commit", id);
        return null;     // 2026-09-18 round 2
      }
    }catch(e){ console.error("Snapshot verification error:",e); return null; /* 2026-09-18 round 2 */ }
    return id;
  }catch(e){ console.error("writeSnapshot failed:",e); return null; }
}

// The first snapshot of a day is a full one (all events), the others hold the events since then.
// The store itself says whether today has one: a marker in S came along with a restored backup.
async function takeSnapshot(){
  const day = ts => snapshotBoundaryKeys(ts).day;
  const last = _lastFull(await listSnapshots());
  const id = await writeSnapshot(last && day(last.ts) === day(Date.now()) ? "delta" : "full");
  if(id) await rotateSnapshots();
  return id;
}
// One snapshot of what changed since the last one (always: also without a change). Closing the
// app fires two events: the second call gets the promise of the first. IS_DIRTY is cleared
// before the write, so an edit made meanwhile stays marked.
function flushSnapshot(always){
  if(_flushPromise || !(IS_DIRTY || always)) return _flushPromise;
  IS_DIRTY = false;
  _flushPromise = takeSnapshot().catch(()=>null).then(id => { if(!id) IS_DIRTY = true; _flushPromise = null; });
  return _flushPromise;
}

// Grandfather-father-son rotation: keep 7 daily, 4 weekly, 6 monthly baselines.
// Uses calendar-boundary keys (snapshotBoundaryKeys) NOT epoch buckets.
async function rotateSnapshots(){
  try{
    const db = await idbOpen();
    const snaps = await listSnapshots();
    if(snaps.length === 0) return;
    const fulls = snaps.filter(s => s.type === "full");
    const deltas = snaps.filter(s => s.type === "delta");
    const keep = new Set([snaps[0].id]); // newest overall
    // Daily: keep 7 most-recent distinct calendar-day fulls
    const dailySeen = new Set(); const dailyKeptFulls = [];
    for(const s of fulls){ const dk = snapshotBoundaryKeys(s.ts).day;
      if(!dailySeen.has(dk)){ dailySeen.add(dk); keep.add(s.id); dailyKeptFulls.push(s); if(dailySeen.size>=7) break; } }
    // Weekly: keep 4 most-recent distinct ISO-week fulls
    const weekSeen = new Set();
    for(const s of fulls){ const wk = snapshotBoundaryKeys(s.ts).week;
      if(!weekSeen.has(wk)){ weekSeen.add(wk); keep.add(s.id); if(weekSeen.size>=4) break; } }
    // Monthly: keep 6 most-recent distinct month fulls
    const monthSeen = new Set();
    for(const s of fulls){ const mk = snapshotBoundaryKeys(s.ts).month;
      if(!monthSeen.has(mk)){ monthSeen.add(mk); keep.add(s.id); if(monthSeen.size>=6) break; } }
    // The copies taken before a force pull: the 5 newest stay, whatever the day keeps.
    for(const s of fulls.filter(f => f.tier === "safety").slice(0, 5)) keep.add(s.id);
    // Son window floor = oldest retained DAILY full (keeps deltas within ~7 days)
    let oldestDailyFullTs = Infinity;
    for(const s of dailyKeptFulls){ oldestDailyFullTs = Math.min(oldestDailyFullTs, s.ts); }
    // 2026-09-18 (round 2): with no fulls at all, dailyKeptFulls is empty, the floor
    // stays Infinity and `s.ts >= Infinity` matches NOTHING -- so every delta except
    // the single newest (kept by the snaps[0] seed above) was deleted on every
    // rotation.
    if(!dailyKeptFulls.length){ for(const s of deltas) keep.add(s.id); }
    else for(const s of deltas){ if(s.ts >= oldestDailyFullTs) keep.add(s.id); }
    // Chain integrity: a kept delta must keep its baseline full (ts <= delta.ts)
    for(const s of deltas){ if(keep.has(s.id)){
      const base = fulls.find(f => f.ts <= s.ts); if(base) keep.add(base.id); } }
    const tx = db.transaction("backups","readwrite");
    const store = tx.objectStore("backups");
    for(const s of snaps){ if(!keep.has(s.id)) store.delete(s.id); }
  }catch(e){ console.error("rotateSnapshots failed:", e); }
}

// (Retained, no longer wired to a Settings button.) Loads a standalone events
// JSON into IndexedDB, replacing prior synthetic events. The importer now embeds
// events directly in the import file, so normal Settings -> Import handles them;
// this remains available for loading a separate events file if ever needed.
function importEventsBackfill(ev){
  const f=ev.target.files[0]; ev.target.value=''; if(!f) return;
  const rd=new FileReader();
  rd.onload=()=>{
    let blob;
    try{ blob=JSON.parse(rd.result); }catch(e){ alertDialog(tr('Error'), tr('That file is not valid JSON.')); return; }
    const list = Array.isArray(blob) ? blob : (blob && Array.isArray(blob.events) ? blob.events : null);
    if(!list){ alertDialog(tr('Error'), tr('That file does not look like a Questa event backfill (no events array).')); return; }
    if(typeof indexedDB==="undefined"){ alertDialog(tr('Error'), tr('IndexedDB is unavailable here (e.g. private browsing), so events cannot be loaded.')); return; }
    confirmDialog(tr('Load Synthesized Events'), trn('Load {n} synthesized events? This replaces any previously loaded backfill (your live taps are kept).', 'Load {n} synthesized events? This replaces any previously loaded backfill (your live taps are kept).', list.length)).then(ok => {
      if(!ok) return;
      // mark everything from this load as synthetic so a re-load can replace it
      list.forEach(e=>{ if(e && typeof e==="object" && e.synthetic===undefined) e.synthetic=true; });
      const reparented = reparentEventsForImport(list);
      // reparentEventsForImport() strips the synthetic flag (by design -- the
      // normal Settings->Import path wants imported history to become
      // first-class owned data). This backfill path must NOT inherit that:
      // re-stamp synthetic=true here so these reconstructed records stay
      // excluded from evtUploadable/evtOwnMonthRecords (sync.js) and keep
      // showing the "~ backfill" badge in the Activity Feed.
      reparented.forEach(e=>{ if(e && typeof e==="object") e.synthetic = true; });
      clearSyntheticEvents().then(removedCount=>{
        if(removedCount>0) toast(trn('Replacing {n} previously reconstructed events.', 'Replacing {n} previously reconstructed events.', removedCount));
        return bulkAddEvents(reparented);
      }).then(result=>{
        const added = result.added;
        if(result.failed > 0 || result.aborted){
          toast(tr('Loaded {added} of {total} events (some failed)', {added: added, total: (reparented||[]).length}));
        } else {
          toast(trn('Loaded {n} events', 'Loaded {n} events', added));
        }
        if(TAB==='analytics'||TAB==='activity') render();
      });
    });
  };
  rd.readAsText(f);
}
// Prune once per session: delete events older than EVENT_AGE_LIMIT_MS via a
// ts-index cursor, then enforce the hard-count backstop (oldest first). All
// best-effort; failures are swallowed.
function schedulePrune(db){
  if(_idbPruned) return; _idbPruned = true;
  setTimeout(()=>{ try{ pruneEvents(db); }catch(e){} }, 0);
}
function pruneEvents(db){
  // F39: with a clock that is ahead the age rule deleted the whole history. So it runs only when the store is
  // really large, which normal use never reaches.
  let ct;
  try{ ct = db.transaction(EVENTS_STORE, "readonly").objectStore(EVENTS_STORE).count(); }catch(e){ return; }
  ct.onsuccess = ()=>{ if((ct.result||0) > EVENT_HARD_CAP / 2) _pruneEventsNow(db); };
}
function _pruneEventsNow(db){
  const cutoff = Date.now() - EVENT_AGE_LIMIT_MS;
  let tx;
  try{ tx = db.transaction(EVENTS_STORE,"readwrite"); }catch(e){ return; }
  const store = tx.objectStore(EVENTS_STORE);
  // 1) age-based delete: everything with ts < cutoff
  try{
    const ageReq = store.index("ts").openCursor(IDBKeyRange.upperBound(cutoff, true));
    ageReq.onsuccess = ()=>{ const c=ageReq.result; if(c){ try{c.delete();}catch(e){} c.continue(); } };
  }catch(e){}
  // 2) hard-count backstop: if STILL over cap, drop oldest by ts until under.
  // 2026-09-18: measure AFTER the age pass, not before. store.count() used to be
  // queued on the same transaction immediately after openCursor(), so it returned
  // the PRE-prune total — and the backstop then deleted that many MORE records.
  // With 250k events of which 100k were old, the age pass left 150k (already under
  // the 200k cap) but `over` was computed as 50k, so 50k in-window events were
  // destroyed as well. Counting from tx.oncomplete measures the shrunk store.
  tx.oncomplete = ()=>{
    try{
      const tx2 = db.transaction(EVENTS_STORE,"readwrite");
      const store2 = tx2.objectStore(EVENTS_STORE);
      const cReq = store2.count();
      cReq.onsuccess = ()=>{
        const over = (cReq.result||0) - EVENT_HARD_CAP;
        if(over <= 0) return;
        let removed=0;
        const cur2 = store2.index("ts").openCursor();
        cur2.onsuccess = ()=>{ const c=cur2.result; if(c && removed<over){ try{c.delete();}catch(e){} removed++; c.continue(); } };
      };
    }catch(e){}
  };
}
// Once-per-day snapshot of the character vitals, for progression charts.
function logCharSnapshot(){
  S.charHistory = S.charHistory || [];
  const c=S.char||{};
  S.charHistory.push({date:Date.now(), hp:c.hp, maxHp:c.maxHp, xp:c.xp, mp:c.mp, gold:c.gold, lvl:c.lvl});
}
function applyWidth(){ document.documentElement.style.setProperty('--appw',(S.prefs.width||480)+'px'); }
function applyCardThick(){ document.documentElement.style.setProperty('--card-min-h',(32+(S.prefs.cardThick||0))+'px'); }

const uid = ()=> Date.now().toString(36)+Math.random().toString(36).slice(2,7);
// dayStamp: LOCAL calendar day via JS Date (getFullYear/getMonth/getDate, not UTC).
// missedOn and lastCron store these LOCAL YYYYMMDD ints. Cross-device TZ diffs
// are cosmetic mismatches only, not data loss — see tests/daystamp.test.js.
function dayStamp(d){ return d.getFullYear()*10000 + (d.getMonth()+1)*100 + d.getDate(); }
// localDayDateAtOffset(baseMs, dayOffset): pure LOCAL-calendar day arithmetic.
// Returns the ms timestamp of local noon `dayOffset` days from the calendar day
// containing baseMs. Noon-anchored so a 23h/25h DST transition day cannot shift
// the result onto the wrong calendar date (raw baseMs minus 24h can).
function localDayDateAtOffset(baseMs, dayOffset){
  const b = new Date(baseMs);
  return new Date(b.getFullYear(), b.getMonth(), b.getDate() + dayOffset, 12, 0, 0, 0).getTime();
}
// isoWeekKey(ts): ISO-8601 week key — year*100 + ISO week number (Mon-start).
// Week 1 contains the first Thursday of the year (ISO 8601 definition).
function isoWeekKey(ts){
  var d = new Date(ts);
  // Shift to the Monday of the ISO week: day-of-week (0=Sun..6=Sat) -> ISO (0=Mon..6=Sun)
  var dow = (d.getDay() + 6) % 7;
  // Thursday trick: set to Thursday of this week, then read its year
  d.setDate(d.getDate() - dow + 3);
  var isoYear = d.getFullYear();
  // 2026-09-18 (round 2): measure from week 1's THURSDAY, not from Jan 4 itself.
  // `d` has already been shifted to its own week's Thursday, so the divisor only
  // gives whole weeks when the origin is also a Thursday. In the 3 years in 7 where
  // 4 January falls on Fri/Sat/Sun, week 1's Thursday PRECEDES Jan 4, the numerator
  // went negative for week 1 and Math.floor rounded to -1 — every week in that ISO
  // year came out one low. Measured: 2026-06-15 returned 202624 for ISO week 25,
  // and 2026-01-01 returned 202600, which is not a valid ISO week at all. The GFS
  // keys stayed injective, so this mislabels rather than loses data.
  var wk1Thu = new Date(isoYear, 0, 4);
  wk1Thu.setDate(wk1Thu.getDate() - ((wk1Thu.getDay() + 6) % 7) + 3);
  wk1Thu.setHours(0,0,0,0);
  d.setHours(0,0,0,0);   // so a DST hour cannot perturb the division
  var weekNo = 1 + Math.round((d - wk1Thu) / 604800000);
  return isoYear * 100 + weekNo;
}
// snapshotBoundaryKeys(ts): calendar-boundary keys for GFS tier rotation.
// Returns {day: YYYYMMDD, week: ISO week key, month: year*12+month}.
function snapshotBoundaryKeys(ts){
  var d = new Date(ts);
  return {
    day:   dayStamp(d),
    week:  isoWeekKey(ts),
    month: d.getFullYear() * 12 + d.getMonth()
  };
}
/* BEGIN_REMINDER_HELPERS */
function normalizeTaskReminders(t) {
  if (!t.reminders || !Array.isArray(t.reminders)) {
    t.reminders = [];
  }
}

function reminderFireKey(r, now) {
  return `${now.getFullYear()}${String(now.getMonth()+1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${r.time}`;
}

// Shared day/date gate for isReminderDue and isReminderMissed: is this reminder
// supposed to run at all on the calendar day that `now` falls in, and has it not
// already fired for that day's slot?
function reminderAppliesToday(t, r, now) {
  if (!r.enabled) return false;
  if (t.type === 'todo' && t.done) return false;
  // A daily ticked on this day needs no reminder. A tick left from an earlier day, before the new
  // day has started, still rings. Same rule: ReminderEngine.appliesToday (Android).
  if (t.type === 'daily' && t.done && (!t.doneDay || String(t.doneDay) === reminderFireKey(r, now).slice(0, 8))) return false;
  if (!r.time) return false;

  if (r.kind === 'once') {
    const currentYear = now.getFullYear();
    const currentMonth = String(now.getMonth() + 1).padStart(2, '0');
    const currentDateVal = String(now.getDate()).padStart(2, '0');
    const currentDateStr = `${currentYear}-${currentMonth}-${currentDateVal}`;
    if (r.date !== currentDateStr) return false;
  } else {
    const currentDay = now.getDay();
    if (t.type === 'daily') {
      if (t.repeat && !t.repeat[currentDay]) return false;
    } else {
      if (r.days && !r.days[currentDay]) return false;
    }
  }

  return r.lastFiredKey !== reminderFireKey(r, now);
}

function isReminderDue(t, r, now) {
  if (!reminderAppliesToday(t, r, now)) return false;

  const currentHour = String(now.getHours()).padStart(2, '0');
  const currentMin = String(now.getMinutes()).padStart(2, '0');
  const currentTimeStr = `${currentHour}:${currentMin}`;
  return r.time === currentTimeStr;
}

// A PWA cannot fire a local notification while the page is closed: the 60s
// scheduler dies with the tab and Notification Triggers never shipped. So a slot
// that passed while Questa was shut is reported late, exactly once, on next open
// rather than being dropped in silence.
function isReminderMissed(t, r, now) {
  if (!reminderAppliesToday(t, r, now)) return false;

  const currentHour = String(now.getHours()).padStart(2, '0');
  const currentMin = String(now.getMinutes()).padStart(2, '0');
  const currentTimeStr = `${currentHour}:${currentMin}`;
  return r.time < currentTimeStr;
}

// Inside the Android wrapper (TWA)? Only its first page is told so; a reload keeps it from the session.
function inAndroidWrapper() {
  try {
    if (/^android-app:/.test(document.referrer)) sessionStorage.setItem('questa.wrapper', '1');
    return sessionStorage.getItem('questa.wrapper') === '1';
  } catch (e) { return false; }
}
inAndroidWrapper();

function getReminderNotificationPayload(t, r, missed) {
  let title = t.title || tr('Questa Reminder');
  let body = '';
  if (t.type === 'habit') {
    body = t.notes ? tr("Nudge: {notes}", {notes: t.notes}) : tr("Time to score your habit!");
  } else if (t.type === 'daily') {
    body = t.notes ? tr("Daily reminder: {notes}", {notes: t.notes}) : tr("Check off your daily task!");
  } else {
    body = t.notes ? tr("To-Do due: {notes}", {notes: t.notes}) : tr("Complete your to-do!");
  }
  if (missed) {
    // The wrapper finds the slot by these English words, so there they stay in every language.
    body = typeof inAndroidWrapper === 'function' && inAndroidWrapper() ? 'Missed at ' + r.time + ' - ' + body
      : tr("Missed at {time} - {text}", {time: r.time, text: body});
  }
  return {
    title: title,
    body: body,
    tag: `questa-${t.id}`
  };
}

// PWA-17: per-slot tag. One tag per task made two slots of the same task replace
// each other in the tray. Applied at the checkReminders call site so the payload
// above stays byte-identical. The TWA dedupe reads only title and body, never the tag.
function reminderNotificationTag(t, r) {
  return `questa-${t.id}-${String(r.time || '').replace(':', '')}`;
}

// PWA-01: reminder slots between lastCheckMs and nowMs (max 7 days back) that
// applied on their day and did not fire. Pure: no task mutation, no now().
// includeToday=false leaves today's slots to checkReminders' same-day path.
function findMissedReminderSlots(tasks, lastCheckMs, nowMs, includeToday) {
  const out = [];
  if (typeof lastCheckMs !== 'number' || !isFinite(lastCheckMs)) return out;
  if (typeof nowMs !== 'number' || !isFinite(nowMs) || lastCheckMs > nowMs) return out;
  const from = Math.max(lastCheckMs, nowMs - 7 * 86400000);
  const n = new Date(nowMs);
  const todayStart = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const f = new Date(from);
  const day = new Date(f.getFullYear(), f.getMonth(), f.getDate());
  for (; day.getTime() <= todayStart; day.setDate(day.getDate() + 1)) {
    if (day.getTime() === todayStart && !includeToday) break;
    (tasks || []).forEach(t => {
      if (!t || !Array.isArray(t.reminders)) return;
      t.reminders.forEach(r => {
        if (!r || typeof r.time !== 'string' || !/^\d\d:\d\d$/.test(r.time)) return;
        const slot = new Date(day.getFullYear(), day.getMonth(), day.getDate(), +r.time.slice(0, 2), +r.time.slice(3, 5));
        const ms = slot.getTime();
        if (!(from < ms && ms < nowMs)) return;
        if (!reminderAppliesToday(t, r, slot)) return;
        // An earlier day of a daily: ticked that day, or since then. As missedEarlierSlot (Android).
        if (t.type === 'daily' && day.getTime() < todayStart && (t.done || String(t.doneDay) === reminderFireKey(r, slot).slice(0, 8))) return;
        const date = `${slot.getFullYear()}-${String(slot.getMonth() + 1).padStart(2, '0')}-${String(slot.getDate()).padStart(2, '0')}`;
        out.push({ k: t.id + '|' + date + '|' + r.time, taskId: t.id, title: t.title || 'Questa Reminder', date: date, time: r.time });
      });
    });
  }
  out.sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : a.date + a.time > b.date + b.time ? 1 : 0));
  return out;
}

// True when the reminder just saved is for a time already past, so the user should be told.
// Only for a to-do's single date, and only when the save switched it on or moved it: another
// edit of an old to-do says nothing. Same rule: ReminderEditorRules.savedTooLate (Android).
function reminderSavedTooLate(prev, r, done, now) {
  if (done || r.kind !== 'once' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return false;
  if (prev && prev.enabled && prev.kind === 'once' && prev.date === r.date && prev.time === r.time) return false;
  const p = n => String(n).padStart(2, '0');
  return r.date + ' ' + r.time < now.getFullYear() + '-' + p(now.getMonth()+1) + '-' + p(now.getDate()) + ' ' + p(now.getHours()) + ':' + p(now.getMinutes());
}
/* END_REMINDER_HELPERS */
let _schedulerInterval = null;
function startReminderScheduler() {
  if (_schedulerInterval) clearInterval(_schedulerInterval);
  runReminderPass();
  _schedulerInterval = setInterval(runReminderPass, 60000);
}

// Slots of today that this device has shown (device-local, not synced). True when `key` is
// one of them; otherwise it is added if "add" is set.
function reminderFiredHere(key, add) {
  try {
    const day = key.slice(key.lastIndexOf('|')).split('-')[0];
    const list = JSON.parse(localStorage.getItem('questa.firedReminders.v1') || '[]').filter(k => String(k).includes(day + '-'));
    if (list.includes(key)) return true;
    if (add) localStorage.setItem('questa.firedReminders.v1', JSON.stringify(list.concat(key)));
  } catch (e) {}
  return false;
}
function checkReminders() {
  if (!S.prefs || !S.prefs.notificationsEnabled) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  // 2026-09-24: even with native alarms active, fire due AND missed here. The phone's
  // copy of the schedule can be stale (a reminder made minutes ago), so muting the web
  // lost reminders. The Android DelegationService drops a web copy of a slot that the
  // native alarm already showed, so there is no duplicate.

  const now = new Date();
  let tasksChanged = false;

  S.tasks.forEach(t => {
    if (!t.reminders) return;
    t.reminders.forEach(r => {
      const due = isReminderDue(t, r, now);
      // A slot that passed while the app was closed still fires, once, marked late.
      const missed = !due && isReminderMissed(t, r, now);
      if (!due && !missed) {
        return;
      }

      // A sync can bring back a task copy without the lastFiredKey written below.
      const fired = t.id + '|' + reminderFireKey(r, now);
      if (typeof reminderFiredHere === 'function' && reminderFiredHere(fired)) return;
      // Tracking is paused: stay silent, and don't show this slot later either.
      if (S.prefs.paused) { reminderFiredHere(fired, true); return; }
      const payload = getReminderNotificationPayload(t, r, missed);
      payload.tag = reminderNotificationTag(t, r); // PWA-17: one tag per slot, not per task
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'SHOW_NOTIFICATION',
          title: payload.title,
          body: payload.body,
          tag: payload.tag
        });
      } else {
        new Notification(payload.title, { body: payload.body, tag: payload.tag });
      }
      // Only now: when showing it threw, the next minute tries again.
      if (typeof reminderFiredHere === 'function') reminderFiredHere(fired, true);

      r.lastFiredKey = reminderFireKey(r, now);
      tasksChanged = true;
    });
  });
  
  if (tasksChanged) {
    save();
  }
}
// PWA-01: cross-day missed reminders. checkReminders() only sees TODAY, so a slot
// from an earlier day that passed while Questa was closed was lost. Each pass
// stamps questa.reminderLastCheck; the next pass lists slots between the stamp
// and now (up to 7 days) in questa.missedReminders.v1 (device-local, never in S).
// In-app ONLY: no Notification / SW post. The Android DelegationService keys a
// "Missed at HH:MM" body on TODAY's date, so a system notification for an older
// slot would make the native side skip today's real alarm. With native alarms
// active (TWA) the scan is skipped: native fired those slots while closed.
function loadMissedReminders() {
  try {
    const a = JSON.parse(localStorage.getItem('questa.missedReminders.v1') || '[]');
    return Array.isArray(a) ? a.filter(x => x && typeof x.k === 'string') : [];
  } catch (e) { return []; }
}
function saveMissedReminders(list) {
  try {
    if (!list.length) localStorage.removeItem('questa.missedReminders.v1');
    else localStorage.setItem('questa.missedReminders.v1', JSON.stringify(list.slice(-30)));
  } catch (e) {}
}
function runReminderPass() {
  const nowMs = Date.now();
  let lastCheck = NaN;
  try { lastCheck = parseInt(localStorage.getItem('questa.reminderLastCheck') || '', 10); } catch (e) {}
  // S3 review: bad task data must not stop the stamp or today's checkReminders().
  try {
    // Paused: nothing is listed, and the stamp below moves on, so nothing of the pause comes later.
    if (S.prefs && S.prefs.notificationsEnabled && !S.prefs.paused) {
      // With permission granted, today's passed slots go out through the existing
      // same-day "Missed at" path in checkReminders(); without it they would vanish.
      const includeToday = (typeof Notification === 'undefined' || Notification.permission !== 'granted');
      const found = findMissedReminderSlots(S.tasks, lastCheck, nowMs, includeToday);
      if (found.length) {
        const list = loadMissedReminders();
        const seen = new Set(list.map(x => x.k));
        found.forEach(x => { if (!seen.has(x.k)) { seen.add(x.k); list.push(x); } });
        list.sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : a.date + a.time > b.date + b.time ? 1 : 0));
        saveMissedReminders(list);
      }
    }
  } catch (e) {}
  try { localStorage.setItem('questa.reminderLastCheck', String(nowMs)); } catch (e) {}
  try { renderMissedReminders(); } catch (e) {}
  checkReminders();
}
function missedReminderDayLabel(date, nowMs) {
  const n = new Date(nowMs);
  const p = String(date).split('-').map(Number);
  const d = new Date(p[0], p[1] - 1, p[2]);
  const diff = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - d.getTime()) / 86400000);
  if (diff === 0) return tr('today');
  if (diff === 1) return tr('yesterday');
  if (appLang() !== 'en') return d.toLocaleDateString(appLocale() || appLang(), { weekday: 'short', day: 'numeric', month: 'short' });
  return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()] + ' ' + d.getDate() + ' '
    + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
}
function renderMissedReminders() {
  const box = document.getElementById('missedReminders');
  if (!box) return;
  const list = loadMissedReminders();
  while (box.firstChild) box.removeChild(box.firstChild);
  if (!list.length) { box.hidden = true; return; }
  const nowMs = Date.now();
  const head = document.createElement('div');
  head.className = 'mrHead';
  const h = document.createElement('b');
  h.textContent = tr('Missed reminders');
  const all = document.createElement('button');
  all.type = 'button';
  all.textContent = tr('Dismiss all');
  all.addEventListener('click', dismissAllMissedReminders);
  head.appendChild(h);
  head.appendChild(all);
  box.appendChild(head);
  const ul = document.createElement('ul');
  list.forEach(x => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    const name = x.title === 'Questa Reminder' ? tr('Questa Reminder') : x.title;
    span.textContent = x.time + ' ' + name + ' (' + missedReminderDayLabel(x.date, nowMs) + ')';
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = tr('Dismiss');
    b.setAttribute('aria-label', tr('Dismiss missed reminder: {title} at {time}', { title: name, time: x.time }));
    b.addEventListener('click', () => dismissMissedReminder(x.k));
    li.appendChild(span);
    li.appendChild(b);
    ul.appendChild(li);
  });
  box.appendChild(ul);
  box.hidden = false;
}
function dismissMissedReminder(k) {
  saveMissedReminders(loadMissedReminders().filter(x => x.k !== k));
  try { renderMissedReminders(); } catch (e) {}
}
function dismissAllMissedReminders() {
  saveMissedReminders([]);
  try { renderMissedReminders(); } catch (e) {}
}
function clamp(v,a,b){ return Math.max(a,Math.min(b,v)); }

const DIFF = { trivial:0.1, easy:1, medium:1.5, hard:2, log:0 };
function xpToLevel(lvl){ return Math.round(0.25*lvl*lvl + 10*lvl + 139.75); }
function valColor(v){
  if(v < -16) return ["Dark red","var(--darkred)"];
  if(v < -9)  return ["Red","var(--red)"];
  if(v < -1)  return ["Orange","var(--orange)"];
  if(v < 1)   return ["Yellow","var(--yellow)"];
  if(v < 6)   return ["Green","var(--green)"];
  if(v < 12)  return ["Light blue","var(--lblue)"];
  return ["Bright blue","var(--blue)"];
}
function valueDelta(value){ return Math.pow(0.9747, clamp(value, -47.27, 21.27)); }
function completionReward(task){
  const d = valueDelta(task.value);
  const m = DIFF[task.difficulty] || 1;
  return { xp:Math.max(1, Math.round(d*m*7)), gold:Math.max(0,+(d*m*1.2).toFixed(2)), mp:Math.round(m) };
}
function missDamage(task){
  const base = task.difficulty==='hard'?4 : task.difficulty==='medium'?3 : task.difficulty==='trivial'?1 : 2;
  return +(base * valueDelta(task.value) * 0.9).toFixed(2);
}
function gainXp(xp){
  S.char.xp += xp;
  let need = xpToLevel(S.char.lvl);
  while(S.char.xp >= need){
    S.char.xp -= need; S.char.lvl++;
    S.char.maxHp = 50; S.char.hp = S.char.maxHp;
    levelFlash(S.char.lvl);
    need = xpToLevel(S.char.lvl);
  }
}
// The mirror of gainXp (F60): XP taken back also takes back the level it gave; HP stay.
function loseXp(xp){
  S.char.xp -= xp;
  while(S.char.xp < 0 && S.char.lvl > 1){ S.char.lvl--; S.char.xp += xpToLevel(S.char.lvl); }
  S.char.xp = Math.max(0, S.char.xp);
}
function takeDamage(amount){ S.char.hp = +(S.char.hp - amount).toFixed(2); if(S.char.hp <= 0){ death(); } }
function death(){
  S.char.lvl = Math.max(1, S.char.lvl - 1);
  S.char.gold = +Math.max(0, S.char.gold * 0.75).toFixed(2);
  S.char.hp = S.char.maxHp; S.char.xp = 0;
  if(typeof lanternFall==="function") lanternFall();
  document.getElementById('deathOverlay').classList.add('show');
}
// --- live history logging ---------------------------------------------
// Append/merge a dated point onto a task's history in Habitica's shape.
// Same-day events merge (scoredUp accumulates, completed/ value updated) so
// the series stays one-point-per-day, continuous with the imported data.
// atMs (2026-09-18 round 2): optional, for a point that belongs to a day other than
// today. runCron's miss record is the case that needed it — it was stamped
// Date.now(), so yesterday's miss landed in TODAY's bucket, and when the user then
// completed that same daily today logHistory merged into the very same point and set
// completed = true, erasing the miss. History then showed no record of the missed day
// even though HP had been charged for it. creditYesterday already hand-rolled a
// backdated push for the mirror-image reason.
function logHistory(t, patch, atMs){
  t.history = t.history || [];
  const now = (typeof atMs === 'number' && atMs > 0) ? atMs : Date.now();
  // The LOCAL day, as the merge and the charts count it. By the UTC day an evening tick and
  // the next morning's shared one point in America, and a tick at 00:30 in Europe replaced
  // yesterday's.
  const dayOf = ms => dayStamp(new Date(ms));
  const last = t.history[t.history.length-1];
  if(last && dayOf(last.date)===dayOf(now)){
    last.date = now;
    if('value' in patch) last.value = patch.value;
    if('scoredUp' in patch) last.scoredUp = (last.scoredUp||0) + patch.scoredUp;
    if('scoredDown' in patch) last.scoredDown = (last.scoredDown||0) + patch.scoredDown;
    if('completed' in patch) last.completed = patch.completed;
    if('checklist' in patch) last.checklist = patch.checklist;
    if('reward' in patch) last.reward = patch.reward;
    if('reps' in patch) last.reps = (last.reps||0) + patch.reps;
    if('repCounted' in patch) last.repCounted = last.repCounted || patch.repCounted;
    if('scored' in patch) last.scored = last.scored || patch.scored;
  } else {
    t.history.push(Object.assign({date:now}, patch));
    // A backdated point must not leave the series out of order — analytics and the
    // snapshot walk both read it ascending.
    const n = t.history.length;
    if(n > 1 && (t.history[n-2].date || 0) > now) t.history.sort((a,b)=>(a.date||0)-(b.date||0));
  }
}
function completeTask(t, ev){
  if(t.done) return;
  if(t.type==='daily' && !isDailyDueToday(t)) return; // non-due dailies must never complete (blocks streak/reward/isDue inflation)
  const r = completionReward(t);
  const delta = valueDelta(t.value);
  gainXp(r.xp); S.char.gold = +(S.char.gold + r.gold).toFixed(2); S.char.mp += r.mp;
  // 2026-09-18: record the REALIZED delta, not the requested one. At the 99 ceiling
  // (or the -47.27 floor) the clamp grants nothing, but reverseGrant subtracted the
  // full requested delta — so a complete/un-complete round trip at cap walked the
  // habit value down ~0.58 per cycle.
  const _valueBefore = t.value;
  t.value = clamp(t.value + delta, -47.27, 99);
  const _realizedDelta = t.value - _valueBefore;
  t.done = true;
  t.updatedAt = now();
  t.doneAt = Date.now(); // F3 (2026-07-11): completion-day channel for cron-aware merge; see sync.js resolveDailyConflict/.omo/plans/2026-07-11-cron-merge-recency.md
  // 2026-09-18: freeze the completion DAY in THIS device's timezone, the same way
  // runCron freezes t.missedOn. sync.js's resolveDailyConflict compared
  // dayStampOf(doneAt) — re-derived in the MERGING device's timezone — against
  // missedOn, a frozen int from the RECORDING device's. Two devices in different
  // zones therefore read the same pair of records differently and picked opposite
  // winners, so a completion survived on one device and was replaced by a miss
  // (streak zeroed, damage charged) on the other, forever ping-ponging.
  t.doneDay = dayStamp(new Date());
  delete t.missedOn;
  buzz(50);
  t._gr = { xp:r.xp, gold:r.gold, mp:r.mp, delta:_realizedDelta };  // remember exactly what was granted
  if(t.type==='daily'){ if(!S.prefs.paused) t.streak = (t.streak||0) + 1;
    const cl=(t.checklist||[]); const snap = cl.length? {checklist:cl.map(c=>({text:c.text,done:!!c.done}))} : {};
    // 2026-09-18 (round 2): record whether THIS completion created the day's history
    // point or merged into one that already existed (runCron's miss record, an
    // imported row). unlogToday may only pop a point it created — see unlogToday.
    const _hLen = (t.history||[]).length;
    logHistory(t,Object.assign({value:t.value,completed:true,isDue:true,reward:Object.assign({},t._gr),repeat:(t.repeat||[]).slice()},snap));
    t._histCreated = ((t.history||[]).length > _hLen);
    // isDue:true is safe here: non-due dailies are gated above
    logEvent({kind:'complete', taskType:'daily', taskId:t.id, taskTitle:t.title, value:t.value,
              streak:t.streak, reward:Object.assign({},t._gr), repeat:(t.repeat||[]).slice(),
              checklist:cl.map(c=>({id:c.id||null,text:c.text,done:!!c.done}))}); }
  // F32: did this tick raise the streak? Set after the copies above, so it stays in _gr.
  if(t.type==='daily') t._gr.st = S.prefs.paused ? 0 : 1;
  if(t.type==='todo'){ t.completedAt = Date.now();
    logHistory(t,{value:t.value,completed:true,reward:Object.assign({},t._gr)});
    logEvent({kind:'complete', taskType:'todo', taskId:t.id, taskTitle:t.title, value:t.value,
              reward:Object.assign({},t._gr), createdAt:t.createdAt||null, completedAt:t.completedAt}); }
  bumpAvatar(); floatFx(fxGain(r.xp,r.gold),'pos',ev);
  save(); render();
}
function reverseGrant(t){
  const g = t._gr || { xp:0, gold:0, mp:0, delta:valueDelta(t.value) };
  loseXp(g.xp);
  S.char.gold = +Math.max(0, S.char.gold - g.gold).toFixed(2);
  S.char.mp = Math.max(0, S.char.mp - g.mp);
  t.value = clamp(t.value - g.delta, -47.27, 99);
  t._gr = null;
}
// undo the completion point a reverted check-in wrote (used when un-checking).
// CR-PWA-004 (RE-PWA-021 quirk b): this used to be gated to a point dated the
// current UTC day (floor(ms/86400000)), so an un-tick after 00:00 UTC -- while
// still the SAME local day on a UTC+2 device (complete ~00:30 local = 22:30 UTC,
// un-tick ~02:30 local = 00:30 UTC) -- left the point completed:true although
// reverseGrant/streak/doneAt had already run; reachable cross-day un-ticks (todos
// never reset) did the same. Retraction is now unconditional; which of pop-vs-keep
// applies is still decided by _histCreated + the scored flags below.
function unlogToday(t){
  if(!t.history || !t.history.length) return;
  const last = t.history[t.history.length-1];
  if(last.completed){ last.completed=false; }
  // 2026-09-18 (round 2): only drop a point THIS completion created. logHistory is
  // a merge -- "same-day events merge... so the series stays one-point-per-day" --
  // so `last` is frequently a point somebody else wrote: runCron's miss record
  // (isDue/repeat/value), or an imported history row dated today. The old guard
  // tested only scoredUp/scoredDown/completed, none of which those carry, so
  // un-ticking a daily deleted the whole day's record. `_new` is stamped by
  // logHistory on the push branch and cleared here.
  if(t._histCreated && !last.scoredUp && !last.scoredDown && !last.completed) t.history.pop();
  else { last.value = t.value; delete last.reward; }
  delete t._histCreated;
}
function uncompleteDaily(t){
  const _gr=t._gr?Object.assign({},t._gr):null;
  reverseGrant(t);
  unlogToday(t);
  t.done = false;
  delete t.doneAt; // F3 (2026-07-11): unchecking retracts the completion-day claim
  delete t.doneDay; // 2026-09-18: retract the frozen day claim with it
  // 2026-09-18: gate the decrement on paused exactly like completeTask gates the
  // increment (app.js completeTask / creditYesterday). Without this, ticking and
  // un-ticking a daily while paused bled one streak day per cycle.
  // F32: the tick remembers whether it raised the streak (_gr.st); pause may have changed
  // since. Without the mark (a tick of an older version) today's pause decides, as before.
  const _raised = (_gr && _gr.st!=null) ? !!_gr.st : !(S.prefs && S.prefs.paused);
  if(t.type==='daily' && t.streak && _raised){ t.streak = Math.max(0, t.streak - 1); }
  t.updatedAt = now(); // F1 (2026-07-11): unchecking is an edit — without this it loses every both-changed merge tiebreak
  try{ logEvent(Object.assign({kind:'uncomplete', taskType:t.type, taskId:t.id, taskTitle:t.title}, _gr?{clawback:{xp:_gr.xp,gold:_gr.gold,mp:_gr.mp}}:{})); }catch(e){}
  save(); render();
}
function uncompleteTodo(t){
  const _gr=t._gr?Object.assign({},t._gr):null;
  reverseGrant(t);
  unlogToday(t);
  t.done = false;
  delete t.doneAt; // F3 (2026-07-11): see uncompleteDaily
  delete t.doneDay; // 2026-09-18: see uncompleteDaily
  delete t.completedAt; // CR-PWA-004 (RE-PWA-021 quirk a): retract the completion stamp too -- the analytics todo fallback counts it
  t.updatedAt = now(); // F1 (2026-07-11): see uncompleteDaily
  toast(tr('Reverted'));
  try{ logEvent(Object.assign({kind:'uncomplete', taskType:t.type, taskId:t.id, taskTitle:t.title}, _gr?{clawback:{xp:_gr.xp,gold:_gr.gold,mp:_gr.mp}}:{})); }catch(e){}
  save(); render();
}
/* BEGIN_QUICKLOG_HELPERS */
// ?tab=<name> deep link (web-manifest Habits/Dailies shortcuts). Returns the tab or null.
// A Dropbox OAuth return (?code=) is never a tab link.
function parseTabParam(search){
  try{
    var q=(typeof search==='string')?search:'';
    var sp=new URLSearchParams(q.charAt(0)==='?'?q.slice(1):q);
    if(sp.get('code')) return null;
    var tab=sp.get('tab');
    if(!tab) return null;
    return (typeof TABS!=='undefined' && TABS && TABS.indexOf(String(tab))!==-1) ? String(tab) : null;
  }catch(e){ return null; }
}
// Per-habit Android shortcut setting. quickLog was a plain tick (true = +1) before
// 2026-09-24; 'down' and 'both' were added then. Anything else truthy counts as +1.
function quickLogMode(t){
  var q=t&&t.quickLog;
  if(!q) return 'off';
  return (q==='down'||q==='both')?q:'up';
}
/* END_QUICKLOG_HELPERS */
function scoreHabit(id, dir, ev){
  if(bootGateBlocksInput()){ toast(tr('Syncing…')); return; } // D3 todo 11: MUST stay the first statement
  if(_suppressHabitClick===id){ _suppressHabitClick=null; return; }  // ignore the click fired right after a long-press
  const t=S.tasks.find(x=>x.id===id); if(!t)return;
  if(tapStartsNewDay()) return;
  if(t.difficulty==='log'){
    // Log habit: a pure tally. NO xp/gold/mp/hp, and value/color never changes.
    // Any tap (+ or −) increments the period counter; a non-zero counter is what
    // marks it "logged" and hides it from the All filter (see viewHabits) until
    // the counter resets on the resetFreq boundary (cron). Reps are still logged
    // so the metrics/analytics system counts the activity, but scored:false so it
    // is never treated as a rewarded score.
    const _rpt = t.repsPerTap || repsPerTap(t.title);
    if(dir>0){
      t.cUp=(t.cUp||0)+1;
      logHistory(t,{value:t.value,reps:_rpt,repCounted:true,scored:false});
      logEvent({kind:'habitTap', dir:1, taskId:t.id, taskTitle:t.title, reps:_rpt, value:t.value, log:true});
    } else {
      t.cDown=(t.cDown||0)+1;
      logHistory(t,{value:t.value,reps:_rpt,repCounted:true,scored:false});
      logEvent({kind:'habitTap', dir:-1, taskId:t.id, taskTitle:t.title, reps:_rpt, value:t.value, log:true});
    }
    buzz(50); floatFx('logged','pos',ev);
    t.updatedAt=now();
    save(); render();
    return;
  }
  if(dir>0){
    const r=completionReward(t);
    gainXp(r.xp); S.char.gold=+(S.char.gold+r.gold).toFixed(2); S.char.mp+=r.mp;
    t.value=clamp(t.value+valueDelta(t.value),-47.27,99);
    t.cUp=(t.cUp||0)+1;
    const _rpt = t.repsPerTap || repsPerTap(t.title);
    logHistory(t,{value:t.value,scoredUp:1,reps:_rpt,repCounted:true,scored:true});
    logEvent({kind:'habitTap', dir:1, taskId:t.id, taskTitle:t.title, reps:_rpt, value:t.value});
    bumpAvatar(); buzz(50); floatFx(fxGain(r.xp,r.gold),'pos',ev);
  } else {
    const dmg=missDamage(t);
    t.value=clamp(t.value-valueDelta(t.value),-47.27,99);
    t.cDown=(t.cDown||0)+1;
    logHistory(t,{value:t.value,scoredDown:1});
    logEvent({kind:'habitTap', dir:-1, taskId:t.id, taskTitle:t.title, value:t.value, dmg:dmg});
    takeDamage(dmg); buzz(100); floatFx('-'+dmg.toFixed(1)+' HP','neg',ev);
  }
  t.updatedAt=now();
  save(); render();
}
// ---- Bulk reps entry (long-press +/− on a habit card) ---------------------
// Logs a precise rep count WITHOUT scoring the habit (no value/XP/gold/HP, no
// cUp/cDown increment). Reps are aggregated by the 'reps' metric system via the
// history event. `n` is signed: positive adds, negative removes.
let REP=null;                 // active rep-sheet draft: {id, sign, value}
let _suppressHabitClick=null; // id whose trailing click we must ignore after a long-press
const REP_LONGPRESS_MS=350;
function addReps(id, n){
  const t=S.tasks.find(x=>x.id===id); if(!t){ toast(tr('That task no longer exists')); return; }
  // Reflect bulk reps on the habit's +/− counter (no scoring): positive reps
  // add to cUp, negative reps add to cDown. This is the on-card feedback the
  // reps panel needs; value/XP/gold/HP are intentionally untouched.
  if(n>0) t.cUp=(t.cUp||0)+n; else t.cDown=(t.cDown||0)+(-n);
  logHistory(t,{value:t.value, reps:n, repCounted:true, scored:false});
  logEvent({kind:'habitReps', dir:Math.sign(n), taskId:t.id, taskTitle:t.title, reps:n, value:t.value});
  t.updatedAt=now();
  save(); render();
  toast(n>0 ? trn('+{n} reps · no reward', '+{n} reps · no reward', n) : trn('-{n} reps · no reward', '-{n} reps · no reward', -n));
}
function openRepSheet(id, sign){
  const t=S.tasks.find(x=>x.id===id); if(!t) return;
  REP={id, sign:sign>0?1:-1, value:0};
  drawRepSheet();
  document.getElementById('scrim').classList.add('show');
}
function closeRepSheet(){
  REP=null;
  document.getElementById('scrim').classList.remove('show');
}
const REP_MAX=9999;   // a slip of the finger cannot log millions
function repAdjust(delta){
  if(!REP) return;
  if(REP.sign>0) REP.value=Math.min(REP_MAX, Math.max(0, REP.value+delta));
  else           REP.value=Math.max(-REP_MAX, Math.min(0, REP.value+delta));
  drawRepSheet();
}
function repQuick(n){
  if(!REP) return;
  REP.value = n;
  drawRepSheet();
}
function repInput(v){
  if(!REP) return;
  let n=parseInt(v,10); if(isNaN(n)) n=0;
  const over = Math.abs(n)>REP_MAX;
  n=Math.max(-REP_MAX, Math.min(REP_MAX, n));
  // In a minus sheet every number counts as minus: number keyboards may have no "-" key.
  REP.value = REP.sign>0 ? Math.max(0,n) : -Math.abs(n);
  if(over){ const f=document.getElementById('repInput'); if(f) f.value=REP.value; }
  const b=document.getElementById('repConfirm'); if(b) b.disabled=(REP.value===0);
}
function commitReps(){
  if(!REP) return;
  const n=REP.value; if(!n){ closeRepSheet(); return; }
  const id=REP.id; closeRepSheet(); addReps(id, n);
}
function drawRepSheet(){
  const sheet=document.getElementById('sheet'); if(!sheet||!REP) return;
  const t=S.tasks.find(x=>x.id===REP.id); if(!t){ closeRepSheet(); toast(tr('That task no longer exists')); return; }   // deleted by a sync: do not leave a dead sheet
  const pos=REP.sign>0;
  
  // Generate quick select buttons from +/- 2 up to +/- 10
  const q = [];
  for (let i = 2; i <= 10; i++) {
    q.push({
      l: pos ? '+' + i : '−' + i,
      v: pos ? i : -i
    });
  }
  
  const quick = q.map(o => {
    const isSelected = REP.value === o.v;
    const cls = 'repQuick' + (isSelected ? ' on' : '');
    return '<button type="button" class="' + cls + '" onclick="repQuick(' + o.v + ')">' + o.l + '</button>';
  }).join('');
  
  let h = '<div style="display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:14px">';
  h += '  <div style="min-width:0; flex:1">';
  h += '    <h3 style="margin:0 0 2px; font-size:16px; font-weight:700">'+esc(tr('Log reps'))+'</h3>';
  h += '    <div class="small" style="margin:0; text-overflow:ellipsis; overflow:hidden; white-space:nowrap" title="' + esc(t.title) + '">' + esc(t.title) + '</div>';
  h += '  </div>';
  h += '  <button type="button" class="btn primary" id="repConfirm" onclick="commitReps()" style="flex:none; width:auto; padding:0 16px; height:32px; font-size:13px" ' + ((REP.value === 0) ? 'disabled' : '') + '>' + esc(tr('Confirm')) + '</button>';
  h += '</div>';
  
  h += '<div class="repRow" style="margin-top:10px">';
  h += '  <button type="button" class="repSide" onclick="repAdjust(-1)" aria-label="' + esc(tr('remove one')) + '">−</button>';
  h += '  <input type="number" id="repInput" class="repInput" value="' + (REP.value || 0) + '" onfocus="this.select()" oninput="repInput(this.value)">';
  h += '  <button type="button" class="repSide" onclick="repAdjust(1)" aria-label="' + esc(tr('add one')) + '">+</button>';
  h += '</div>';
  
  h += '<div class="repQuickRow">' + quick + '</div>';
  
  sheet.innerHTML=h;
}
// Correct the habit counter from the editor sheet: only the number changes, never XP,
// gold or HP (the counter also holds bulk reps, which never gave a reward).
function adjustCount(step, sign){
  const t=EDIT; if(!t) return;
  if(sign>0){
    if(step>0){
      t.cUp=(t.cUp||0)+1;
    } else {
      if(!(t.cUp>0)) { drawSheet(); return; }
      t.cUp=Math.max(0,(t.cUp||0)-1);
    }
  } else {
    if(step>0){
      t.cDown=(t.cDown||0)+1;
    } else {
      if(!(t.cDown>0)) { drawSheet(); return; }
      t.cDown=Math.max(0,(t.cDown||0)-1);
    }
  }
  drawSheet();
}
function periodBoundaryCrossed(freq, lastStamp, now){
  // lastStamp is YYYYMMDD of the previous cron; now is a Date (today)
  const ly=Math.floor(lastStamp/10000), lm=Math.floor(lastStamp/100)%100, ld=lastStamp%100;
  const last=new Date(ly, lm-1, ld);
  if(freq==='weekly'){
    // reset if we've crossed into a new ISO-ish week (week starts Monday)
    const monday=d=>{ const x=new Date(d); const day=(x.getDay()+6)%7; x.setDate(x.getDate()-day); x.setHours(0,0,0,0); return x.getTime(); };
    return monday(now) > monday(last);
  }
  if(freq==='monthly'){
    return now.getFullYear()*12+now.getMonth() > last.getFullYear()*12+last.getMonth();
  }
  return true; // daily (or unknown) -> reset every cron
}
// ── Yesterday's check-in (RYA) ─────────────────────────────────────────────
// F43: a clock that was wrong once leaves a lastCron far in the future, and no new day would
// start until then. More than one day ahead counts as yesterday; one day ahead is a flight west.
function cronDay(nowMs){
  const l = S.lastCron || 0;
  return l > dayStamp(new Date(localDayDateAtOffset(nowMs, 1))) ? dayStamp(new Date(localDayDateAtOffset(nowMs, -1))) : l;
}
// F37: a tick counts for yesterday only if it is of yesterday or today (or tomorrow: a flight
// west), not one left from days ago. A tick without a day (old data) counts, as before.
function doneForYesterday(t, nowMs){
  const day = t.doneDay || (t.doneAt ? dayStamp(new Date(t.doneAt)) : 0);
  if(!day) return !!t.done;
  return day >= dayStamp(new Date(localDayDateAtOffset(nowMs, -1))) && day <= dayStamp(new Date(localDayDateAtOffset(nowMs, 1)));
}
// Dailies that were due yesterday and are still unticked. Computed with the
// same scheduledYesterday test runCron() uses, so the two stay in sync.
function missedYesterdayDailies(){
  // 2026-09-18: mirror runCron's own two gates exactly, or the modal threatens
  // miss damage that runCron will never apply. (a) ordering, not equality — see
  // runCron; (b) the live paused flag, which runCron early-returns on before any
  // damage, while pausedDays only records days cron has already processed.
  if(S.prefs && S.prefs.paused) return [];
  const _now = new Date(); // single clock snapshot for this operation
  if(dayStamp(_now) <= cronDay(_now.getTime())) return []; // already crossed today
  const _yStamp=dayStamp(new Date(localDayDateAtOffset(_now.getTime(), -1))); if((S.prefs.pausedDays||[]).includes(_yStamp)) return [];
  const dow = _now.getDay();
  return S.tasks.filter(t=>{
    if(t.type!=='daily') return false;
    const scheduledYesterday = !t.repeat || t.repeat[(dow+6)%7];
    return scheduledYesterday && !(t.done && doneForYesterday(t, _now.getTime()));
  });
}
// Credit a daily the user forgot to tick yesterday. Mirrors completeTask()'s
// reward/streak/history logic, but stamps the history point to YESTERDAY and
// stays silent (no per-task toast, no render) for batch use by the modal.
// Returns TRUE only when it actually credited (t.done flipped false->true), FALSE on
// either skip. J4 (2026-08-19): the yester-check toast counts credits, and this return
// value is its single source of truth -- the call site must not re-derive the two skip
// predicates below (review finding 9).
function creditYesterday(t){
  const _nowMs = new Date().getTime(); // single clock snapshot for this operation
  const _yMs = localDayDateAtOffset(_nowMs, -1); // LOCAL calendar yesterday at noon
  const _yStamp = dayStamp(new Date(_yMs));
  // F54: once the day is closed, a doneDay of yesterday means: credited on another device already
  // (the new day took the tick off). While it is open, only a tick that still stands counts.
  const _closed = dayStamp(new Date(_nowMs)) <= cronDay(_nowMs);
  if(doneForYesterday(t, _nowMs) && (t.done || _closed)) return false;
  if(t.type==='daily' && !isDailyDueOn(t, (new Date(_nowMs).getDay()+6)%7)) return false; // only credit dailies actually due yesterday; missedYesterdayDailies already filters, this is defense-in-depth
  const r = completionReward(t);
  const delta = valueDelta(t.value);
  gainXp(r.xp); S.char.gold = +(S.char.gold + r.gold).toFixed(2); S.char.mp += r.mp;
  // 2026-09-18: realized-delta, same reason as completeTask above.
  const _valueBefore = t.value;
  t.value = clamp(t.value + delta, -47.27, 99);
  const _realizedDelta = t.value - _valueBefore;
  t.done = true;
  t.updatedAt = now();
  t.doneAt = _yMs; // F3: backdated to match the history point below (yMs) — this IS yesterday's completion
  t.doneDay = _yStamp; // 2026-09-18: frozen local day, see completeTask
  delete t.missedOn;
  t._gr = { xp:r.xp, gold:r.gold, mp:r.mp, delta:_realizedDelta };
  if(!S.prefs.paused) t.streak = (t.streak||0) + 1;
  const cl=(t.checklist||[]);
  const yMs = _yMs; // backdate the point to yesterday
  t.history = t.history || [];
  const _last = t.history[t.history.length-1]; // the miss another device wrote for yesterday
  if(_last && _last.completed===false && dayStamp(new Date(_last.date))===_yStamp) t.history.pop();
  const snap = cl.length ? {checklist:cl.map(c=>({text:c.text,done:true}))} : {};
  t.history.push(Object.assign({date:yMs,value:t.value,completed:true,isDue:true,
    reward:Object.assign({},t._gr),repeat:(t.repeat||[]).slice()},snap));
  logEvent({kind:'complete', taskType:'daily', taskId:t.id, taskTitle:t.title, value:t.value,
            streak:t.streak, reward:Object.assign({},t._gr), repeat:(t.repeat||[]).slice(),
            late:true, checklist:cl.map(c=>({id:c.id||null,text:c.text,done:true}))});
  t._gr.st = S.prefs.paused ? 0 : 1; // F32, as in completeTask
  // F54: the day was closed meanwhile (by a sync), so no new day takes this tick off again.
  // Subtasks stay as they are: the closed day cleared them, a tick on them since then is of today.
  if(_closed) t.done = false;
  return true;
}
// Render the blocking check-in modal listing yesterday's unfinished dailies.
let _yesterMissed = [];
let _yesterTick = {}; // id -> bool
let _yesterDay = 0;   // the day the open question was asked, 0 = no question open
function openYesterCheck(missed){
  _yesterMissed = missed;
  _yesterTick = {};
  _yesterDay = dayStamp(new Date());
  drawYesterCheck();
  document.getElementById('yScrim').classList.add('show');
}
function closeYesterCheck(){
  document.getElementById('yScrim').classList.remove('show');
  document.getElementById('yScrim').innerHTML='';
  _yesterMissed=[]; _yesterTick={}; _yesterDay=0;
}
// F54: a sync round or another tab changed the state while the question is open. Ticks made
// here stay; the list shows what is still open, and the question goes when nothing is.
function refreshYesterCheck(){
  if(!_yesterDay) return;
  const nowMs = Date.now(), today = dayStamp(new Date(nowMs));
  let left = [];
  if(today === _yesterDay){
    if(today > cronDay(nowMs)) left = missedYesterdayDailies();
    else if(_yesterMissed.some(t=>_yesterTick[t.id])){ // the other device closed the day: keep what is ticked here
      left = _yesterMissed.map(t=>S.tasks.find(x=>x.id===t.id)).filter(t=>t && !doneForYesterday(t, nowMs));
    }
  }
  if(!left.length){ closeYesterCheck(); startDay(); return; }
  _yesterMissed = left;
  drawYesterCheck();
}
// F3, F67: does the state in memory still wait for the start of today? True after midnight in
// an open page, and when a force pull brings back a state of an earlier day.
function newDayOwed(){ const nowMs = Date.now(); return dayStamp(new Date(nowMs)) > cronDay(nowMs); }
// Starts it, by asking the state and not once per page. Runs after every sync round and every
// minute. A new calendar day reloads the page (it also brings a new build); with a sheet, a
// dialog or half-typed text open it waits for the next minute.
function checkDay(){
  if(_yesterDay){ refreshYesterCheck(); return; }    // never ask a second time over an open question
  if(!_dayRolloverDone) return;                      // the start of the page does it
  if(['scrim','confirmOverlay','optScrim'].some(id=>{ const el=document.getElementById(id); return !!(el && el.classList.contains('show')); })) return;
  const a = document.activeElement;
  if(a && /^(INPUT|TEXTAREA)$/.test(a.tagName||'') && a.value) return;
  // words typed in the open game
  if(typeof LanternUI!=="undefined" && LanternUI.isOpen() && LanternUI.hasDrafts && LanternUI.hasDrafts()) return;
  _startNewDay();
}
function _startNewDay(){
  if(shouldReloadForNewDay(_loadDayStamp, dayStamp(new Date()), false)) reloadApp('newDay');
  else if(newDayOwed()) startDay();
}
// F67: a tap on yesterday's board after midnight would count for the wrong day. The first one
// starts the new day instead. Only once: if the day does not start, the next tap counts.
let _newDayTap = 0;
function tapStartsNewDay(){
  const today = dayStamp(new Date());
  if(_newDayTap === today || !newDayOwed()) return false;
  _newDayTap = today;
  toast(tr("New day, loading today's board"));
  _startNewDay();
  return true;
}
// sync.js calls this at the end of every round, also after a force pull.
function onQuestaSyncRound(){ checkDay(); }
function toggleYesterTick(id){
  _yesterTick[id] = !_yesterTick[id];
  drawYesterCheck();
}
function drawYesterCheck(){
  const n=_yesterMissed.length;
  let h='<div class="ySheet">';
  h+='<div class="yHead"><span class="yIcon">🌅</span><h3>'+esc(tr('New day — quick check'))+'</h3></div>';
  h+='<p class="ySub">'+esc(trn("You had {n} daily due yesterday that isn't ticked. Tick anything you actually did to keep your 🔥 streak and avoid the HP hit.", "You had {n} dailies due yesterday that aren't ticked. Tick anything you actually did to keep your 🔥 streak and avoid the HP hit.", n))+'</p>';
  h+='<div class="yList">';
  _yesterMissed.forEach(t=>{
    const on=!!_yesterTick[t.id];
    h+='<div class="yItem'+(on?' on':'')+'" onclick="toggleYesterTick(\''+jsq(t.id)+'\')"'+btnA('','checked',on)+'>'+
         '<span class="yBox">'+(on?'✓':'')+'</span>'+
         '<span class="yBody"><span class="yTitle">'+esc(t.title)+'</span>'+
           '<span class="yNote">'+esc(on?tr('Will restore streak · +XP'):tr('Leave unticked → counts as missed'))+'</span>'+
         '</span></div>';
  });
  h+='</div>';
  h+='<button class="btn primary yGo" onclick="commitYesterCheck()">'+esc(tr('Start my day'))+'</button>';
  h+='<p class="yFine">'+esc(tr('Anything left unticked applies its miss damage now.'))+'</p>';
  h+='</div>';
  const _s = document.querySelector('.ySheet');
  const _sc = _s ? _s.scrollTop : 0;
  document.getElementById('yScrim').innerHTML=h;
  const _ns = document.querySelector('.ySheet');
  if(_ns) _ns.scrollTop = _sc;
}
function commitYesterCheck(){
  // 2026-08-18: re-resolve each ticked id against the LIVE S.tasks before crediting.
  // _yesterMissed holds object references captured when the modal opened, and any sync
  // round that lands while it is open replaces them: syncApply deep-copies the subset
  // (new identities) and then assigns S.tasks wholesale. Crediting the captured object
  // would mutate a detached orphan and the user's credit would be silently lost.
  // Pre-existing bug, not introduced by the boot gate: the online/visibilitychange
  // listeners in sync.js can fire a round at any time, not just the first one.
  // J4 (2026-08-19): count the CREDIT, not the tick. `credited` used to be
  // _yesterMissed.filter(t=>_yesterTick[t.id]).length, so a task that vanished
  // mid-modal was still counted and the toast said "Credited 2 dailies" when one was
  // credited. A tick can fail to credit for three distinct reasons -- the id is gone
  // from live S.tasks, creditYesterday()'s `if(t.done) return`, or the daily was not
  // actually due yesterday -- so its boolean return is the single source of truth
  // rather than re-deriving those predicates here. The data outcome was already
  // correct (see the 2026-08-18 note above); only the number was wrong.
  // F54: midnight passed while the question was open: yesterday is another day now, ask again.
  if(_yesterDay && dayStamp(new Date()) !== _yesterDay){ refreshYesterCheck(); return; }
  let credited = 0;
  _yesterMissed.forEach(t=>{
    if(!_yesterTick[t.id]) return;
    const live = S.tasks.find(x=>x.id===t.id);
    if(!live) return; // id no longer exists -- skip cleanly, never throw
    if(creditYesterday(live)) credited++;
  });
  closeYesterCheck();
  // 2026-09-18 (round 2): persist unconditionally. creditYesterday() is documented
  // as staying silent for batch use, so persistence is the caller's job, and this
  // used to delegate it entirely to runCron() below. But runCron()'s FIRST
  // statement is `if(today <= S.lastCron) return;` with no save() -- and a sync
  // round landing while the modal is open merges lastCron up to today, which is
  // exactly the case this function's own 2026-08-18 note describes. Every credit
  // (XP, gold, MP, value, streak, done, doneDay, the history point) then existed
  // only in memory, and a reload before the next save-triggering action lost them
  // all, under a toast that said "Credited N dailies".
  if(credited>0 && typeof save==='function') save();
  runCron();            // finalize the day; corrected dailies are now done, so cron skips them
  render();
  if(credited>0) toast(trn('Credited {n} daily from yesterday', 'Credited {n} dailies from yesterday', credited));
}
// ---- boot gate, layer 1: keep task cards inert until the first sync round settles ----
// D3 / todo 11, direction C. The first paint stays synchronous and UNGATED and
// _resetDailies() stays inside runCron() behind the gate, so a daily completed
// yesterday is still painted TICKED for up to BOOT_ROLLOVER_TIMEOUT_MS. That tick is
// stale-looking but correct; what must not happen is a tap on it reaching
// uncompleteDaily(), which decrements t.streak, stamps t.updatedAt, save()s (pushing
// to the other device) and flips t.done false so the later missedYesterdayDailies()
// reports a genuine completion as missed. See the plan's todo 11 constraint 2.
// `var`, not `let`: render()/toggle() are declared far above this line, so a TDZ
// window here would be reachable if anything ever paints earlier in boot.
// Set true ONLY by bootStartDay()'s deferring branch and cleared ONLY by its
// once-only runner (todo 13), which is the single entry point to startDay() on both
// boot branches -- so no boot path can leave a card permanently untappable.
var _bootRolloverPending = false;
// Pure predicate; guards the mutating card entry points as their FIRST statement.
function bootGateBlocksInput(){ return _bootRolloverPending; }
// Pure; prepended to the view HTML at render()'s single v.innerHTML assignment so the
// gate is visible and assertable from the rendered string. Layer 2's CSS rule
// (body.bootSyncing .task) lives in index.html and covers the whole card surface.
function _bootGateBanner(){
  if(!_bootRolloverPending) return '';
  return _bootWaitsForRound
    ? '<div class="syncGate">'+esc(tr('Waiting for your other devices'))+' <button class="btn ghost" onclick="_runDayRollover()">'+esc(tr('Start now'))+'</button></div>'
    : '<div class="syncGate">'+esc(tr('syncing…'))+'</div>';
}
// Mirrors the connected gate defined in sync.js:18 (SYNC_KEY = "questa.sync.v1") and
// enforced in sync.js by `if(!cfg.enabled || !cfg.refreshToken) return Promise.resolve();`
// inside syncNow(). The localStorage read is INLINED rather than calling syncCfg(),
// because sync.js has not loaded yet at this point in boot -- same pattern as
// showSyncDebugOverlay() further up this file. If those sync.js lines ever diverge from
// this check, update this too: otherwise the boot gate silently stops waiting.
// Must never throw -- it runs on the boot path.
function _syncConfiguredForBoot(){
  var cfg = {}; try{ cfg = JSON.parse(localStorage.getItem("questa.sync.v1") || "{}"); }catch(e){}
  return !!(cfg && cfg.enabled && cfg.refreshToken);
}
// Pure: no globals, no DOM. Extracted so the boot gate's decision is unit-testable on
// its own return value (AGENTS.md §4), not merely covered through its caller.
// 2026-09-19 (round 3, item 15): the round-1 note called `elapsedMs`/`timeoutMs`
// dead. They are not dead IN HERE -- the body reads both, and
// tests/boot-gate-predicates.test.js exercises the predicate across real values
// and pins this exact signature by regex. What is degenerate is the ONE call
// site: bootStartDay() sets _bootRolloverT0 = Date.now() and passes
// Date.now() - _bootRolloverT0 on the very next statement, so elapsedMs is
// always ~0 and `0 < 8000` can never be false. The predicate therefore reduces
// to !!cfgConnected there. That is not a bug -- the real timeout is enforced by
// the scheduled timer further down, not by this call -- but a reader who
// assumes the elapsed check is live at boot will misread the gate. Left as a
// pure predicate on purpose: it is the testable unit, and the signature is
// pinned. Do not "simplify" it to take cfgConnected alone.
function shouldDeferDayRollover(cfgConnected, elapsedMs, timeoutMs){
  return !!cfgConnected && elapsedMs < timeoutMs;
}
// ---- boot gate, the decision (D3 / todo 13) ----
// Only the miss/credit DECISION is deferred, never the first paint. startDay()'s body
// is unchanged, so the decision path is identical whether it ran gated or ungated, and
// both IMPORT call sites of startDay() keep working untouched.
// Timeout rationale: sync.js waits 2000 ms before its first syncNow(), leaving ~6 s for
// the round trip -- inside SYNC_TRANSIENT_RETRY_DELAYS_MS[0] (1000) and never exposing
// the user to the 5 s / 25 s tiers. REASONED, NOT MEASURED: todo 16's on-device check
// (b) measures real boot-to-rollover latency and may raise this.
var BOOT_ROLLOVER_TIMEOUT_MS = 8000;
// F72: with a round still running after that, up to 30 s in total. Without the data of the
// other device a daily finished there counts as missed (HP lost) or is paid a second time.
var BOOT_ROLLOVER_MAX_MS = 30000;
var _bootRolloverT0 = 0, _dayRolloverDone = false, _bootWaitsForRound = false;
function _bootRolloverTimeout(){
  if(_dayRolloverDone) return;
  var round = (typeof _syncInFlight !== 'undefined' && _syncInFlight) || null;
  if(!round || typeof round.then !== 'function' || navigator.onLine === false){ _runDayRollover(); return; }
  _bootWaitsForRound = true;
  setTimeout(_runDayRollover, BOOT_ROLLOVER_MAX_MS - BOOT_ROLLOVER_TIMEOUT_MS);
  round.then(_runDayRollover, _runDayRollover);
  render();
}
// Once-only runner. Whichever trigger fires first wins; the second is a no-op.
// THIS IS THE SINGLE ENTRY POINT TO startDay() ON THE BOOT PATH -- both branches of
// bootStartDay() go through it, configured and not, so _dayRolloverDone is always set
// and _bootRolloverPending is always cleared. Why that matters: sync.js's boot gate
// calls syncInit() UNCONDITIONALLY and syncInit() ends in setTimeout(syncNow, 2000),
// with syncNow() resolving immediately when not configured -- so onQuestaFirstSyncRound()
// fires ~2 s after EVERY boot, config or none. If the unconfigured branch called
// startDay() directly, that callback would run startDay() a second time, re-enter
// openYesterCheck() and its `_yesterTick = {}` would wipe every tick the user already
// made: streak zeroed and HP damage on a daily they actually completed.
function _runDayRollover(){
  if(_dayRolloverDone) return;
  _dayRolloverDone = true;
  _bootRolloverPending = false; // release the inert-card gate (todo 11) before painting
  startDay();
}
// The callback sync.js invokes when the first round settles. Top-level declaration so it
// is both a global sync.js can find and extractable for tests. Name is fixed by the plan.
function onQuestaFirstSyncRound(){ _runDayRollover(); }
// --- PWA-23: warn when THIS device's clock is ahead of Dropbox's -------------
// sync.js clamps stamps more than HLC_RATCHET_TOLERANCE_MS in the future
// (_clampFuture), so edits made on a fast-clocked device can lose to older edits
// from its peers. sync.js stays byte-identical (owner rule: keep legacy sync
// logic, add app-side warnings only), so the evidence is read here instead:
// dbxUpload (a top-level function in sync.js, so a writable global) returns the
// files/upload metadata, whose server_modified is Dropbox's own time for the
// write. _installClockProbe swaps the global for a pass-through wrapper once
// sync.js has loaded (DOMContentLoaded; index.html loads app.js THEN sync.js).
// HIDDEN COUPLING: tests/clock-upload-coupling-guard.test.js fails if sync.js
// stops calling dbxUpload by its global name or stops returning that metadata.
// Never calls now() (two tests eval now() as a slice) -- Date.now() only.
const CLOCK_AHEAD_WARN_KEY = 'questa.clockAheadWarnedAt'; // device-local, never synced
const CLOCK_AHEAD_WARN_EVERY_MS = 24 * 3600 * 1000;
var _clockAheadWarnedMem = 0; // throttle fallback when localStorage throws
// A LOWER bound on how far the local clock is ahead: the server stamped the write
// after local t0, and server_modified is truncated to the second (hence -1000),
// so network or upload time can never produce a false warning.
function _clockAheadMs(t0Local, serverModifiedIso){
  if(typeof serverModifiedIso !== 'string' || !isFinite(t0Local)) return null;
  var srv = Date.parse(serverModifiedIso);
  if(!isFinite(srv)) return null;
  return t0Local - srv - 1000;
}
// Idempotent: a conflict retry re-uploads, so a sample may arrive several times
// per round. Only the 24 h throttle decides whether anything is shown.
function _noteClockSample(t0Local, serverModifiedIso){
  var ahead = _clockAheadMs(t0Local, serverModifiedIso);
  if(ahead === null || !(ahead > HLC_RATCHET_TOLERANCE_MS)) return false;
  var nowMs = Date.now(), last = _clockAheadWarnedMem;
  try{ var v = Number(localStorage.getItem(CLOCK_AHEAD_WARN_KEY)); if(isFinite(v) && v > last) last = v; }catch(e){}
  if(last && nowMs >= last && nowMs - last < CLOCK_AHEAD_WARN_EVERY_MS) return false;
  _clockAheadWarnedMem = nowMs;
  try{ localStorage.setItem(CLOCK_AHEAD_WARN_KEY, String(nowMs)); }catch(e){}
  try{ if(typeof _qDiagPush === 'function') _qDiagPush('clockAhead', {aheadMs: ahead}); }catch(e){}
  var mins = Math.max(1, Math.round(ahead / 60000));
  try{
    alertDialog(tr('Clock ahead'), trn("This device's clock is about {n} minute ahead of Dropbox's time. When you sync, changes made here may lose to older changes from your other devices. Turn on automatic date and time in this device's settings.", "This device's clock is about {n} minutes ahead of Dropbox's time. When you sync, changes made here may lose to older changes from your other devices. Turn on automatic date and time in this device's settings.", mins));
  }catch(e){}
  return true;
}
// Pass-through: same arguments and `this`, resolves with the SAME object and
// rejects with the SAME error object (_pushWithConflictRetry tests
// `e instanceof ConflictError`). Nothing the probe does can throw into sync.
function _installClockProbe(){
  if(typeof dbxUpload !== 'function' || dbxUpload.__clockProbe) return false;
  var orig = dbxUpload;
  var wrapped = async function(){
    var t0 = Date.now();
    var r = await orig.apply(this, arguments);
    try{ _noteClockSample(t0, r && r.server_modified); }catch(e){}
    return r;
  };
  wrapped.__clockProbe = true;
  dbxUpload = wrapped;
  return true;
}
if(typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') document.addEventListener("DOMContentLoaded", _installClockProbe);
// Replaces the straight-line boot `startDay();` call. Named so tests/_extract.js can
// reach it -- top-level script statements are not extractable.
function bootStartDay(){
  _bootRolloverT0 = Date.now();
  // Defensive per the handover: if this predicate ever throws, both the timer and the
  // synchronous fallback are skipped and the day NEVER rolls over -- the worst failure
  // mode in this plan. A throw is treated as "not configured". Also satisfies
  // AGENTS.md S1: a missing or broken sync.js must never break the app.
  var cfgConnected = false;
  try{ cfgConnected = _syncConfiguredForBoot(); }catch(e){ cfgConnected = false; }
  // F113: sync matters only when a new day starts. With today already open there is nothing to
  // decide, only the mirror is awaited (below). Damaged data says nothing about the day.
  var newDay = true;
  try{ newDay = !!(typeof LOAD_FAILED !== 'undefined' && LOAD_FAILED) || dayStamp(new Date()) > cronDay(Date.now()); }catch(e){}
  if(shouldDeferDayRollover(cfgConnected && newDay, Date.now() - _bootRolloverT0, BOOT_ROLLOVER_TIMEOUT_MS)){
    _bootRolloverPending = true; // ONLY in the branch that actually defers (todo 11)
    render();                    // constraint 1: first paint stays synchronous and ungated
    // Scheduled unconditionally here, BEFORE anything can await -- it is the only real
    // guarantee. sync.js's `reconcileDurableState().then(syncInit).catch(syncInit)` never
    // schedules syncInit()'s own 2000 ms timer if that promise never settles, so the
    // sync-side callback can simply never arrive. One guaranteed trigger plus one
    // best-effort early exit, not two equal triggers.
    setTimeout(_bootRolloverTimeout, BOOT_ROLLOVER_TIMEOUT_MS);
    return;
  }
  // Not configured, or no new day (or already past the timeout): roll over synchronously, exactly as
  // before -- but THROUGH THE RUNNER, never by calling startDay() directly.
  // 2026-09-18 (round 2): even with sync NOT configured, the rollover must wait for
  // reconcileDurableState(). _runDayRollover -> startDay -> runCron ends in save(),
  // and save() rewrites the IndexedDB mirror with __seq = preBumpSeq + 1. Since
  // app.js runs to completion before sync.js reaches
  // `reconcileDurableState().then(syncInit)`, that write's transaction is created
  // FIRST, so reconcile then reads back the value save() just wrote: idbSeq equals
  // liveSeq, `idbSeq > liveSeq` is false, and the newer copy the mirror existed to
  // rescue -- every save the OS killed before flushing localStorage -- is gone, with
  // a reconcile:compare log entry reporting agreement. The gate's own comment says
  // reconcile "MUST resolve before syncInit()'s first sync round"; the real
  // precondition is before ANY save(). _runDayRollover is idempotent
  // (_dayRolloverDone), so the timer and the promise can both fire.
  if(typeof reconcileDurableState === "function"){
    _bootRolloverPending = true;
    render();                                       // first paint stays synchronous
    setTimeout(_runDayRollover, BOOT_ROLLOVER_TIMEOUT_MS);   // guaranteed trigger
    try{ reconcileDurableState().then(_runDayRollover, _runDayRollover); }
    catch(e){ _runDayRollover(); }
    return;
  }
  _runDayRollover();
}
// Startup gate: prompt if anything was missed yesterday, else run cron directly.
function startDay(){
  if(typeof lanternSoon==="function") lanternSoon();
  const missed=missedYesterdayDailies();
  render(); // paint the day's UI behind any blocking modal
  if(missed.length){ openYesterCheck(missed); }
  else { runCron(); render(); }
}
// LOCAL-DAY SEMANTICS: runCron uses dayStamp(new Date()) = device-local calendar day.
// yesterdayStamp is also local. Cross-TZ merge arbitrates via resolveDailyConflict
// (sync.js) — newer event-day wins. NOT vm-testable (DOM, C12 gap);
// coverage: code review + tests/daystamp.test.js cross-TZ tests (T1-T4).
function _resetDailies(){
  S.tasks.forEach(t=>{
    if(t.type==='daily'){
      t.done = false;
      (t.checklist||[]).forEach(c=>c.done=false);
    }
  });
}
function runCron(){
  const _now = new Date(); // single clock snapshot for this operation
  const today = dayStamp(_now);
  // 2026-09-18: ORDERING test, not equality. dayStamp ints sort, and a device's
  // local calendar day can move BACKWARDS (westward travel across a date line, a
  // user correcting a wrong clock, a pre-NTP boot clock that read ahead). With
  // `===` that rewind re-ran the whole reset: _resetDailies() cleared today's real
  // completions and checklist ticks, lastCron was written backwards, and when the
  // day returned cron ran a second time for it and applied miss damage + zeroed
  // the streak. sync.js:1374-1390 hardened mergedLastCron against exactly this;
  // runCron was never hardened. Regression test: tests/cron-day-rewind.test.js.
  const _prevCron = cronDay(_now.getTime());
  if(today <= _prevCron) return;
  if(S.prefs.paused){
    // 2026-09-18 (round 2): _prevCron is the stamp from BEFORE this line. The
    // loop below used to read S.lastCron after this line had already set it to
    // today, so periodBoundaryCrossed was always called as (freq, today, today):
    // false for 'weekly' and 'monthly', true only via the 'daily' fall-through.
    // A weekly or monthly habit therefore never cleared its +/- tallies for the
    // whole pause window, and cResetOn was never stamped, so sync.js's
    // _accumCounter had no reset marker for those periods either.
    S.lastCron = today;
    S.prefs.pausedDays=((S.prefs.pausedDays||[]).concat([today])).filter((v,i,a)=>a.indexOf(v)===i).slice(-7);
    // 2026-09-18: habit +/- tallies are "this reset period" counters, not streak
    // state. Pause freezes streaks and miss damage only, so they must still clear
    // on their own boundary; the old early-return skipped the loop below and let
    // them accumulate for the whole pause window.
    S.tasks.forEach(t=>{
      if(t.type==='habit' && t.cResetOn!==today && periodBoundaryCrossed(t.resetFreq||'daily', _prevCron, _now)){ t.cUp=0; t.cDown=0; t.cResetOn=today; }
    });
    _resetDailies();
    save();
    return;
  }
  const dow = _now.getDay();
  const yesterdayStamp = dayStamp(new Date(localDayDateAtOffset(_now.getTime(), -1))); // F3: device-local calendar day before today, for t.missedOn
  const _cov=(S.prefs.pausedDays||[]).includes(yesterdayStamp);
  let totalDmg = 0;
  S.tasks.forEach(t=>{
    // F28: a count that is already of today stays (the phone app starts it with the first tap).
    // 2026-09-18: t.cResetOn records WHICH local day cron last zeroed this habit's
    // tallies. sync.js's _accumCounter used to infer "cron reset it" from
    // `value < base`, which is both ambiguous (a user decrement looks identical)
    // and joint (it only fired when BOTH sides were below base). In the ordinary
    // staggered case — one device has crossed its boundary, the other has not —
    // the reset side's whole post-reset count was discarded. A frozen day stamp
    // makes the reset observable per side. Still no updatedAt bump: cron is a
    // deterministic day-boundary transform, not a user edit.
    if(t.type==='habit'){ if(t.cResetOn!==today && periodBoundaryCrossed(t.resetFreq||'daily', _prevCron, _now)){ t.cUp=0; t.cDown=0; t.cResetOn=today; } return; } // F3 (2026-07-11): cron no longer bumps updatedAt — see .omo/plans/2026-07-11-cron-merge-recency.md §3.1.4
    if(t.type!=='daily') return;
    const scheduledYesterday = isDailyDueOn(t, (dow+6)%7);  // intentional YESTERDAY test — do NOT use isDailyDueToday
    if(scheduledYesterday && !(t.done && doneForYesterday(t, _now.getTime())) && !_cov){
      const dmg = missDamage(t);
      totalDmg += dmg;
      t.value = clamp(t.value - valueDelta(t.value), -47.27, 99);
      t.streak = 0;
      t.missedOn = yesterdayStamp; // F3 (2026-07-11): recency channel for cron-aware merge — cleared on completion/credit
      // 2026-09-18 (round 2): stamp the miss on YESTERDAY, the day it belongs to —
      // the same day t.missedOn records one line above. See logHistory's atMs note.
      logHistory(t,{value:t.value,completed:false,isDue:true,repeat:(t.repeat||[]).slice()}, localDayDateAtOffset(_now.getTime(), -1));
      const cl=(t.checklist||[]);
      logEvent({kind:'miss', taskType:'daily', taskId:t.id, taskTitle:t.title,
                dmg: dmg,
                repeat:(t.repeat||[]).slice(),
                checklist:cl.map(c=>({id:c.id||null,text:c.text,done:!!c.done}))});
    }
    // F3 (2026-07-11): no updatedAt bump here any more — cron is a deterministic
    // day-boundary transform, not a user edit; recency must encode user intent
    // only, or it swallows same-day completions in mergeCollection's both-changed
    // tiebreak (see .omo/plans/2026-07-11-cron-merge-recency.md §1-§3).
  });
  _resetDailies(); // F4 (2026-07-11): never stamps touchedAt here either — cron is not a user edit; see mergeChecklist (sync.js)
  S.lastCron = today;
  if(totalDmg>0){ takeDamage(totalDmg); toast(tr('-{hp} HP (missed dailies)', {hp: totalDmg.toFixed(1)})); }
  logCharSnapshot();
  save();
}
function levelFlash(lvl){
  const f=document.getElementById('lvlFlash'); const t=document.getElementById('lvlFlashTxt');
  t.textContent=tr('⭐ Level {n}!', {n: lvl}); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
}
function buzz(p){ try{ if(navigator.vibrate && !(S.prefs&&S.prefs.haptics===false)) return navigator.vibrate(p); }catch(_){} return false; }
// Habitica-style floating gain/loss anchored to the tapped control.
// kind: 'pos' (green) or 'neg' (red). ev: the click event (for x/y).
function floatFx(parts, kind, ev){
  try{
    let x = window.innerWidth/2, y = window.innerHeight/2;
    const src = ev && (ev.currentTarget || ev.target);
    if(src && src.getBoundingClientRect){ const r=src.getBoundingClientRect(); x=r.left+r.width/2; y=r.top; }
    else if(ev && ev.clientX){ x=ev.clientX; y=ev.clientY; }
    const e=document.createElement('div');
    e.className='floatFx '+(kind==='neg'?'neg':'pos');
    e.style.left=x+'px'; e.style.top=(y-8)+'px';
    e.innerHTML=parts;
    document.body.appendChild(e);
    setTimeout(()=>e.remove(),1150);
  }catch(_){ }
}
// Build the inline parts for a positive gain (coin + amounts).
function fxGain(xp,gold){
  const coin='<svg class="fxCoin" viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="10" fill="#ffbe5c" stroke="#c8862f" stroke-width="1.5"/><circle cx="12" cy="12" r="6.5" fill="none" stroke="#c8862f" stroke-width="1.2" opacity="0.7"/><text x="12" y="16" text-anchor="middle" font-size="9" font-weight="700" fill="#7a4d12" font-family="serif">$</text></svg>';
  return '+'+xp+' XP '+coin+'+'+(+gold).toFixed(1);
}
function bumpAvatar(){ const a=document.getElementById('avatarFace');
  a.classList.add('bump'); setTimeout(()=>a.classList.remove('bump'),150); }
function toast(msg, lang){
  const w=document.getElementById('toast'); const e=document.createElement('div');
  if(lang) e.lang=lang;
  e.className='toastMsg'; e.textContent=msg; w.appendChild(e);
  setTimeout(()=>e.remove(),2400);
}
// S3 review M1: a long one-shot warning. It stays until tapped (or 20 s). onSeen runs
// once, on the tap or after 10 s on a visible page, so the caller's once-limit is used
// up only when the message could really be read.
function toastLong(msg, onSeen){
  const w=document.getElementById('toast'); if(!w) return;
  const e=document.createElement('div');
  e.className='toastMsg toastLong'; e.textContent=msg; e.setAttribute('role','status');
  let seen=false;
  const mark=()=>{ if(seen) return; seen=true; try{ if(typeof onSeen==='function') onSeen(); }catch(_){} };
  e.addEventListener('click', ()=>{ mark(); e.remove(); });
  w.appendChild(e);
  setTimeout(()=>{ if(document.visibilityState!=='hidden') mark(); }, 10000);
  setTimeout(()=>e.remove(), 20000);
}
// The open screen and the scroll positions have their own small key: they are no change of the
// data, so they must not store all of S and ask for a sync. S.prefs has the ones of older versions.
const VIEW_KEY = "questa.view.v1";
let _view = null;
try{ _view = JSON.parse(localStorage.getItem(VIEW_KEY)); }catch(e){}
if(!_view || typeof _view !== "object") _view = { tab: S.prefs && S.prefs.lastTab, scroll: S.prefs && S.prefs.scroll };
_view.scroll = Object.assign({}, _view.scroll);
let TAB=_view.tab || 'habits', EDIT=null;
// Pristine copy of the task as it was when the edit sheet opened, so saveTask()
// can tell "the user changed this field" from "this field is just old"
// (2026-09-18 round 2 — see openEdit / saveTask).
let EDIT_BASE=null;
// FILTER and FILTEROPEN persist in S.prefs
function ensureUiPrefs(){
  S.prefs = S.prefs || {};
  if(!S.prefs.filter) S.prefs.filter = {habits:'all', dailies:'all', todos:'active'};
  if(!S.prefs.sort) S.prefs.sort = {habits:'manual', dailies:'manual', todos:'manual', rewards:'manual'};
  if(!S.prefs.tagFilter) S.prefs.tagFilter = {habits:[], dailies:[], todos:[]};
  if(S.prefs.filterOpen===undefined) S.prefs.filterOpen=false;
  if(S.prefs.paused===undefined) S.prefs.paused=false;
  if(!Array.isArray(S.prefs.pausedDays)) S.prefs.pausedDays = [];
  return S.prefs;
}
ensureUiPrefs();
let FILTER=S.prefs.filter;
let SORT=S.prefs.sort;
let TAGFILTER=S.prefs.tagFilter;
let FILTEROPEN=S.prefs.filterOpen; let SORTOPEN=S.prefs.sortOpen;
let SEARCH_TERM = {};
// Attributes for a div/span used as a button, so that keyboard and screen reader can use it too.
// kind: 'checked' = a check box, 'pressed' = a button that stays in (both with `on`); label only
// where the text on screen does not say it. One key listener below presses them all.
function btnA(label, kind, on) {
  return ' role="' + (kind==='checked' ? 'checkbox' : 'button') + '" tabindex="0"' +
    (kind ? ' aria-' + kind + '="' + !!on + '"' : '') + (label ? ' aria-label="' + esc(String(label)) + '"' : '');
}
// What finds the same button again after a repaint, or null.
const FOCUS_ATTRS = ['onclick', 'data-mid', 'data-snap'];
function focusKey(el) {
  if (!el || !el.closest || !el.matches || !el.matches('[role][tabindex]')) return null;
  const own = el.closest('[onclick],[data-mid],[data-snap]'), attr = own && FOCUS_ATTRS.find(a => own.hasAttribute(a));
  return attr ? { attr, val: own.getAttribute(attr) } : null;
}
function focusByKey(key) {
  if (!key) return;
  const own = [...document.querySelectorAll('[' + key.attr + ']')].find(x => x.getAttribute(key.attr) === key.val);
  const el = own && (own.matches('[role][tabindex]') ? own : own.querySelector('[role][tabindex]'));
  if (el) el.focus({ preventScroll: true });
}
document.addEventListener('keydown', e => {
  if ((e.key !== 'Enter' && e.key !== ' ') || e.defaultPrevented) return;
  const el = e.target;
  if (!el || !el.matches || !el.matches('[role][tabindex]:not(button):not(input)')) return;
  e.preventDefault();             // no page scroll on Space
  if (e.repeat) return;
  const key = focusKey(el);
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + r.width/2, clientY: r.top + r.height/2 }));
  if (!el.isConnected) focusByKey(key);   // it was drawn again
});
let FOCUS_ID = null, FOCUS_KEY = null, FOCUS_SEL_START = 0, FOCUS_SEL_END = 0;
function saveFocus() {
  FOCUS_KEY = focusKey(document.activeElement);
  if (document.activeElement && document.activeElement.tagName === 'INPUT') {
    FOCUS_ID = document.activeElement.id;
    FOCUS_SEL_START = document.activeElement.selectionStart;
    FOCUS_SEL_END = document.activeElement.selectionEnd;
  } else { FOCUS_ID = null; }
}
function restoreFocus() {
  if (FOCUS_ID) {
    const el = document.getElementById(FOCUS_ID);
    if (el) {
      el.focus({preventScroll:true});
      try { el.setSelectionRange(FOCUS_SEL_START, FOCUS_SEL_END); } catch(e){}
    }
  } else focusByKey(FOCUS_KEY);
}
function applySearch(list, tabKey) {
  const q = (SEARCH_TERM[tabKey] || '').toLowerCase();
  if (!q) return list;
  return list.filter(t => (t.title||'').toLowerCase().includes(q) || (t.notes||'').toLowerCase().includes(q));
}
function toggleFilter(){
  FILTEROPEN=!FILTEROPEN;
  if (!FILTEROPEN && TAB === 'habits' && FILTER.habits === 'log') {
    FILTER.habits = 'all';
    S.prefs.filter = FILTER;
  }
  S.prefs.filterOpen=FILTEROPEN;
  save();
  render();
}
function toggleSort(){ SORTOPEN=!SORTOPEN; S.prefs.sortOpen=SORTOPEN; save(); render(); }
const EXPANDED={}; // taskId -> bool (checklist expanded on card)
function toggleExpand(id){ EXPANDED[id]=!EXPANDED[id]; render(); }
function toggleSub(taskId, subId, idxFallback){
  if(bootGateBlocksInput()){ toast(tr('Syncing…')); return; } // D3 todo 11: MUST stay the first statement
  const t=S.tasks.find(x=>x.id===taskId); if(!t||!t.checklist)return;
  if(t.type==='daily' && tapStartsNewDay()) return;
  let c = (subId!=null) ? t.checklist.find(x=>x && x.id===subId) : null;
  if(!c && idxFallback!=null) c = t.checklist[idxFallback]; // fallback: stale cached markup mid-deploy, or a subId that no longer exists
  if(!c) return;
  if(!c.id) c.id = uid(); // defensive backfill (F4 2026-07-11) — should not happen post-migration; see .omo/plans/2026-07-11-subtask-granular-merge.md §3
  c.done=!c.done;
  c.touchedAt = now(); // F4 (2026-07-11): per-subtask recency channel, consumed by mergeChecklist (sync.js)
  if(c.done) buzz(50);
  logEvent({kind:'subtask', taskId:t.id, taskTitle:t.title, taskType:t.type,
            subId:c.id||null, subText:c.text, done:c.done});
  t.updatedAt=now();
  save(); render();
}
function checklistBlock(t){
  const cl=(t.checklist||[]); if(!cl.length) return '';
  if(!EXPANDED[t.id]) return '';
  let h='<div class="sublist">';
  cl.forEach((c,i)=>{
    h+='<div class="subitem" draggable="true" data-task-id="'+esc(String(t.id))+'" data-idx="'+i+'" onclick="event.stopPropagation();toggleSub(\''+jsq(t.id)+'\',\''+jsq(c.id||'')+'\','+i+')"'+btnA(c.text||tr('Subtask'),'checked',c.done)+'>'+
       '<span class="subbox '+(c.done?'on':'')+'">'+(c.done?'✔':'')+'</span>'+
       '<span class="subtxt '+(c.done?'sdone':'')+'">'+esc(c.text)+'</span></div>';
  });
  h+='</div>';
  return h;
}
function renderStats(){
  const c=S.char;
  (function(){ var a=document.getElementById('avatarFace');
    if(c.faceImg){ a.textContent=''; a._hero=''; a.style.backgroundImage='url("'+c.faceImg+'")';
      a.style.backgroundSize='cover'; a.style.backgroundPosition='center'; }
    else { a.style.backgroundImage=''; if(typeof lanternFace!=="function" || !lanternFace(a)){ a.textContent=c.face; a._hero=''; } }
    // Pause indicator: sleeping avatar
    const avatarContainer = a.closest('.avatar');
    if(avatarContainer){
      if(S.prefs.paused){ avatarContainer.classList.add('paused'); }
      else { avatarContainer.classList.remove('paused'); }
    }
  })();
  document.getElementById('charName').textContent=c.name;
  document.getElementById('charLvl').textContent=c.lvl;
  document.getElementById('charClass').textContent=c.cls ? tr(c.cls) : c.cls;   // saved in English
  if(typeof lanternHeader==="function" && typeof lanternOn==="function") lanternHeader();
  document.getElementById('statGold').textContent=Math.floor(c.gold);
  document.getElementById('hpFill').style.width=clamp(c.hp/c.maxHp*100,0,100)+'%';
  document.getElementById('hpLab').textContent=Math.ceil(Math.max(0,c.hp))+' / '+c.maxHp+' HP';
  const need=xpToLevel(c.lvl);
  document.getElementById('xpFill').style.width=clamp(c.xp/need*100,0,100)+'%';
  document.getElementById('xpLab').textContent=Math.floor(c.xp)+' / '+need+' XP';
  document.body.classList.toggle('lowhp', c.hp/c.maxHp <= 0.3);
  // Pause badge near stats
  const statsContainer = document.getElementById('statGold')?.parentElement;
  if(statsContainer){
    let badge = statsContainer.querySelector('.pauseBadge');
    if(S.prefs.paused){
      if(!badge){
        badge = document.createElement('span');
        badge.className = 'pauseBadge';
        badge.textContent = tr('⏸️ Paused');
        statsContainer.appendChild(badge);
      }
    } else if(badge){
      badge.remove();
    }
  }
}
function metaRow(t){
  const tagsHtml = tagChips(t);
  const notesPreview = (t.notes && S.prefs.notesLines>0)
    ? '<div class="notes" style="-webkit-line-clamp:'+(Number(S.prefs.notesLines)||0)+';line-clamp:'+(Number(S.prefs.notesLines)||0)+'">'+esc(t.notes)+'</div>' : '';
  const chk = checklistBlock(t);
  if(!tagsHtml && !notesPreview && !chk) return '';
  const metaHtml = tagsHtml ? '<div class="meta">'+tagsHtml+'</div>' : '';
  return metaHtml+notesPreview+chk;
}
// the right-side rail: counter/streak + subtask toggle, pinned to top of card
function rail(t){
  let items = [];
  if(typeof attRailItem==='function') items.push(attRailItem(t)); // CR-KT-015: image thumbnail (+N)
  const diffName = ({trivial:tr('difficulty|Trivial'), easy:tr('difficulty|Easy'), medium:tr('difficulty|Medium'), hard:tr('difficulty|Hard'), log:tr('difficulty|Log')})[t.difficulty];
  items.push('<span class="railItem diff-'+esc(t.difficulty)+'">'+esc(diffName ? diffName.toLocaleLowerCase(appLocale()) : t.difficulty)+'</span>');   // the CSS writes it in capitals
  const hasRem = t.reminders && t.reminders[0] && t.reminders[0].enabled;
  if(hasRem){
    items.push('<span class="railItem bell" title="'+esc(tr('Reminder set'))+'" style="color:var(--accent);border-color:transparent;background:transparent;padding:0 2px;font-size:11px">🔔</span>');
  }
  if(t.type==='daily'){
    // Display-only gate (prefs.showStreaks, default on). Streaks keep being
    // counted, reset and synced while hidden — this only omits the badge.
    if(S.prefs.showStreaks !== false){
      items.push('<span class="railItem streak" title="'+esc(tr('Day streak'))+'">🔥 '+(t.streak||0)+'</span>');
    }
    if(!t.done && !isDailyDueToday(t)){
      const nd=nextDueWeekday(t);
      if(nd) items.push('<span class="railItem notdue" title="'+esc(tr('Not due yet'))+'">⏳ '+esc(({Sun:tr('day|Sun'), Mon:tr('day|Mon'), Tue:tr('day|Tue'), Wed:tr('day|Wed'), Thu:tr('day|Thu'), Fri:tr('day|Fri'), Sat:tr('day|Sat'), Never:tr('Never')})[nd]||nd)+'</span>');
    }
  } else if(t.type==='habit'){
    const up=t.up!==false, down=t.down!==false;
    if(up&&down) items.push('<span class="railItem cnt" title="'+esc(tr('Today + / −'))+'">+'+(t.cUp||0)+'|−'+(t.cDown||0)+'</span>');
    else if(up)  items.push('<span class="railItem cnt" title="'+esc(tr('Today +'))+'">+'+(t.cUp||0)+'</span>');
    else if(down)items.push('<span class="railItem cnt" title="'+esc(tr('Today −'))+'">−'+(t.cDown||0)+'</span>');
  }
  const cl=(t.checklist||[]);
  if(cl.length){
    const doneCl=cl.filter(c=>c.done).length;
    items.push('<span class="subFrac'+(doneCl===cl.length?' full':'')+'" onclick="event.stopPropagation();toggleExpand(\''+jsq(t.id)+'\')"'+btnA(tr('Subtasks, {done} of {total} done', {done: doneCl, total: cl.length}))+' aria-expanded="'+!!EXPANDED[t.id]+'">'+
        '<b>'+doneCl+'</b><i></i><b>'+cl.length+'</b></span>');
  }
  return '<div class="rail">'+items.join('')+'</div>';
}
// Inline SVG coin — renders identically on every platform (no emoji-font dependency)
const COIN_SVG='<svg viewBox="0 0 24 24" width="22" height="22" aria-label="coin" role="img">'+
  '<circle cx="12" cy="12" r="10" fill="#ffbe5c" stroke="#c8862f" stroke-width="1.5"/>'+
  '<circle cx="12" cy="12" r="6.5" fill="none" stroke="#c8862f" stroke-width="1.2" opacity="0.7"/>'+
  '<text x="12" y="16" text-anchor="middle" font-size="9" font-weight="700" fill="#7a4d12" font-family="serif">$</text></svg>';
function taskCard(t){
  const ccol=valColor(t.value)[1];
  const inner = t.done ? '<span class="ckmark">✓</span>' : '<span class="ckbox"></span>';
  const notDue = t.type==='daily' && !t.done && !isDailyDueToday(t);
  return '<div class="task '+esc(String(t.type))+' '+(t.done?'done':'')+(notDue?' notdue':'')+'" draggable="'+(dragOK(t.type)?'true':'false')+'" data-id="'+esc(String(t.id))+'" data-list="tasks">'+
    '<div class="valdot" style="background:'+ccol+'"></div>'+
    '<div class="check" onclick="toggle(\''+jsq(t.id)+'\',event)"'+btnA(t.title||tr('Untitled'),'checked',t.done)+'>'+inner+'</div>'+
    '<div class="body" onclick="openEdit(\''+jsq(t.id)+'\')"><div class="ttl"'+btnA()+'>'+esc(t.title||tr('Untitled'))+'</div>'+metaRow(t)+'</div>'+rail(t)+'</div>';
}
function habitCard(t){
  const ccol=valColor(t.value)[1];
  const up = t.up!==false, down = t.down!==false;
  return '<div class="task habit" draggable="'+(dragOK('habit')?'true':'false')+'" data-id="'+esc(String(t.id))+'" data-list="tasks"><div class="valdot" style="background:'+ccol+'"></div>'+
    (up?'<div class="check hbtn up" onclick="scoreHabit(\''+jsq(t.id)+'\',1,event)"'+btnA(tr('Plus: {title}', {title: t.title||tr('Untitled')}))+'>+</div>':'<div class="check hbtn off">+</div>')+
    '<div class="body" onclick="openEdit(\''+jsq(t.id)+'\')"><div class="ttl"'+btnA()+'>'+esc(t.title||tr('Untitled'))+'</div>'+metaRow(t)+'</div>'+rail(t)+
    (down?'<div class="check hbtn down" onclick="scoreHabit(\''+jsq(t.id)+'\',-1,event)"'+btnA(tr('Minus: {title}', {title: t.title||tr('Untitled')}))+'>−</div>':'<div class="check hbtn off">−</div>')+'</div>';
}
function sortActiveFunc(tab){ return (SORT&&SORT[tab]&&SORT[tab]!=="manual"); }
function colTitle(title, addType, customTabKey){
  const tabKey = addType==='habit'?'habits':addType==='daily'?'dailies':addType==='todo'?'todos':customTabKey;
  let filterActive = false, sortActive = false;
  // 2026-09-18: sortActive has no dependency on FILTER, so computing it inside the
  // FILTER[tabKey] guard left the Rewards column's sort icon permanently un-lit —
  // FILTER only carries habits/dailies/todos, while Rewards does have a real sort.
  if(tabKey) sortActive = sortActiveFunc(tabKey);
  if(tabKey && FILTER[tabKey]){
    const defaultVal = tabKey==='todos'?'active':'all';
    filterActive = FILTER[tabKey]!==defaultVal || (S.tags && S.tags.length > 0 && S.prefs.tagFilter && S.prefs.tagFilter[tabKey] && tagFilterActive(tabKey));
  }
  let h = '<div class="colTitle"><h2>'+title+'</h2>';
  if(tabKey) {
    const q = SEARCH_TERM[tabKey] || '';
    h += '<div class="searchBox"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" onclick="this.nextElementSibling.focus()"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>'+
      '<input type="text" id="searchInput_'+tabKey+'" placeholder="'+esc(tr('Search...'))+'" value="'+esc(q)+'" oninput="SEARCH_TERM[\''+tabKey+'\']=this.value; render();">';
    if (q) {
      h += '<svg class="clearSearch" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" onclick="SEARCH_TERM[\''+tabKey+'\']=\'\'; render();"'+btnA(tr('Clear search'))+'><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
    }
    h += '</div>';
  }
  if (addType || customTabKey === 'rewards') {
    h += '<div class="colTitleActions">';
    if (addType) {
      h += '<button class="filterIcon'+(FILTEROPEN?' open':'')+(filterActive?' active':'')+'" title="'+esc(tr('Filter'))+'" onclick="toggleFilter()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg></button>';
    }
    h += '<button class="filterIcon'+(SORTOPEN?' open':'')+(sortActive?' active':'')+'" title="'+esc(tr('Sort'))+'" onclick="toggleSort()"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline></svg></button>';
    
    if (addType) {
      h += '<button class="addBtn" onclick="openEdit(null,\''+addType+'\')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>';
    } else {
      h += '<button class="addBtn" onclick="openReward(null)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>';
    }
    h += '</div>';
  }
  h += '</div>';
  return h;
}
function filterBar(tab, opts){
  if(!FILTEROPEN) return '';
  return '<div class="filterBar">'+opts.map(o=>'<button class="'+(FILTER[tab]===o[1]?'on':'')+'" onclick="setFilter(\''+tab+'\',\''+o[1]+'\')">'+o[0]+'</button>').join('')+'</div>';
}
// ---- Tags -------------------------------------------------------------
// Global tag list lives in S.tags = [{id,name,color}]; each task carries
// t.tags = [tagId,...]. Both persist in S, so export/import cover them for
// free (see migrate/exportData). Filtering is multi-select OR per screen.
const TAG_COLORS=['#bda8ff','#50b5e9','#48b677','#ffbe5c','#f9a03f','#f74e52','#74b6e0','#e07be0','#3fc7a8','#ff8fab'];
function ensureTags(){ if(!Array.isArray(S.tags)) S.tags=[]; }
function tagById(id){ ensureTags(); return S.tags.find(t=>t.id===id)||null; }
function taskTags(t){ return (t&&Array.isArray(t.tags))?t.tags:[]; }
function liveTags(t){ return taskTags(t).filter(id=>tagById(id)); }   // without ids of deleted tags (a normal result of a merge)
function addTag(name){ name=(name||'').trim(); if(!name) return null; ensureTags();
  const ex=S.tags.find(t=>t.name.toLowerCase()===name.toLowerCase()); if(ex) return ex.id;
  const col=TAG_COLORS[S.tags.length%TAG_COLORS.length]; const tg={id:uid(),name:name,color:col,createdAt:Date.now(),updatedAt:now()}; S.tags.push(tg); return tg.id; }
// 2026-09-18: renameTag() removed. It had no callers anywhere (app.js, sync.js,
// index.html, tests/) and it would not have refreshed the UI if wired up, since it
// called save() without render(). Re-add it WITH a render() if a rename control is
// ever built.
// 2026-09-19 (round 3, item 14): deleteTag() removed for the same two reasons, and the
// line above used to claim "the tag editor offers add, toggle and delete only" -- it
// does not. deleteTag() had zero callers repo-wide, so that sentence described a
// control that has never existed, and it also called save() without render(). Its body
// is the recipe if the control is ever built: delMark(id) for the tombstone, drop the
// id from S.tags, strip it from every task's tags array, strip it from every TAGFILTER
// list, then save() AND render(). The tag editor offers add and toggle only.
function tagChips(t){ const ids=taskTags(t); if(!ids.length) return '';
  return '<span class="tagChips">'+ids.map(id=>{ const g=tagById(id); if(!g) return '';
    return '<span class="tagChip" style="--tc:'+esc(cssColor(g.color))+'">'+esc(g.name)+'</span>'; }).join('')+'</span>'; }
// tag filter (per screen, OR)
function toggleTagFilter(tab,id){ TAGFILTER[tab]=TAGFILTER[tab]||[]; const i=TAGFILTER[tab].indexOf(id);
  if(i<0) TAGFILTER[tab].push(id); else TAGFILTER[tab].splice(i,1); S.prefs.tagFilter=TAGFILTER; save(); render(); }
function clearTagFilter(tab){ TAGFILTER[tab]=[]; S.prefs.tagFilter=TAGFILTER; save(); render(); }
// A tag deleted on another device stays in the filter list but has no button any more: it must not hide anything.
function tagFilterActive(tab){ return (TAGFILTER[tab]||[]).some(id=>id==='none'||tagById(id)); }
function applyTagFilter(list,tab){ const sel=(TAGFILTER[tab]||[]).filter(id=>id==='none'||tagById(id)); if(!sel.length) return list;
  // 2026-09-18: resolve before counting. "None" means "shows no tag chips", and
  // tagChips() already drops an id with no matching S.tags entry. Keying on the raw
  // array length made a task whose only tags are DANGLING ids (device A deletes a
  // tag while device B edits a task still carrying it — a normal merge outcome)
  // render with no chips yet be hidden by the None filter too, so it was
  // unreachable from every filter.
  return list.filter(t=>{ const tt=taskTags(t).filter(id=>tagById(id)); return sel.some(id=>id==='none'?tt.length===0:tt.indexOf(id)>=0); }); }
function tagFilterBar(tab){
  if(!FILTEROPEN) return ''; ensureTags(); if(!S.tags.length) return '';
  const sel=(TAGFILTER[tab]||[]).filter(id=>id==='none'||tagById(id));
  const noneActive = sel.indexOf('none') >= 0;
  const noneBtn = '<button class="tagBtn' + (noneActive ? ' on' : '') + '" style="--tc:var(--muted)" onclick="toggleTagFilter(\''+tab+'\',\'none\')">' + esc(tr('tags|None')) + '</button>';
  return '<div class="filterBar tagFilterBar"><span class="sortLbl">'+esc(tr('Tags'))+'</span>'+
    noneBtn+
    S.tags.map(g=>'<button class="tagBtn'+(sel.indexOf(g.id)>=0?' on':'')+'" style="--tc:'+esc(cssColor(g.color))+'" onclick="toggleTagFilter(\''+jsq(tab)+'\',\''+jsq(g.id)+'\')">'+esc(g.name)+'</button>').join('')+
    (sel.length?'<button class="tagClear" onclick="clearTagFilter(\''+tab+'\')">'+esc(tr('tags|clear'))+'</button>':'')+'</div>';
}
// tag editing inside the task sheet
function addTagToEdit(){ const inp=document.getElementById('eTagInput'); if(!inp) return;
  draftTag(inp.value); EDIT._tagText=''; inp.value=''; drawSheet(); }
// A new tag lives in the draft (EDIT._newTags) until the task is saved; Cancel leaves no tag behind.
function draftTag(name){ name=(name||'').trim(); if(!name) return; ensureTags(); const fresh=EDIT._newTags||[];
  let g=S.tags.concat(fresh).find(t=>t.name.toLowerCase()===name.toLowerCase());
  if(!g){ g={id:uid(),name:name,color:TAG_COLORS[(S.tags.length+fresh.length)%TAG_COLORS.length]}; EDIT._newTags=fresh.concat(g); }
  EDIT.tags=EDIT.tags||[]; if(EDIT.tags.indexOf(g.id)<0) EDIT.tags.push(g.id); }
function commitDraftTags(){
  if(!EDIT.id || S.tasks.some(x=>x.id===EDIT.id)){
    if((EDIT._tagText||'').trim()) draftTag(EDIT._tagText);  // typed, but "+ Add" was not tapped
    (EDIT._newTags||[]).forEach(g=>{ const i=(EDIT.tags||[]).indexOf(g.id); if(i>=0) EDIT.tags[i]=addTag(g.name); });
  }
  delete EDIT._newTags; delete EDIT._tagText; }
function toggleEditTag(id){ EDIT.tags=EDIT.tags||[]; const i=EDIT.tags.indexOf(id);
  if(i<0) EDIT.tags.push(id); else EDIT.tags.splice(i,1); drawSheet(); }
function tagEditorBlock(t){
  ensureTags(); const own=taskTags(t), all=S.tags.concat(t._newTags||[]);
  let h='<label>'+esc(tr('Tags'))+'</label><div class="tagEdit">';
  h+= own.length? own.map(id=>{ const g=all.find(x=>x.id===id); if(!g) return '';
      return '<span class="tagChip on" style="--tc:'+esc(cssColor(g.color))+'" onclick="toggleEditTag(\''+jsq(id)+'\')"'+btnA(tr('Remove tag {name}', {name: g.name}))+'>'+esc(g.name)+' \u00d7</span>'; }).join('')
    : '<span class="tagNone">'+esc(tr('No tags yet.'))+'</span>';
  h+='</div>';
  const others=all.filter(g=>own.indexOf(g.id)<0);
  if(others.length){ h+='<div class="tagEdit tagPick">'+others.map(g=>'<span class="tagChip" style="--tc:'+esc(cssColor(g.color))+'" onclick="toggleEditTag(\''+jsq(g.id)+'\')"'+btnA(tr('Add tag {name}', {name: g.name}))+'>+ '+esc(g.name)+'</span>').join('')+'</div>'; }
  h+='<div class="tagAddRow"><input type="text" id="eTagInput" value="'+esc(t._tagText)+'" oninput="EDIT._tagText=this.value" placeholder="'+esc(tr('New tag…'))+'" autocomplete="off" onkeydown="if(event.key===\'Enter\'){event.preventDefault();addTagToEdit();}"><button type="button" class="btn ghost" onclick="addTagToEdit()">'+esc(tr('+ Add'))+'</button></div>';
  return h;
}
function setFilter(tab,val){ FILTER[tab]=val; S.prefs.filter=FILTER; save(); render(); }
// ---- Sort ordering (per-screen; created / updated date) ----------------
// Manual (default) preserves drag order. Date sorts render a sorted COPY and
// leave the underlying S.tasks/S.rewards order untouched; drag is disabled
// while a date sort is active (see dragOK).
// Sort UI: Manual + Created + Updated. Created/Updated toggle asc/desc on
// re-tap; first tap activates descending (newest / last-updated on top).
function createdMs(t){ return (t&&t.createdAt) || (t&&t.history&&t.history.length?t.history[0].date:0) || (t&&t.completedAt) || 0; }
function updatedMs(t){ return (t&&t.updatedAt) || createdMs(t); }
function sortList(list,tab){
  const key=(SORT&&SORT[tab])||'manual';
  if(key==='manual') return list;
  const arr=list.slice();
  if(key==='created-desc') arr.sort((a,b)=>createdMs(b)-createdMs(a));
  else if(key==='created-asc') arr.sort((a,b)=>createdMs(a)-createdMs(b));
  else if(key==='updated-desc') arr.sort((a,b)=>updatedMs(b)-updatedMs(a));
  else if(key==='updated-asc') arr.sort((a,b)=>updatedMs(a)-updatedMs(b));
  return arr;
}
function dragOK(type){ const tab=type==='habit'?'habits':type==='daily'?'dailies':type==='todo'?'todos':'rewards'; return ((SORT&&SORT[tab])||'manual')==='manual'; }
function setSort(tab,val){ SORT[tab]=val; S.prefs.sort=SORT; save(); render(); }
function cycleSort(tab,base){
  const cur=(SORT&&SORT[tab])||'manual';
  let next;
  if(cur===base+'-desc') next=base+'-asc';
  else if(cur===base+'-asc') next=base+'-desc';
  else next=base+'-desc';   // activate: descending default (newest / latest on top)
  setSort(tab,next);
}
function sortBar(tab){
  if(!SORTOPEN) return '';
  const cur=(SORT&&SORT[tab])||'manual';
  const tog=(base,label)=>{ const active=cur.indexOf(base+'-')===0;
    const arrow=active?(cur===base+'-asc'?' \u2191':' \u2193'):'';
    return '<button class="'+(active?'on':'')+'" onclick="cycleSort(\''+tab+'\',\''+base+'\')">'+label+arrow+'</button>'; };
  return '<div class="filterBar sortBar"><span class="sortLbl">'+esc(tr('Sort'))+'</span>'+
    '<button class="'+(cur==='manual'?'on':'')+'" onclick="setSort(\''+tab+'\',\'manual\')">'+esc(tr('Manual'))+'</button>'+
    tog('created',esc(tr('Created')))+tog('updated',esc(tr('Updated')))+'</div>';
}
function viewHabits(){
  let habits=S.tasks.filter(t=>t.type==='habit');
  const fl=FILTER.habits;
  const isLog=t=>t.difficulty==='log';
  const logged=t=>((t.cUp||0)+(t.cDown||0))>0;   // tapped this reset period
  if(fl==='log'){
    habits=habits.filter(isLog);                          // Log tab: every Log habit
  } else if(fl==='weak'){
    habits=habits.filter(t=>!isLog(t) && t.value<1);      // Log habits excluded
  } else if(fl==='strong'){
    habits=habits.filter(t=>!isLog(t) && t.value>=1);     // Log habits excluded
  } else { // 'all'
    habits=habits.filter(t=>!isLog(t) || !logged(t));     // hide already-logged Log habits
  }
  const bar=filterBar('habits',[[esc(tr('All')),'all'],[esc(tr('Weak')),'weak'],[esc(tr('Strong')),'strong'],[esc(tr('difficulty|Log')),'log']]);
  habits=applyTagFilter(habits,'habits');
  habits=sortList(habits,'habits');
  habits=applySearch(habits,'habits');
  return '<div class="stickyControls">' + colTitle(esc(tr('tab|Habits')),'habit')+bar+sortBar('habits')+tagFilterBar('habits') + '</div>' +
    (habits.length?habits.map(habitCard).join(''):'<div class="empty">'+esc(tr('Nothing matches this filter.'))+'</div>');
}
function viewDailies(){
  let dailies=S.tasks.filter(t=>t.type==='daily');
  const fl=FILTER.dailies; const dow=new Date().getDay();
  const isScheduledToday=t=> isDailyDueToday(t);
  if(fl==='due') dailies=dailies.filter(t=> isScheduledToday(t) && !t.done);
  else if(fl==='notdue') dailies=dailies.filter(t=> t.done || !isScheduledToday(t));
  const bar=filterBar('dailies',[[esc(tr('All')),'all'],[esc(tr('Due')),'due'],[esc(tr('Not Due')),'notdue']]);
  dailies=applyTagFilter(dailies,'dailies');
  dailies=sortList(dailies,'dailies');
  dailies=applySearch(dailies,'dailies');
  return '<div class="stickyControls">' + colTitle(esc(tr('tab|Dailies')),'daily')+bar+sortBar('dailies')+tagFilterBar('dailies') + '</div>' +
    (dailies.length?dailies.map(taskCard).join(''):'<div class="empty">'+esc(tr('Nothing matches this filter.'))+'</div>');
}
function viewTodos(){
  const fl=FILTER.todos;
  const bar=filterBar('todos',[[esc(tr('filter|Active')),'active'],[esc(tr('filter|Complete')),'complete'],[esc(tr('All')),'all']]);
  let list;
  if(fl==='complete') list=S.tasks.filter(t=>t.type==='todo' && t.done);
  else if(fl==='all') list=S.tasks.filter(t=>t.type==='todo');
  else list=S.tasks.filter(t=>t.type==='todo' && !t.done);
  list=applyTagFilter(list,'todos');
  list=sortList(list,'todos');
  list=applySearch(list,'todos');
  return '<div class="stickyControls">' + colTitle(esc(tr('tab|To-Dos')),'todo')+bar+sortBar('todos')+tagFilterBar('todos') + '</div>' +
    (list.length?list.map(taskCard).join(''):'<div class="empty">'+esc(tr('Nothing matches this filter.'))+'</div>');
}
function viewRewards(){
  let h='<div class="colTitle"><h2>'+esc(tr('Shop'))+'</h2></div>'+
    '<div class="small" style="margin:0 4px 10px">'+esc(tr('Built-in items. Drink a potion to recover HP before a death wipes your gold and level.'))+'</div>';
  h+=SHOP_ITEMS.map(i=>'<div class="task shopitem"><div class="valdot" style="background:var(--hp)"></div>'+
    '<div class="check" onclick="buyShopItem(\''+i.id+'\')" title="'+esc(tr('verb|Buy'))+'"'+btnA(tr('Buy {item}', {item: tr(i.title)}))+'>'+i.icon+'</div>'+
    '<div class="body" onclick="buyShopItem(\''+i.id+'\')"><div class="ttl">'+esc(tr(i.title))+'</div>'+
    '<div class="meta"><span class="pill">'+esc(trn('{n} gold', '{n} gold', i.cost))+'</span><span>'+esc(tr(i.desc))+'</span></div></div></div>').join('');
  h+='<div class="task shopitem"><div class="valdot" style="background:var(--hp)"></div>'+
    '<div class="check" onclick="openRebirth()" title="'+esc(tr('verb|Use'))+'"'+btnA(tr('Use the Orb of Rebirth'))+'>🔮</div>'+
    '<div class="body" onclick="openRebirth()"><div class="ttl">'+esc(tr(REBIRTH.title))+'</div>'+
    '<div class="meta"><span class="pill">'+esc(rebirthCost(S.char) ? trn('{n} gold', '{n} gold', rebirthCost(S.char)) : tr('price|Free'))+'</span><span>'+esc(tr(REBIRTH.desc))+'</span></div></div></div>';
  h+= colTitle(esc(tr('Your Rewards')), null, 'rewards') +
    '<div class="small" style="margin:0 4px 10px">'+esc(tr('Spend gold on real-life rewards you define yourself.'))+'</div>'+sortBar('rewards');
  const _rw=sortList(S.rewards,'rewards');
  const searchRw = applySearch(_rw, 'rewards');
  h+= searchRw.length ? searchRw.map(r=>'<div class="task" draggable="'+(dragOK('reward')?'true':'false')+'" data-id="'+esc(String(r.id))+'" data-list="rewards"><div class="valdot" style="background:var(--gold)"></div>'+
    '<div class="check coin" onclick="buyReward(\''+jsq(r.id)+'\')" title="'+esc(tr('verb|Buy'))+'"'+btnA(tr('Buy {item}', {item: r.title||''}))+'>'+COIN_SVG.replace('aria-label="coin"', 'aria-label="'+esc(tr('coin'))+'"')+'</div>'+
    '<div class="body" onclick="openReward(\''+jsq(r.id)+'\')"><div class="ttl"'+btnA()+'>'+esc(r.title)+'</div>'+
    '<div class="meta"><span class="pill">'+esc(trn('{n} gold', '{n} gold', {n: Number.isFinite(+r.cost) ? +r.cost : r.cost}))+'</span>'+(r.notes?'<span>📝</span>':'')+'</div></div></div>').join('')
    : S.rewards.length ? '<div class="empty">'+esc(tr('No reward matches the search'))+'</div>' : '<div class="empty">'+esc(tr('No rewards yet. Create one to spend your gold on.'))+'</div>';
  return h;
}

/* ============================================================
   ANALYTICS
   History points (from Habitica import):
     habit: {date:<ms>, value, scoredUp, scoredDown}
     daily: {date:<ms>, value, completed, isDue}
   scoredUp = "+ taps that day"; completed = real daily-completion flag.
   `value` is Habitica's internal score and is NOT used as a count.
   ============================================================ */
const DAY = 86400000;
// Local-calendar-day key (device timezone). The heatmap and all date labels
// use device-local days (see dayStamp/runCron), so day buckets MUST key on
// LOCAL midnight, not UTC midnight, or events shift by the tz offset.
function localDayKey(ms){ const d=new Date(ms); d.setHours(0,0,0,0); return d.getTime(); }
// 2026-09-18 (round 2): step to the NEXT local midnight. Walking a day grid with
// `d += 86400000` from a local midnight is only correct in a zone with no DST: a
// 23-hour or 25-hour day leaves the cursor an hour off, and from then on the keys
// are no longer local midnights at all. Everything that looks them up (compMap,
// the pre-seeded dayMap, the heatmap cells) keys on localDayKey, so the walk
// silently stopped matching — NaN totals from `undefined + n`, a flat all-zero
// series, a duplicated or missing heatmap cell, and every weekday row shifted by
// one from that column on.
function nextLocalDay(ms){ const d=new Date(ms); d.setHours(0,0,0,0); d.setDate(d.getDate()+1); return d.getTime(); }
function anPrefs(){
  S.prefs = S.prefs || {};
  if(!S.prefs.an) S.prefs.an = { fromOff:90, toOff:0, snap:'90d', metricKw:'klik' };
  const a=S.prefs.an;
  const made=!a.metrics || !a.views || !a._viewsUpgraded;
  // saved named metrics (kliky, zdvihy, ...). Seed sensibly on first run.
  if(!a.metrics){
    a.metrics = [
      {id:uid(), name:'Kliky', keyword:'klik'},
      {id:uid(), name:'Zdvihy', keyword:'zdvih'}
    ];
  }
  if(a.activeMetric===undefined) a.activeMetric = a.metrics[0] ? a.metrics[0].id : null;
  if(!a.views){ a.views=[
    {id:uid(),name:'Overview', source:'overview', group:'day', chart:'list', tags:[], types:[]},
    {id:uid(),name:'By tag', source:'tagsummary', group:'tag', chart:'bar', tags:[], types:[]},
    {id:uid(),name:'Completions / day', source:'completed', group:'day', chart:'line', tags:[], types:[]},
    {id:uid(),name:'Created by tag', source:'created', group:'tag', chart:'bar', tags:[], types:[]},
    {id:uid(),name:'Open items by type', source:'incomplete', group:'type', chart:'bar', tags:[], types:[]},
    {id:uid(),name:'Activity heatmap', source:'reps', group:'day', chart:'heatmap', tags:[], types:[]}
  ]; }
  // one-time: give existing users the Overview + By-tag as configurable views
  if(!a._viewsUpgraded){ a._viewsUpgraded=true;
    if(a.views.length<20 && !a.views.some(v=>v.source==='tagsummary')) a.views.unshift({id:uid(),name:'By tag', source:'tagsummary', group:'tag', chart:'bar', tags:[], types:[]});
    if(a.views.length<20 && !a.views.some(v=>v.source==='overview')) a.views.unshift({id:uid(),name:'Overview', source:'overview', group:'day', chart:'list', tags:[], types:[]});
  }
  if(a.activeView===undefined) a.activeView = a.views[0] ? a.views[0].id : null;
  // The new ids are saved at once, or the next start makes others and a sync shows both sets.
  if(made && typeof save==='function'){ save(); return (S.prefs && S.prefs.an) || a; }   // save() may have taken a newer S
  return a;
}
function anActiveMetric(){
  const a=anPrefs();
  return a.metrics.find(m=>m.id===a.activeMetric) || a.metrics[0] || null;
}
// Normalize a metric argument: callers may pass a keyword string (legacy) or a
// metric object {name,keyword,exact,habits:[{id,reps}]}. Returns a matcher.
function anMatcher(arg){
  // 2026-09-18: no metric configured means MATCH NOTHING. A null/undefined arg used
  // to fall through to the default branch with kw='', and `title.includes('')` is
  // true for every string — so after the user deleted their last metric the
  // dashboard section titled "(no metric)" silently totalled the reps of every habit
  // in the app and listed them all under "Matched habits".
  if(arg==null){
    return { match: () => false, reps: () => 0, keyword: '' };
  }
  // string -> keyword matcher with title-number reps
  if(typeof arg==='string'){
    const kw=arg.trim().toLowerCase();
    return {
      match: e => e.type==='habit' && e.title.toLowerCase().includes(kw),
      reps:  e => e.reps,                 // already title-number based in events
      keyword: kw
    };
  }
  const m=arg||{};
  if(m.exact && Array.isArray(m.habits) && m.habits.length){
    // explicit habit membership + optional per-habit reps-per-tap override
    const map={}; m.habits.forEach(h=>{ map[h.id]= (h.reps==null||h.reps==='')? null : Number(h.reps); });
    return {
      match: e => e.type==='habit' && (e.taskId in map),
      // 2026-09-18 (round 2): the override is a reps-per-TAP multiplier, so it only
      // applies where there are taps. scoredUp is written by exactly one path
      // (scoreHabit's scored dir>0 branch); bulk reps from the rep sheet (addReps)
      // and Log habits record `reps` with NO scoredUp, so `ov*(e.scoredUp||0)` was
      // `ov*0` — every precisely logged rep read as 0, and the dashboard total for
      // that habit dropped to zero the moment an override was set.
      reps:  e => { const ov=map[e.taskId]; return (ov==null || !e.scoredUp) ? e.reps : ov*e.scoredUp; },
      keyword: (m.keyword||'').toLowerCase()
    };
  }
  // default: keyword match, title-number reps
  const kw=(m.keyword||'').trim().toLowerCase();
  return {
    match: e => e.type==='habit' && e.title.toLowerCase().includes(kw),
    reps:  e => e.reps,
    keyword: kw
  };
}
let _anEvCache=null;   // the list below, kept only while one refresh draws (it asks for it a dozen times)
function anAllEvents(){
  if(typeof _anEvCache!=='undefined' && _anEvCache) return _anEvCache;
  const ev=[];
  (S.tasks||[]).forEach(t=>{
    const rpt = t.repsPerTap || repsPerTap(t.title);
    (t.history||[]).forEach(p=>{
      if(!p || typeof p.date!=='number') return;
      const su=p.scoredUp||0;
      // prefer the enriched, exact `reps` field; fall back to title×taps for old saves
      const reps = ('reps' in p) ? (p.reps||0) : rpt*su;
      const repCounted = ('repCounted' in p) ? !!p.repCounted : (su>0);
      const scored = ('scored' in p && p.scored!==null) ? !!p.scored : (su>0 || p.completed===true);
      ev.push({ taskId:t.id, title:t.title, type:t.type, repsPerTap:rpt,
        date:p.date, value:p.value,
        scoredUp:su, scoredDown:p.scoredDown||0,
        reps:reps, repCounted:repCounted, scored:scored,
        reward:('reward' in p)? p.reward : null,
        checklist:('checklist' in p)? p.checklist : null,
        completed:('completed' in p)? !!p.completed : null,
        isDue:('isDue' in p)? p.isDue : null });
    });
  });
  return ev;
}
function anSpan(){
  const ev=anAllEvents();
  if(!ev.length){ const now=Date.now(); return [now-90*DAY, now]; }
  let mn=Infinity,mx=-Infinity;
  ev.forEach(e=>{ if(e.date<mn)mn=e.date; if(e.date>mx)mx=e.date; });
  return [mn, Math.max(mx, Date.now())];
}
function anWindow(noFloor){
  const p=anPrefs(); const now=Date.now();
  const [mn]=anSpan();
  let to=now - (p.toOff||0)*DAY;
  let from=now - (p.fromOff==null?90:p.fromOff)*DAY;   // 0 is a choice: the left handle at today
  if(p.snap==='all'){ 
    if(noFloor){ from=0; to=now; } else { from=mn; to=now; }
  }
  if(!noFloor && from<mn) from=mn;
  if(to>now) to=now;
  if(from>to) from=to;
  return [from,to];
}
/**
 * @note Feed-only noFloor mode creates a deliberate chart/feed x-axis divergence — charts use clamped window, feed uses unclamped.
 */
// 2026-09-19 (round 3, item 15): the rule is "the FIRST digit run anywhere in
// the title", and the round-1 note is right that it is loose -- "Read 2 chapters
// of book 3" gives 2, and "Chapter 3 review x10" gives 3 rather than 10.
// Owner's call 2026-09-19: LEAVE IT. Every habit already in the wild was named
// under this rule, and tightening it to an explicit marker ("x10" / "10x")
// would silently drop any bare-number habit back to 1 rep per tap -- a change
// to counts the user never asked for, applied retroactively to their history.
// If this is ever revisited it needs a migration, not a parser swap.
function repsPerTap(title){ const m=(title||'').match(/\d+/); return m?parseInt(m[0],10):1; }
function anCumulativeReps(metric,from,to){
  const M=anMatcher(metric);
  const ev=anAllEvents().filter(e=>M.match(e) && e.date>=from && e.date<=to);
  let total=0, taps=0, missingTapPts=0, activityDays=0;
  const byTask={};
  ev.forEach(e=>{
    const r=M.reps(e);
    total += r; taps += e.scoredUp;
    if(e.scored) activityDays++;          // a recorded day = activity, exact-reps or not
    if(!e.repCounted && e.scored) missingTapPts++;  // active but no exact rep count
    byTask[e.title]=(byTask[e.title]||0)+r;
  });
  return {total,taps,byTask,missingTapPts,activityDays,matched:Object.keys(byTask).length};
}
function anRepsSeries(metric,from,to){
  const M=anMatcher(metric);
  const buckets={};
  anAllEvents().forEach(e=>{
    if(!M.match(e))return;
    if(e.date<from||e.date>to)return;
    const day=localDayKey(e.date);
    buckets[day]=(buckets[day]||0)+M.reps(e);
  });
  return Object.keys(buckets).sort((a,b)=>a-b).map(d=>({d:+d,v:buckets[d]}));
}
// activity-day series (1 if any matching habit was scored or got reps from the rep sheet that day) for the metric
function anActivitySeries(metric,from,to){
  const M=anMatcher(metric);
  const day={};
  anAllEvents().forEach(e=>{
    if(!M.match(e))return;
    if(e.date<from||e.date>to||!(e.scored||M.reps(e)>0))return;
    day[localDayKey(e.date)]=1;
  });
  return Object.keys(day).map(Number).sort((a,b)=>a-b);
}
// per-year and per-month rollups of reps for a metric
function anRollup(kw,mode){
  const [mn]=anSpan();
  const series=anRepsSeries(kw,mn,Date.now());
  const b={};
  series.forEach(s=>{ const dt=new Date(s.d);
    const key = mode==='year' ? ''+dt.getFullYear()
              : dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0');
    b[key]=(b[key]||0)+s.v; });
  return Object.keys(b).sort().map(k=>({label:k,v:b[k]}));
}
function anAdherenceSeries(from,to){
  const day={};
  anAllEvents().forEach(e=>{
    if(e.type!=='daily'||e.completed===null)return;
    if(e.isDue===false&&!e.completed)return;   // not due that day (imported history): not missed
    if(e.date<from||e.date>to)return;
    const d=localDayKey(e.date);
    day[d]=day[d]||{done:0,tot:0};
    day[d].tot++; if(e.completed) day[d].done++;
  });
  return Object.keys(day).sort((a,b)=>a-b).map(d=>({d:+d,pct:day[d].tot?day[d].done/day[d].tot:0,done:day[d].done,tot:day[d].tot}));
}
function anIntensity(from,to){
  const day={};
  anAllEvents().forEach(e=>{
    if(e.date<from||e.date>to)return;
    const d=localDayKey(e.date);
    let w=e.scoredUp||0; if(e.completed) w+=1;
    if(!w&&e.reps>0) w=1;   // reps from the rep sheet have no taps
    if(w>0) day[d]=(day[d]||0)+w;
  });
  return day;
}
function anStreaks(){
  return (S.tasks||[]).filter(t=>t.type==='daily').map(t=>({title:t.title,streak:t.streak||0}))
    .sort((a,b)=>b.streak-a.streak);
}
// lifetime milestones for a metric keyword (ignores window — all-time)
function anMilestones(kw){
  const [mn,mx]=anSpan();
  const r=anCumulativeReps(kw,mn,Date.now());
  const series=anRepsSeries(kw,mn,Date.now());
  let biggest={d:null,v:0};
  series.forEach(s=>{ if(s.v>biggest.v) biggest={d:s.d,v:s.v}; });
  const activityDays = anActivitySeries(kw,mn,Date.now()).length; // real scoring-days
  const repDays = series.filter(s=>s.v>0).length;                 // days with exact reps
  const firstDate = series.length? series[0].d : (anActivitySeries(kw,mn,Date.now())[0]||null);
  return { total:r.total, taps:r.taps, biggestDay:biggest, activityDays, repDays, firstDate, matched:r.matched };
}
// Chart-only gap fill (CR-KT-006): every local day from the first event day
// (or `from`, if later) to `to` gets a point, 0 where nothing happened. The
// sparse anRepsSeries stays as is for totals, repDays and firstDate. Steps with
// nextLocalDay, never +DAY (DST). No events -> [] (nothing to draw). Capped so
// an all-time window cannot build a huge array.
// whole=true: from the start of the window on, as Android draws its charts (DIV-KT-006).
const AN_FILL_MAX_DAYS = 3700;
function anFillDays(series,from,to,whole){
  if(!series.length) return [];
  const have={}; series.forEach(s=>{ have[s.d]=s.v; });
  const out=[]; const end=localDayKey(to);
  let d=whole&&from>0 ? localDayKey(from) : Math.max(localDayKey(from),series[0].d);
  if(end-d>AN_FILL_MAX_DAYS*DAY) d=localDayKey(end-AN_FILL_MAX_DAYS*DAY);
  for(; d<=end; d=nextLocalDay(d)) out.push({d:d,v:have[d]||0});
  return out;
}
// The same for week and month bars: rows from anBucket / anSnapshotHistoryBucket, each period of the window once.
function anFillPeriods(rows,group,from,to){
  if(!rows.length || !(from>0) || (group!=='week'&&group!=='month')) return rows;
  const have={}, out=[]; rows.forEach(r=>{ have[r.label]=r.v; });
  const d=new Date(localDayKey(from));
  if(group==='month') d.setDate(1); else d.setDate(d.getDate()-((d.getDay()+6)%7));
  while(d.getTime()<=to){
    const day=fmtDate(d.getTime()), label=group==='month'?day.slice(0,7):day;
    out.push({label:label,v:have[label]||0});
    if(group==='month') d.setMonth(d.getMonth()+1); else d.setDate(d.getDate()+7);
  }
  return out;
}
// group reps into weekly or monthly buckets within window -> [{label,v}]
// Empty weeks/months of the window are listed with v=0.
function anBreakdown(kw,from,to,mode){
  const series=anRepsSeries(kw,from,to);
  const buckets={};
  anFillDays(series,from,to,true).forEach(s=>{
    const d=new Date(s.d); let key;
    if(mode==='month'){ key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); }
    else { // ISO-ish week: year + week number (Mon start)
      const x=new Date(d); const day=(x.getDay()+6)%7; x.setDate(x.getDate()-day);
      key=x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');
    }
    buckets[key]=(buckets[key]||0)+s.v;
  });
  return Object.keys(buckets).sort().map(k=>({label:k,v:buckets[k]}));
}
// per-metric totals in window for all saved metrics -> [{name,keyword,total,taps}]
function anAllMetricTotals(from,to){
  return anPrefs().metrics.map(m=>{
    const r=anCumulativeReps(m,from,to);
    return {id:m.id,name:m.name,keyword:m.keyword,total:r.total,taps:r.taps,matched:r.matched};
  });
}
// daily series for several metrics, aligned on the same day axis (for comparison chart)
function anCompareSeries(from,to){
  const metrics=anPrefs().metrics;
  const dayset=new Set();
  const per={};
  metrics.forEach(m=>{ per[m.id]={}; anRepsSeries(m,from,to).forEach(s=>{ per[m.id][s.d]=s.v; dayset.add(s.d); }); });
  const days=[...dayset].sort((a,b)=>a-b);
  return { days, metrics, per };
}
function fmtDate(ms){ const d=new Date(ms); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function typeIcon(ty){ return ty==='habit'?'\uD83D\uDD01':ty==='daily'?'\uD83D\uDCC5':ty==='todo'?'\u2705':ty==='reward'?'\uD83C\uDF81':'\u2022'; }
// Created / updated lifecycle panel for Analytics. Counts respect the date
// window (from,to); the recent lists are all-time. "Updated" = updatedAt, which
// moves with an edit and with scoring/completion too (the merge needs that).
function anLifecycleHTML(from,to){
  const inWin=ms=>!!ms&&ms>=from&&ms<=to;
  const types=[['habit',trKey('tab|Habits')],['daily',trKey('tab|Dailies')],['todo',trKey('To-Dos')]];
  let h='<div class="anSection">\uD83D\uDDC2\uFE0F '+esc(tr('Items created & updated'))+'</div>';
  h+='<div class="anCards">';
  types.forEach(function(p){
    const items=(S.tasks||[]).filter(t=>t.type===p[0]);
    const c=items.filter(t=>inWin(createdMs(t))).length;
    const u=items.filter(t=>{const um=updatedMs(t);return um!==createdMs(t)&&inWin(um);}).length;
    h+='<div class="anCard"><div class="k">'+esc(tr(p[1]))+'</div><div class="v">'+items.length+'</div><div class="sub">'+esc(trn('{n} new', '{n} new', c)+' \u00b7 '+trn('{n} upd', '{n} upd', u))+'</div></div>';
  });
  const ritems=(S.rewards||[]);
  const rc=ritems.filter(r=>inWin(createdMs(r))).length;
  const ru=ritems.filter(r=>{const um=updatedMs(r);return um!==createdMs(r)&&inWin(um);}).length;
  h+='<div class="anCard"><div class="k">'+esc(tr('tab|Rewards'))+'</div><div class="v">'+ritems.length+'</div><div class="sub">'+esc(trn('{n} new', '{n} new', rc)+' \u00b7 '+trn('{n} upd', '{n} upd', ru))+'</div></div>';
  h+='</div>';
  const all=[].concat((S.tasks||[]).map(t=>({title:t.title,type:t.type,c:createdMs(t),u:updatedMs(t)})),
                      ritems.map(r=>({title:r.title,type:'reward',c:createdMs(r),u:updatedMs(r)})));
  const recentC=all.filter(x=>x.c).sort((a,b)=>b.c-a.c).slice(0,8);
  const recentU=all.filter(x=>x.u&&x.u!==x.c).sort((a,b)=>b.u-a.u).slice(0,8);
  h+='<div class="anSection">'+esc(tr('Recently created'))+'</div>';
  h+= recentC.length? recentC.map(x=>'<div class="anStreak"><span class="t">'+typeIcon(x.type)+' '+esc(x.title)+'</span><span class="s">'+fmtDate(x.c)+'</span></div>').join('') : '<div class="anNote">'+esc(tr('No dated items yet.'))+'</div>';
  h+='<div class="anSection">'+esc(tr('Recently updated'))+'</div>';
  h+= recentU.length? recentU.map(x=>'<div class="anStreak"><span class="t">'+typeIcon(x.type)+' '+esc(x.title)+'</span><span class="s">'+fmtDate(x.u)+'</span></div>').join('') : '<div class="anNote">'+esc(tr('No edits recorded yet (updates are tracked from now on).'))+'</div>';
  h+='<div class="anNote">'+esc(tr('“Updated” = you last used or edited the item then (a tap or a tick counts too). The new/upd counts respect the date range above; the recent lists are all-time.'))+'</div>';
  return h;
}
// tips: optional array of strings aligned to series (after cumulative transform) for hover
function svgSpark(series,cumulative,color,h,tips){
  h=h||60; const w=300;
  if(!series.length) return '<svg viewBox="0 0 '+w+' '+h+'"><text x="'+(w/2)+'" y="'+(h/2)+'" fill="var(--muted)" font-size="11" text-anchor="middle">'+esc(tr('No data in this window'))+'</text></svg>';
  let pts=series.map(s=>s.v), run=0;
  if(cumulative) pts=pts.map(v=>run+=v);
  const max=Math.max(1,...pts);
  const n=pts.length;
  const X=i=> n===1? w/2 : (i/(n-1))*w;
  const Y=v=> h-4-(v/max)*(h-10);
  let dLine='', dArea='M0 '+h+' ';
  pts.forEach((v,i)=>{ const x=X(i).toFixed(1),y=Y(v).toFixed(1);
    dLine+=(i?'L':'M')+x+' '+y+' '; dArea+='L'+x+' '+y+' '; });
  dArea+='L'+w+' '+h+' Z';
  // invisible hit-areas only (keep the line clean — no visible points): one full-height
  // column per point, as in svgBars, so the tip shows the point under the finger
  let dots=''; const slot=n===1? w*2 : w/(n-1);
  if(tips && tips.length){
    pts.forEach((v,i)=>{ const x=X(i).toFixed(1), y=Y(v).toFixed(1);
      const x0=Math.max(0,X(i)-slot/2), x1=Math.min(w,X(i)+slot/2);
      dots+='<rect class="spkHit" cx="'+x+'" cy="'+y+'" x="'+x0.toFixed(2)+'" y="0" width="'+(x1-x0).toFixed(2)+'" height="'+h+'" fill="transparent" data-tip="'+esc(tips[i]||'')+'"/>'; });
  }
  return '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none">'+
    '<path d="'+dArea+'" fill="'+color+'" opacity="0.18"/>'+
    '<path d="'+dLine+'" fill="none" stroke="'+color+'" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'+
    dots+'</svg>';
}
function heatColor(v,max){
  if(!v) return 'var(--panel2)';
  const t=Math.min(1,v/Math.max(1,max));
  const stops=['#5b3a86','#6f4ddb','#8a5cff','#a98bff','#bda8ff'];
  const idx=Math.min(stops.length-1, Math.floor(t*(stops.length-1))+1);
  return stops[idx];
}
const METRIC_COLORS=['#bda8ff','#50b5e9','#48b677','#ffbe5c','#f9a03f','#f74e52','#74b6e0'];
// multi-line cumulative comparison chart
function svgCompare(cmp){
  const w=300,h=110;
  const all=[];
  cmp.metrics.forEach(m=>{ let run=0; cmp.days.forEach(d=>{ run+=(cmp.per[m.id][d]||0); all.push(run); }); });
  const max=Math.max(1,...all);
  if(!cmp.days.length) return '<svg viewBox="0 0 '+w+' '+h+'"><text x="'+(w/2)+'" y="'+(h/2)+'" fill="var(--muted)" font-size="11" text-anchor="middle">'+esc(tr('No data in this window'))+'</text></svg>';
  const n=cmp.days.length;
  const X=i=> n===1? w/2 : (i/(n-1))*w;
  const Y=v=> h-4-(v/max)*(h-12);
  let paths='', hits=''; const slot=n===1? w*2 : w/(n-1), cols=cmp.days.map(()=>[]);
  cmp.metrics.forEach((m,mi)=>{
    let run=0,d='';
    cmp.days.forEach((day,i)=>{ run+=(cmp.per[m.id][day]||0); const x=X(i).toFixed(1), y=Y(run).toFixed(1);
      d+=(i?'L':'M')+x+' '+y+' ';
      cols[i].push({x:x, y:y, tip:esc('📈 '+m.name+'\n📅 '+fmtDate(day)+'\n'+trn('∑ {n} total', '∑ {n} total', {n: run.toLocaleString(appLocale()), count: run}))}); });
    paths+='<path d="'+d+'" fill="none" stroke="'+METRIC_COLORS[mi%METRIC_COLORS.length]+'" stroke-width="2" stroke-linejoin="round"/>';
  });
  // each day is one column, shared between the metrics halfway from line to line: the nearest line answers
  cols.forEach((c,i)=>{
    const x0=Math.max(0,X(i)-slot/2), x1=Math.min(w,X(i)+slot/2);
    c.sort((a,b)=>a.y-b.y).forEach((p,k)=>{
      const y0=k? (+c[k-1].y+ +p.y)/2 : 0, y1=k<c.length-1? (+p.y+ +c[k+1].y)/2 : h;
      hits+='<rect class="spkHit" cx="'+p.x+'" cy="'+p.y+'" x="'+x0.toFixed(2)+'" y="'+y0.toFixed(2)+'" width="'+(x1-x0).toFixed(2)+'" height="'+(y1-y0).toFixed(2)+'" fill="transparent" data-tip="'+p.tip+'"/>'; });
  });
  return '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none">'+paths+hits+'</svg>';
}
// simple vertical bar chart from [{label,v}]; a row may carry its own (tag) color.
// unit: what v counts ("reps"), for the tip; left out: the bare number
function svgBars(data,color,unit){
  const w=300,h=90;
  if(!data.length) return '<svg viewBox="0 0 '+w+' '+h+'"><text x="'+(w/2)+'" y="'+(h/2)+'" fill="var(--muted)" font-size="11" text-anchor="middle">'+esc(tr('No data'))+'</text></svg>';
  const max=Math.max(1,...data.map(d=>d.v));
  const n=data.length, slot=w/n, bw=Math.max(2,slot*0.66), gap=slot-bw;
  const base=h-1, top=4, plot=base-top, minBar=2, rad=Math.min(2,bw/2);
  let bars='', hits='';
  data.forEach((d,i)=>{
    let bh=(d.v/max)*plot; if(d.v>0) bh=Math.max(minBar,bh);   // keep tiny non-zero bars visible
    const x=i*slot+gap/2; const y=base-bh;
    const tip=esc('📊 '+d.label+'\n'+(unit==='reps'?'🔁 ':'')+(unit==='reps'? trn('{n} reps', '{n} reps', {n: d.v.toLocaleString(appLocale()), count: d.v}) : d.v.toLocaleString(appLocale())+(unit?' '+unit:'')));
    // round only the top corners; bar sits on a common baseline
    const r=Math.min(rad,bh);
    const path='M'+x.toFixed(1)+' '+base.toFixed(1)
      +' V'+(y+r).toFixed(1)
      +' Q'+x.toFixed(1)+' '+y.toFixed(1)+' '+(x+r).toFixed(1)+' '+y.toFixed(1)
      +' H'+(x+bw-r).toFixed(1)
      +' Q'+(x+bw).toFixed(1)+' '+y.toFixed(1)+' '+(x+bw).toFixed(1)+' '+(y+r).toFixed(1)
      +' V'+base.toFixed(1)+' Z';
    bars+='<path class="bar" data-i="'+i+'" d="'+path+'" fill="'+(d.color?cssColor(d.color):color)+'"/>';
    // full-height invisible hit-area so the whole column is selectable
    hits+='<rect class="barHit" data-i="'+i+'" x="'+(i*slot).toFixed(1)+'" y="0" width="'+slot.toFixed(1)+'" height="'+h+'" fill="transparent" data-tip="'+tip+'"/>'; });
  // baseline rule
  const axis='<line x1="0" y1="'+base+'" x2="'+w+'" y2="'+base+'" stroke="var(--line)" stroke-width="0.5"/>';
  return '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="xMidYMax meet">'+axis+bars+hits+'</svg>';
}
function viewAnalytics(){
  const p=anPrefs();
  let h='<div class="anWrap">';
  h+='<div class="anStickyHeader">';
  h+='<div class="anHeaderRow">';
  h+='<h2>&#128202; '+esc(tr('Analytics'))+'</h2>';
  const chips=[[trKey('range|7d'),'7d'],[trKey('range|30d'),'30d'],[trKey('range|90d'),'90d'],[trKey('range|180d'),'180d'],[trKey('range|1y'),'365d'],[trKey('range|All'),'all']];
  h+='<div class="anChips" id="anSnapChips">'+chips.map(c=>'<span class="anChip'+(p.snap===c[1]?' on':'')+'" data-snap="'+c[1]+'"'+btnA(c[1]==='all'?tr('All days'):trn('Last {n} days', 'Last {n} days', parseInt(c[1])),'pressed',p.snap===c[1])+'>'+esc(tr(c[0]))+'</span>').join('')+'</div>';
  h+='</div>';
  h+='<div class="anSubRow">';
  h+='<span class="anRangeLbl" id="anRangeLbl"></span>';
  h+='<div class="anSlider" id="anSlider">'+
       '<div class="anTrack"></div><div class="anFill" id="anFill"></div>'+
       '<div class="anHandle" id="anH0"></div><div class="anHandle" id="anH1"></div>'+
       '<div class="anTicks"><span id="anTickL"></span><span id="anTickR"></span></div>'+
     '</div>';
  h+='</div>';
  h+='</div>';
  h+='<div id="anBody"></div>';
  h+='</div>';
  return h;
}
function updateHeaderHeightVar() {
  const headerEl = document.querySelector('header');
  if (headerEl) {
    document.documentElement.style.setProperty('--header-height', headerEl.getBoundingClientRect().height + 'px');
  }
  const stickyHeaderEl = document.querySelector('.anStickyHeader');
  if (stickyHeaderEl) {
    document.documentElement.style.setProperty('--sticky-header-height', stickyHeaderEl.getBoundingClientRect().height + 'px');
  }
}
// A chosen chip (1y, All) keeps its own days; with little data they must not be stored shortened.
function anNormRange(p,totalDays){
  if(p.snap){ p.fromOff=p.snap==='all'?totalDays:parseInt(p.snap); p.toOff=0; return; }
  p.fromOff=clamp(Math.round(p.fromOff==null?totalDays:p.fromOff),0,totalDays);
  p.toOff=clamp(Math.round(p.toOff==null?0:p.toOff),0,totalDays);
  if(p.fromOff<p.toOff){ const t=p.fromOff; p.fromOff=p.toOff; p.toOff=t; }
}
function initAnalytics(){
  const p=anPrefs();
  const [mn,mx]=anSpan();
  const slider=document.getElementById('anSlider'); if(!slider)return;
  const h0=document.getElementById('anH0'), h1=document.getElementById('anH1');
  const fill=document.getElementById('anFill');
  const totalDays=Math.max(1,Math.round((mx-mn)/DAY));
  const _span=Math.max(1,mx-mn);
  function offToFrac(off){ const t=Date.now()-off*DAY; return clamp((t-mn)/_span,0,1); }
  function fracToOff(fr){ const t=mn+fr*_span; return Math.round((Date.now()-t)/DAY); }
  function layout(){
    const w=slider.clientWidth||300;
    anNormRange(p,totalDays);
    let f0=offToFrac(p.fromOff), f1=offToFrac(p.toOff);
    if(f0>f1){ const t=f0; f0=f1; f1=t; }
    const PAD=12, tw=Math.max(1,w-2*PAD);   // inset by handle radius so a handle at 0/1 stays fully on-track
    h0.style.left=(PAD+f0*tw)+'px'; h1.style.left=(PAD+f1*tw)+'px';
    fill.style.left=(PAD+f0*tw)+'px'; fill.style.width=(Math.max(0,f1-f0)*tw)+'px';
    const [from,to]=anWindow();
    const lbl=document.getElementById('anRangeLbl');
    if(lbl) lbl.textContent=fmtDate(from)+' → '+fmtDate(to);
    const tickL=document.getElementById('anTickL');
    if(tickL) tickL.textContent=fmtDate(mn);
    const tickR=document.getElementById('anTickR');
    if(tickR) tickR.textContent=tr('today');
  }
  function drag(handle,which){
    const onMove=(clientX)=>{
      const r=slider.getBoundingClientRect();
      const PAD=12; const fr=clamp((clientX-r.left-PAD)/Math.max(1,r.width-2*PAD),0,1);
      let off=fracToOff(fr);
      // constrain handles so they never cross
      // 2026-09-18 (round 2): null-aware, not `||`. A legitimate fromOff of 0 (window
      // start = today) is falsy, so `p.fromOff||totalDays` replaced it with totalDays
      // and the "never cross" clamp became a no-op: normRange then SWAPPED the
      // handles and a one-day nudge of the right handle silently committed a
      // full-history window, persisted for the next visit.
      if(which===0) p.fromOff=Math.min(Math.max(off, (p.toOff==null?0:p.toOff)), totalDays);
      else p.toOff=Math.max(Math.min(off, (p.fromOff==null?totalDays:p.fromOff)), 0);
      p.snap=null;
      document.querySelectorAll('#anSnapChips .anChip').forEach(c=>{ c.classList.remove('on'); c.setAttribute('aria-pressed','false'); });
      layout();   // cheap: reposition handles + live date label only
    };
    const mm=e=>{ if(slider.isConnected===false) return; // redrawn meanwhile
      e.preventDefault(); onMove(e.touches?e.touches[0].clientX:e.clientX); };
    const up=()=>{ document.removeEventListener('mousemove',mm); document.removeEventListener('mouseup',up);
      ['touchend','touchcancel'].forEach(k=>handle.removeEventListener(k,up)); handle.removeEventListener('touchmove',mm);
      if(slider.isConnected===false) return;
      save(); refreshAnalytics();   // commit the heavier chart re-render once, on release
    };
    // Touch: on the handle itself. A touch belongs to the element it began on, and its events
    // do not reach document once a render has removed that element.
    const down=e=>{ e.preventDefault();
      if(e.touches){ handle.addEventListener('touchmove',mm,{passive:false}); ['touchend','touchcancel'].forEach(k=>handle.addEventListener(k,up)); }
      else { document.addEventListener('mousemove',mm); document.addEventListener('mouseup',up); } };
    handle.addEventListener('mousedown',down); handle.addEventListener('touchstart',down,{passive:false});
  }
  drag(h0,0); drag(h1,1);
  document.querySelectorAll('#anSnapChips .anChip').forEach(c=>{
    c.onclick=()=>{ const s=c.dataset.snap; p.snap=s;
      if(s==='all'){ p.fromOff=totalDays; p.toOff=0; }
      else { p.fromOff=parseInt(s); p.toOff=0; }
      document.querySelectorAll('#anSnapChips .anChip').forEach(x=>{ x.classList.toggle('on',x===c); x.setAttribute('aria-pressed',x===c); });
      layout(); refreshAnalytics(); save();
    };
  });
  bindMetricChips();
  layout(); refreshAnalytics();
  const ro = new ResizeObserver(() => {
    if (TAB === 'analytics') layout();
  });
  ro.observe(slider);
  requestAnimationFrame(() => {
    if (TAB === 'analytics') layout();
  });
}
// bind metric selector chips + add/edit form
function bindMetricChips(){
  const p=anPrefs();
  document.querySelectorAll('#anMetricChips .anChip[data-mid]').forEach(c=>{
    c.onclick=()=>{ p.activeMetric=c.dataset.mid;
      document.querySelectorAll('#anMetricChips .anChip').forEach(x=>{ x.classList.toggle('on',x===c); if(x.dataset.mid) x.setAttribute('aria-pressed',x===c); });
      document.getElementById('anMetricEdit').innerHTML='';
      // 2026-09-18 (round 2): clearing the markup alone was a guard that did not
      // guard. MEDIT stayed populated with the OLD metric's _mid, and the
      // refreshAnalytics() on the next line rebuilds #anBody and then runs
      // `if(MEDIT && !MBUILD) drawMetricEditor()` — re-rendering the previous
      // metric's editor underneath the newly selected chip. The user edits what
      // looks like the new metric and Save resolves _mid to the old one, destroying
      // its keyword / habit list with no undo. mCancel already nulls MEDIT here.
      MEDIT=null;
      refreshAnalytics(); save();
    };
    // long-press / double-click to edit
    c.ondblclick=()=>openMetricEditor(c.dataset.mid);
  });
  const add=document.getElementById('anMetricAdd');
  if(add) add.onclick=()=>openMetricEditor(null);
}
// working draft of the metric being edited (so the habit picker can mutate it live)
let MEDIT=null;
let MBUILD=false;   // true while the reps-metric editor is open INSIDE the view-builder sheet
function openMetricEditor(mid){
  const p=anPrefs();
  const src = mid ? p.metrics.find(x=>x.id===mid) : {id:null,name:'',keyword:'',exact:false,habits:[]};
  // deep-ish copy into MEDIT
  MEDIT = { id:src.id, name:src.name||'', keyword:src.keyword||'', exact:!!src.exact,
            habits:(src.habits||[]).map(h=>({id:h.id, reps:(h.reps==null?'':h.reps)})), _mid:mid };
  drawMetricEditor();
}
function drawMetricEditor(){
  const box=document.getElementById(MBUILD?'sheet':'anMetricEdit'); if(!box)return;
  const m=MEDIT;
  let h='<div class="anCard full mEditor">';
  h+='<div class="mEditTitle">'+esc(m._mid?tr('Edit metric'):tr('New metric'))+'</div>';
  h+='<label class="mField"><span class="mLabel">'+esc(tr('Name'))+'</span>'+
     '<input type="text" id="mName" placeholder="'+esc(tr('e.g. Zdvihy'))+'" value="'+esc(m.name)+'"></label>';
  // mode toggle: Keyword vs Exact
  h+='<div class="mLabel" style="margin-top:12px">'+esc(tr('How habits are matched'))+'</div>';
  h+='<div class="mModeToggle">'+
       '<button type="button" class="mModeBtn'+(!m.exact?' on':'')+'" data-exact="0">'+esc(tr('By keyword'))+'</button>'+
       '<button type="button" class="mModeBtn'+(m.exact?' on':'')+'" data-exact="1">'+esc(tr('Pick exact habits'))+'</button>'+
     '</div>';
  if(!m.exact){
    h+='<label class="mField"><span class="mLabel">'+esc(tr('Habit title contains'))+'</span>'+
       '<input type="text" id="mKw" placeholder="'+esc(tr('e.g. zdvih'))+'" value="'+esc(m.keyword)+'" autocomplete="off"></label>';
    h+='<div class="mHint">'+esc(tr('Counts the number in each matching habit title × your + taps.'))+'</div>';
  } else {
    h+='<div class="mHint">'+esc(tr('Pick the habits to include. Each habit’s reps-per-tap defaults to the number in its title — set a value to override.'))+'</div>';
    // selected section first (the result), then the picker
    h+='<div class="mSubhead"><span>'+esc(tr('Selected'))+'</span><span id="mSelCount" class="mCount">0</span></div>';
    h+='<div id="mSelected" class="mSelList"></div>';
    h+='<div class="mSubhead" style="margin-top:12px">'+esc(tr('Add habits'))+'</div>';
    h+='<div class="mSearchWrap"><input type="text" id="mFilter" placeholder="'+esc(tr('Search habits…'))+'" autocomplete="off"></div>';
    h+='<div id="mHabitList" class="mPickList"></div>';
  }
  h+='<div class="mActions">'+
      '<button class="btn primary" id="mSave">'+esc(tr('Save'))+'</button>'+
      '<button class="btn ghost" id="mCancel">'+esc(tr('Cancel'))+'</button>'+
      (m._mid?'<button class="btn danger" id="mDel" style="margin-left:auto">'+esc(tr('Delete'))+'</button>':'')+
    '</div></div>';
  box.innerHTML=h;

  document.getElementById('mName').oninput=e=>{ MEDIT.name=e.target.value; };
  document.querySelectorAll('.mModeBtn').forEach(btn=>{
    btn.onclick=()=>{
      const wantExact=btn.dataset.exact==='1';
      if(wantExact===MEDIT.exact) return;
      if(document.getElementById('mKw')) MEDIT.keyword=document.getElementById('mKw').value;
      MEDIT.exact=wantExact;
      drawMetricEditor();
    };
  });
  if(!m.exact){
    document.getElementById('mKw').oninput=e=>{ MEDIT.keyword=e.target.value; };
  } else {
    const filt=document.getElementById('mFilter');
    filt.oninput=()=>renderHabitPicker(filt.value);
    renderHabitPicker('');
    renderSelectedHabits();
  }
  document.getElementById('mSave').onclick = MBUILD ? bSaveMetric : saveMetricEditor;
  if(m._mid){ document.getElementById('mDel').onclick=()=>{
    const p=anPrefs();
    delMark(m._mid); p.metrics=p.metrics.filter(x=>x.id!==m._mid);
    if(p.activeMetric===m._mid) p.activeMetric=p.metrics[0]?p.metrics[0].id:null;
    if(MBUILD){ if(VDRAFT && VDRAFT.metricId===m._mid) VDRAFT.metricId=(p.metrics[0]?p.metrics[0].id:null); MEDIT=null; MBUILD=false; save(); drawViewBuilder(); }
    else { MEDIT=null; save(); render(); }
  };}
  document.getElementById('mCancel').onclick=()=>{ if(MBUILD){ bCancelMetric(); } else { MEDIT=null; document.getElementById('anMetricEdit').innerHTML=''; } };
}
function renderHabitPicker(filter){
  const list=document.getElementById('mHabitList'); if(!list)return;
  const f=(filter||'').trim().toLowerCase();
  const chosen=new Set(MEDIT.habits.map(h=>h.id));
  // show habits not yet selected; filter by contains
  const habits=(S.tasks||[]).filter(t=>t.type==='habit' && !chosen.has(t.id) && (!f || t.title.toLowerCase().includes(f)));
  if(!habits.length){ list.innerHTML='<div class="mEmpty">'+esc(f?tr('No matching habits.'):tr('All habits added.'))+'</div>'; return; }
  list.innerHTML=habits.slice(0,50).map(t=>{
    const tn=t.repsPerTap||repsPerTap(t.title);
    return '<button type="button" class="mPickItem" data-hid="'+esc(String(t.id))+'">'+
      '<span class="mPickName">'+esc(t.title)+'</span>'+
      '<span class="mPickAdd">'+esc(tr('+ add'))+'</span></button>';
  }).join('')+(habits.length>50?'<div class="mEmpty">'+esc(trn('{n} more, type to search', '{n} more, type to search', habits.length-50))+'</div>':'');
  list.querySelectorAll('.mPickItem').forEach(el=>{
    el.onclick=()=>{ MEDIT.habits.push({id:el.dataset.hid, reps:''});
      renderHabitPicker(document.getElementById('mFilter').value);
      renderSelectedHabits();
    };
  });
}
function renderSelectedHabits(){
  const wrap=document.getElementById('mSelected'); if(!wrap)return;
  const cnt=document.getElementById('mSelCount'); if(cnt) cnt.textContent=MEDIT.habits.length;
  if(!MEDIT.habits.length){ wrap.innerHTML='<div class="mEmpty">'+esc(tr('No habits selected yet — add some below.'))+'</div>'; return; }
  wrap.innerHTML=MEDIT.habits.map(h=>{
    const t=(S.tasks||[]).find(x=>x.id===h.id);
    const titleNum=t? (t.repsPerTap||repsPerTap(t.title)) : '';
    return '<div class="mSelRow">'+
      '<button type="button" class="mSelRemove" data-hid="'+esc(String(h.id))+'" title="'+esc(tr('Remove'))+'">×</button>'+
      '<span class="mSelName">'+esc(t?t.title:tr('(deleted habit)'))+'</span>'+
      '<span class="mSelReps"><input type="number" min="0" class="mReps" data-hid="'+esc(String(h.id))+'" value="'+esc(String(h.reps===''?'':h.reps))+'" placeholder="'+esc(String(titleNum))+'"><span class="mSelUnit">'+esc(tr('/tap'))+'</span></span>'+
      '</div>';
  }).join('');
  wrap.querySelectorAll('.mReps').forEach(inp=>{
    inp.oninput=()=>{ const hh=MEDIT.habits.find(x=>x.id===inp.dataset.hid); if(hh) hh.reps=inp.value; };
  });
  wrap.querySelectorAll('.mSelRemove').forEach(btn=>{
    btn.onclick=()=>{ const i=MEDIT.habits.findIndex(x=>x.id===btn.dataset.hid); if(i>=0)MEDIT.habits.splice(i,1);
      renderSelectedHabits(); renderHabitPicker(document.getElementById('mFilter').value);
    };
  });
}
// ---- reps-metric editor embedded in the view builder ------------------
function bAddMetric(){ MEDIT={id:null,name:'',keyword:'',exact:false,habits:[],_mid:null}; MBUILD=true; MEDIT_OPENED=JSON.stringify(MEDIT); drawMetricEditor(); }
function bEditMetric(id){ const src=(anPrefs().metrics||[]).find(x=>x.id===id); if(!src) return;
  MEDIT={ id:src.id, name:src.name||'', keyword:src.keyword||'', exact:!!src.exact,
          habits:(src.habits||[]).map(h=>({id:h.id, reps:(h.reps==null?'':h.reps)})), _mid:id };
  MBUILD=true; MEDIT_OPENED=JSON.stringify(MEDIT); drawMetricEditor(); }
function bCancelMetric(){ MEDIT=null; MBUILD=false; drawViewBuilder(); }
function bSaveMetric(){
  const res=metricFromEditor(); if(!res) return;
  MEDIT=null; MBUILD=false;
  if(VDRAFT){ VDRAFT.source='metric'; VDRAFT.metricId=res.id; }
  save(); drawViewBuilder();
}
// clone the view currently open in the builder, inserting it just below
function cloneView(){ if(!VDRAFT) return; const a=anPrefs(); a.views=a.views||[];
  if(a.views.length>=20){ toast(tr('Max 20 view sections')); return; }
  const copy=JSON.parse(JSON.stringify(VDRAFT)); copy.id=uid(); copy.name='clone - '+(VDRAFT.name||'view'); copy.createdAt=Date.now(); copy.updatedAt=now();
  let idx=VDRAFT.id? a.views.findIndex(x=>x.id===VDRAFT.id) : -1; if(idx<0) idx=a.views.length-1;
  a.views.splice(idx+1,0,copy);
  VDRAFT=null; MEDIT=null; MBUILD=false; document.getElementById('scrim').classList.remove('show'); save(); refreshAnalytics();
  toast(tr('Cloned view'));
}
// Stores what the metric editor shows: {id,isNew}, or null when something is missing.
function metricFromEditor(){
  const p=anPrefs(); const m=MEDIT;
  const name=(document.getElementById('mName').value||'').trim();
  if(!name){ toast(tr('Name required')); return null; }
  if(m.exact){
    if(!m.habits.length){ toast(tr('Pick at least one habit')); return null; }
  } else {
    m.keyword=(document.getElementById('mKw').value||'').trim();
    if(!m.keyword){ toast(tr('Keyword required')); return null; }
  }
  // normalize habit reps: '' -> null (read from title)
  const habits=m.habits.map(h=>({id:h.id, reps:(h.reps===''||h.reps==null)?null:Number(h.reps)}));
  const tgt=m._mid && p.metrics.find(x=>x.id===m._mid); // gone when another device deleted it: saved as a new one
  if(tgt){
    tgt.name=name; tgt.keyword=m.keyword; tgt.exact=m.exact; tgt.habits=habits; tgt.updatedAt=now(); return {id:tgt.id,isNew:false};
  }
  const nm={id:uid(), name, keyword:m.keyword, exact:m.exact, habits, createdAt:Date.now(), updatedAt:now()};
  p.metrics.push(nm); return {id:nm.id,isNew:true};
}
function saveMetricEditor(){
  const res=metricFromEditor(); if(!res) return;
  if(res.isNew) anPrefs().activeMetric=res.id;
  MEDIT=null; save(); render();
}
// ================= Unified analytics: builder + templates =================
// A "view" is a saved template: {id,name,source,group,chart,tags[],types[]}.
// Views live in S.prefs.an.views so the full backup export/import covers them;
// exportViews/importViews additionally move just the templates as a file.
const V_SOURCES=[[trKey('Overview'),'overview'],[trKey('Tag summary'),'tagsummary'],[trKey('Completed'),'completed'],[trKey('Created'),'created'],[trKey('Updated'),'updated'],[trKey('Incomplete'),'incomplete'],[trKey('Reps'),'reps'],[trKey('Reps metric'),'metric'],[trKey('Streaks'),'streaks'],[trKey('Tag count'),'tagcount']];
const V_SPECIAL=['overview','tagsummary'];
const V_GROUPS=[[trKey('Day'),'day'],[trKey('Week'),'week'],[trKey('Month'),'month'],[trKey('Tag'),'tag'],[trKey('Type'),'type']];
const V_CHARTS=[[trKey('chart|List'),'list'],[trKey('chart|Bar'),'bar'],[trKey('chart|Line'),'line'],[trKey('chart|Heatmap'),'heatmap']];
const V_TYPES=[[trKey('tab|Habits'),'habit'],[trKey('tab|Dailies'),'daily'],[trKey('To-Dos'),'todo']];
const V_SNAPSHOT=['incomplete','streaks','tagcount'];   // current-state (no time axis)

function anViewItems(v){
  let items=(S.tasks||[]).slice();
  if(v.types&&v.types.length) items=items.filter(t=>v.types.indexOf(t.type)>=0);
  if(v.tags&&v.tags.length) items=items.filter(t=>{const tt=taskTags(t); return v.tags.some(id=>tt.indexOf(id)>=0);});
  return items;
}
// dated events for time sources -> [{ts,v,item,title}]
function anSourceEvents(v){
  const items=anViewItems(v); const src=v.source; const out=[];
  if(src==='created'){ items.forEach(t=>{ const c=createdMs(t); if(c) out.push({ts:c,v:1,item:t}); }); }
  else if(src==='updated'){ items.forEach(t=>{ const u=updatedMs(t),c=createdMs(t); if(u&&u!==c) out.push({ts:u,v:1,item:t}); }); }
  else if(src==='completed'){
    items.forEach(t=>{ let any=false; (t.history||[]).forEach(p=>{ if(p&&p.completed&&typeof p.date==='number'){ out.push({ts:p.date,v:1,item:t}); any=true; } });
      if(!any && t.type==='todo' && t.completedAt) out.push({ts:t.completedAt,v:1,item:t}); });
  }
  else if(src==='reps'){
    const idset={}; items.forEach(t=>idset[t.id]=t);
    // 2026-09-18 (round 2): keep SIGNED values. addReps is documented as "n is
    // signed: positive adds, negative removes" and anCumulativeReps honours that
    // with `total += r`. `if(val>0)` discarded the correcting event entirely, so a
    // +50 followed by a -50 read as 50 in every custom reps view while the
    // dashboard card correctly read 0.
    anAllEvents().forEach(e=>{ const it=idset[e.taskId]; if(!it) return; const val=isNaN(e.reps)?(e.scoredUp||0):e.reps; if(val) out.push({ts:e.date,v:val,item:it,title:e.title}); });
  }
  else if(src==='metric'){
    const m=anViewMetric(v); if(m){ const M=anMatcher(m); const byId={}; (S.tasks||[]).forEach(t=>byId[t.id]=t);
      // signed, same reason as the 'reps' branch above (2026-09-18 round 2)
      anAllEvents().forEach(e=>{ if(!M.match(e)) return; const r=M.reps(e), val=isNaN(r)?(e.scoredUp||0):r; if(val) out.push({ts:e.date,v:val,item:byId[e.taskId]||null,title:e.title}); }); }
  }
  return out;
}
// the reps-metric a 'metric' view points at (by id), with sensible fallbacks
function anViewMetric(v){ const ms=(anPrefs().metrics||[]); return ms.find(m=>m.id===(v&&v.metricId)) || ms.find(m=>m.id===anPrefs().activeMetric) || ms[0] || null; }
function anBucket(events,group,from,to){
  const ev=events.filter(e=>e.ts>=from&&e.ts<=to);
  if(group==='day'){
    const day={}; ev.forEach(e=>{ const d=localDayKey(e.ts); day[d]=(day[d]||0)+e.v; });
    const series=Object.keys(day).map(Number).sort((a,b)=>a-b).map(d=>({d:d,v:day[d]}));
    return {kind:'day',series:series,dayMap:day};
  }
  if(group==='week'||group==='month'){
    const b={}; ev.forEach(e=>{ const d=new Date(e.ts); let key;
      if(group==='month') key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
      else { const dd=new Date(d); dd.setHours(0,0,0,0); dd.setDate(dd.getDate()-((dd.getDay()+6)%7)); key=fmtDate(dd.getTime()); }
      b[key]=(b[key]||0)+e.v; });
    return {kind:'cat',rows:Object.keys(b).sort().map(k=>({label:k,v:b[k]}))};
  }
  if(group==='tag'){
    ensureTags(); const b={};
    ev.forEach(e=>{ const ids=e.item?liveTags(e.item):[]; if(!ids.length){ b['__none']=(b['__none']||0)+e.v; } else ids.forEach(id=>{ b[id]=(b[id]||0)+e.v; }); });
    return {kind:'cat',rows:anTagRows(b)};
  }
  // type
  const b={}; ev.forEach(e=>{ const ty=e.item?e.item.type:(e.title?'habit':'?'); b[ty]=(b[ty]||0)+e.v; });
  const names={habit:trKey('type|habit'),daily:trKey('type|daily'),todo:trKey('type|todo'),reward:trKey('type|reward')};
  return {kind:'cat',rows:Object.keys(b).map(ty=>({label:names[ty]?tr(names[ty]):ty,v:b[ty]})).sort((a,b)=>b.v-a.v)};
}
function anTagRows(b){
  return Object.keys(b).map(id=>{ const g=id==='__none'?null:tagById(id);
    return {label:g?g.name:tr('(untagged)'), v:b[id], color:g?g.color:'var(--muted)'}; }).sort((a,b)=>b.v-a.v);
}
function anSnapshotRows(v){
  const items=anViewItems(v); const src=v.source; const group=v.group;
  let vals=[];
  if(src==='incomplete'){
    vals=items.filter(t=>{ if(t.type==='todo') return !t.done;
      if(t.type==='daily'){ const due=isDailyDueToday(t); return due&&!t.done; }
      return false; }).map(t=>({item:t,w:1}));
  } else if(src==='streaks'){ vals=items.filter(t=>t.type==='daily').map(t=>({item:t,w:(t.streak||0)})); }
  else if(src==='tagcount'){ vals=items.map(t=>({item:t,w:1})); }
  if(group==='type'){ const b={}; vals.forEach(x=>{ b[x.item.type]=(b[x.item.type]||0)+x.w; });
    const names={habit:trKey('type|habit'),daily:trKey('type|daily'),todo:trKey('type|todo'),reward:trKey('type|reward')};
    return Object.keys(b).map(ty=>({label:names[ty]?tr(names[ty]):ty,v:b[ty]})).sort((a,b)=>b.v-a.v); }
  ensureTags(); const b={};
  vals.forEach(x=>{ const ids=liveTags(x.item); if(!ids.length){ b['__none']=(b['__none']||0)+x.w; } else ids.forEach(id=>{ b[id]=(b[id]||0)+x.w; }); });
  return anTagRows(b);
}
function anSnapshotHistoryBucket(v, from, to){
  const items = anViewItems(v);
  const src = v.source;
  const group = v.group;
  if (group === 'tag' || group === 'type') {
    return {kind: 'cat', rows: anSnapshotRows(v)};
  }
  // 2026-09-18: LOCAL midnight, matching localDayKey() — which is what the walk
  // below and compMap already use. Math.floor(ms/DAY)*DAY is UTC midnight, so in
  // any non-UTC timezone the pre-seeded keys and the written keys never matched:
  // every write landed on an uninitialised key (undefined + n = NaN) while the
  // seeded keys stayed 0. Result: a flat all-zero series for every day/week/month
  // Incomplete/Streaks/Tag-count view, and a NaN max that broke heatmap colours.
  const midnightTo = localDayKey(to);
  // today is not over yet and a paused day costs nothing: neither ends a streak (as cron)
  const todayKey = localDayKey(Date.now()), paused = S.prefs.pausedDays || [];
  const isPaused = ms => paused.length>0 && paused.includes(dayStamp(new Date(ms)));
  // at most AN_FILL_MAX_DAYS before `to`: an item without a date must not be walked from 1970 (as Android firstDay)
  const firstDay = ms => Math.max(localDayKey(ms), localDayKey(midnightTo - AN_FILL_MAX_DAYS*DAY));
  const midnightFrom = firstDay(from);
  const dayMap = {};
  const series = [];
  for (let d = midnightFrom; d <= midnightTo; d = nextLocalDay(d)) dayMap[d] = 0;
  items.forEach(t => {
    if (src === 'streaks' && t.type !== 'daily') return;
    const cMs = createdMs(t) || 0;
    if (cMs > to) return;
    let compMap = null;
    if (t.type === 'daily') {
       compMap = {};
       (t.history || []).forEach(p => {
         if (p.completed && typeof p.date === 'number') {
           compMap[localDayKey(p.date)] = true;
         }
       });
    }
    let curStreak = 0;
    // the walk before the window only feeds the running streak
    let walkD = (src === 'streaks' || cMs >= midnightFrom) ? firstDay(cMs) : midnightFrom;
    for (let d = walkD; d <= midnightTo; d = nextLocalDay(d)) {
       if (t.type === 'daily') {
          const due = !t.repeat || t.repeat[new Date(d).getDay()];
          if (due) {
             if (compMap[d]) curStreak++;
             else if (d !== todayKey && !isPaused(d)) curStreak = 0;
          }
       }
       if (d >= midnightFrom && d <= midnightTo) {
          if (src === 'streaks') {
             dayMap[d] += curStreak;
          } else if (src === 'incomplete') {
             if (t.type === 'todo') {
                if (!t.done || (t.completedAt && localDayKey(t.completedAt) > d)) dayMap[d]++;
             } else if (t.type === 'daily') {
                const due = !t.repeat || t.repeat[new Date(d).getDay()];
                if (due && !compMap[d] && !isPaused(d)) dayMap[d]++;
             }
          } else if (src === 'tagcount') {
             dayMap[d]++;
          }
       }
    }
  });
  for (let d = midnightFrom; d <= midnightTo; d = nextLocalDay(d)) {
    series.push({d: d, v: dayMap[d]});
  }
  if (group === 'day') {
    return {kind: 'day', series: series, dayMap: dayMap};
  }
  const b = {};
  const counts = {};
  series.forEach(pt => {
    const d = new Date(pt.d);
    let key;
    if (group === 'month') key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    else { const dd=new Date(d); dd.setHours(0,0,0,0); dd.setDate(dd.getDate()-((dd.getDay()+6)%7)); key=fmtDate(dd.getTime()); }
    b[key] = (b[key]||0) + pt.v;
    counts[key] = (counts[key]||0) + 1;
  });
  const rows = Object.keys(b).sort().map(k => ({label: k, v: Math.round(b[k]/counts[k])}));
  return {kind: 'cat', rows: rows};
}
function anListHTML(rows){
  if(!rows.length) return '<div class="anNote">'+esc(tr('No data in this window.'))+'</div>';
  return '<div class="anList">'+rows.map(r=>'<div class="anListRow">'+
    (r.color?'<span class="anDot" style="background:'+cssColor(r.color)+'"></span>':'')+
    '<span class="anListLbl">'+esc(String(r.label))+'</span>'+
    '<span class="anListVal">'+Number(r.v).toLocaleString(appLocale())+'</span></div>').join('')+'</div>';
}
function anRowLegend(rows){
  if(!rows.some(r=>r.color)) return '';
  return '<div class="anLegendTags">'+rows.filter(r=>r.color).map(r=>'<span class="anLegTag"><i style="background:'+cssColor(r.color)+'"></i>'+esc(r.label)+'</span>').join('')+'</div>';
}
function heatLegend(){ return '<div class="anLegend">'+esc(tr('Less'))+' <i style="background:var(--panel2)"></i><i style="background:#6f4ddb"></i><i style="background:#8a5cff"></i><i style="background:#a98bff"></i><i style="background:#bda8ff"></i> '+esc(tr('More'))+'</div>'; }
function barsCard(rows,unit){ return '<div class="anCard full">'+svgBars(rows.map(r=>({label:r.label,v:r.v,color:r.color})),'var(--accent)',unit)+'</div>'+anRowLegend(rows); }
// Render one view to HTML. Chart types degrade gracefully to what the data supports.
function renderView(v,from,to){
  if(!v) return '';
  if(v.source==='overview') return anOverviewBody(from,to);
  if(v.source==='tagsummary') return anTagSummaryBody(from,to);
  let chart=v.chart;
  const unit=(v.source==='reps'||v.source==='metric')?'reps':'';
  let bucket;
  if(V_SNAPSHOT.indexOf(v.source)>=0){
    bucket = anSnapshotHistoryBucket(v, from, to);
    if(chart==='list' && v.source==='streaks' && bucket.kind==='cat'){
      const rows=anViewItems(v).filter(t=>t.type==='daily').map(t=>({label:t.title,v:t.streak||0})).sort((a,b)=>b.v-a.v);
      return anListHTML(rows);
    }
  } else {
    bucket = anBucket(anSourceEvents(v),v.group,from,to);
  }
  if(bucket.kind==='cat'){
    if(chart==='line'||chart==='heatmap') chart='bar';
    return chart==='list'? anListHTML(bucket.rows) : barsCard(anFillPeriods(bucket.rows,v.group,from,to),unit);
  }
  // day series
  const series=bucket.series;
  if(chart==='heatmap'){ const max=Math.max(1,...Object.values(bucket.dayMap||{0:0})); return anHeatmapHTML(from,to,bucket.dayMap,max)+heatLegend(); }
  if(chart==='list'){ return anListHTML(series.map(sn=>({label:fmtDate(sn.d),v:sn.v})).reverse()); }
  // drawn over time: a day with nothing in it is a 0, from the start of the window on (Android DIV-KT-006)
  const full=anFillDays(series,from,to,true);
  if(chart==='bar'){ return '<div class="anCard full">'+svgBars(full.map(sn=>({label:fmtDate(sn.d),v:sn.v})),'var(--accent)',unit)+'</div>'; }
  const tips=full.map(sn=>'📅 '+fmtDate(sn.d)+'\n'+sn.v.toLocaleString(appLocale()));
  return '<div class="anCard full">'+svgSpark(full,false,'var(--accent)',80,tips)+'</div>';
}
// ---- auto sections -----------------------------------------------------
function anOverviewBody(from,to){
  const inWin=ms=>!!ms&&ms>=from&&ms<=to;
  const tasks=(S.tasks||[]);
  const created=tasks.filter(t=>inWin(createdMs(t))).length;
  const updated=tasks.filter(t=>{ const u=updatedMs(t); return u!==createdMs(t)&&inWin(u); }).length;
  let completed=0; tasks.forEach(t=>{ (t.history||[]).forEach(p=>{ if(p&&p.completed&&inWin(p.date)) completed++; }); });
  const openTodos=tasks.filter(t=>t.type==='todo'&&!t.done).length;
  const dueDailies=tasks.filter(t=>t.type==='daily'&&isDailyDueToday(t)&&!t.done).length;
  let h='<div class="anCards">';
  h+='<div class="anCard"><div class="k">'+esc(tr('tab|Habits'))+'</div><div class="v">'+tasks.filter(t=>t.type==='habit').length+'</div><div class="sub">'+esc(tr('total'))+'</div></div>';
  h+='<div class="anCard"><div class="k">'+esc(tr('tab|Dailies'))+'</div><div class="v">'+tasks.filter(t=>t.type==='daily').length+'</div><div class="sub">'+esc(trn('{n} due now', '{n} due now', dueDailies))+'</div></div>';
  h+='<div class="anCard"><div class="k">'+esc(tr('To-Dos'))+'</div><div class="v">'+tasks.filter(t=>t.type==='todo').length+'</div><div class="sub">'+esc(trn('{n} open', '{n} open', openTodos))+'</div></div>';
  h+='<div class="anCard"><div class="k">'+esc(tr('Created'))+'</div><div class="v">'+created+'</div><div class="sub">'+esc(tr('in window'))+'</div></div>';
  h+='<div class="anCard"><div class="k">'+esc(tr('Updated'))+'</div><div class="v">'+updated+'</div><div class="sub">'+esc(tr('in window'))+'</div></div>';
  h+='<div class="anCard"><div class="k">'+esc(tr('Completed'))+'</div><div class="v">'+completed+'</div><div class="sub">'+esc(tr('in window'))+'</div></div>';
  h+='</div>';
  return h;
}
function anTagSummaryBody(from,to){
  ensureTags();
  if(!S.tags.length) return '<div class="anNote">'+esc(tr('No tags yet. Add tags to tasks (in the task editor) to see per-tag analytics.'))+'</div>';
  const inWin=ms=>!!ms&&ms>=from&&ms<=to;
  const rows=S.tags.map(g=>{
    const items=(S.tasks||[]).filter(t=>taskTags(t).indexOf(g.id)>=0);
    let comp=0; items.forEach(t=>{ (t.history||[]).forEach(p=>{ if(p&&p.completed&&inWin(p.date)) comp++; }); });
    const created=items.filter(t=>inWin(createdMs(t))).length;
    return {name:g.name,color:g.color,count:items.length,comp:comp,created:created};
  }).sort((a,b)=>b.count-a.count);
  let h='<div class="anCard full">'+svgBars(rows.map(r=>({label:r.name,v:r.count})),'var(--accent)')+'</div>';
  h+='<div class="anList">'+rows.map(r=>'<div class="anListRow"><span class="anDot" style="background:'+cssColor(r.color)+'"></span><span class="anListLbl">'+esc(r.name)+'</span><span class="anListVal">'+esc(trn('{n} items', '{n} items', r.count)+' · '+trn('{n} done', '{n} done', r.comp)+' · '+trn('{n} new', '{n} new', r.created))+'</span></div>').join('')+'</div>';
  return h;
}
// ---- views UI + builder ------------------------------------------------
let VDRAFT=null;
function moveView(id,dir){ const a=anPrefs(); const arr=a.views||[]; const i=arr.findIndex(x=>x.id===id);
  if(i<0) return; const j=i+dir; if(j<0||j>=arr.length) return; const t=arr[i]; arr[i]=arr[j]; arr[j]=t; save(); refreshAnalytics(); }
function newView(){ const a=anPrefs(); if((a.views||[]).length>=20){ toast(tr('Max 20 view sections')); return; } VDRAFT={id:null,name:'',source:'completed',group:'day',chart:'line',tags:[],types:[]}; VDRAFT_OPENED=JSON.stringify(VDRAFT); drawViewBuilder(); }
function editView(id){ const v=anPrefs().views.find(x=>x.id===id); if(!v)return; VDRAFT=JSON.parse(JSON.stringify(v)); if(!VDRAFT.tags)VDRAFT.tags=[]; if(!VDRAFT.types)VDRAFT.types=[]; VDRAFT_OPENED=JSON.stringify(VDRAFT); drawViewBuilder(); }
function vSet(f,val){ if(!VDRAFT)return; const inp=document.getElementById('vName'); if(inp)VDRAFT.name=inp.value; VDRAFT[f]=val;
  if(f==='source' && val==='metric' && !VDRAFT.metricId){ const ms=(anPrefs().metrics||[]); VDRAFT.metricId=ms[0]?ms[0].id:null; }
  drawViewBuilder(); }
function vToggleType(ty){ if(!VDRAFT)return; VDRAFT.types=VDRAFT.types||[]; const i=VDRAFT.types.indexOf(ty); if(i<0)VDRAFT.types.push(ty); else VDRAFT.types.splice(i,1); drawViewBuilder(); }
function vToggleTag(id){ if(!VDRAFT)return; VDRAFT.tags=VDRAFT.tags||[]; const i=VDRAFT.tags.indexOf(id); if(i<0)VDRAFT.tags.push(id); else VDRAFT.tags.splice(i,1); drawViewBuilder(); }
function cancelView(){ VDRAFT=null; document.getElementById('scrim').classList.remove('show'); refreshAnalytics(); }
function saveView(){ if(!VDRAFT)return; const inp=document.getElementById('vName'); if(inp)VDRAFT.name=inp.value.trim();
  if(!VDRAFT.name){ toast(tr('Name required')); return; }
  const a=anPrefs(); a.views=a.views||[];
  VDRAFT.updatedAt=now();
  if(VDRAFT.id){ const i=a.views.findIndex(x=>x.id===VDRAFT.id); if(i>=0)a.views[i]=VDRAFT; else a.views.push(VDRAFT); }
  else { if(a.views.length>=20){ toast(tr('Max 20 view sections')); return; } VDRAFT.id=uid(); VDRAFT.createdAt=Date.now(); a.views.push(VDRAFT); }
  a.activeView=VDRAFT.id; VDRAFT=null; document.getElementById('scrim').classList.remove('show'); save(); refreshAnalytics();
}
function delView(){ if(!VDRAFT||!VDRAFT.id){ cancelView(); return; }
  const a=anPrefs(); delMark(VDRAFT.id); a.views=a.views.filter(x=>x.id!==VDRAFT.id);
  if(a.activeView===VDRAFT.id) a.activeView=a.views[0]?a.views[0].id:null;
  VDRAFT=null; document.getElementById('scrim').classList.remove('show'); save(); refreshAnalytics();
}
function drawViewBuilder(){
  if(!VDRAFT) return;
  const sheet=document.getElementById('sheet'); if(!sheet) return;
  ensureTags();
  const seg=(f,opts)=>'<div class="seg vSeg">'+opts.map(o=>'<button class="'+(VDRAFT[f]===o[1]?'on':'')+'" onclick="vSet(\''+f+'\',\''+o[1]+'\')">'+esc(tr(o[0]))+'</button>').join('')+'</div>';
  let h='<h3>'+esc(VDRAFT.id?tr('Edit view'):tr('New view'))+'</h3>';
  h+='<label>'+esc(tr('Name'))+'</label><input type="text" id="vName" value="'+esc(VDRAFT.name)+'" oninput="VDRAFT.name=this.value" placeholder="'+esc(tr('e.g. Weekly completions'))+'">';
  h+='<label>'+esc(tr('Data'))+'</label>'+seg('source',V_SOURCES);
  if(VDRAFT.source==='metric'){
    const ms=(anPrefs().metrics||[]);
    h+='<label>'+esc(tr('Reps metric'))+'</label><div class="seg vSeg">'+
       ms.map(m=>'<button class="'+(VDRAFT.metricId===m.id?'on':'')+'" onclick="vSet(\'metricId\',\''+jsq(m.id)+'\')">'+esc(m.name)+'</button>').join('')+
       '<button onclick="bAddMetric()">'+esc(tr('+ new metric'))+'</button></div>';
    if(VDRAFT.metricId){ h+='<div class="mMetricEditRow"><button class="anMini" onclick="bEditMetric(\''+jsq(VDRAFT.metricId)+'\')">'+esc(tr('Edit this metric'))+'</button></div>'; }
    else if(!ms.length){ h+='<div class="mHint">'+esc(tr('No reps metrics yet — tap “+ new metric” to create one.'))+'</div>'; }
  }
  if(V_SPECIAL.indexOf(VDRAFT.source)<0){
    h+='<label>'+esc(tr('Group by'))+'</label>'+seg('group',V_GROUPS);
    h+='<label>'+esc(tr('Chart'))+'</label>'+seg('chart',V_CHARTS);
    if(VDRAFT.source!=='metric'){
      h+='<label>'+esc(tr('Only these types (optional)'))+'</label><div class="seg vSeg">'+V_TYPES.map(o=>'<button class="'+((VDRAFT.types||[]).indexOf(o[1])>=0?'on':'')+'" onclick="vToggleType(\''+o[1]+'\')">'+esc(tr(o[0]))+'</button>').join('')+'</div>';
      if(S.tags.length){ h+='<label>'+esc(tr('Only these tags (optional)'))+'</label><div class="tagEdit">'+S.tags.map(g=>'<span class="tagChip'+((VDRAFT.tags||[]).indexOf(g.id)>=0?' on':'')+'" style="--tc:'+cssColor(g.color)+'" onclick="vToggleTag(\''+jsq(g.id)+'\')"'+btnA('','pressed',(VDRAFT.tags||[]).indexOf(g.id)>=0)+'>'+esc(g.name)+'</span>').join('')+'</div>'; }
    }
  } else {
    h+='<div class="mHint">'+esc(tr('This view shows a fixed summary layout and ignores grouping, chart and filters.'))+'</div>';
  }
  const w=anWindow();
  h+='<label>'+esc(tr('Preview'))+'</label><div class="anViewBody vPreview">'+renderView(VDRAFT,w[0],w[1])+'</div>';
  h+='<div class="rowBtns">'+(VDRAFT.id?'<button class="btn danger" onclick="delView()">'+esc(tr('Delete'))+'</button>':'')+(VDRAFT.id?'<button class="btn ghost" onclick="cloneView()">'+esc(tr('Clone'))+'</button>':'')+'<button class="btn ghost" onclick="askCloseSheet()">'+esc(tr('Cancel'))+'</button><button class="btn primary" onclick="saveView()">'+esc(tr('Save'))+'</button></div>';
  sheet.innerHTML=h;
  document.getElementById('scrim').classList.add('show');
  // only the preview: the charts behind the sheet have their tips already
  bindTips('.vPreview .spkHit'); bindTips('.vPreview .barHit'); bindHeatTooltips('.vPreview ');
}
function viewMetaLabel(v){ if(V_SPECIAL.indexOf(v.source)>=0) return tr('summary');
  const src={completed:trKey('source|completed'),created:trKey('source|created'),updated:trKey('source|updated'),incomplete:trKey('source|incomplete'),reps:trKey('source|reps'),streaks:trKey('source|streaks'),tagcount:trKey('source|tagcount')};
  const by={day:trKey('by day'),week:trKey('by week'),month:trKey('by month'),tag:trKey('by tag'),type:trKey('by type')};
  const ch={list:trKey('chart|list'),bar:trKey('chart|bar'),line:trKey('chart|line'),heatmap:trKey('chart|heatmap')};
  const tail=' \u00b7 '+(by[v.group]?tr(by[v.group]):'by '+v.group)+' \u00b7 '+(ch[v.chart]?tr(ch[v.chart]):v.chart);
  if(v.source==='metric'){ const m=anViewMetric(v); return tr('metric: {name}', {name: m?m.name:'\u2014'})+tail; }
  return (src[v.source]?tr(src[v.source]):v.source)+tail; }
// Stacked, fully configurable: renders EVERY saved view as its own section
// (up to 20), each with reorder / edit controls. The builder (#anViewBuilder)
// appears at the top when adding or editing.
function anViewsUI(from,to){
  const a=anPrefs(); const views=a.views||[];
  let h='<div class="anSectionHeader">'+
        '  <span class="anSectionTitle">📐 '+esc(tr('Custom views ({n}/20)', {n: views.length}))+'</span>'+
        '  <div class="anViewToolsCompact">'+
        '    <button class="anBtnCompact" onclick="exportViews()" title="'+esc(tr('Export views'))+'">📥 '+esc(tr('Export'))+'</button>'+
        '    <label class="anBtnCompact" title="'+esc(tr('Import views'))+'">📤 '+esc(tr('Import'))+' <input type="file" accept="application/json" style="display:none" onchange="importViews(event)"></label>'+
        '  </div>'+
        '</div>';
  h+='<div id="anViewBuilder"></div>';
  if(!views.length && !VDRAFT) h+='<div class="anNote">'+esc(tr('No view sections yet. Tap “+ Add view section” to build one.'))+'</div>';
  // saved in English; a view still under its built-in name is shown in the app's language
  const builtIn=[trKey('Overview'),trKey('By tag'),trKey('Completions / day'),trKey('Created by tag'),trKey('Open items by type'),trKey('Activity heatmap'),trKey('Imported view')];
  views.forEach((v,i)=>{
    h+='<div class="anViewSection">';
    h+='<div class="anViewHead"><span class="anViewName">'+esc(builtIn.includes(v.name)?tr(v.name):v.name)+'</span>'+
       '<span class="anViewMeta">'+esc(viewMetaLabel(v))+'</span>'+
       '<button class="anMini" title="'+esc(tr('Move up'))+'" onclick="moveView(\''+jsq(v.id)+'\',-1)"'+(i===0?' disabled':'')+'>↑</button>'+
       '<button class="anMini" title="'+esc(tr('Move down'))+'" onclick="moveView(\''+jsq(v.id)+'\',1)"'+(i===views.length-1?' disabled':'')+'>↓</button>'+
       '<button class="anMini" onclick="editView(\''+jsq(v.id)+'\')">'+esc(tr('edit'))+'</button></div>';
    h+='<div class="anViewBody">'+renderView(v,from,to)+'</div>';
    h+='</div>';
  });
  if(views.length<20) h+='<div class="anAddView"><button class="anMini anAddBtn" onclick="newView()">'+esc(tr('+ Add view section'))+'</button></div>';
  else h+='<div class="anNote">'+esc(tr('Maximum of 20 view sections reached.'))+'</div>';
  return h;
}
function exportViews(){
  const a=anPrefs();
  const payload={_questaViews:1, appVersion:APP_VERSION, exportedAt:new Date().toISOString(), views:(a.views||[])};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob); const el=document.createElement('a');
  el.href=url; el.download='questa-views.json'; el.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast(tr('Views exported ({n})', {n: (a.views||[]).length}));
}
function importViews(ev){
  const f=ev.target.files[0]; ev.target.value=''; if(!f)return;
  const rd=new FileReader();
  const bad=()=>alertDialog(tr('Error'), tr('That file does not look like Questa views.'));
  rd.onerror=bad;
  rd.onload=()=>{ let arr;
      try{ const d=JSON.parse(rd.result); arr=Array.isArray(d)?d:(d.views||[]);
        if(!Array.isArray(arr)||!arr.length) throw 0; } catch(e){ bad(); return; }
      const a=anPrefs(); a.views=a.views||[]; let n=0, capped=0;
      // 2026-09-18: honour the same 20-view cap cloneView/newView/saveView enforce.
      // Import was the one path with no check, so a file with 50 views produced a
      // "Custom views (50/20)" header and silently broke the invariant.
      arr.forEach(v=>{ if(!v||!v.source) return; if(a.views.length>=20){ capped++; return; } a.views.push({id:uid(), name:String(v.name||'Imported view'), source:v.source, group:v.group||'day', chart:v.chart||'line', tags:Array.isArray(v.tags)?v.tags:[], types:Array.isArray(v.types)?v.types:[], metricId:v.metricId||null, createdAt:Date.now(), updatedAt:now()}); n++; });
      if(n){ a.activeView=a.views[a.views.length-1].id; }
      save(); refreshAnalytics(); toast(trn('Imported {n} view', 'Imported {n} views', n)+(capped?(' · '+trn('{n} skipped (max 20)', '{n} skipped (max 20)', capped)):''));
    };
  rd.readAsText(f);
}
function refreshAnalytics(){
  const body=document.getElementById('anBody'); if(!body)return;
  _anEvCache=anAllEvents();
  try{
  const w=anWindow(); const from=w[0], to=w[1];
  const wf = anWindow(true); // unclamped window for feed
  const oldDetails = document.querySelector('.anDetails');
  const wasOpen = oldDetails ? oldDetails.hasAttribute('open') : false;
  let h='';
  h+=anViewsUI(from,to);
  h+='<details class="anDetails" ontoggle="anDetailsToggle(this)"'+(wasOpen?' open':'')+'><summary>🔎 '+esc(tr('Full activity detail (reps, adherence, streaks, event log)'))+'</summary><div class="anDetailWrap">'+(wasOpen?anDetailDashboard(from,to):'')+'</div></details>';
  // The event feed moved to the Activity tab (CR-KT-012); link to it for this period.
  h+='<div class="anNote"><span class="evLink" onclick="evOpenActivityRange('+Math.round(wf[0])+','+Math.round(wf[1])+')"'+btnA()+'>'+esc(tr('See activity for this period'))+' &rarr;</span></div>';
  body.innerHTML=h;
  bindHeatTooltips();
  bindTips('.spkHit'); bindTips('.barHit');
  if(VDRAFT){ if(MBUILD) drawMetricEditor(); else drawViewBuilder(); }
  bindMetricChips();
  if(MEDIT && !MBUILD) drawMetricEditor();
  } finally{ _anEvCache=null; }
}
// The detail part is built when it is opened (or stays open): closed it was work for nothing on every slider step.
function anDetailsToggle(el){
  const wrap=el.querySelector('.anDetailWrap'); if(!el.open || !wrap || wrap.innerHTML) return;
  _anEvCache=anAllEvents();
  try{ const w=anWindow(); wrap.innerHTML=anDetailDashboard(w[0],w[1]); } finally{ _anEvCache=null; }
  bindHeatTooltips('.anDetails '); bindTips('.anDetails .spkHit'); bindTips('.anDetails .barHit');
  bindMetricChips();
  if(MEDIT && !MBUILD) drawMetricEditor();
}
function anDetailDashboard(from,to){
  const p=anPrefs();
  const days=Math.max(1,Math.round((to-from)/DAY));
  let h='';
  h+='<div class="anSection">'+esc(tr('Reps metric'))+'</div>';
  h+='<div class="anChips" id="anMetricChips">'+
     p.metrics.map(m=>'<span class="anChip'+(m.id===p.activeMetric?' on':'')+'" data-mid="'+esc(String(m.id))+'"'+btnA('','pressed',m.id===p.activeMetric)+'>'+esc(m.name)+'</span>').join('')+
     '<span class="anChip" id="anMetricAdd" style="border-style:dashed"'+btnA(tr('Add metric'))+'>'+esc(tr('+ add'))+'</span></div>';
  h+='<div id="anMetricEdit"></div>';
  const M=anActiveMetric();
  const kw = M ? (M.exact ? (M.name) : (M.keyword||'')) : '';  // for display text only
  const mname = M ? M.name : tr('(no metric)');
  const reps=anCumulativeReps(M,from,to);
  const sparse=anRepsSeries(M,from,to), series=anFillDays(sparse,from,to,true);   // every day of the window has its place
  if(series.length) sparse.forEach(s=>{ if(s.d<series[0].d) series[0].v+=s.v; });   // cut off by AN_FILL_MAX_DAYS: stays in the sum
  const mile=anMilestones(M);
  // --- active metric: totals over time ---
  h+='<div class="anSection">'+esc(tr('{name} — totals over time', {name: mname}))+'</div>';
  h+='<div class="anCards">';
  h+='<div class="anCard"><div class="k">'+esc(tr('In window'))+'</div><div class="v">'+reps.total.toLocaleString(appLocale())+'</div>'+
     '<div class="sub">'+esc(trn('{n} taps', '{n} taps', reps.taps)+' · '+tr('{n}d', {n: days}))+'</div></div>';
  h+='<div class="anCard"><div class="k">'+esc(tr('Per-day avg'))+'</div><div class="v">'+Math.round(reps.total/days).toLocaleString(appLocale())+'</div>'+
     '<div class="sub">'+esc(tr('in this window'))+'</div></div>';
  // cumulative tips: running total per day
  let _run=0; const cumTips=series.map(s=>{ _run+=s.v; return '📅 '+fmtDate(s.d)+'\n'+trn('∑ {n} total', '∑ {n} total', {n: _run.toLocaleString(appLocale()), count: _run}); });
  h+='<div class="anCard full"><div class="k">'+esc(tr('Cumulative over window'))+'</div>'+svgSpark(series,true,'var(--accent)',70,cumTips)+'</div>';
  h+='</div>';
  if(reps.matched){
    h+='<div class="anNote">'+esc(tr('Matched habits: {habits}.', {habits: Object.keys(reps.byTask).map(t=>t+' ('+reps.byTask[t]+')').join(', ')}))+'</div>';
  } else {
    h+='<div class="anNote">'+esc(tr('No habits contain "{keyword}" in this window. Edit the metric (double-tap its chip) or pick a keyword that appears in a habit title.', {keyword: kw}))+'</div>';
  }
  if(reps.missingTapPts){
    h+='<div class="anNote">'+esc(trn('Note: {n} older imported point(s) predate Habitica logging individual + taps, so those reps are not counted. Newer activity is exact.', 'Note: {n} older imported point(s) predate Habitica logging individual + taps, so those reps are not counted. Newer activity is exact.', reps.missingTapPts))+'</div>';
  }
  // --- lifetime milestones (all-time, this metric) ---
  h+='<div class="anSection">'+esc(tr('{name} — lifetime milestones (since {date})', {name: mname, date: mile.firstDate?fmtDate(mile.firstDate):'—'}))+'</div>';
  h+='<div class="anCards">';
  h+='<div class="anCard"><div class="k">'+esc(tr('All-time reps'))+'</div><div class="v">'+mile.total.toLocaleString(appLocale())+'</div><div class="sub">'+esc(trn('{n} taps', '{n} taps', mile.taps))+'</div></div>';
  h+='<div class="anCard"><div class="k">'+esc(tr('Biggest day'))+'</div><div class="v">'+(mile.biggestDay.v||0).toLocaleString(appLocale())+'</div><div class="sub">'+(mile.biggestDay.d?fmtDate(mile.biggestDay.d):'—')+'</div></div>';
  h+='<div class="anCard"><div class="k">'+esc(tr('Activity days'))+'</div><div class="v">'+mile.activityDays.toLocaleString(appLocale())+'</div><div class="sub">'+esc(tr('days you did it'))+'</div></div>';
  h+='<div class="anCard"><div class="k">'+esc(tr('Exact-rep days'))+'</div><div class="v">'+mile.repDays.toLocaleString(appLocale())+'</div><div class="sub">'+esc(trn('of {n} active', 'of {n} active', mile.activityDays))+'</div></div>';
  h+='</div>';
  if(mile.activityDays>mile.repDays){
    h+='<div class="anNote">'+esc(trn('{n} active day(s) have no exact tap count in the Habitica export (exact-only policy: they count as activity but contribute 0 reps, so totals are a verified floor, never estimated).', '{n} active day(s) have no exact tap count in the Habitica export (exact-only policy: they count as activity but contribute 0 reps, so totals are a verified floor, never estimated).', mile.activityDays-mile.repDays))+'</div>';
  }
  // --- reps per day (non-cumulative): repetitions done on each day ---
  const daily=anFillDays(sparse,from,to,true);   // {d, v=reps that day}, 0-filled
  const dailyTips=daily.map(s=>'📅 '+fmtDate(s.d)+'\n🔁 '+trn('{n} reps', '{n} reps', {n: s.v.toLocaleString(appLocale()), count: s.v}));
  h+='<div class="anSection">'+esc(tr('{name} — reps per day', {name: mname}))+'</div>';
  h+='<div class="anCard full"><div class="k">'+esc(tr('Repetitions done each day'))+'</div>'+svgSpark(daily,false,'var(--mp)',60,dailyTips)+'</div>';
  // --- weekly / monthly breakdown ---
  const bdMode = days>120 ? 'month' : 'week';
  const bd=anBreakdown(M,from,to,bdMode);
  h+='<div class="anSection">'+esc(bdMode==='month'?tr('{name} — by month', {name: mname}):tr('{name} — by week', {name: mname}))+'</div>';
  h+='<div class="anCard full">'+svgBars(bd,'var(--accent)','reps')+'</div>';
  // --- per-year & per-month rollups (all-time) ---
  const yr=anRollup(M,'year');
  h+='<div class="anSection">'+esc(tr('{name} — per-year totals', {name: mname}))+'</div>';
  h+='<div class="anCards">';
  yr.forEach(y=>{ h+='<div class="anCard"><div class="k">'+y.label+'</div><div class="v">'+y.v.toLocaleString(appLocale())+'</div><div class="sub">'+esc(tr('reps'))+'</div></div>'; });
  if(!yr.length) h+='<div class="anNote">'+esc(tr('No reps recorded yet.'))+'</div>';
  h+='</div>';
  // --- all-metrics comparison ---
  const totals=anAllMetricTotals(from,to);
  const cmp=anCompareSeries(from,to);
  // placed by date: every day of the window gets its place, also the ones without reps
  if(cmp.days.length) cmp.days=anFillDays([{d:cmp.days[0],v:0}],from,to,true).map(x=>x.d);
  h+='<div class="anSection">'+esc(tr('All metrics — comparison'))+'</div>';
  h+='<div class="anCard full"><div class="k">'+esc(tr('Cumulative (all metrics, this window)'))+'</div>'+svgCompare(cmp)+'</div>';
  h+='<div class="anCards">';
  totals.forEach((t,i)=>{ h+='<div class="anCard"><div class="k" style="color:'+METRIC_COLORS[i%METRIC_COLORS.length]+'">'+esc(t.name)+'</div>'+
     '<div class="v">'+t.total.toLocaleString(appLocale())+'</div><div class="sub">'+esc(trn('{n} taps', '{n} taps', t.taps))+'</div></div>'; });
  h+='</div>';
  const adh=anAdherenceSeries(from,to);
  const avgPct=adh.length? Math.round(adh.reduce((s,a)=>s+a.pct,0)/adh.length*100):0;
  h+='<div class="anSection">'+esc(tr('Daily adherence'))+'</div>';
  h+='<div class="anCards"><div class="anCard"><div class="k">'+esc(tr('Avg completion'))+'</div><div class="v">'+avgPct+'%</div>'+
     '<div class="sub">'+esc(trn('{n} tracked days', '{n} tracked days', adh.length))+'</div></div>'+
     '<div class="anCard"><div class="k">'+esc(tr('Days logged'))+'</div><div class="v">'+adh.length+'</div><div class="sub">'+esc(tr('with due dailies'))+'</div></div>'+
     '<div class="anCard full"><div class="k">'+esc(tr('Completion % over window'))+'</div>'+
       svgSpark(adh.map(a=>({d:a.d,v:a.pct*100})),false,'var(--green)',70,
         adh.map(a=>'📅 '+fmtDate(a.d)+'\n✅ '+tr('{n}% complete', {n: Math.round(a.pct*100)})+'\n☑️ '+trn('{done} of {n} dailies', '{done} of {n} dailies', {n: a.tot, done: a.done})))+'</div></div>';
  const inten=anIntensity(from,to);
  const maxI=Math.max(1,...Object.values(inten));
  h+='<div class="anSection">'+esc(tr('Activity heatmap'))+'</div>';
  h+=anHeatmapHTML(from,to,inten,maxI);
  h+='<div class="anLegend">'+esc(tr('Less'))+' <i style="background:var(--panel2)"></i><i style="background:#6f4ddb"></i><i style="background:#8a5cff"></i><i style="background:#a98bff"></i><i style="background:#bda8ff"></i> '+esc(tr('More'))+'</div>';
  h+='<div class="anSection">'+esc(tr('Streak leaderboard'))+'</div>';
  const st=anStreaks();
  if(st.length) h+=st.slice(0,12).map(s=>'<div class="anStreak"><span class="t">'+esc(s.title)+'</span><span class="s">&#128293; '+s.streak+'</span></div>').join('');
  else h+='<div class="anNote">'+esc(tr('No dailies yet.'))+'</div>';
  h+='<div class="anNote">'+esc(tr('History reflects dated value/tap snapshots from Habitica (engagement events), not a per-calendar-day completion grid. Counts shown are from logged + taps and completion flags.'))+'</div>';
  // --- event-driven detail (IndexedDB) -------------------------------
  // Renders asynchronously: shows a loading state first, then fills once the
  // IDB read resolves. Powered by the append-only event log, which captures
  // detail history arrays cannot: per-subtask completion (name + time of day),
  // individual habit-tap times, per-completion reward, miss-time partial state.
  h+=anLifecycleHTML(from,to);
  return h;
}
// Event-detail view state (survives the async re-render).
let _evFilterType='all'; // 'all', 'habit', 'daily', 'todo', 'system'
let _evSearchQuery='';   // search string
let _evPage=0;          // current page
let _evWin=null;        // [from,to] of the last render (to detect window change)
const EV_PAGE_SIZE=25;  // events per page

// ---- Activity tab (CR-KT-012 / RE-PWA-010) ---------------------------------
// The feed lives on its own bottom-nav tab. Everything renderEventDetail uses
// is declared HERE, inside the `let _evWin` .. renderEventDetail slice that the
// tests extract, so the slice stays self-contained.
let _evRange='all';      // range chip: 7d|30d|90d|180d|1y|all
let _evCustom=null;      // [from,to] handed over by Analytics "See activity", or null
let _evTaskId=null;      // task filter (from the task editor "History" button)
let _evTaskTitle='';     // title shown on the task chip
let _evPageEvents=[];    // events on the rendered page; row onclick passes only an index
const EV_RANGES=[['7d',trKey('range|7d'),7],['30d',trKey('range|30d'),30],['90d',trKey('range|90d'),90],['180d',trKey('range|180d'),180],['1y',trKey('range|1y'),365],['all',trKey('All'),0]];
const EV_MAX_TS=8.64e15; // largest valid Date, so "to" never cuts off new events

// Label for the day header above a group of rows. Compares LOCAL calendar
// y/m/d (never subtracts 86400000: a DST day is 23 or 25 hours long).
function evDayLabel(ts,nowTs){
  const d=new Date(ts), n=new Date(nowTs);
  const same=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();
  if(same(d,n)) return tr('Today');
  if(same(d,new Date(n.getFullYear(),n.getMonth(),n.getDate()-1))) return tr('Yesterday');
  const o={weekday:'short',day:'numeric',month:'short'};
  if(d.getFullYear()!==n.getFullYear()) o.year='numeric';
  return d.toLocaleDateString(appLocale(),o);
}
function _evDayKey(ts){ const d=new Date(ts); return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate(); }
function _evHms(ts){
  const d=new Date(ts), p=n=>String(n).padStart(2,'0');
  return p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());
}
function evRangeFor(key,nowTs){
  const r=EV_RANGES.find(x=>x[0]===key);
  if(!r||!r[2]) return [0,EV_MAX_TS];
  return [nowTs-r[2]*86400000,EV_MAX_TS];
}
function evRangeBounds(nowTs){
  if(_evCustom) return [_evCustom[0],_evCustom[1]];
  return evRangeFor(_evRange,nowTs==null?Date.now():nowTs);
}
function evSetRange(key){
  _evRange=key||'all'; _evCustom=null; _evPage=0;
  render();
}
function evClearCustom(){ _evCustom=null; _evPage=0; render(); }
function evClearTask(){ _evTaskId=null; _evTaskTitle=''; _evPage=0; render(); }
// Analytics -> Activity for the same period.
function evOpenActivityRange(from,to){
  _evCustom=[from,to]; _evPage=0;
  if(TAB==='activity') render(); else switchTab('activity',0);
}
// Task editor "History" button: feed filtered to one task.
function evOpenTaskHistory(id){
  const t=(S.tasks||[]).find(x=>x.id===id);
  const title=(EDIT&&EDIT.id===id&&EDIT.title)||(t&&t.title)||'';
  const go=()=>{
    _evTaskId=id; _evTaskTitle=title; _evPage=0; _evFilterType='all'; _evSearchQuery='';
    if(TAB==='activity') render(); else switchTab('activity',0);
  };
  if(typeof askCloseSheet==='function') askCloseSheet(go); else { closeSheet(); go(); }
}
function viewActivity(){
  let h='<div class="anWrap"><div class="anHeaderRow"><h2>&#128203; '+esc(tr('Activity'))+'</h2></div>';
  h+='<div class="evFilterRow" id="evRangeRow">'+EV_RANGES.map(r=>
    '<span class="evFilterChip'+(!_evCustom&&_evRange===r[0]?' active':'')+'" onclick="evSetRange(\''+r[0]+'\')"'+btnA('','pressed',!_evCustom&&_evRange===r[0])+'>'+esc(tr(r[1]))+'</span>').join('')+'</div>';
  if(_evCustom||_evTaskId){
    h+='<div class="evScopeRow">';
    if(_evCustom) h+='<span class="evScopeChip">'+esc(tr('Analytics period'))+' <b onclick="evClearCustom()" title="'+esc(tr('Remove'))+'"'+btnA(tr('Remove: Analytics period'))+'>&times;</b></span>';
    if(_evTaskId) h+='<span class="evScopeChip">'+esc(tr('Task: {title}', {title: _evTaskTitle||tr('(untitled)')}))+' <b onclick="evClearTask()" title="'+esc(tr('Remove'))+'"'+btnA(tr('Remove: this task only'))+'>&times;</b></span>';
    h+='</div>';
  }
  h+='<div id="anEventDetail" class="anCard full"><div class="k">'+esc(tr('From IndexedDB event log'))+'</div><div class="anNote">'+esc(tr('Loading events…'))+'</div></div></div>';
  return h;
}
// Called by render() after viewActivity() is in the DOM.
function evRenderActivity(){
  const w=evRangeBounds();
  return renderEventDetail(w[0],w[1]);
}
// Footer under the list: how many diagnostic rows the hideSyncDiag pref hid,
// or a reminder that they are shown. Empty when there is nothing to say.
function evDiagFooterHtml(hidden,shown,hideOn){
  if(hideOn&&hidden>0) return '<div class="anNote evDiagFoot">'+esc(trn('{n} hidden (diagnostics)', '{n} hidden (diagnostics)', hidden))+' &middot; <span class="evLink" onclick="evToggleDiag(false)"'+btnA(tr('Show diagnostics'))+'>'+esc(tr('Show'))+'</span></div>';
  if(!hideOn&&shown>0) return '<div class="anNote evDiagFoot">'+esc(tr('Diagnostics shown'))+' &middot; <span class="evLink" onclick="evToggleDiag(true)"'+btnA(tr('Hide diagnostics'))+'>'+esc(tr('Hide'))+'</span></div>';
  return '';
}
// Same pref as the Settings toggle (setHideSyncDiag) -- single source of truth.
function evToggleDiag(hide){
  S.prefs.hideSyncDiag=!!hide; save();
  if(_evWin) renderEventDetail(_evWin[0],_evWin[1]);
}
function _evFallbackCopy(t){
  try{
    const ta=document.createElement('textarea');
    ta.value=t; ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); toast(tr('Copied'));
    document.body.removeChild(ta);
  }catch(_){ toast(tr('Copy failed')); }
}
function evCopyDetail(i){
  const e=_evPageEvents[i]; if(!e) return;
  const t=JSON.stringify(e,null,2);
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(t).then(()=>toast(tr('Copied'))).catch(()=>_evFallbackCopy(t));
  } else _evFallbackCopy(t);
}
// Read-only detail for one event. Every synced string goes through esc().
function evRowDetailHtml(e,i){
  const line=(k,v)=>'<div style="display:flex;gap:8px;margin:2px 0;"><span style="opacity:.65;min-width:84px;">'+esc(k)+'</span><span style="word-break:break-all;">'+v+'</span></div>';
  const d=new Date(e.ts);
  let h='<div style="text-align:left;font-size:13px;">';
  h+=line(tr('Kind'),esc(String(e.kind==null?'':e.kind)));
  h+=line(tr('Task'),e.taskTitle?esc(String(e.taskTitle))+(e.taskType?' <span style="opacity:.65">('+esc(String(e.taskType))+')</span>':''):'&mdash;');
  h+=line(tr('Time'),esc(d.toLocaleDateString(appLocale(),{weekday:'short',day:'numeric',month:'short',year:'numeric'})+' '+_evHms(e.ts)));
  h+='<div style="opacity:.65;margin:8px 0 2px;">'+esc(tr('Fields'))+'</div>';
  Object.keys(e).forEach(k=>{
    const v=e[k]; if(v==null) return;
    h+=line(k,esc(typeof v==='object'?JSON.stringify(v):String(v)));
  });
  h+='<pre style="max-height:34vh;overflow:auto;white-space:pre-wrap;word-break:break-all;font-size:11px;margin:10px 0;padding:8px;background:rgba(0,0,0,.25);border-radius:8px;">'+esc(JSON.stringify(e,null,2))+'</pre>';
  h+='<button class="btn ghost" onclick="evCopyDetail('+i+')">'+esc(tr('Copy'))+'</button></div>';
  return h;
}
function evOpenDetail(i){
  const e=_evPageEvents[i]; if(!e) return;
  alertDialog(tr('Event detail'),'',evRowDetailHtml(e,i));
}

function evSetFilter(type){
  _evFilterType=type||'all';
  _evPage=0;
  if(_evWin) renderEventDetail(_evWin[0],_evWin[1]);
}
let _evSearchT=null;
// typing=true: from the search box; the whole log is read once typing rests, not for every key
function evSetSearch(query,typing){
  _evSearchQuery=query||'';
  _evPage=0;
  clearTimeout(_evSearchT); _evSearchT=null;
  if(typing){ _evSearchT=setTimeout(()=>{ _evSearchT=null; if(TAB==='activity' && _evWin) renderEventDetail(_evWin[0],_evWin[1]); },200); return; }
  const input = document.querySelector('.evSearchInput');
  if(input) input.value = _evSearchQuery;
  if(_evWin) renderEventDetail(_evWin[0],_evWin[1]);
}
function evGoPage(n){
  _evPage=Math.max(0,n);
  const drawn=_evWin && renderEventDetail(_evWin[0],_evWin[1]);
  // the buttons are under the list: a new page is read from its top (below the sticky header)
  if(drawn) drawn.then(()=>{
    const el=document.getElementById('evFeedContent'), hd=document.querySelector('header'); if(!el) return;
    const top=el.getBoundingClientRect().top-(hd?hd.getBoundingClientRect().height:0);
    if(top<0) window.scrollTo(0, window.scrollY+top);
  });
}

function getEventCategory(e) {
  if (e.kind === 'conflictResolved') return CONFLICT_CATEGORY;
  if (e.kind === 'habitTap' || e.kind === 'habitReps' || e.taskType === 'habit') return 'habit';
  if (e.kind === 'import' || e.kind === 'export' || e.kind === 'devicename') return 'system';
  if (e.taskType === 'daily' || e.kind === 'miss') return 'daily';
  if (e.taskType === 'todo') return 'todo';
  if (e.kind === 'subtask') {
    return e.taskType === 'todo' ? 'todo' : 'daily';
  }
  if (e.kind === 'complete') {
    return e.taskType === 'todo' ? 'todo' : 'daily';
  }
  return 'system';
}
function isFeedNoise(e){
  return DIAGNOSTIC_KINDS.indexOf(e.kind) >= 0;
}
const CONFLICT_CATEGORY = 'conflict';
function _evCatBadgeName(cat){ return tr({habit:trKey('badge|Habit'),daily:trKey('badge|Daily'),todo:trKey('badge|To-do'),system:trKey('System'),conflict:trKey('Conflict')}[cat]||trKey('Event')); }
function _evCatBadgeClass(cat){ return {habit:'evBadge-habit',daily:'evBadge-daily',todo:'evBadge-todo',system:'evBadge-system'}[cat]||'evBadge-default'; }
function _evDeltaSpan(val,unit){
  if(!val) return '';
  const pos=val>0;
  const num=(unit==='XP'||unit==='MP')?Math.round(Math.abs(val)):Math.abs(val).toFixed(1);
  return '<span style="font-size:10px;font-weight:700;color:'+(pos?'#7ee787':'#f74e52')+'">'+(pos?'+':'-')+num+(unit==='G'?'G':' '+unit)+'</span>';
}
function _evDiffText(from,to){
  const _c=s=>esc(String(s==null?'':s));
  const hasFrom=from!=null&&String(from)!=='';
  const hasTo=to!=null&&String(to)!=='';
  const F='style="color:#f74e52;text-decoration:line-through"';
  const T='style="color:#7ee787"';
  if(!hasFrom&&hasTo) return '<span style="color:#8b96a8;font-style:italic">'+esc(tr('value|new'))+'</span> \u2192 <span '+T+'>'+_c(to)+'</span>';
  if(hasFrom&&!hasTo) return '<span '+F+'>'+_c(from)+'</span> \u2192 <span style="color:#f74e52;font-style:italic">'+esc(tr('value|removed'))+'</span>';
  return '<span '+F+'>'+_c(from)+'</span> \u2192 <span '+T+'>'+_c(to)+'</span>';
}

/* BEGIN_DEVICENAME_HELPERS */
// Resolve a device's display name for the event log / Settings: prefer the
// user-set name (S.devices entries, synced across devices the same way as
// tasks/rewards/tags via mergeCollection), fall back to the same truncated
// raw deviceId already shown in Settings so an unnamed device is still
// distinguishable from others instead of showing nothing.
// 2026-09-19 (round 3, item 15): split out so a caller can ask "is there a
// REGISTERED name?" without being handed the truncated-id fallback. Returns ''
// when the device is unknown or its name is blank/whitespace.
function deviceRegisteredName(devices, devId){
  if(!devId) return '';
  const d = (devices||[]).find(x=>x && x.id===devId);
  return d && d.name ? String(d.name).trim() : '';
}
// Unchanged contract: a truthy devId always yields something printable. The
// truncated id is the LAST resort, which is exactly why the event-log fallback
// below had to stop going through this function -- see the call site.
function deviceDisplayName(devices, devId){
  if(!devId) return '';
  // Deliberately NOT delegating to deviceRegisteredName: several tests pull
  // this function out of app.js by name with _extract.js and run it alone, so
  // it has to stay self-contained. The three lines are duplicated on purpose.
  const d = (devices||[]).find(x=>x && x.id===devId);
  const name = d && d.name ? String(d.name).trim() : '';
  return name || String(devId).slice(0,6);
}
/* END_DEVICENAME_HELPERS */

// Async, event-driven dashboard section. Redesigned to show a unified
// Activity Feed where users can browse, search and filter ALL events.
function renderEventDetail(from,to){
  const box=document.getElementById('anEventDetail'); if(!box) return;
  _evWin=[from,to];
  // includeDiag:true: getEvents drops DIAGNOSTIC_KINDS by default, which made
  // the hideSyncDiag pref a no-op here. Filter by the pref below and report the
  // count in a footer instead (Activity tab, CR-KT-012).
  return getEvents({from:from, to:to, includeDiag:true}).then(all=>{
    const cur=document.getElementById('anEventDetail'); if(!cur) return; // tab changed
    if(!all.length){
      cur.innerHTML='<div class="k">'+esc(tr('From IndexedDB event log'))+'</div>'+
        '<div class="anNote">'+esc(tr('No events recorded in this window yet. Tap a habit, check a subtask, or complete a daily and it will appear here (the event log starts empty by design and fills as you use the app). If you imported a backup or loaded the backfill, widen the date window above.'))+'</div>';
      return;
    }

    // Sort events newest first
    const sorted = all.slice().sort((a,b)=>b.ts - a.ts);

    // Last-known device name per device, derived from the devicename events in
    // this window. `sorted` is newest-first, so the first hit per deviceId is
    // the most recent. Used as a fallback so a rename event alone is enough to
    // label a row correctly even if the live S.devices name is missing/stale
    // (plan §3A/§3B).
    const devNameFromEvents = {};
    sorted.forEach(ev => {
      if(ev && ev.kind==='devicename' && ev.deviceId && ev.deviceName && ev.deviceName.trim() && !devNameFromEvents[ev.deviceId]){
        devNameFromEvents[ev.deviceId] = ev.deviceName.trim();
      }
    });
    // T7: Build device name cache Map for this render pass (avoids repeated deviceDisplayName calls)
    const deviceNameCache = new Map();
    function getCachedDeviceName(devId){
      if(!devId) return '';
      if(deviceNameCache.has(devId)) return deviceNameCache.get(devId);
      // 2026-09-19 (round 3, item 15): this used to start with
      // deviceDisplayName(), whose own `|| String(devId).slice(0,6)` is never
      // falsy for a truthy devId -- so the `|| devNameFromEvents[devId]` rung
      // could never be reached and the feed showed a 6-character id even when
      // the device had broadcast its real name in a `devicename` event. Ask for
      // the REGISTERED name only, so the intended precedence actually runs:
      // registered name, then the event-sourced name, then the truncated id.
      const name = deviceRegisteredName(S.devices, devId) || devNameFromEvents[devId] || String(devId).slice(0,6);
      deviceNameCache.set(devId, name);
      return name;
    }

    // Filter events
    const hideDiag = !!(S.prefs && S.prefs.hideSyncDiag);
    let diagHidden = 0, diagShown = 0; // counted over the whole window, before chip/search/task filters
    const filtered = sorted.filter(e=>{
      const cat = getEventCategory(e);
      // T7: conflictResolved has its own toggle, separate from hideSyncDiag
      if(cat === CONFLICT_CATEGORY){
        if(S.prefs && S.prefs.hideConflictDecisions) return false;
      } else if(isFeedNoise(e)){
        if(hideDiag){ diagHidden++; return false; }
        diagShown++;
      }
      if(_evTaskId && e.taskId !== _evTaskId) return false;
      if(_evFilterType!=='all' && cat!==_evFilterType) return false;
      if(_evSearchQuery.trim()){
        const q=_evSearchQuery.toLowerCase().trim();
        const title=(e.taskTitle||e.taskType||e.kind||e.subText||'').toLowerCase();
        const notes=(e.notes||'').toLowerCase();
        if(!title.includes(q) && !notes.includes(q)) return false;
      }
      return true;
    });

    const synCount=all.filter(e=>e.synthetic).length;

    // a whole tr() sentence as HTML; its {places} get markup that is escaped already
    const say=(text, parts)=>String(text).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/\{(\w+)\}/g, (all, name)=>Object.prototype.hasOwnProperty.call(parts, name) ? parts[name] : all);
    // notes are stored in English; the ones the app writes itself are shown translated
    const noteText=notes=>{
      const fixed=[trKey('Created backup file via Share'), trKey('Created backup file via Download'), trKey('Created partial export'),
        trKey('Created export without The Lantern Road'), trKey('Saved backup to Dropbox'), trKey('Imported The Lantern Road'),
        trKey('Imported from backup'), trKey('Event log not imported: the log on this device could not be read'),
        trKey('Restore 15 HP.'), trKey('Fully restore HP.')];
      const text=String(notes);
      if(fixed.includes(text)) return tr(text);
      let m=/^Uploaded (\/.+) to Dropbox$/.exec(text);
      if(m) return tr('Uploaded {path} to Dropbox', {path: m[1]});
      m=/^Restored (\d+) events \((\d+) already present, skipped\)$/.exec(text);
      if(m) return trn('Restored {n} events', 'Restored {n} events', +m[1])+' '+trn('({n} already present, skipped)', '({n} already present, skipped)', +m[2]);
      m=/^From level (\d+) to level 1, (.+)$/.exec(text);
      if(m) return tr('From level {n} to level 1, {class}', {n: m[1], class: tr(m[2])});
      m=/^Device (\S+) \u2192 "(.*?)"(?: \(was "(.*)"\))?$/.exec(text);
      if(m){
        const v={id: m[1], name: m[2]==='(cleared)' ? tr('(cleared)') : m[2], old: m[3]};
        return m[3]===undefined ? tr('Device {id} → "{name}"', v) : tr('Device {id} → "{name}" (was "{old}")', v);
      }
      return text;
    };

    // Check if controls structure is already rendered to avoid losing focus/destroying inputs
    let feedContent = document.getElementById('evFeedContent');
    if(!feedContent){
      let h='<div class="k">'+esc(tr('Activity Feed'))+'</div>';
      h+='<div id="evOverview" class="evOverview"></div>';
      
      // Category chips
      const categories = [
        ['all', tr('All')],
        ['habit', tr('tab|Habits') + ' ⚡'],
        ['daily', tr('tab|Dailies') + ' 📅'],
        ['todo', tr('tab|To-dos') + ' ☑️'],
        ['system', tr('System') + ' 💾']
      ];
      h+='<div class="evFilterRow">';
      categories.forEach(c=>{
        h+='<span class="evFilterChip'+(_evFilterType===c[0]?' active':'')+'" data-filter="'+c[0]+'" onclick="evSetFilter(\''+c[0]+'\')"'+btnA('','pressed',_evFilterType===c[0])+'>'+esc(c[1])+'</span>';
      });
      h+='</div>';

      // Search bar
      h+='<div class="evSearchRow">'+
         '<input type="text" id="evSearch" class="evSearchInput" placeholder="'+esc(tr('Search events or tasks...'))+'" value="'+esc(_evSearchQuery)+'" oninput="evSetSearch(this.value,true)">'+
         '<button class="evSearchReset" style="display:'+(_evSearchQuery?'block':'none')+'" onclick="evSetSearch(\'\')">&times;</button>'+
         '</div>';

      h+='<div id="evFeedContent"></div>';
      cur.innerHTML = h;
      feedContent = document.getElementById('evFeedContent');
    } else {
      // Sync filter chips active class without re-rendering controls
      const chips = cur.querySelectorAll('.evFilterChip');
      chips.forEach(chip => {
        if(chip.getAttribute('data-filter') === _evFilterType) {
          chip.classList.add('active');
        } else {
          chip.classList.remove('active');
        }
        chip.setAttribute('aria-pressed', chip.getAttribute('data-filter') === _evFilterType);
      });
      
      // Sync search input safely without shifting focus or selection
      const searchInput = cur.querySelector('.evSearchInput');
      if(searchInput && searchInput.value !== _evSearchQuery) {
        searchInput.value = _evSearchQuery;
      }
      
      // Sync search reset button visibility
      const searchReset = cur.querySelector('.evSearchReset');
      if(searchReset) {
        searchReset.style.display = _evSearchQuery ? 'block' : 'none';
      }
    }

    // 2026-09-18 (round 2): update the summary on EVERY pass. This assignment used
    // to live inside the `if(!feedContent)` build branch, so it ran only on the
    // first render: after any chip, search or page change the list below updated
    // while the header still reported the original unfiltered count.
    {
      const eo = document.getElementById('evOverview');
      if(eo) eo.textContent = trn('{n} events shown in feed', '{n} events shown in feed', filtered.length);
    }

    const diagFoot = evDiagFooterHtml(diagHidden, diagShown, hideDiag);
    if(!filtered.length){
      _evPageEvents = [];
      feedContent.innerHTML='<div class="anNote" style="text-align:center;padding:16px 0;">'+esc(tr('No matching events found.'))+'</div>'+diagFoot;
      return;
    }

    const pages=Math.max(1,Math.ceil(filtered.length/EV_PAGE_SIZE));
    if(_evPage>=pages) _evPage=pages-1;
    const startI=_evPage*EV_PAGE_SIZE;
    const pageEvents=filtered.slice(startI,startI+EV_PAGE_SIZE);

    _evPageEvents = pageEvents;
    const nowTs = Date.now();
    let lastDay = null;
    let listHtml='<div class="evFeed">';
    pageEvents.forEach((e,evIdx)=>{
      let icon = '📝';
      let badgeClass = 'evBadge-default';
      let badgeName = tr('Event');
      let desc = '';
      let rightSide = '';

      const cat = getEventCategory(e);
      const titleHtml = e.taskTitle ? '<strong class="evTaskClick" onclick="event.stopPropagation();evSetSearch(\'' + jsq(e.taskTitle) + '\')"' + btnA(tr('Search for {title}', {title: e.taskTitle})) + '>' + esc(e.taskTitle) + '</strong>' : '';

      const _NEWK={create:1,edit:1,delete:1,uncomplete:1,rewardCreate:1,rewardEdit:1,rewardDelete:1,purchase:1,restore:1};
      if (e.kind === 'subtask') {
        icon = '↳';
        badgeName = cat === 'todo' ? tr('badge|To-do') : tr('badge|Daily');
        badgeClass = cat === 'todo' ? 'evBadge-todo' : 'evBadge-daily';
        const fromState = e.done ? tr('subtask|unchecked') : tr('subtask|checked');
        const toState   = e.done ? tr('subtask|checked') : tr('subtask|unchecked');
        desc = say(tr('Subtask {subtask} on {title}'), {subtask: '<code>' + esc(e.subText || '') + '</code>', title: titleHtml}) +
               ' &middot; ' + _evDiffText(fromState, toState);
      }

      else if (_NEWK[e.kind]) {
        badgeName=_evCatBadgeName(cat); badgeClass=_evCatBadgeClass(cat);
        if (e.kind==='create'){ icon='🆕';
          const _type=String(e.taskType||'task'), _known={habit:trKey('Created habit {title}'),daily:trKey('Created daily {title}'),todo:trKey('Created todo {title}'),reward:trKey('Created reward {title}'),task:trKey('Created task {title}')}[_type];
          desc=_known?say(tr(_known),{title:titleHtml}):say(tr('Created {type} {title}'),{type:esc(_type),title:titleHtml}); }
        else if (e.kind==='edit'){ icon='✏️';
          const _summ=[]; let _detail='';
          if(Array.isArray(e.changes)){
            e.changes.forEach(c=>{
              if(c.field==='title' && c.from!=null){ _summ.push(say(tr('title: {from}→{to}'),{from:esc(c.from),to:esc(c.to)})); }
              else if(c.field==='difficulty' && c.from!=null){
                const _dn={trivial:trKey('difficulty|trivial'),easy:trKey('difficulty|easy'),medium:trKey('difficulty|medium'),hard:trKey('difficulty|hard'),log:trKey('difficulty|log')};
                const _d=x=>esc(_dn[x]?tr(_dn[x]):x);
                _summ.push(say(tr('difficulty: {from}→{to}'),{from:_d(c.from),to:_d(c.to)})); }
              else if(c.field==='notes'){ _summ.push(esc(tr('field|notes')));
                if(c.from!=null||c.to!=null){ _detail+='<div style="margin-top:3px;font-size:11px;line-height:1.5"><span style="opacity:.7">'+esc(tr('notes:'))+'</span> '+_evDiffText(c.from,c.to)+'</div>'; }
              }
              else if(c.field==='checklist'){ _summ.push(esc(tr('field|subtasks')));
                if(Array.isArray(c.items)&&c.items.length){
                  const _rows=c.items.map(it=>{
                    if(it.type==='changed') return '<div style="padding-left:8px">&bull; '+_evDiffText(it.from,it.to)+'</div>';
                    if(it.type==='added') return '<div style="padding-left:8px">&bull; '+_evDiffText(null,it.to)+'</div>';
                    if(it.type==='removed') return '<div style="padding-left:8px">&bull; '+_evDiffText(it.from,null)+'</div>';
                    if(it.type==='toggled') return '<div style="padding-left:8px">&bull; <span style="color:#7ee787">'+esc(it.done?tr('subtask|checked'):tr('subtask|unchecked'))+'</span> <span style="opacity:.8">'+esc(it.to||'')+'</span></div>';
                    return '';
                  }).join('');
                  _detail+='<div style="margin-top:3px;font-size:11px;line-height:1.5"><span style="opacity:.7">'+esc(tr('subtasks:'))+'</span>'+_rows+'</div>';
                }
              }
              else if(c.field==='attachments'){
                const _ia=+c.added||0, _ir=+c.removed||0;
                _summ.push(esc(tr('field|images'))+(_ia?' +'+_ia:'')+(_ir?' −'+_ir:''));
              }
              else {
                const _fn={title:trKey('field|title'),difficulty:trKey('field|difficulty'),counter:trKey('field|counter'),reminders:trKey('field|reminders'),schedule:trKey('field|schedule')}[c.field];
                _summ.push(esc(_fn?tr(_fn):c.field)); }
            });
          }
          desc=say(tr('Edited {title}'),{title:titleHtml})+(_summ.length?' &middot; <span class="evNotes">'+_summ.join(', ')+'</span>':'')+_detail;
        }
        else if (e.kind==='delete'){ icon='🗑️';
          const _type=String(e.taskType||'task'), _known={habit:trKey('Deleted habit {title}'),daily:trKey('Deleted daily {title}'),todo:trKey('Deleted todo {title}'),reward:trKey('Deleted reward {title}'),task:trKey('Deleted task {title}')}[_type];
          desc=_known?say(tr(_known),{title:titleHtml}):say(tr('Deleted {type} {title}'),{type:esc(_type),title:titleHtml}); }
        else if (e.kind==='uncomplete'){ icon='↩️'; desc=say(tr('Reverted {title}'),{title:titleHtml}); }
        else if (e.kind==='rewardCreate'){ icon='🎁'; desc=say(tr('Created reward {title}'),{title:titleHtml}); badgeName=tr('System'); badgeClass='evBadge-system'; }
        else if (e.kind==='rewardEdit'){ icon='🎁'; desc=say(tr('Edited reward {title}'),{title:titleHtml}); badgeName=tr('System'); badgeClass='evBadge-system'; }
        else if (e.kind==='rewardDelete'){ icon='🗑️'; desc=say(tr('Deleted reward {title}'),{title:titleHtml}); badgeName=tr('System'); badgeClass='evBadge-system'; }
        else if (e.kind==='purchase'){ icon='🛒'; desc=say(tr('Bought {title}'),{title:titleHtml})+(e.effect?' &middot; <span class="evNotes">'+esc(noteText(e.effect))+'</span>':''); badgeName=tr('System'); badgeClass='evBadge-system'; }
        else if (e.kind==='restore'){ icon='♻️'; desc=esc(tr('Restored from snapshot'))+(e.notes?' &middot; <span class="evNotes">'+esc(noteText(e.notes))+'</span>':''); badgeName=tr('System'); badgeClass='evBadge-system'; }
      } else if (cat === 'habit') {
        icon = e.dir === -1 ? '➖' : '⚡';
        badgeClass = e.dir === -1 ? 'evBadge-habit-down' : 'evBadge-habit';
        badgeName = tr('badge|Habit');
        if (e.kind === 'habitReps') {
          const n = e.reps ? Math.abs(e.reps) : 0;
          let text;
          if (n) text = e.dir < 0 ? trn('Logged {n} rep (removed) on {title}', 'Logged {n} reps (removed) on {title}', n)
                                  : trn('Logged {n} rep on {title}', 'Logged {n} reps on {title}', n);
          else text = e.dir < 0 ? tr('Logged (removed) on {title}') : tr('Logged on {title}');
          desc = say(text, {title: titleHtml});
        } else {
          let text;
          if (e.dir === -1) text = tr('Tapped negative on {title}');
          else if (e.reps && e.reps > 1) text = trn('Tapped {title} ({n} reps)', 'Tapped {title} ({n} reps)', e.reps);
          else text = tr('Tapped {title}');
          desc = say(text, {title: titleHtml});
        }
      } else if (cat === 'daily') {
        badgeName = tr('badge|Daily');
        if (e.kind === 'miss') {
          icon = '❌';
          badgeClass = 'evBadge-daily-miss';
          desc = say(tr('Missed daily {title}'), {title: titleHtml});
        } else {
          icon = '📅';
          badgeClass = 'evBadge-daily';
          const lateStr = e.late ? ' <span class="evLate">' + esc(tr('daily|late')) + '</span>' : '';
          let detail = '';
          if (Array.isArray(e.checklist) && e.checklist.length) {
            const _rows = e.checklist.map(c =>
              '<div style="padding-left:8px">&bull; ' + (c.done ? '<span style="color:#7ee787">' + esc(tr('subtask|checked')) + '</span>' : '<span style="color:#f74e52">' + esc(tr('subtask|unchecked')) + '</span>') +
              ' <span style="opacity:.8">' + esc(c.text || '') + '</span></div>'
            ).join('');
            detail = '<div style="margin-top:3px;font-size:11px;line-height:1.5"><span style="opacity:.7">' + esc(tr('subtasks:')) + '</span>' + _rows + '</div>';
          }
          desc = say(tr('Completed daily {title}'), {title: titleHtml}) + lateStr + detail;
        }
      } else if (cat === 'todo') {
        badgeName = tr('badge|To-do');
        badgeClass = 'evBadge-todo';
        icon = '☑️';
        desc = say(tr('Completed to-do {title}'), {title: titleHtml});
      } else if (cat === 'system') {
        badgeName = tr('System');
        badgeClass = 'evBadge-system';
        if (e.kind === 'import') {
          icon = '📥';
          desc = esc(tr('Imported backup data'));
          if (e.notes) desc += ' &middot; <span class="evNotes">' + esc(noteText(e.notes)) + '</span>';
        } else if (e.kind === 'export') {
          icon = '📤';
          desc = esc(tr('Exported progress data'));
          if (e.notes) desc += ' &middot; <span class="evNotes">' + esc(noteText(e.notes)) + '</span>';
        } else if (e.kind === 'devicename') {
          icon = '🏷️';
          desc = esc(tr('Device name updated'));
          if (e.notes) desc += ' &middot; <span class="evNotes">' + esc(noteText(e.notes)) + '</span>';
        } else {
          icon = '⚙️';
          desc = esc(e.taskTitle || tr('System action'));
        }
      } else if (cat === 'conflict') {
        badgeName = tr('Conflict');
        badgeClass = 'evBadge-conflict';
        if (e.kind === 'conflictResolved') {
          icon = '⚖️';
          var _ct = e.taskTitle || e.charTitle || tr('item');
          // T4/T7: prefer new winnerDev/loserDev/reason fields, fall back to legacy winner/loser
          // F5 (2026-08-18): resolve winnerDev to a DISPLAY NAME, never print a raw
          // device id. getCachedDeviceName wraps deviceDisplayName and memoises per
          // render pass; it truncates with .slice(0,6) -- the display convention. Do NOT
          // use sync.js's .slice(-6), which is the backup-FILENAME convention.
          // A device id is absolute, so this now reads the SAME on both devices. That is
          // the fix: the relative word "remote" meant a different device on each side.
          // An old-shape event has no winnerDev and still falls through the || chain to
          // the legacy wording, unchanged.
          var _winner = (e.winnerDev ? getCachedDeviceName(e.winnerDev) : '') || e.winnerDev || e.winner || 'remote';
          // _loser is emitted for tools/join_exports.py, which documents and maps it.
          // It is deliberately not rendered -- do not delete it as unused.
          var _loser = e.loserDev || e.loser || 'local';
          var _why = {'updatedAt recency': trKey('updatedAt recency'), 'deviceId tiebreak': trKey('deviceId tiebreak'), 'unresolved tie, local kept': trKey('unresolved tie, local kept')}[e.reason];
          var _reason = e.reason ? ' \u00b7 ' + esc(_why ? tr(_why) : e.reason) : '';
          var _said = !e.winnerDev && _winner === 'remote' ? tr("Sync conflict resolved · {item} · kept remote's copy")
                    : !e.winnerDev && _winner === 'local' ? tr("Sync conflict resolved · {item} · kept local's copy")
                    : tr("Sync conflict resolved · {item} · kept {device}'s copy");
          desc = say(_said, {item: esc(_ct), device: esc(_winner)}) + _reason;
        } else {
          icon = '⚖️';
          desc = esc(e.taskTitle || tr('Conflict event'));
        }
      }

      if (e.kind === 'purchase') {
        if (e.cost) rightSide = '<div class="evRewardRow">'+_evDeltaSpan(-(e.cost||0),'G')+'</div>';
      } else if (e.kind === 'edit' && e.counter) {
        const _c=e.counter, _pr=[];
        if(_c.xp) _pr.push(_evDeltaSpan(_c.xp,'XP'));
        if(_c.gold) _pr.push(_evDeltaSpan(_c.gold,'G'));
        if(_c.mp) _pr.push(_evDeltaSpan(_c.mp,'MP'));
        if(_c.hp) _pr.push(_evDeltaSpan(_c.hp,'HP'));
        if(_pr.length) rightSide='<div class="evRewardRow">'+_pr.join(' ')+'</div>';
      } else if (e.kind === 'uncomplete' && e.clawback) {
        const _c=e.clawback, _pr=[];
        if(_c.xp) _pr.push(_evDeltaSpan(-_c.xp,'XP'));
        if(_c.gold) _pr.push(_evDeltaSpan(-_c.gold,'G'));
        if(_c.mp) _pr.push(_evDeltaSpan(-_c.mp,'MP'));
        if(_pr.length) rightSide='<div class="evRewardRow">'+_pr.join(' ')+'</div>';
      } else if (e.reward) {
        const parts = [];
        if (e.reward.xp) parts.push('<span class="evGainXp">+' + Math.round(e.reward.xp) + ' XP</span>');
        if (e.reward.gold) parts.push('<span class="evGainGold">+' + (+e.reward.gold).toFixed(1) + 'G</span>');
        if (e.reward.mp) parts.push('<span class="evGainMp">+' + Math.round(e.reward.mp) + ' MP</span>');
        if (parts.length) rightSide = '<div class="evRewardRow">' + parts.join(' ') + '</div>';
      } else if (cat === 'habit' && e.kind === 'habitReps') {
        // bulk reps entry: no scoring, so just surface the rep total
        const r = e.reps ? Math.abs(e.reps) : 0;
        if (r) rightSide = '<div class="evRewardRow"><span class="evGainXp">' + (e.dir < 0 ? '-' : '+') + esc(trn('{n} reps', '{n} reps', r)) + '</span></div>';
      } else if ((cat === 'daily' && e.kind === 'miss') || (e.kind === 'habitTap' && e.dir === -1)) {
        // an old event without its damage: say so without a number, today's value of the task is not what was lost then
        const lossVal = e.dmg;
        const hpLossStr = lossVal != null ? '-' + (+lossVal).toFixed(1) + ' HP' : tr('HP Loss');
        rightSide = '<div class="evRewardRow"><span class="evLossHp">' + hpLossStr + '</span></div>';
      }

      // Date now lives in the day header above the first row of each local day.
      const fullTime = _evHms(e.ts);
      const dayKey = _evDayKey(e.ts);
      if(dayKey !== lastDay){
        lastDay = dayKey;
        listHtml += '<div class="evDayHdr">' + esc(evDayLabel(e.ts, nowTs)) + '</div>';
      }

      const mark = e.synthetic ? ' <span class="anEvSyn" title="' + esc(tr('Backfilled from Habitica')) + '">' + esc(tr('~ backfill')) + '</span>' : '';
      const _devLabelName = getCachedDeviceName(e.dev);
      const devLabel = e.dev ? ' <span class="evDevice" style="opacity:.65" title="'+esc(tr('Device ID: {id}', {id: e.dev}))+'">&middot; '+esc(_devLabelName)+'</span>' : '';

      listHtml+='<div class="evRow" onclick="evOpenDetail('+evIdx+')">'+
         '  <div class="evColIcon">'+icon+'</div>'+
         '  <div class="evColMain">'+
         '    <div class="evDesc">'+desc+'</div>'+
         '    <div class="evMetaRow">'+
         '      <span class="evBadge '+badgeClass+'">'+badgeName+'</span>'+
         '      <span class="evTime"'+btnA(tr('Details, {time}', {time: fullTime}))+'>'+fullTime+'</span>'+
         '      '+mark+devLabel+
         '    </div>'+
         '  </div>'+
         '  <div class="evColRight">'+rightSide+'</div>'+
         '</div>';
    });
    listHtml+='</div>';

    if(pages>1){
      listHtml+='<div class="evPager">'+
         '<button class="evPg" '+(_evPage<=0?'disabled':'')+' onclick="evGoPage('+(_evPage-1)+')">&#8592; '+esc(tr('Newer'))+'</button>'+
         '<span class="evPgLbl">'+esc(tr('Page {page} / {pages}', {page: _evPage+1, pages: pages}))+' &middot; '+esc(trn('{n} events', '{n} events', filtered.length))+'</span>'+
         '<button class="evPg" '+(_evPage>=pages-1?'disabled':'')+' onclick="evGoPage('+(_evPage+1)+')">'+esc(tr('Older'))+' &#8594;</button>'+
         '</div>';
    }

    if(synCount){
      listHtml+='<div class="anNote">'+say(trn('{n} event(s) in window backfilled from Habitica history.', '{n} event(s) in window backfilled from Habitica history.', {count: synCount}), {n: '<b>'+synCount+'</b>'})+'</div>';
    }

    listHtml+=diagFoot;
    feedContent.innerHTML=listHtml;
  }).catch((e)=>{
    // 2026-09-19 (round 3): this was a bare `catch(()=>{})`. It threw the cause
    // away and then printed a message BLAMING IndexedDB, so an ordinary
    // TypeError in the row-building code above looked exactly like private
    // browsing. That is not hypothetical: tests/debug-pager.test.js rendered
    // nothing for months and reported "Event log unavailable" while the real
    // fault was a missing dependency, and there was no way to tell from the
    // screen or from a diagnostics bundle. Record the cause.
    //
    // Diagnostics ring ONLY, deliberately not logEvent(): this runs inside the
    // event-feed render, and writing an event from here would both feed the
    // list being rendered and need a new entry in DIAGNOSTIC_KINDS to avoid
    // showing up as ordinary user activity.
    try{
      if(typeof _qDiagPush==="function"){
        _qDiagPush('eventFeedRenderFailed', { error: String((e && e.stack) || (e && e.message) || e).slice(0, 400) });
      }
    }catch(_){}
    const cur=document.getElementById('anEventDetail'); if(!cur) return;
    cur.innerHTML='<div class="k">'+esc(tr('From IndexedDB event log'))+'</div>'+
      '<div class="anNote">'+esc(tr('Event log unavailable. This is usually IndexedDB being blocked (private browsing), but it can also be a rendering fault — the reason is recorded in the diagnostics bundle. History-based charts above are unaffected.'))+'</div>';
  });
}
function anHeatmapHTML(from,to,inten,maxI){
  // 2026-09-18: derive the grid bounds from LOCAL midnight directly. The old
  // two-step (floor to UTC midnight, THEN setHours(0,0,0,0)) landed on the previous
  // local day whenever the window edge's local time-of-day fell in the early-morning
  // band that maps to the prior UTC day — shifting the whole heatmap by one column
  // for every timezone ahead of UTC. The cell lookup below already uses localDayKey.
  // the same cap as the other charts: one event with a wrong, very old date must not build a huge grid
  const start=new Date(Math.max(localDayKey(from),localDayKey(to-AN_FILL_MAX_DAYS*DAY)));
  start.setDate(start.getDate()-((start.getDay()+6)%7)); // week starts Monday: top cell = Mon, bottom = Sun
  const end=new Date(localDayKey(to));
  let cols='', col='', dow=0;
  for(let t=start.getTime(); t<=end.getTime(); t=nextLocalDay(t)){
    const v=inten[localDayKey(t)]||0;
    const title='📅 '+fmtDate(t)+'\n'+(v? trn('🔥 {n} activity', '🔥 {n} activity', v):tr('💤 no activity'));
    col+='<div class="anHeatCell" style="background:'+heatColor(v,maxI)+'" data-tip="'+esc(title)+'"></div>';
    dow++;
    if(dow===7){ cols+='<div class="anHeatCol">'+col+'</div>'; col=''; dow=0; }
  }
  if(col) cols+='<div class="anHeatCol">'+col+'</div>';
  return '<div class="anHeat">'+cols+'</div>';
}

function savePlace(){ _view.tab = TAB; try{ localStorage.setItem(VIEW_KEY, JSON.stringify(_view)); }catch(e){} }
// _scrollWait: the place of this render is still to be restored; list=true: the Activity list is
// not there yet, so the page is short and its position is not the user's.
let _scrollWait=null, _drawnTab=null;
function saveScroll(){ if(!(_scrollWait && _scrollWait.list)) _view.scroll[TAB]=window.scrollY||window.pageYOffset||0; savePlace(); }
// `ready`: promise of content that is still being read (the Activity list).
function restoreScroll(ready){
  const y=_view.scroll[TAB]||0, mine=_scrollWait={list:!!ready};
  // wait a frame so the freshly-rendered content has height
  const go=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(_scrollWait!==mine) return;   // a newer render does it
    _scrollWait=null; window.scrollTo(0,y);
  }));
  if(ready && ready.then) ready.then(go,go); else go();
}
function render(){
  // same screen again: stay where the user is now, the stored place can be 400 ms old
  if(_drawnTab===TAB && !_scrollWait) _view.scroll[TAB]=window.scrollY||window.pageYOffset||0;
  _drawnTab=TAB;
  let ready=null;
  saveFocus();
  // tearing down #view orphans any in-flight drag node; clear all drag state
  // first so a lingering ghost/listeners can't freeze the next screen.
  if(typeof resetDragState==='function') resetDragState();
  renderStats();
  updateHeaderHeightVar();
  const v=document.getElementById('view');
  // Activity: the list is read later, so keep the shown one until then (no jump, the search stays).
  const evOld = TAB==='activity' ? document.getElementById('anEventDetail') : null;
  v.innerHTML = _bootGateBanner() + (TAB==='habits'?viewHabits() : TAB==='dailies'?viewDailies() : TAB==='todos'?viewTodos() : TAB==='analytics'?viewAnalytics() : TAB==='activity'?viewActivity() : viewRewards());
  if(TAB==='analytics') initAnalytics();
  if(TAB==='activity'){
    const evNew = evOld && document.getElementById('anEventDetail');
    if(evNew && evNew!==evOld) evNew.replaceWith(evOld);
    const drawn=evRenderActivity();
    if(!evOld || _scrollWait) ready=drawn;   // the shown list keeps its height, else wait for it
  }
  document.body.classList.toggle('tab-analytics', TAB==='analytics');
  document.body.classList.toggle('bootSyncing', _bootRolloverPending); // D3 todo 11 layer 2
  document.querySelectorAll('nav button').forEach(b=>{ b.classList.toggle('on',b.dataset.tab===TAB); if(b.dataset.tab===TAB) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); });
  if(TAB!=='analytics' && TAB!=='activity') enableDragReorder();
  restoreScroll(ready);
  restoreFocus();
}
// persist scroll continuously (lightweight, debounced)
let _scrollT=null;
window.addEventListener('scroll',()=>{ if(_scrollT)return; _scrollT=setTimeout(()=>{ _scrollT=null; saveScroll(); },400); });
// Mobile PWAs (esp. Android Chrome) can freeze/discard a backgrounded page before a
// tap-triggered localStorage write is committed, reverting to an older snapshot on
// relaunch (e.g. filter re-opens). Force a synchronous flush on the durable
// 'page is going away' signals: visibilitychange->hidden and pagehide.
// 2026-09-19 (round 3, item 15): backgrounding a tab fires BOTH
// visibilitychange(hidden) and pagehide -- that is the normal mobile sequence,
// not an edge case -- so one user action ran flushState twice: two save()
// round trips (each a full JSON.stringify(S) plus a localStorage write and an
// IndexedDB mirror) and two saveScroll() writes.
// Coalesce repeats inside a short window. This cannot lose
// a write: the second call is redundant precisely because the first one
// already flushed the same state microseconds earlier, and a genuinely later
// flush (a real second backgrounding, or a beforeunload after some work) is
// always outside the window. The sibling pair at the bottom of this file fires
// flushSnapshot(), not flushState -- do not conflate the two.
var _lastFlushAt = 0;
var FLUSH_COALESCE_MS = 400;
function flushState(){
  var _t = Date.now();
  if((_t - _lastFlushAt) < FLUSH_COALESCE_MS) return;
  _lastFlushAt = _t;
  if(_scrollT){ clearTimeout(_scrollT); _scrollT=null; }
  saveScroll();
  if(IS_DIRTY) save();   // set from an edit until a snapshot has it
}
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='hidden') flushState(); });
window.addEventListener('pagehide', flushState);
// ---- drag & drop reordering (tasks + rewards), persisted to S ----
let _dragEl=null, _dragList=null;
function enableDragReorder(){
  const cards=document.querySelectorAll('#view .task[draggable="true"]');
  cards.forEach(card=>{
    // --- desktop: native HTML5 drag (mouse only) ---
    card.addEventListener('dragstart',e=>{
      _dragEl=card; _dragList=card.dataset.list; card.classList.add('dragging');
      e.dataTransfer.effectAllowed='move';
      try{ e.dataTransfer.setData('text/plain',card.dataset.id); }catch(_){}
    });
    card.addEventListener('dragend',()=>{ card.classList.remove('dragging'); _dragEl=null; commitOrder(); });
    card.addEventListener('dragover',e=>{
      if(!_dragEl || card===_dragEl || card.dataset.list!==_dragList) return;
      e.preventDefault();
      const r=card.getBoundingClientRect();
      const after=(e.clientY-r.top)/r.height > 0.5;
      card.parentNode.insertBefore(_dragEl, after?card.nextSibling:card);
    });
    // --- touch: pure pointer-based drag with a floating ghost ---
    enableTouchDrag(card);
  });
  if(typeof enableSubtaskDragReorder==='function') enableSubtaskDragReorder();
}
// Touch reordering via Touch Events. Long-press picks the card up; once lifted
// we attach non-passive move/end listeners on the document and preventDefault on
// every move so the browser can NEVER turn the gesture into a page scroll (the
// cause of the earlier freeze). A floating ghost follows the finger and the
// other cards slide out of the way (FLIP animation).
let _tDrag=null, _tTimer=null, _tStartY=0, _tStartX=0, _tGhost=null, _tGrabDY=0,
    _tAutoScroll=null, _tPointerY=0, _tActive=false;
// ---- Inertial (momentum) scrolling for the manual card-scroll path --------
// Cards are touch-action:none, so the browser's native fling/inertia never runs
// when a swipe starts on a card. We replicate it: track finger velocity during
// the manual scroll, then on release coast the page with exponential friction.
let _inertiaRAF=null, _scrollVel=0;            // px/frame at 60fps, sign = scrollBy direction
function stopInertia(){ if(_inertiaRAF){ cancelAnimationFrame(_inertiaRAF); _inertiaRAF=null; } _scrollVel=0; }
function startInertia(v0){
  stopInertia();
  // v0 is px/ms (finger speed). Convert to px/frame and cap so a hard flick
  // doesn't launch absurdly fast. Below threshold, don't bother coasting.
  // Tuned 50% stronger: higher launch multiplier + cap, slower friction = longer coast.
  let v=Math.max(-60,Math.min(60, v0*24));
  if(Math.abs(v)<0.6) return;
  const FRICTION=0.96;                          // per-frame decay (slower = farther coast)
  const step=()=>{
    window.scrollBy(0,-v);                       // same sign convention as manual scroll
    v*=FRICTION;
    if(Math.abs(v)<0.25){ _inertiaRAF=null; _scrollVel=0; return; }
    _inertiaRAF=requestAnimationFrame(step);
  };
  _inertiaRAF=requestAnimationFrame(step);
}
function enableTouchDrag(card){
  // ONE non-passive touchmove listener on the card spans the ENTIRE gesture
  // (press window AND active drag). It calls preventDefault() from the very
  // first move, so the browser's scroll-vs-drag arbitration can NEVER commit to
  // a scroll: our cancel is in force before the browser ever sees a cancelable
  // move it could turn into a scroll. (NOTE: on Chrome Android this still loses
  // if the stationary hold lasts long enough that the browser commits a scroll
  // before LONGPRESS_MS elapses — see the LONGPRESS_MS comment. Keep it small.)
  card.addEventListener('touchstart',e=>{
    if(e.touches.length!==1) return;
    const isCheckTouch = !!e.target.closest('.check') || !!e.target.closest('.subFrac') || !!e.target.closest('.subbox');
    const isSubtaskTouch = !!e.target.closest('.subitem');
    if(_tActive || _tGhost || _tDrag) resetDragState();   // clean slate every gesture
    stopInertia();                                // a new touch always halts coasting
    // Long-press lifts the CARD. Skip it when the touch begins on an interactive
    // control or a subtask, so those own their tap/drag. Scrolling still works
    // from these spots below (touch-action:none means native scroll is off; we drive it).
    const skipCardTimer = isCheckTouch || isSubtaskTouch;
    const t=e.touches[0];
    _tStartX=t.clientX; _tStartY=t.clientY; _tPointerY=t.clientY;
    let _lastY=t.clientY, _decided=false, _isScroll=false;
    let _vLastY=t.clientY, _vLastT=(e.timeStamp||performance.now()), _vel=0;
    clearTimeout(_tTimer);
    if(!skipCardTimer){
      _tTimer=setTimeout(()=>{ if(!_isScroll){ _decided=true; beginTouchDrag(card,t); } },longPressMs());
    }

    const onMove=ev=>{
      // Cancel EVERY move from the first one. Card is touch-action:none, but we
      // still cancel defensively so a stationary hold can never let the browser
      // start its own scroll/callout and flip subsequent moves non-cancelable.
      if(ev.cancelable) ev.preventDefault();
      const tt=ev.touches[0]; if(!tt) return;
      // ABORT: if Chrome committed to a native scroll, moves become non-cancelable.
      // If we're in an active drag and can't cancel, the gesture is lost — clean up
      // immediately so the app doesn't freeze with a stuck ghost card.
      if(_tActive && !ev.cancelable){ endTouchDrag(); return; }
      if(_tActive){                                // ACTIVE DRAG phase
        _tPointerY=tt.clientY;
        moveTouchDrag(tt.clientX,tt.clientY);
        return;
      }
      // PRESS-WINDOW phase (before the long-press fires)
      const dy=tt.clientY-_lastY;
      const totDy=Math.abs(tt.clientY-_tStartY), totDx=Math.abs(tt.clientX-_tStartX);
      // First clear movement before the press fires = a scroll: drive it manually.
      if(!_decided && (totDy>10 || totDx>10)){ _decided=true; _isScroll=true; clearTimeout(_tTimer); _tTimer=null; }
      if(_isScroll){
        if(_tSubActive) return;                    // subtask drag owns this gesture
        window.scrollBy(0,-dy);
        // exponential-moving-average velocity in px/ms (sign matches finger dir)
        const now=(ev.timeStamp||performance.now()), dt=now-_vLastT;
        if(dt>0){ const v=(tt.clientY-_vLastY)/dt; _vel=_vel*0.7+v*0.3; _vLastY=tt.clientY; _vLastT=now; }
      }
      _lastY=tt.clientY;
    };
    // On the card, not on window: a touch ends on the element it began on, also when a
    // render removed that card, and then the event does not reach window.
    const onEnd=()=>{
      clearTimeout(_tTimer); _tTimer=null;
      card.removeEventListener('touchmove',onMove);
      card.removeEventListener('touchend',onEnd);
      card.removeEventListener('touchcancel',onEnd);
      if(_tActive){ endTouchDrag(); }              // finish an active drag (no fling)
      else if(_isScroll && !_tSubActive){ startInertia(_vel); }    // coast after a manual scroll flick
    };
    card.addEventListener('touchmove',onMove,{passive:false});
    card.addEventListener('touchend',onEnd);
    card.addEventListener('touchcancel',onEnd);
  },{passive:false});
}

function beginTouchDrag(card,t){
  _tActive=true; _tDrag=card; _dragList=card.dataset.list;
  const r=card.getBoundingClientRect();
  _tGrabDY=t.clientY-r.top;
  document.documentElement.classList.add('dragging-active');   // lock scroll (html+body)
  // floating clone that tracks the finger
  _tGhost=card.cloneNode(true);
  _tGhost.classList.add('dragGhost'); _tGhost.classList.remove('dragging');
  _tGhost.style.width=r.width+'px';
  _tGhost.style.left=r.left+'px';
  _tGhost.style.top=(t.clientY-_tGrabDY)+'px';
  document.body.appendChild(_tGhost);
  // animate the lift, then leave a dim placeholder gap where the card was
  requestAnimationFrame(()=>{ if(_tGhost) _tGhost.classList.add('lifted'); });
  card.classList.add('dragging');
  card.style.touchAction='none';                 // browser must not scroll from this card now
  buzz(15);
  // NOTE: no document-level touch listeners. The card's own non-passive touchmove
  // listener (bound at touchstart) drives the active drag, so preventDefault has
  // been in force since the first move of the gesture.
  startAutoScroll();
}
function moveTouchDrag(x,y){
  if(_tGhost) _tGhost.style.top=(y-_tGrabDY)+'px';
  const el=document.elementFromPoint(x,y);       // ghost is pointer-events:none
  const over=el && el.closest('.task[draggable="true"]');
  if(over && over!==_tDrag && over!==_tGhost && over.dataset.list===_dragList){
    const rr=over.getBoundingClientRect();
    const after=(y-rr.top)/rr.height > 0.5;
    flipReorder(()=>{ over.parentNode.insertBefore(_tDrag, after?over.nextSibling:over); });
  }
}
// FLIP: record sibling positions, reorder, then animate them from old->new
function flipReorder(mutate){
  const parent=_tDrag.parentNode;
  const sibs=[...parent.querySelectorAll('.task[draggable="true"]')].filter(s=>s!==_tDrag);
  const first=new Map(); sibs.forEach(s=>first.set(s,s.getBoundingClientRect().top));
  mutate();
  sibs.forEach(s=>{
    const last=s.getBoundingClientRect().top, dy=first.get(s)-last;
    if(!dy) return;
    s.style.transition='none'; s.style.transform='translateY('+dy+'px)';
    requestAnimationFrame(()=>{ s.style.transition='transform .18s ease'; s.style.transform=''; });
  });
}
// auto-scroll the page when the ghost is dragged near the top/bottom edge
function startAutoScroll(){
  stopAutoScroll();
  _tAutoScroll=setInterval(()=>{
    if(!_tDrag) return;
    const m=80, vh=window.innerHeight;
    const gx=(_tGhost?_tGhost.getBoundingClientRect().left:0)+5;
    if(_tPointerY<m){ window.scrollBy(0,-Math.ceil((m-_tPointerY)/5)); moveTouchDrag(gx,_tPointerY); }
    else if(_tPointerY>vh-m){ window.scrollBy(0,Math.ceil((_tPointerY-(vh-m))/5)); moveTouchDrag(gx,_tPointerY); }
  },16);
}
function stopAutoScroll(){ if(_tAutoScroll){ clearInterval(_tAutoScroll); _tAutoScroll=null; } }
// Remove every listener/class/timer and clear all drag globals. Idempotent and
// safe to call at any time (gesture end, interruption, or before a new gesture).
function resetDragState(){
  clearTimeout(_tTimer); _tTimer=null;
  stopAutoScroll();
  document.documentElement.classList.remove('dragging-active');
  if(_tGhost){ _tGhost.remove(); _tGhost=null; }
  if(_tDrag){ _tDrag.style.touchAction=''; _tDrag.classList.remove('dragging'); _tDrag=null; }
  _tActive=false;
  _dragEl=null; _dragSubEl=null; // a removed card gets no dragend
  if(typeof resetSubDragState==='function') resetSubDragState();
  if(typeof resetEditDragState==='function') resetEditDragState();
}
function endTouchDrag(){
  if(!_tActive && !_tDrag){ resetDragState(); return; }  // nothing in flight
  const dropTarget=_tDrag, ghost=_tGhost;
  // detach listeners + clear globals FIRST so the next gesture is never blocked,
  // even though we still animate the ghost snap below using local references.
  _tGhost=null;                                   // hand the ghost to the animation
  if(dropTarget) { try{ commitOrder(); }catch(e){ console.error(e); } }
  resetDragState();                               // clears _tActive/_tDrag/classes/listeners
  // animate the (now-detached) ghost snapping into the card's final slot
  if(ghost && dropTarget){
    const r=dropTarget.getBoundingClientRect();
    ghost.classList.remove('lifted');
    ghost.style.transition='left .16s ease, top .16s ease, transform .16s ease';
    ghost.style.left=r.left+'px'; ghost.style.top=r.top+'px'; ghost.style.transform='scale(1)';
    setTimeout(()=>{ ghost.remove(); },170);
  } else if(ghost){ ghost.remove(); }
}

// ---- Subtask Drag & Drop Reordering (Main View) ----
let _dragSubEl = null, _dragSubTaskId = null;
let _tSubDrag = null, _tSubGhost = null, _tSubGrabDY = 0, _tSubActive = false, _tSubTimer = null;

function enableSubtaskDragReorder(){
  const subitems = document.querySelectorAll('#view .subitem');
  subitems.forEach(subitem => {
    // --- Desktop: HTML5 Drag & Drop ---
    subitem.addEventListener('dragstart', e => {
      _dragSubEl = subitem;
      _dragSubTaskId = subitem.dataset.taskId;
      subitem.classList.add('dragging-sub');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', subitem.dataset.idx); } catch (_) {}
      e.stopPropagation(); // Prevent parent task card from dragging
    });

    subitem.addEventListener('dragend', e => {
      subitem.classList.remove('dragging-sub');
      _dragSubEl = null;
      commitSubOrder(_dragSubTaskId);
      e.stopPropagation();
    });

    subitem.addEventListener('dragover', e => {
      if (!_dragSubEl || subitem === _dragSubEl || subitem.dataset.taskId !== _dragSubTaskId) return;
      e.preventDefault();
      e.stopPropagation();
      const r = subitem.getBoundingClientRect();
      const after = (e.clientY - r.top) / r.height > 0.5;
      subitem.parentNode.insertBefore(_dragSubEl, after ? subitem.nextSibling : subitem);
    });

    // --- Mobile/Touch Drag & Drop with long-press ---
    enableSubTouchDrag(subitem);
  });
}

function enableSubTouchDrag(subitem) {
  subitem.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    if (e.target.closest('.subbox')) return; // Checkbox click is immediate, don't drag
    
    if (_tSubActive || _tSubGhost || _tSubDrag) resetSubDragState();
    
    const t = e.touches[0];
    const startX = t.clientX, startY = t.clientY;
    let isScroll = false, decided = false;
    
    clearTimeout(_tSubTimer);
    _tSubTimer = setTimeout(() => {
      if (!isScroll) {
        decided = true;
        beginSubTouchDrag(subitem, t);
      }
    }, longPressMs());

    const onMove = ev => {
      if (ev.cancelable) ev.preventDefault();
      const tt = ev.touches[0];
      if (!tt) return;
      
      if (_tSubActive) {
        if (_tSubGhost) {
          _tSubGhost.style.top = (tt.clientY - _tSubGrabDY) + 'px';
        }
        
        const el = document.elementFromPoint(tt.clientX, tt.clientY);
        const over = el && el.closest('.subitem');
        if (over && over !== _tSubDrag && over !== _tSubGhost && over.dataset.taskId === _dragSubTaskId) {
          const rr = over.getBoundingClientRect();
          const after = (tt.clientY - rr.top) / rr.height > 0.5;
          over.parentNode.insertBefore(_tSubDrag, after ? over.nextSibling : over);
        }
        return;
      }
      
      // Before drag fires: check for drag-vs-scroll decision
      const dx = Math.abs(tt.clientX - startX);
      const dy = Math.abs(tt.clientY - startY);
      if (!decided && (dx > 8 || dy > 8)) {
        decided = true;
        isScroll = true;
        clearTimeout(_tSubTimer);
        _tSubTimer = null;
      }
    };

    const onEnd = () => {
      clearTimeout(_tSubTimer);
      _tSubTimer = null;
      subitem.removeEventListener('touchmove', onMove);
      subitem.removeEventListener('touchend', onEnd);
      subitem.removeEventListener('touchcancel', onEnd);
      
      if (_tSubActive) {
        commitSubOrder(_dragSubTaskId);
        resetSubDragState();
      }
    };

    subitem.addEventListener('touchmove', onMove, { passive: false });
    subitem.addEventListener('touchend', onEnd);
    subitem.addEventListener('touchcancel', onEnd);
  }, { passive: false });
}

function beginSubTouchDrag(subitem, t) {
  _tSubActive = true;
  _tSubDrag = subitem;
  _dragSubTaskId = subitem.dataset.taskId;
  
  const r = subitem.getBoundingClientRect();
  _tSubGrabDY = t.clientY - r.top;
  
  document.documentElement.classList.add('dragging-active');
  
  _tSubGhost = subitem.cloneNode(true);
  _tSubGhost.classList.add('dragGhost');
  _tSubGhost.classList.add('subitem');
  _tSubGhost.style.width = r.width + 'px';
  _tSubGhost.style.left = r.left + 'px';
  _tSubGhost.style.top = (t.clientY - _tSubGrabDY) + 'px';
  document.body.appendChild(_tSubGhost);
  
  subitem.classList.add('dragging-sub');
  subitem.style.touchAction = 'none';
  
  if (typeof buzz === 'function') buzz(15);
}

function resetSubDragState() {
  clearTimeout(_tSubTimer); _tSubTimer = null;
  document.documentElement.classList.remove('dragging-active');
  if (_tSubGhost) { _tSubGhost.remove(); _tSubGhost = null; }
  if (_tSubDrag) {
    _tSubDrag.style.touchAction = '';
    _tSubDrag.classList.remove('dragging-sub');
    _tSubDrag = null;
  }
  _tSubActive = false;
}

function commitSubOrder(taskId) {
  if (!taskId) return;
  const task = S.tasks.find(x => x.id === taskId);
  if (!task || !task.checklist) return;
  
  // Find all subitems in the DOM for this specific task
  const currentSubitems = [...document.querySelectorAll('#view .subitem[data-task-id="' + taskId + '"]')];
  if (!currentSubitems.length) return;
  
  const newChecklist = [], taken = new Set();
  currentSubitems.forEach(subitem => {
    const idx = parseInt(subitem.dataset.idx, 10);
    if (task.checklist[idx] && !taken.has(idx)) {
      taken.add(idx);
      newChecklist.push(task.checklist[idx]);
    }
  });
  // The rows on screen are not this checklist (a sync changed it): no order to store,
  // and writing only the rows found would delete the others.
  if (newChecklist.length !== task.checklist.length) { render(); return; }
  if (newChecklist.every((c, i) => c === task.checklist[i])) return; // dropped where it was: nothing to store
  
  task.checklist = newChecklist;
  task.updatedAt = now();
  
  // Save, bump version, and re-render
  save();
  render();
}

// ---- Checklist Drag & Drop Reordering (Edit Dialog) ----
let _dragEditEl = null;
let _tEditDrag = null, _tEditGhost = null, _tEditGrabDY = 0, _tEditActive = false;

function enableEditChecklistDragReorder(){
  const cis = document.querySelectorAll('#eCheck .ci');
  cis.forEach(ci => {
    const handle = ci.querySelector('.ci-drag-handle');
    if (handle) {
      handle.addEventListener('mousedown', () => {
        ci.setAttribute('draggable', 'true');
      });
      handle.addEventListener('mouseup', () => {
        ci.setAttribute('draggable', 'false');
      });
    }

    // --- Desktop: HTML5 Drag & Drop ---
    ci.addEventListener('dragstart', e => {
      _dragEditEl = ci;
      ci.classList.add('dragging-ci');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', ''); } catch (_) {}
    });

    ci.addEventListener('dragend', () => {
      ci.classList.remove('dragging-ci');
      ci.setAttribute('draggable', 'false');
      _dragEditEl = null;
      commitEditChecklistOrder();
    });

    ci.addEventListener('dragover', e => {
      if (!_dragEditEl || ci === _dragEditEl) return;
      e.preventDefault();
      const r = ci.getBoundingClientRect();
      const after = (e.clientY - r.top) / r.height > 0.5;
      ci.parentNode.insertBefore(_dragEditEl, after ? ci.nextSibling : ci);
    });

    // --- Mobile/Touch ---
    if (handle) {
      handle.addEventListener('touchstart', e => {
        if (e.touches.length !== 1) return;
        if (_tEditActive || _tEditGhost || _tEditDrag) resetEditDragState();
        
        const t = e.touches[0];
        _tEditActive = true;
        _tEditDrag = ci;
        
        const r = ci.getBoundingClientRect();
        _tEditGrabDY = t.clientY - r.top;
        
        document.documentElement.classList.add('dragging-active');

        // Create ghost clone of the .ci row
        _tEditGhost = ci.cloneNode(true);
        const originalInput = ci.querySelector('input[type="text"]');
        const ghostInput = _tEditGhost.querySelector('input[type="text"]');
        if(originalInput && ghostInput){ ghostInput.value = originalInput.value; }
        _tEditGhost.classList.add('dragGhost');
        _tEditGhost.classList.add('ci');
        _tEditGhost.style.width = r.width + 'px';
        _tEditGhost.style.left = r.left + 'px';
        _tEditGhost.style.top = (t.clientY - _tEditGrabDY) + 'px';
        document.body.appendChild(_tEditGhost);
        
        ci.classList.add('dragging-ci');
        ci.style.touchAction = 'none';
        
        if (typeof buzz === 'function') buzz(15);
        
        const onMove = ev => {
          if (ev.cancelable) ev.preventDefault();
          const tt = ev.touches[0];
          if (!tt) return;
          
          if (_tEditGhost) {
            _tEditGhost.style.top = (tt.clientY - _tEditGrabDY) + 'px';
          }
          
          const el = document.elementFromPoint(tt.clientX, tt.clientY);
          const over = el && el.closest('#eCheck .ci');
          if (over && over !== _tEditDrag && over !== _tEditGhost) {
            const rr = over.getBoundingClientRect();
            const after = (tt.clientY - rr.top) / rr.height > 0.5;
            
            // Reorder in DOM
            over.parentNode.insertBefore(_tEditDrag, after ? over.nextSibling : over);
          }
        };
        
        const onEnd = () => {
          handle.removeEventListener('touchmove', onMove);
          handle.removeEventListener('touchend', onEnd);
          handle.removeEventListener('touchcancel', onEnd);
          
          if (_tEditActive) {
            commitEditChecklistOrder();
            resetEditDragState();
          }
        };
        
        handle.addEventListener('touchmove', onMove, { passive: false });
        handle.addEventListener('touchend', onEnd);
        handle.addEventListener('touchcancel', onEnd);
      }, { passive: true });
    }
  });
}

function commitEditChecklistOrder(){
  const currentCis = [...document.querySelectorAll('#eCheck .ci')];
  const newChecklist = [];
  currentCis.forEach(ci => {
    const idx = parseInt(ci.dataset.idx, 10);
    const inp = ci.querySelector('input[type=text]');
    if (EDIT.checklist[idx]) {
      const item = EDIT.checklist[idx];
      item.text = inp ? inp.value : item.text;
      newChecklist.push(item);
    }
  });

  EDIT.checklist = newChecklist;
  drawSheet();
}

function resetEditDragState() {
  document.documentElement.classList.remove('dragging-active');
  if (_tEditGhost) { _tEditGhost.remove(); _tEditGhost = null; }
  if (_tEditDrag) {
    _tEditDrag.style.touchAction = '';
    _tEditDrag.classList.remove('dragging-ci');
    _tEditDrag = null;
  }
  _tEditActive = false;
}

// read the DOM order back into S.tasks / S.rewards
function commitOrder(){
  const cards=[...document.querySelectorAll('#view .task[draggable="true"]')];
  if(!cards.length) return;
  const list=cards[0].dataset.list;
  const order=[...new Set(cards.map(c=>c.dataset.id))]; // two cards with one id must not store the record twice
  if(list==='rewards'){
    // 2026-09-18 (round 2): in-place permutation of the VISIBLE rows only, the same
    // shape the task branch below was given. `sort((a,b)=>order.indexOf(a.id)-...)`
    // gives every reward missing from `order` an index of -1, which sorts it ahead
    // of everything on screen — so dragging one reward while the Rewards search box
    // was active silently hoisted every hidden reward to the top and persisted it.
    // dragOK('reward') only disables dragging for an active SORT, not for a search.
    const orderSet = new Set(order);
    const moved = order.map(id => S.rewards.find(r => r && r.id === id)).filter(Boolean);
    let mi = 0;
    S.rewards = S.rewards.map(r => (r && orderSet.has(r.id)) ? (moved[mi++] || r) : r);
  } else {
    // Reorder ONLY the same-type tasks that are actually on screen, in place.
    // 2026-09-18: the old rebuild was `S.tasks = others.concat(sameType)`, where
    // sameType came solely from the rendered cards. Every same-type task hidden
    // by the active filter/search/tag filter was in neither list and was DELETED
    // — reachable on defaults (the To-Dos tab hides completed items, so one drag
    // erased them all). Now hidden tasks keep their slots and only the visible
    // slots are permuted. Regression test: tests/commit-order-hidden.test.js.
    const typeOfTab = TAB==='habits'?'habit':TAB==='dailies'?'daily':'todo';
    const orderSet = new Set(order);
    const moved = order.map(id=>S.tasks.find(t=>t.id===id))
                       .filter(t=>t && t.type===typeOfTab);
    let _mi = 0;
    S.tasks = S.tasks.map(t=>{
      if(t.type!==typeOfTab || !orderSet.has(t.id)) return t; // hidden or other type — untouched
      return moved[_mi++] || t;
    });
  }
  save();
}
// ---- shared tooltip + data-point selection (heatmap + charts) ----
// data-tip uses "\n"-separated lines; first line is the bold title.
let _tipTimer=null, _tipEl=null, _selEl=null;
function tipEl(){
  if(!_tipEl){ _tipEl=document.createElement('div'); _tipEl.id='hoverTip';
    _tipEl.className='hoverTip';
    document.body.appendChild(_tipEl); }
  return _tipEl;
}
function tipDelayMs(){ const d=(S.prefs&&S.prefs.tipDelay); return Math.max(0,(d==null?0:+d))*1000; }
// build pretty multi-line HTML from a "\n"-separated data-tip string
function tipHTML(text){
  const lines=String(text||'').split('\n').filter(l=>l.length);
  if(!lines.length) return '';
  let h='<div class="ttTitle">'+esc(lines[0])+'</div>';
  if(lines.length>1) h+='<div class="ttBody">'+lines.slice(1).map(esc).join('<br>')+'</div>';
  return h;
}
// show tip near (x,y). above=true puts it above the point (used on touch so a
// finger doesn't cover it); we clamp to viewport so it never clips off-screen.
function showTip(text,x,y,above){
  const t=tipEl(); t.innerHTML=tipHTML(text); t.style.display='block';
  // measure then position
  const tw=t.offsetWidth, th=t.offsetHeight, vw=window.innerWidth, vh=window.innerHeight;
  let left=above? x-tw/2 : x+14;            // centered above finger, else to the right
  let top =above? y-th-18 : y+14;           // 18px clearance above the touch point
  if(above && top<6){ top=y+22; }           // not enough room above -> drop below finger
  left=Math.max(6,Math.min(left,vw-tw-6));
  top =Math.max(6,Math.min(top, vh-th-6));
  t.style.left=left+'px'; t.style.top=top+'px';
}
function hideTip(){ clearTimeout(_tipTimer); if(_tipEl)_tipEl.style.display='none'; }
// selection: pin the tooltip to a chosen element and highlight it
function clearSelVisuals(){
  // remove any SVG marker + per-svg selection state
  document.querySelectorAll('.spkMarker').forEach(m=>m.remove());
  document.querySelectorAll('svg.hasSel').forEach(s=>s.classList.remove('hasSel'));
  document.querySelectorAll('rect.bar.sel').forEach(b=>b.classList.remove('sel'));
}
function clearSel(){ if(_selEl){ _selEl.classList.remove('sel'); _selEl=null; } clearSelVisuals(); hideTip(); }
function selectEl(el,touch){
  if(_selEl===el){ clearSel(); return; }      // tapping the same one toggles off
  if(_selEl) _selEl.classList.remove('sel');
  clearSelVisuals();
  _selEl=el; el.classList.add('sel');
  let mark=el;   // the tip stands at the point, not at the full-height column around it
  const svg=el.ownerSVGElement;
  if(svg){
    svg.classList.add('hasSel');
    if(el.classList.contains('spkHit')){
      // draw a crisp visible ring at the point
      const cx=el.getAttribute('cx'), cy=el.getAttribute('cy');
      const ns='http://www.w3.org/2000/svg';
      const ring=document.createElementNS(ns,'circle');
      ring.setAttribute('class','spkMarker');
      ring.setAttribute('cx',cx); ring.setAttribute('cy',cy); ring.setAttribute('r','4');
      ring.setAttribute('fill','#fff'); ring.setAttribute('stroke','var(--accent)'); ring.setAttribute('stroke-width','2');
      ring.setAttribute('vector-effect','non-scaling-stroke');
      svg.appendChild(ring); mark=ring;
    } else if(el.classList.contains('barHit')){
      // highlight the matching visible bar (same index)
      const bar=svg.querySelector('.bar[data-i="'+el.dataset.i+'"]');
      if(bar) bar.classList.add('sel');
    }
  }
  const r=mark.getBoundingClientRect();
  // anchor tooltip above the datum (touch) / beside it (mouse)
  showTip(el.dataset.tip, r.left+r.width/2, touch? r.top : r.top+r.height/2, true);
}
// dismiss selection when tapping/clicking outside any tracked datum
function bindGlobalDismiss(){
  if(window.__tipDismissBound) return; window.__tipDismissBound=true;
  const off=e=>{ if(_selEl && !e.target.closest('[data-tip]')) clearSel(); };
  document.addEventListener('click',off);
  document.addEventListener('touchstart',off,{passive:true});
}
// bind tooltips + selection to any elements matching selector that carry data-tip
function bindTips(selector){
  bindGlobalDismiss();
  document.querySelectorAll(selector+'[data-tip]').forEach(el=>{
    // mouse hover = transient preview (only when nothing is pinned)
    const hover=e=>{ if(_selEl) return; clearTimeout(_tipTimer);
      const x=e.clientX, y=e.clientY, delay=tipDelayMs();
      if(delay<=0) showTip(el.dataset.tip,x,y,false);
      else _tipTimer=setTimeout(()=>{ if(!_selEl) showTip(el.dataset.tip,x,y,false); },delay);
    };
    el.addEventListener('mouseenter',hover);
    el.addEventListener('mousemove',hover);
    el.addEventListener('mouseleave',()=>{ if(!_selEl) hideTip(); });
    // mouse click = pin/select
    el.addEventListener('click',e=>{ e.stopPropagation(); selectEl(el,false); });
    // touch: tap selects & pins (above finger); also support sliding to preview
    el.addEventListener('touchstart',e=>{
      const t=e.touches&&e.touches[0]; if(!t)return;
      e.preventDefault();
      const u=document.elementFromPoint(t.clientX,t.clientY);
      const target=(u&&u.closest)? u.closest(selector+'[data-tip]') : el;
      selectEl(target||el,true);
    },{passive:false});
    el.addEventListener('touchmove',e=>{
      const t=e.touches&&e.touches[0]; if(!t)return; e.preventDefault();
      const u=document.elementFromPoint(t.clientX,t.clientY);
      const target=(u&&u.closest)? u.closest(selector+'[data-tip]') : null;
      if(target && target!==_selEl) selectEl(target,true);
    },{passive:false});
  });
}
// Heatmap cells: tap selects & pins a tooltip, but we must NOT capture touchmove
// (no preventDefault) so the browser can natively pan the .anHeat container
// horizontally. The slide-to-preview behavior from bindTips() would kill scrolling.
function bindHeatTooltips(within){
  bindGlobalDismiss();
  document.querySelectorAll((within||'')+'.anHeatCell[data-tip]').forEach(el=>{
    const hover=e=>{ if(_selEl) return; clearTimeout(_tipTimer);
      const x=e.clientX, y=e.clientY, delay=tipDelayMs();
      if(delay<=0) showTip(el.dataset.tip,x,y,false);
      else _tipTimer=setTimeout(()=>{ if(!_selEl) showTip(el.dataset.tip,x,y,false); },delay);
    };
    el.addEventListener('mouseenter',hover);
    el.addEventListener('mousemove',hover);
    el.addEventListener('mouseleave',()=>{ if(!_selEl) hideTip(); });
    // a tap ends in a click as well, and a drag (native pan-x scroll) does not: one handler for
    // finger and mouse. A second one on touchend pinned the tip and the click took it away again.
    el.addEventListener('click',e=>{ e.stopPropagation(); selectEl(el, e.pointerType==='touch'); });
  });
}
function toggle(id, ev){
  if(bootGateBlocksInput()){ toast(tr('Syncing…')); return; } // D3 todo 11: MUST stay the first statement
  const t=S.tasks.find(x=>x.id===id); if(!t)return;
  if(t.type==='daily' && tapStartsNewDay()) return;
  if(t.type==='daily'){
    if(t.done){ uncompleteDaily(t); return; }
    if(!isDailyDueToday(t)){ const nd=nextDueWeekday(t); toast(tr('Not due until {day}', {day: ({Sun:tr('day|Sun'), Mon:tr('day|Mon'), Tue:tr('day|Tue'), Wed:tr('day|Wed'), Thu:tr('day|Thu'), Fri:tr('day|Fri'), Sat:tr('day|Sat'), Never:tr('Never')})[nd] || nd})); return; }
    completeTask(t, ev);
  }
  else if(t.type==='todo'){ t.done? uncompleteTodo(t) : completeTask(t, ev); }
  else { completeTask(t, ev); }
}
function openEdit(id,type){
  const t = id? S.tasks.find(x=>x.id===id)
    : {id:null,type:type||'todo',title:'',notes:'',difficulty:'easy',value:0,done:false,
       checklist:[],repeat:[true,true,true,true,true,true,true],up:true,down:true,resetFreq:'daily',tags:[]};
  // 2026-09-18: a card can be tapped after a background sync merge tombstoned its
  // task but before the next render(). find() then returns undefined and
  // JSON.parse(JSON.stringify(undefined)) throws a SyntaxError, so the sheet never
  // opens and nothing tells the user why. Fail visibly instead.
  if(id && !t){ toast(tr('That task no longer exists')); render(); return; }
  EDIT = JSON.parse(JSON.stringify(t));
  // 2026-09-18 (round 2): keep a pristine copy of what the record looked like when
  // the sheet opened. saveTask() used to do `S.tasks[idx]=EDIT`, writing this whole
  // stale clone back over the live record and stamping it updatedAt=now(), so
  // anything a background sync merged into the task while the sheet was open --
  // a peer's new subtask, a streak, a completion -- was erased AND won every
  // downstream merge. Worse, a subtask present in base and remote but now missing
  // locally reads to mergeChecklist as a local deletion, so it is deleted fleet-wide.
  // With this baseline, saveTask writes back only the fields the sheet changed.
  EDIT_BASE = JSON.parse(JSON.stringify(t));
  // 2026-09-23: Enter in this sheet saves & closes (onSheetKeydown below).
  // Wired here, not inside drawSheet(), because the test harnesses run
  // drawSheet() in a bare Function factory that lacks that identifier --
  // while #sheet.onkeydown survives drawSheet's innerHTML swaps.
  document.getElementById('sheet').onkeydown = onSheetKeydown;
  const hasRem = EDIT.reminders && EDIT.reminders[0] && EDIT.reminders[0].enabled;
  EDIT._reminderEnabled = hasRem;
  if (hasRem) {
    EDIT._tempReminderTime = EDIT.reminders[0].time;
    EDIT._tempReminderDate = EDIT.reminders[0].date || new Date().getFullYear() + '-' + String(new Date().getMonth()+1).padStart(2,'0') + '-' + String(new Date().getDate()).padStart(2,'0');
    EDIT._tempReminderDays = EDIT.reminders[0].days || [true,true,true,true,true,true,true];
  } else {
    EDIT._tempReminderTime = "09:00";
    // the next 09:00: today, or tomorrow once it has come (same rule: ReminderEditorRules.draftFrom)
    const _next = new Date();
    if (_next.getHours() >= 9) _next.setDate(_next.getDate() + 1);
    EDIT._tempReminderDate = _next.getFullYear() + '-' + String(_next.getMonth()+1).padStart(2,'0') + '-' + String(_next.getDate()).padStart(2,'0');
    EDIT._tempReminderDays = [true,true,true,true,true,true,true];
  }
  drawSheet();
  EDIT_OPENED = JSON.stringify(EDIT); // for sheetDirty()
  document.getElementById('scrim').classList.add('show');
  // 2026-09-23 (edit-title-autofocus): land focus + full selection on Title so a
  // freshly opened sheet is typable at once -- the first keystroke replaces the
  // old title, and a tap still drops the caret for a partial edit. Deliberately
  // synchronous and after the scrim gets .show: iOS only raises the keyboard for
  // focus() inside the opening gesture's stack (never for setTimeout/rAF), and a
  // focus before .show would target a display:none subtree and be dropped.
  const titleInput = document.getElementById('eTitle');
  if (titleInput) {
    titleInput.focus();
    if (typeof titleInput.select === 'function') titleInput.select();
  }
}
function drawReminderEditor(t) {
  // narrow weekday names of the chosen language, from Sunday 2023-01-01: S M T W T F S in English
  const dayLabels = [1,2,3,4,5,6,7].map(d => new Date(Date.UTC(2023,0,d)).toLocaleDateString(appLang(), {weekday:'narrow', timeZone:'UTC'}).toUpperCase());
  const hasRem = t._reminderEnabled;
  let h = '<label>'+esc(tr('Reminder'))+'</label>';
  h += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">';
  h += '<input type="checkbox" id="eReminderEnabled" ' + (hasRem ? 'checked' : '') + ' onclick="EDIT._reminderEnabled=this.checked;drawSheet()" style="width:auto;margin:0;cursor:pointer">';
  h += '<label for="eReminderEnabled" style="margin:0;cursor:pointer;font-weight:normal">'+esc(tr('Enable notification reminder'))+'</label>';
  h += '</div>';
  
  if (hasRem) {
    h += '<div id="eReminderControls" style="border:1px solid var(--line);border-radius:8px;padding:10px;background:var(--panel);margin-bottom:12px">';
    
    // Time picker
    h += '<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">';
    h += '<label style="margin:0;white-space:nowrap;font-size:12px;width:60px">'+esc(tr('Time'))+'</label>';
    h += '<input type="time" id="eReminderTime" value="' + esc(String(t._tempReminderTime || '09:00')) + '" onchange="EDIT._tempReminderTime=this.value" style="margin:0;flex:1">';
    h += '</div>';
    
    if (t.type === 'todo') {
      // Date picker for to-dos
      h += '<div style="display:flex;gap:12px;align-items:center">';
      h += '<label style="margin:0;white-space:nowrap;font-size:12px;width:60px">'+esc(tr('Date'))+'</label>';
      h += '<input type="date" id="eReminderDate" value="' + esc(String(t._tempReminderDate || '')) + '" onchange="EDIT._tempReminderDate=this.value" style="margin:0;flex:1">';
      h += '</div>';
    } else if (t.type === 'habit') {
      // Day selector for habits
      h += '<label style="margin:0 0 6px 0;font-size:12px">'+esc(tr('Repeat reminder on'))+'</label>';
      h += '<div class="days" id="eReminderDays" style="margin-top:4px">';
      h += dayLabels.map((d, i) => {
        const active = t._tempReminderDays && t._tempReminderDays[i];
        return '<button type="button" style="border:1px solid var(--line);border-radius:8px;background:' + (active ? 'var(--panel2)' : 'var(--panel)') + ';color:var(--ink);cursor:pointer;padding:6px;font-size:11px" onclick="EDIT._tempReminderDays[' + i + ']=!EDIT._tempReminderDays[' + i + '];drawSheet()">' + d + '</button>';
      }).join('');
      h += '</div>';
    } else if (t.type === 'daily') {
      // Display info for dailies
      // (t.repeat||[]) — same missing-array case as the Repeat-on grid below
      const activeDays = (t.repeat||[]).map((r, i) => r ? dayLabels[i] : '').filter(Boolean).join(', ');
      h += '<div class="small" style="margin-top:6px;color:var(--muted)">' + esc(tr("Reminder repeats on daily's repeat schedule: {days}")).replace('{days}', () => '<b>' + esc(activeDays || tr('Never')) + '</b>') + '</div>';
    }
    
    h += '</div>';
  }
  return h;
}


/* BEGIN_ATTACH_HELPERS */
// CR-KT-015: image attachments on tasks. Metadata (task.attachments = [{id, sha, mime,
// w, h, bytes, addedAt}], max 5, immutable items, key OMITTED when empty) syncs inside
// state.json; the JPEG bytes live in a local IndexedDB store (db "questa-att", NOT the
// main db, so no IDB_VERSION bump) and in Dropbox /attachments/<sha>.jpg + <sha>_t.jpg.
// Deleting a task or an image never deletes a blob (orphan sweep is deferred).
const ATT_MAX = 5;
const ATT_FULL_EDGE = 1600, ATT_THUMB_EDGE = 256;
let ATT_ADDING = null;    // the EDIT that pictures are being added to
const ATT_URLS = {};      // blob key -> object URL (memory only)
const ATT_INFLIGHT = {};  // blob key -> Promise (de-duplicates downloads)
const ATT_MISS = {};      // blob key -> last failed attempt (ms), 60 s cool-down
let _attDbP = null;
// Pure: scale (w,h) so the long edge is at most maxEdge. Never upscales.
function attFitSize(w, h, maxEdge){
  w = Number(w); h = Number(h);
  if(!(w > 0 && h > 0) || !(maxEdge > 0)) return {w:0, h:0};
  const m = Math.max(w, h);
  if(m <= maxEdge) return {w:Math.round(w), h:Math.round(h)};
  const s = maxEdge / m;
  return {w:Math.max(1, Math.round(w * s)), h:Math.max(1, Math.round(h * s))};
}
// Pure: what saveTask() should write for task.attachments. Applies the USER's delta
// (ids added / removed relative to the sheet's open-time baseline) onto the LIVE list,
// so an image a background sync merged in while the sheet was open is not lost.
function attReconcileSave(baseArr, editArr, liveArr){
  const ids = function(a){ return new Set((Array.isArray(a) ? a : []).filter(function(x){ return x && x.id != null; }).map(function(x){ return x.id; })); };
  const baseIds = ids(baseArr), editIds = ids(editArr);
  const live = (Array.isArray(liveArr) ? liveArr : []).filter(function(x){ return x && x.id != null; });
  const removed = new Set(); baseIds.forEach(function(id){ if(!editIds.has(id)) removed.add(id); });
  const out = live.filter(function(x){ return !removed.has(x.id); });
  const have = new Set(out.map(function(x){ return x.id; }));
  (Array.isArray(editArr) ? editArr : []).forEach(function(x){
    if(x && x.id != null && !baseIds.has(x.id) && !have.has(x.id)){ out.push(x); have.add(x.id); }
  });
  return out;
}
// Pure: how many images the user added / removed in the sheet (by id), for the
// Activity log 'edit' event ({field:'attachments', added, removed}).
function attUserDelta(baseArr, editArr){
  const ids = function(a){ return new Set((Array.isArray(a) ? a : []).filter(function(x){ return x && x.id != null; }).map(function(x){ return x.id; })); };
  const b = ids(baseArr), e = ids(editArr);
  let added = 0, removed = 0;
  e.forEach(function(id){ if(!b.has(id)) added++; });
  b.forEach(function(id){ if(!e.has(id)) removed++; });
  return {added: added, removed: removed};
}
function attList(t){ return (t && Array.isArray(t.attachments)) ? t.attachments.filter(function(a){ return a && typeof a.sha === 'string' && a.sha; }) : []; }
function attDb(){
  if(_attDbP) return _attDbP;
  _attDbP = new Promise(function(resolve, reject){
    let req; try{ req = indexedDB.open('questa-att', 1); }catch(e){ reject(e); return; }
    req.onupgradeneeded = function(){ req.result.createObjectStore('blobs', {keyPath:'key'}); };
    req.onsuccess = function(){ resolve(req.result); };
    req.onerror = function(){ reject(req.error); };
  });
  _attDbP.catch(function(){ _attDbP = null; });
  return _attDbP;
}
function attTx(mode, fn){
  return attDb().then(function(db){ return new Promise(function(resolve, reject){
    const tx = db.transaction('blobs', mode); let out;
    tx.oncomplete = function(){ resolve(out); }; tx.onerror = tx.onabort = function(){ reject(tx.error); };
    out = fn(tx.objectStore('blobs'));
  }); });
}
function attGet(key){
  return attDb().then(function(db){ return new Promise(function(resolve, reject){
    const rq = db.transaction('blobs', 'readonly').objectStore('blobs').get(key);
    rq.onsuccess = function(){ resolve(rq.result || null); }; rq.onerror = function(){ reject(rq.error); };
  }); });
}
function attPut(key, blob, pending){ return attTx('readwrite', function(st){ st.put({key:key, blob:blob, pending:!!pending}); }); }
// Called by sync.js before the state upload: [{sha, kind:'full'|'thumb', blob}] for blobs not yet uploaded.
async function attPendingForShas(shas){
  const out = [];
  for(const sha of shas){
    for(const kind of ['full', 'thumb']){
      let rec = null; try{ rec = await attGet(kind === 'thumb' ? sha + '_t' : sha); }catch(e){}
      if(rec && rec.pending && rec.blob) out.push({sha:sha, kind:kind, blob:rec.blob});
    }
  }
  return out;
}
async function attMarkUploaded(sha, kind){
  const key = kind === 'thumb' ? sha + '_t' : sha;
  const rec = await attGet(key);
  if(rec){ rec.pending = false; await attPut(key, rec.blob, false); }
}
// Another Dropbox account has none of the pictures: all of them wait for the upload again.
function attRequeueAll(){
  return attTx('readwrite', function(st){
    st.openCursor().onsuccess = function(e){
      const c = e.target.result; if(!c) return;
      if(!c.value.pending) c.update(Object.assign(c.value, {pending:true}));
      c.continue();
    };
  });
}
async function attSha256Hex(blob){
  const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(d)).map(function(b){ return b.toString(16).padStart(2, '0'); }).join('');
}
function attEncode(bmp, size, quality){
  const c = document.createElement('canvas'); c.width = size.w; c.height = size.h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size.w, size.h); // JPEG has no alpha
  ctx.drawImage(bmp, 0, 0, size.w, size.h);
  return new Promise(function(resolve, reject){
    c.toBlob(function(b){ b ? resolve(b) : reject(new Error('encode failed')); }, 'image/jpeg', quality);
  });
}
// The canvas re-encode drops EXIF (and with it GPS). Orientation is baked in first.
async function attProcessFile(file){
  const bmp = await createImageBitmap(file, {imageOrientation:'from-image'});
  try{
    const full = attFitSize(bmp.width, bmp.height, ATT_FULL_EDGE);
    const th = attFitSize(bmp.width, bmp.height, ATT_THUMB_EDGE);
    const fullBlob = await attEncode(bmp, full, 0.8);
    const thumbBlob = await attEncode(bmp, th, 0.7);
    return {sha: await attSha256Hex(fullBlob), w:full.w, h:full.h, bytes:fullBlob.size, fullBlob:fullBlob, thumbBlob:thumbBlob};
  } finally { if(bmp && bmp.close) bmp.close(); }
}
function attPaint(key, url){
  document.querySelectorAll('img[data-attkey="' + key + '"]').forEach(function(el){ el.src = url; });
}
// Resolve a blob key to an object URL: local store first, then Dropbox (only when sync is
// connected), de-duplicated. Never throws; null = not available yet (placeholder shown).
function attEnsure(key){
  if(ATT_URLS[key]) return Promise.resolve(ATT_URLS[key]);
  if(ATT_INFLIGHT[key]) return ATT_INFLIGHT[key];
  if(ATT_MISS[key] && Date.now() - ATT_MISS[key] < 60000) return Promise.resolve(null);
  const p = (async function(){
    let rec = null; try{ rec = await attGet(key); }catch(e){}
    let blob = rec && rec.blob;
    if(!blob){
      const qs = window.QuestaSync;
      let on = false; try{ const cfg = qs && qs.cfg && qs.cfg(); on = !!(cfg && cfg.enabled); }catch(e){}
      if(on && qs.downloadBlob && qs.attBlobPaths){
        const thumb = key.length > 64;
        blob = await qs.downloadBlob(qs.attBlobPaths(key.slice(0, 64))[thumb ? 1 : 0]);
        if(blob){ try{ await attPut(key, blob, false); }catch(e){} }
      }
    }
    if(!blob){ ATT_MISS[key] = Date.now(); return null; }
    const url = URL.createObjectURL(blob);
    ATT_URLS[key] = url; attPaint(key, url);
    return url;
  })().catch(function(){ ATT_MISS[key] = Date.now(); return null; }).then(function(u){ delete ATT_INFLIGHT[key]; return u; });
  ATT_INFLIGHT[key] = p;
  return p;
}
function attThumbImg(sha, cls){
  const key = sha + '_t', url = ATT_URLS[key];
  if(!url) attEnsure(key);
  return '<img class="' + cls + '" data-attkey="' + esc(key) + '" alt="" draggable="false"' + (url ? ' src="' + url + '"' : '') + '>';
}
// Task row: first thumbnail + "+N". Tap opens the viewer and must not toggle/edit/drag.
function attRailItem(t){
  const a = attList(t);
  if(!a.length) return '';
  return '<span class="attRow" title="'+esc(tr('Images'))+'" onclick="event.stopPropagation();attOpenViewer(\'' + jsq(String(t.id)) + '\',0)"' + btnA(tr('Show images')) + '>' +
    attThumbImg(a[0].sha, 'attThumb') + (a.length > 1 ? '<b class="attMore">+' + (a.length - 1) + '</b>' : '') + '</span>';
}
// Editor sheet section (reads EDIT).
function attEditorBlock(t){
  const a = attList(t);
  const adding = ATT_ADDING !== null && ATT_ADDING === t;
  let h = '<div id="eAttBlock"><label>'+esc(tr('Images'))+'</label><div class="attGrid" id="eAtt">';
  a.forEach(function(x, i){
    h += '<div class="attItem" onclick="attOpenViewerEdit(' + i + ')"><span class="attOpen"' + btnA(tr('Show image {n}', {n: i + 1})) + '>' + attThumbImg(x.sha, 'attThumb') + '</span>' +
      '<button type="button" class="attDel" title="' + esc(tr('Remove image')) + '" onclick="event.stopPropagation();attRemove(' + i + ')">✕</button></div>';
  });
  h += '</div>';
  const full = a.length >= ATT_MAX;
  h += '<input type="file" id="eAttFile" accept="image/*" multiple style="display:none" onchange="attPickFiles(this)">';
  h += '<button type="button" class="btn ghost" style="padding:8px" ' + (full || adding ? 'disabled' : '') + ' onclick="document.getElementById(\'eAttFile\').click()">' + esc(adding ? tr('Adding…') : tr('+ Add image')) + '</button>';
  if(full) h += '<div class="small" style="margin-top:6px">' + esc(trn('Up to {n} image per task.', 'Up to {n} images per task.', ATT_MAX)) + '</div>';
  return h + '</div>';
}
// Redraws only the picture block, so the text field in use keeps its focus.
function attRedrawBlock(){
  const el = document.getElementById('eAttBlock');
  if(el) el.outerHTML = attEditorBlock(EDIT); else drawSheet();
}
async function attPickFiles(input){
  const files = Array.from((input && input.files) || []);
  if(input) input.value = '';
  if(!EDIT || !files.length || ATT_ADDING === EDIT) return;
  const ed = EDIT;  // the pictures belong to this task, also when another editor opens meanwhile
  let failed = 0;
  ATT_ADDING = ed; attRedrawBlock();
  try{ for(const f of files){
    if(EDIT !== ed) return; // sheet closed mid-processing
    if(attList(EDIT).length >= ATT_MAX){ toast(trn('Up to {n} image per task', 'Up to {n} images per task', ATT_MAX)); break; }
    try{
      const r = await attProcessFile(f);
      await attPut(r.sha, r.fullBlob, true);
      await attPut(r.sha + '_t', r.thumbBlob, true);
      if(EDIT !== ed) return;
      if(!Array.isArray(EDIT.attachments)) EDIT.attachments = [];
      if(!EDIT.attachments.some(function(x){ return x && x.sha === r.sha; })){
        EDIT.attachments.push({id:uid(), sha:r.sha, mime:'image/jpeg', w:r.w, h:r.h, bytes:r.bytes, addedAt:Date.now()});
      }
    }catch(e){ failed++; }
  } } finally { if(ATT_ADDING === ed) ATT_ADDING = null; }
  if(failed) toast(trn('{n} image could not be added', '{n} images could not be added', failed));
  if(EDIT === ed) attRedrawBlock();
}
function attRemove(i){
  if(!EDIT || !Array.isArray(EDIT.attachments)) return;
  EDIT.attachments.splice(i, 1);
  if(!EDIT.attachments.length) delete EDIT.attachments;
  drawSheet();
}
// ---- full-screen viewer: pinch zoom + pan (pointer events), double-tap 1x/2.5x ----
const ATTV = {items:[], i:0, s:1, tx:0, ty:0, ptrs:new Map(), lastTap:0, pinch:null, el:null, popped:false};
function attOpenViewer(taskId, idx){
  const t = (S.tasks || []).find(function(x){ return String(x.id) === String(taskId); });
  attShowViewer(attList(t), idx);
}
function attOpenViewerEdit(idx){ attShowViewer(attList(EDIT), idx); }
function attViewerEl(){
  if(ATTV.el) return ATTV.el;
  const el = document.createElement('div'); el.id = 'attViewer';
  el.innerHTML = '<img alt="" draggable="false"><div class="avMsg"></div>' +
    '<button type="button" class="avBtn avClose" aria-label="Close">✕</button>' +
    '<button type="button" class="avBtn avPrev" aria-label="Previous">‹</button>' +
    '<button type="button" class="avBtn avNext" aria-label="Next">›</button><div class="avCount"></div>';
  document.body.appendChild(el);
  el.querySelector('.avClose').onclick = function(e){ e.stopPropagation(); attCloseViewer(); };
  el.querySelector('.avPrev').onclick = function(e){ e.stopPropagation(); attViewerGo(-1); };
  el.querySelector('.avNext').onclick = function(e){ e.stopPropagation(); attViewerGo(1); };
  ['avClose', 'avPrev', 'avNext'].forEach(function(c){ el.querySelector('.' + c).addEventListener('pointerdown', function(e){ e.stopPropagation(); }); });
  el.addEventListener('pointerdown', attPtrDown);
  el.addEventListener('pointermove', attPtrMove);
  el.addEventListener('pointerup', attPtrUp);
  el.addEventListener('pointercancel', attPtrUp);
  document.addEventListener('keydown', function(e){
    if(ATTV.el && ATTV.el.classList.contains('show')){
      if(e.key === 'Escape'){ e.preventDefault(); attCloseViewer(); }
      else if(e.key === 'ArrowLeft') attViewerGo(-1);
      else if(e.key === 'ArrowRight') attViewerGo(1);
    }
  });
  window.addEventListener('popstate', function(){ if(ATTV.el && ATTV.el.classList.contains('show')){ ATTV.popped = false; attCloseViewer(true); } });
  ATTV.el = el;
  return el;
}
function attShowViewer(items, idx){
  if(!items || !items.length) return;
  ATTV.items = items; ATTV.i = Math.max(0, Math.min(idx || 0, items.length - 1));
  const el = attViewerEl(); el.classList.add('show');
  // the viewer is built once: its labels follow a later change of language here
  [['.avClose', tr('Close')], ['.avPrev', tr('Previous')], ['.avNext', tr('Next')]].forEach(function(p){
    const b = el.querySelector(p[0]); if(b && b.setAttribute) b.setAttribute('aria-label', p[1]);
  });
  try{ history.pushState({attv:1}, ''); ATTV.popped = true; }catch(e){ ATTV.popped = false; }
  attViewerLoad();
}
function attCloseViewer(fromPop){
  if(!ATTV.el) return;
  ATTV.el.classList.remove('show');
  ATTV.ptrs.clear(); ATTV.pinch = null;
  if(!fromPop && ATTV.popped){ ATTV.popped = false; try{ history.back(); }catch(e){} }
}
function attViewerGo(d){
  const n = ATTV.items.length; if(n < 2) return;
  ATTV.i = (ATTV.i + d + n) % n; attViewerLoad();
}
function attViewerApply(){
  const img = ATTV.el.querySelector('img');
  // the picture cannot be moved off the screen
  const w = ATTV.el.clientWidth, h = ATTV.el.clientHeight;
  if(w > 0 && h > 0){
    ATTV.tx = Math.min(0, Math.max(w * (1 - ATTV.s), ATTV.tx));
    ATTV.ty = Math.min(0, Math.max(h * (1 - ATTV.s), ATTV.ty));
  }
  img.style.transform = 'translate(' + ATTV.tx + 'px,' + ATTV.ty + 'px) scale(' + ATTV.s + ')';
}
function attViewerLoad(){
  const el = ATTV.el, img = el.querySelector('img'), msg = el.querySelector('.avMsg');
  const it = ATTV.items[ATTV.i], sha = it.sha, mine = ATTV.load = (ATTV.load || 0) + 1;
  ATTV.s = 1; ATTV.tx = 0; ATTV.ty = 0; attViewerApply();
  el.querySelector('.avCount').textContent = ATTV.items.length > 1 ? (ATTV.i + 1) + ' / ' + ATTV.items.length : '';
  el.querySelector('.avPrev').style.display = el.querySelector('.avNext').style.display = ATTV.items.length > 1 ? '' : 'none';
  img.removeAttribute('src'); msg.textContent = tr('Loading…');
  attEnsure(sha).then(function(url){
    if(ATTV.load !== mine || !el.classList.contains('show')) return;
    if(url){ img.src = url; msg.textContent = ''; return; }
    attEnsure(sha + '_t').then(function(turl){
      if(ATTV.load !== mine || !el.classList.contains('show')) return;
      if(turl) img.src = turl;
    });
    let on = false; try{ on = !!window.QuestaSync.cfg().enabled; }catch(e){}
    msg.textContent = on ? tr('Image not available yet (it will load after the next sync)') : tr('Image is not on this device (sync is off)');
  });
}
function attPtrDown(e){
  ATTV.ptrs.set(e.pointerId, {x:e.clientX, y:e.clientY, px:e.clientX, py:e.clientY});
  try{ ATTV.el.setPointerCapture(e.pointerId); }catch(_){}
  if(ATTV.ptrs.size === 2){
    const p = Array.from(ATTV.ptrs.values());
    ATTV.pinch = {d:Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1, s:ATTV.s, cx:(p[0].x + p[1].x) / 2, cy:(p[0].y + p[1].y) / 2, tx:ATTV.tx, ty:ATTV.ty};
  }
  if(ATTV.ptrs.size === 1){
    const t = Date.now();
    if(t - ATTV.lastTap < 300){
      ATTV.lastTap = 0;
      if(ATTV.s > 1){ ATTV.s = 1; ATTV.tx = 0; ATTV.ty = 0; }
      else {
        const k = 2.5; // zoom about the tap point
        ATTV.tx = e.clientX - k * e.clientX; ATTV.ty = e.clientY - k * e.clientY; ATTV.s = k;
      }
      attViewerApply();
    } else ATTV.lastTap = t;
  }
}
function attPtrMove(e){
  const p = ATTV.ptrs.get(e.pointerId); if(!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if(ATTV.ptrs.size >= 2 && ATTV.pinch){
    const q = Array.from(ATTV.ptrs.values());
    const d = Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y) || 1;
    const s = Math.max(1, Math.min(8, ATTV.pinch.s * d / ATTV.pinch.d));
    const cx = (q[0].x + q[1].x) / 2, cy = (q[0].y + q[1].y) / 2;
    // keep the content point under the original pinch centre under the current centre
    const k = s / ATTV.pinch.s;
    ATTV.tx = cx - (ATTV.pinch.cx - ATTV.pinch.tx) * k;
    ATTV.ty = cy - (ATTV.pinch.cy - ATTV.pinch.ty) * k;
    ATTV.s = s;
    if(s === 1){ ATTV.tx = 0; ATTV.ty = 0; }
    attViewerApply();
  } else if(ATTV.ptrs.size === 1 && ATTV.s > 1){
    ATTV.tx += dx; ATTV.ty += dy; attViewerApply();
  }
}
function attPtrUp(e){
  ATTV.ptrs.delete(e.pointerId);
  if(ATTV.ptrs.size < 2) ATTV.pinch = null;
}
/* END_ATTACH_HELPERS */
// 2026-09-23 (edit-sheet-keyboard): "+ Add subtask" routes through here so
// focus lands on the row just added. drawSheet() rebuilds #sheet with
// innerHTML, which destroys focus -- previously the new input needed a tap
// before typing could start.
function addSubtask(){
  if(!EDIT) return;
  if(!Array.isArray(EDIT.checklist)) EDIT.checklist = [];
  EDIT.checklist.push({id:uid(), text:'', done:false});
  drawSheet();
  const rows = document.querySelectorAll('#eCheck .ci input[type="text"]');
  const last = rows[rows.length - 1];
  if(last){
    last.focus();
    if(typeof last.scrollIntoView === 'function') last.scrollIntoView({block:'nearest'});
  }
}
// 2026-09-23 (edit-sheet-keyboard): Enter in the task edit sheet saves &
// closes -- saveTask() ends in closeSheet(); save(); render(). Wiring notes:
//   - textarea: plain Enter still types a newline (Notes); Ctrl/Cmd+Enter saves.
//   - buttons: left to native Enter->click, so Save / Cancel / Delete /
//     "+ Add subtask" each keep their own meaning.
//   - #eTagInput: its inline handler runs first at the target and calls
//     preventDefault(); the defaultPrevented check honours that, so Enter
//     there still only adds a tag.
//   - isComposing: IME commit keystrokes must never save.
//   - EDIT + #eTitle guard: #sheet is shared with rewards, settings and
//     pickers; a stale listener must not saveTask() over their content.
function onSheetKeydown(e){
  if(!e || e.key !== 'Enter' || e.isComposing || e.defaultPrevented) return;
  if(!EDIT || !document.getElementById('eTitle')) return;
  const ask = document.getElementById('confirmOverlay');
  if(ask && ask.classList.contains('show')) return;   // a question is open above the editor
  const t = e.target;
  if(!t) return;
  const tag = (t.tagName || '').toLowerCase();
  if(tag === 'textarea'){
    if(e.ctrlKey || e.metaKey){ e.preventDefault(); saveTask(); }
    return;
  }
  if(tag !== 'input') return;
  e.preventDefault();
  saveTask();
}
function drawSheet(){
  const t=EDIT;
  const dayLabels=[1,2,3,4,5,6,7].map(d=>new Date(Date.UTC(2023,0,d)).toLocaleDateString(appLang(),{weekday:'narrow',timeZone:'UTC'}).toUpperCase());
  const sheet=document.getElementById('sheet');
  let h='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">'+
     '<h3 style="margin:0">'+esc(t.type==='daily'?(t.id?tr('Edit Daily'):tr('New Daily')):t.type==='habit'?(t.id?tr('Edit Habit'):tr('New Habit')):(t.id?tr('Edit To-Do'):tr('New To-Do')))+'</h3>';
  if(S.prefs.saveBtnTop){
    h+='<button class="btn primary" type="button" onclick="saveTask()" style="padding:6px 14px;height:auto">'+esc(tr('Save'))+'</button>';
  }
  h+='<button type="button" onclick="pasteEditTask()" title="'+esc(tr('Paste title, checklist & notes'))+'" style="background:none;border:none;cursor:pointer;font-size:14px;opacity:0.3;padding:0 4px;line-height:1;color:inherit">📋</button>';
  h+='<button type="button" onclick="copyEditTask()" title="'+esc(tr('Copy title, checklist & notes'))+'" style="background:none;border:none;cursor:pointer;font-size:14px;opacity:0.3;padding:0 4px;line-height:1;color:inherit">⧉</button></div>';
  h+='<label>'+esc(tr('Title'))+'</label><input type="text" id="eTitle" value="'+esc(t.title)+'" oninput="EDIT.title=this.value" placeholder="'+esc(tr('What needs doing?'))+'">';
  const diffOpts = t.type==='habit' ? ['trivial','easy','medium','hard','log'] : ['trivial','easy','medium','hard'];
  const diffNames={trivial:trKey('difficulty|trivial'),easy:trKey('difficulty|easy'),medium:trKey('difficulty|medium'),hard:trKey('difficulty|hard'),log:trKey('difficulty|log')};
  h+='<label>'+esc(tr('Difficulty'))+'</label><div class="seg" id="eDiff">'+
    diffOpts.map(d=>'<button class="'+(t.difficulty===d?'on':'')+'" onclick="EDIT.difficulty=\''+d+'\';drawSheet()">'+esc(tr(diffNames[d]))+'</button>').join('')+'</div>';
  if(t.type==='habit'){
    h+='<label>'+esc(tr('Buttons'))+'</label><div class="seg">'+
      '<button class="'+(t.up!==false?'on':'')+'" onclick="EDIT.up=!(EDIT.up!==false);drawSheet()">'+esc(tr('+ Positive'))+'</button>'+
      '<button class="'+(t.down!==false?'on':'')+'" onclick="EDIT.down=!(EDIT.down!==false);drawSheet()">'+esc(tr('− Negative'))+'</button></div>'+
      '<div class="small" style="margin-top:6px">'+esc(tr('+ rewards XP/gold; − costs HP. Enable either or both.'))+'</div>';
    const rf=t.resetFreq||'daily';
    h+='<label>'+esc(tr('Reset counter'))+'</label><div class="seg">'+
      [[trKey('Daily'),'daily'],[trKey('Weekly'),'weekly'],[trKey('Monthly'),'monthly']].map(o=>'<button class="'+(rf===o[1]?'on':'')+'" onclick="EDIT.resetFreq=\''+o[1]+'\';drawSheet()">'+esc(tr(o[0]))+'</button>').join('')+'</div>'+
      '<div class="small" style="margin-top:6px">'+esc(tr('How often the + / − counts reset to zero.'))+'</div>';
    h+='<label>'+esc(tr('Adjust counter (this period)'))+'</label><div class="adjRow">'+
      '<div class="adj"><span>+ '+(t.cUp||0)+'</span>'+
        '<button onclick="adjustCount(-1,1)">−</button>'+
        '<button onclick="adjustCount(1,1)">+</button></div>'+
      '<div class="adj"><span>− '+(t.cDown||0)+'</span>'+
        '<button onclick="adjustCount(-1,-1)">−</button>'+
        '<button onclick="adjustCount(1,-1)">+</button></div></div>'+
      '<div class="small" style="margin-top:6px">'+esc(tr('This only corrects the number: no XP, gold or HP is given or taken.'))+'</div>';
    // Android long-press items (quickLog: false | true = +1 | 'down' = −1 | 'both')
    var _qlv=quickLogMode(t);
    h+='<label>'+esc(tr('Android shortcut'))+'</label><div class="seg" id="eQuickLog">'+
      [['off','Off','false'],['up','+1','true'],['down','−1','\'down\''],['both',trKey('+1 and −1'),'\'both\'']].map(function(o){
        return '<button class="'+(_qlv===o[0]?'on':'')+'" data-ql="'+o[0]+'" onclick="EDIT.quickLog='+o[2]+';drawSheet()">'+esc(tr(o[1]))+'</button>';
      }).join('')+'</div>'+
      '<div class="small" style="margin-top:6px">'+esc(tr('Long-press items in the Android app. Only the buttons this habit has are used. The menu shows about 3 items.'))+'</div>';
  }
  if(t.type==='daily'){
    // 2026-09-18 (round 2): `t.repeat[i]` threw on a daily with no repeat array, and
    // openEdit calls drawSheet() BEFORE it shows the scrim -- so the sheet never
    // opened, no error, nothing happened at all. Because Delete lives inside the
    // sheet, such a task could no longer be edited OR deleted from the UI. migrate()
    // normalises reminders, checklist ids and updatedAt but never repeat, and every
    // other reader in this file already defends it with `(t.repeat||[])`.
    if(!Array.isArray(t.repeat)) t.repeat = [true,true,true,true,true,true,true];
    h+='<label>'+esc(tr('Repeat on'))+'</label><div class="days" id="eDays">'+
      dayLabels.map((d,i)=>'<button style="border:1px solid var(--line);border-radius:8px;background:'+(t.repeat[i]?'var(--panel2)':'var(--panel)')+';color:var(--ink);cursor:pointer" onclick="EDIT.repeat['+i+']=!EDIT.repeat['+i+'];drawSheet()">'+d+'</button>').join('')+'</div>';
    h+='<label>'+esc(tr('Adjust streak'))+'</label><div class="adjRow">'+
      '<div class="adj"><span>🔥 '+(t.streak||0)+'</span>'+
        '<button onclick="EDIT.streak=Math.max(0,(EDIT.streak||0)-1);drawSheet()">−</button>'+
        '<button onclick="EDIT.streak=(EDIT.streak||0)+1;drawSheet()">+</button></div></div>'+
      '<div class="small" style="margin-top:6px">'+esc(tr('Restore a streak if you completed it but forgot to check it off.'))+'</div>';
  }
  if(t.type!=='habit'){
    h+='<label>'+esc(tr('Checklist (subtasks)'))+'</label><div class="checklist" id="eCheck">'+
      (t.checklist||[]).map((c,i)=>'<div class="ci" draggable="false" data-idx="'+i+'">'+
        '<div class="ci-drag-handle">☰</div>'+
        '<div class="box '+(c.done?'on':'')+'" onclick="EDIT.checklist['+i+'].done=!EDIT.checklist['+i+'].done;drawSheet()"'+btnA(tr('Done: {name}', {name: c.text||tr('subtask')}),'checked',c.done)+'>'+(c.done?'✔':'')+'</div>'+
        '<input type="text" value="'+esc(c.text)+'" oninput="EDIT.checklist['+i+'].text=this.value">'+
        '<button class="del" onclick="EDIT.checklist.splice('+i+',1);drawSheet()">✕</button></div>').join('')+
      '<button class="btn ghost" style="padding:8px" onclick="addSubtask()">'+esc(tr('+ Add subtask'))+'</button></div>';
  }
  h+=drawReminderEditor(t);
  if(typeof attEditorBlock==='function') h+=attEditorBlock(t); // CR-KT-015
  h+='<label>'+esc(tr('Notes / comments'))+'</label><textarea id="eNotes" oninput="EDIT.notes=this.value" placeholder="'+esc(tr('Notes, thoughts, log...'))+'">'+esc(t.notes)+'</textarea>';
  h+=tagEditorBlock(t);
  h+='<div class="rowBtns">'+(t.id?'<button class="btn danger" onclick="deleteTask()">'+esc(tr('Delete'))+'</button>':'')+
    (t.id?'<button class="btn ghost" onclick="evOpenTaskHistory(\''+jsq(String(t.id))+'\')">'+esc(tr('History'))+'</button>':'')+
    '<button class="btn ghost" onclick="askCloseSheet()">'+esc(tr('Cancel'))+'</button>'+
    (S.prefs.saveBtnTop?'':'<button class="btn primary" onclick="saveTask()">'+esc(tr('Save'))+'</button>')+'</div>';
  sheet.innerHTML=h;
  if(typeof enableEditChecklistDragReorder==='function') enableEditChecklistDragReorder();
}
function saveTask(){
  if(typeof ATT_ADDING!=='undefined' && ATT_ADDING && ATT_ADDING===EDIT){ toast(tr('Images are still being added. Save again in a moment.')); return; }
  EDIT.title=document.getElementById('eTitle').value.trim()||'Untitled';
  EDIT.notes=document.getElementById('eNotes').value;
  document.querySelectorAll('#eCheck .ci input[type=text]').forEach((inp,i)=>{ if(EDIT.checklist[i]) EDIT.checklist[i].text=inp.value; });
  // 2026-09-18 (round 2): guard the item and its text, matching copyEditTask's
  // `c && (c.text||'').trim()`. mergeChecklist only filters on `x && x.id != null`,
  // so a peer or an imported backup can land a text-less subtask in S.tasks; the
  // bare `c.text.trim()` then threw a TypeError out of saveTask BEFORE anything was
  // written, so Save did nothing at all and the whole edit was lost with no message.
  EDIT.checklist=(EDIT.checklist||[]).filter(c=>c && (c.text||'').trim());
  let _tooLate = false;
  if (EDIT._reminderEnabled) {
    const kind = EDIT.type === 'todo' ? 'once' : (EDIT.type === 'daily' ? 'daily' : 'weekly');
    const _prevRem = (EDIT.reminders && EDIT.reminders[0]) || null;
    const r = {
      id: _prevRem ? _prevRem.id : uid(),
      enabled: true,
      kind: kind,
      time: EDIT._tempReminderTime || '09:00',
      lastFiredKey: _prevRem ? _prevRem.lastFiredKey : ""
    };
    // A reminder that is brand new, or that just moved to a different time of day,
    // must not instantly fire as "missed" for a slot that passed before it existed.
    // Burn today's key for that slot so the first real fire is tomorrow's.
    if (!_prevRem || _prevRem.time !== r.time) {
      const _now = new Date();
      const _nowStr = String(_now.getHours()).padStart(2,'0') + ':' + String(_now.getMinutes()).padStart(2,'0');
      r.lastFiredKey = (r.time < _nowStr) ? reminderFireKey(r, _now) : "";
    }
    if (kind === 'once') {
      r.date = EDIT._tempReminderDate || new Date().getFullYear() + '-' + String(new Date().getMonth()+1).padStart(2,'0') + '-' + String(new Date().getDate()).padStart(2,'0');
    } else if (kind === 'weekly') {
      r.days = EDIT._tempReminderDays || [true,true,true,true,true,true,true];
    } else if (kind === 'daily') {
      r.days = EDIT.repeat || [true,true,true,true,true,true,true];
    }
    _tooLate = kind === 'once' && reminderSavedTooLate(_prevRem, r, EDIT.done, new Date());
    EDIT.reminders = [r].concat((EDIT.reminders || []).slice(1)); // the sheet shows only the first one
  } else {
    // switched off here: the first one goes. One that was already off when the sheet opened stays.
    const _r0 = ((typeof EDIT_BASE !== 'undefined' && EDIT_BASE && EDIT_BASE.reminders) || [])[0];
    EDIT.reminders = (EDIT.reminders || []).slice(_r0 && _r0.enabled ? 1 : 0);
  }
  if(EDIT._tagText || EDIT._newTags) commitDraftTags(); else delete EDIT._tagText;
  delete EDIT._reminderEnabled;
  delete EDIT._tempReminderTime;
  delete EDIT._tempReminderDate;
  delete EDIT._tempReminderDays;
  if(Array.isArray(EDIT.attachments) && !EDIT.attachments.length) delete EDIT.attachments; // never write []
  if(EDIT.id){
    const idx=S.tasks.findIndex(x=>x.id===EDIT.id);
    // 2026-09-18: bail before touching `orig`. When a concurrent sync merge tombstoned
    // this task while its sheet was open, idx was -1 and the next line's
    // `(orig.checklist||[])` threw a TypeError — aborting saveTask() before anything
    // was persisted or the sheet closed, so the whole edit was lost silently.
    if(idx<0){ toast(tr('That task no longer exists')); closeSheet(); render(); return; }
    const orig = S.tasks[idx];
    // F4 (2026-07-11): id-based touchedAt stamping for mergeChecklist (sync.js).
    // Independent of the index-based diff further below (that one only feeds
    // the display-only edit-history event and stays untouched).
    // 2026-09-18 (round 2): the sheet's OPEN-TIME baseline. Every "did the user
    // change this?" test below measures against it, never against the live record —
    // a background sync merge may have moved the live record since the sheet opened.
    const _base = EDIT_BASE || orig;
    // CR-KT-015: apply only the user's image delta onto the live list (a peer's image
    // merged in while the sheet was open survives); the key is omitted when empty.
    // Activity log: count the USER's image delta (sheet start -> sheet end) before the
    // reconcile below folds in images a sync merged in meanwhile.
    const _attDelta = attUserDelta(_base.attachments, EDIT.attachments);
    if(typeof attReconcileSave==='function'){
      const _ra = attReconcileSave(_base.attachments, EDIT.attachments, orig.attachments);
      if(_ra.length) EDIT.attachments = _ra; else delete EDIT.attachments;
    }
    (function(){
      const _baseById = new Map((_base.checklist||[]).filter(c=>c&&c.id!=null).map(c=>[c.id,c]));
      (EDIT.checklist||[]).forEach(c=>{
        if(!c) return;
        if(!c.id) c.id = uid(); // defensive backfill (F4 2026-07-11) — mirrors toggleSub, see .omo/plans/2026-07-11-subtask-granular-merge.md §3
        const o = _baseById.get(c.id);
        if(!o || (o.text||'')!==(c.text||'') || !!o.done!==!!c.done) c.touchedAt = now();
      });
    })();
    // Counter deltas are the user's own +/- on the sheet. They are added to the live
    // counter below, so taps that arrived while the sheet was open stay.
    const upDelta = (EDIT.cUp||0) - (_base.cUp||0);
    const downDelta = (EDIT.cDown||0) - (_base.cDown||0);
    // CR-KT-016: snapshot the sheet copy for the Activity change list. The write-back
    // below copies the sheet INTO `orig` and then `EDIT = orig`, so diffing orig vs EDIT
    // afterwards compared one object with itself and logged no field edit at all. The
    // checklist is copied because the write-back may push sync-arrived subtasks into
    // the shared array; those are not the user's edit.
    const _sheet = Object.assign({}, EDIT, Array.isArray(EDIT.checklist) ? {checklist: EDIT.checklist.slice()} : {});
    // Write back ONLY what the sheet changed. `S.tasks[idx]=EDIT` replaced the live
    // record with the open-time clone, silently discarding everything a concurrent
    // sync merge had written into it (see openEdit's EDIT_BASE comment).
    (function(){
      const _eq = (a,b) => JSON.stringify(a===undefined?null:a) === JSON.stringify(b===undefined?null:b);
      const _liveChecklist = Array.isArray(orig.checklist) ? orig.checklist.slice() : null;
      Object.keys(EDIT).forEach(k=>{
        if(k==='id' || k==='cUp' || k==='cDown') return;
        if(!_eq(EDIT[k], _base[k])) orig[k] = EDIT[k];     // the user touched this field
      });
      if(upDelta) orig.cUp = Math.max(0, (orig.cUp||0) + upDelta);
      if(downDelta) orig.cDown = Math.max(0, (orig.cDown||0) + downDelta);
      Object.keys(_base).forEach(k=>{
        if(k==='id') return;
        if(!(k in EDIT) && (k in orig)) delete orig[k];    // the sheet removed it
      });
      // A subtask that is in the LIVE record but was never in the baseline arrived
      // from a sync while the sheet was open. The user cannot have meant to delete
      // something they never saw, and dropping it here would make mergeChecklist read
      // "in base and remote, gone locally" as a deletion and remove it fleet-wide.
      if(_liveChecklist && Array.isArray(orig.checklist) && orig.checklist !== _liveChecklist){
        const seen = new Set(orig.checklist.filter(c=>c&&c.id!=null).map(c=>c.id));
        const known = new Set((_base.checklist||[]).filter(c=>c&&c.id!=null).map(c=>c.id));
        _liveChecklist.forEach(c=>{
          if(c && c.id!=null && !seen.has(c.id) && !known.has(c.id)) orig.checklist.push(c);
        });
      }
    })();
    EDIT = orig;                      // the rest of saveTask() keeps operating on EDIT
    EDIT.updatedAt=now();
    const t = S.tasks[idx];
    try{
      // Block-scoped on purpose: the user's edit is open-time baseline -> sheet copy.
      const orig = _base, EDIT = _sheet;
      const _ch=[];
      if((orig.title||'')!==(EDIT.title||'')) _ch.push({field:'title',from:orig.title||'',to:EDIT.title||''});
      if((orig.notes||'')!==(EDIT.notes||'')) _ch.push({field:'notes',from:orig.notes||'',to:EDIT.notes||''});
      if((orig.difficulty||'')!==(EDIT.difficulty||'')) _ch.push({field:'difficulty',from:orig.difficulty||'',to:EDIT.difficulty||''});
      const _oc=(orig&&orig.checklist)||[], _ec=(EDIT&&EDIT.checklist)||[];
      const _items=[];
      // by id, not by place: taking one out or moving one is not a change of all those after it
      const _left=_oc.slice();
      _ec.forEach((_e,_i)=>{
        let _k=_e.id==null?-1:_left.findIndex(_x=>_x&&_x.id===_e.id);
        if(_k<0&&_left[_i]&&(_e.id==null||_left[_i].id==null)) _k=_i;   // old subtasks without an id
        const _o=_k<0?null:_left[_k]; if(_o) _left[_k]=null;
        if(_o){
          if((_o.text||'')!==(_e.text||'')) _items.push({type:'changed',from:_o.text||'',to:_e.text||''});
          else if((!!_o.done)!==(!!_e.done)) _items.push({type:'toggled',to:_e.text||'',done:!!_e.done});
        } else _items.push({type:'added',to:_e.text||''});
      });
      _left.forEach(_o=>{ if(_o) _items.push({type:'removed',from:_o.text||''}); });
      if(_items.length) _ch.push({field:'checklist',items:_items});
      if(JSON.stringify(orig.repeat||[])!==JSON.stringify(EDIT.repeat||[])) _ch.push({field:'schedule'});
      if(JSON.stringify(orig.reminders||[])!==JSON.stringify(EDIT.reminders||[])) _ch.push({field:'reminders'});
      if(_attDelta.added||_attDelta.removed) _ch.push({field:'attachments',added:_attDelta.added,removed:_attDelta.removed});
      if(upDelta||downDelta) _ch.push({field:'counter'});
      if(_ch.length){
        const _ev={kind:'edit', taskType:t.type, taskId:t.id, taskTitle:t.title, changes:_ch};
        logEvent(_ev);
      }
    }catch(e){}
  } else {
    EDIT.id=uid(); EDIT.createdAt=Date.now(); EDIT.updatedAt=now(); S.tasks.unshift(EDIT); buzz(50);
    try{ logEvent({kind:'create', taskType:EDIT.type, taskId:EDIT.id, taskTitle:EDIT.title}); }catch(e){}
    setTimeout(() => window.scrollTo({top:0, behavior:'smooth'}), 50);
  }
  closeSheet(); save(); render();
  if (_tooLate) toast(tr('Saved, but the reminder time has already passed'));
}
function copyEditTask(){
  const title = (document.getElementById('eTitle')||{}).value ?? EDIT.title ?? '';
  const notes = (document.getElementById('eNotes')||{}).value ?? EDIT.notes ?? '';
  const cl = (EDIT.checklist||[]).filter(c=>c && (c.text||'').trim());
  let text = title;
  if(cl.length > 0){
    text += '\n\nChecklist:\n' + cl.map(c => '- [' + (c.done ? 'x' : ' ') + '] ' + c.text).join('\n');
  }
  if(notes.trim()){
    text += '\n\nNotes:\n' + notes;
  }
  function copyToClipboard(t){
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(t).then(() => toast(tr('Copied'))).catch(() => fallbackCopy(t));
    } else { fallbackCopy(t); }
  }
  function fallbackCopy(t){
    const ta = document.createElement('textarea');
    ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(tr('Copied')); } catch(e) { toast(tr('Copy failed')); }
    document.body.removeChild(ta);
  }
  copyToClipboard(text);
}
// 2026-09-18: a dead legacyPaste() used to sit between this function and
// applyPaste(). It had no callers anywhere in the repo, pasteEditTask carries its
// own inline textarea-prompt fallback, and document.execCommand('paste') is not
// permitted from script in any current browser. Removed. Note that
// tests/paste-edit-task.test.js matches these two functions as ONE adjacent span,
// so nothing may be inserted between them.
async function pasteEditTask(){
  const ed = EDIT; // the paste belongs to this editor only
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    toast(tr('Clipboard paste is blocked or unsupported in this browser'));
    return;
  }
  let text = '';
  let clipboardWorked = false;
  try {
    if (document.body) document.body.focus();
    if (window.focus) window.focus();
    text = (await navigator.clipboard.readText()).trim();
    clipboardWorked = true;
  } catch (err) {
    text = '';
  }
  if (text) {
    if (EDIT === ed) applyPaste(text);
    return;
  }
  if (clipboardWorked) {
    toast(tr('Clipboard is empty'));
    return;
  }
  const ta = document.createElement('textarea');
  ta.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:90%;max-width:600px;height:300px;z-index:999999;opacity:1;font-size:16px;padding:16px;box-sizing:border-box;background:#fff;border:3px solid #5b3a86;border-radius:12px;outline:none;resize:none;box-shadow:0 8px 32px rgba(0,0,0,0.3)';
  document.body.appendChild(ta);
  ta.focus();
  ta.placeholder = tr('Paste task text here (Ctrl+V), then press Enter...');
  toast(tr('Paste into the box, then press Enter'));
  const finish = () => {
    ta.removeEventListener('keydown', onKey);
    ta.removeEventListener('paste', onPaste);
    if (ta.parentNode) document.body.removeChild(ta);
    const v = ta.value.trim();
    if (v && EDIT === ed) applyPaste(v);
    else toast(tr('Paste cancelled'));
  };
  const onPaste = () => setTimeout(() => {
    ta.removeEventListener('keydown', onKey);
    ta.removeEventListener('paste', onPaste);
    if (ta.parentNode) document.body.removeChild(ta);
    const v = ta.value.trim();
    if (v && EDIT === ed) applyPaste(v);
    else toast(tr('Paste cancelled'));
  }, 100);
  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      finish();
    }
    if (e.key === 'Escape') {
      e.preventDefault(); // closes this box, not the editor behind it
      ta.removeEventListener('keydown', onKey);
      ta.removeEventListener('paste', onPaste);
      if (ta.parentNode) document.body.removeChild(ta);
      toast(tr('Paste cancelled'));
    }
  };
  ta.addEventListener('paste', onPaste);
  ta.addEventListener('keydown', onKey);
}
function applyPaste(text){
  if (!EDIT) return;
  const lines = text.split(/\r?\n/);
  if (lines.length === 1) {
    EDIT.title = text;
    const titleInp = document.getElementById('eTitle');
    if (titleInp) titleInp.value = text;
    toast(tr('Title pasted'));
    return;
  }
  let titleLines = [];
  let checklistItems = [];
  let notesLines = [];
  let parseMode = 'title';
  let hasChecklistMarker = false;
  let hasNotesMarker = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === 'Checklist:') {
      hasChecklistMarker = true;
      parseMode = 'checklist';
      continue;
    } else if (trimmed === 'Notes:') {
      hasNotesMarker = true;
      parseMode = 'notes';
      continue;
    }
    if (parseMode === 'title') {
      titleLines.push(line);
    } else if (parseMode === 'checklist') {
      const match = line.match(/^\s*-\s*\[([ xX]?)\]\s*(.*)$/);
      if (match) {
        const done = match[1].toLowerCase() === 'x';
        checklistItems.push({ id: uid(), text: match[2].trim(), done: done });
      } else if (trimmed !== '') {
        checklistItems.push({ id: uid(), text: trimmed, done: false });
      }
    } else if (parseMode === 'notes') {
      notesLines.push(line);
    }
  }
  if (!hasChecklistMarker && checklistItems.length === 0) {
    const notesIdx = lines.findIndex(l => l.trim() === 'Notes:'); // "- " lines in the notes are notes
    const firstSubtaskIdx = (notesIdx < 0 ? lines : lines.slice(0, notesIdx)).findIndex(l => /^\s*-\s*\[([ xX]?)\]/.test(l) || /^\s*-\s/.test(l));
    if (firstSubtaskIdx > 0) {
      titleLines = lines.slice(0, firstSubtaskIdx);
      for (let i = firstSubtaskIdx; i < lines.length; i++) {
        const l = lines[i];
        const t = l.trim();
        if (t === 'Notes:') {
          hasNotesMarker = true;
          notesLines = lines.slice(i + 1);
          break;
        }
        const match = l.match(/^\s*-\s*\[([ xX]?)\]\s*(.*)$/);
        if (match) {
          const done = match[1].toLowerCase() === 'x';
          checklistItems.push({ id: uid(), text: match[2].trim(), done: done });
        } else if (t !== '') {
          checklistItems.push({ id: uid(), text: t, done: false });
        }
      }
    }
  }
  // With a checklist or notes the first line is the title; other lines before them are notes.
  let extra = '';
  if (checklistItems.length > 0 || hasNotesMarker) {
    while (titleLines.length && !titleLines[0].trim()) titleLines.shift();
    extra = titleLines.slice(1).join('\n').trim();
    titleLines = titleLines.slice(0, 1);
  }
  const parsedTitle = titleLines.join(' ').trim();
  if (parsedTitle) EDIT.title = parsedTitle;
  if (checklistItems.length > 0) EDIT.checklist = (EDIT.checklist || []).concat(checklistItems);
  const parsedNotes = notesLines.join('\n').trim();
  if (parsedNotes) EDIT.notes = parsedNotes;
  if (extra) EDIT.notes = parsedNotes ? extra + '\n' + parsedNotes : [EDIT.notes, extra].filter(Boolean).join('\n');
  drawSheet();
  toast(tr('Task pasted'));
}
function deleteTask(){
  confirmDialog(tr('Delete Task'), tr('Delete this task?')).then(ok => {
    if(!ok) return;
    const _dt=S.tasks.find(x=>x.id===EDIT.id);
    delMark(EDIT.id); S.tasks=S.tasks.filter(x=>x.id!==EDIT.id);
    if(_dt) try{ logEvent({kind:'delete', taskType:_dt.type, taskId:_dt.id, taskTitle:_dt.title}); }catch(e){}
    closeSheet(); save(); render();
  });
}
function closeSheet(){ document.getElementById('scrim').classList.remove('show'); EDIT=null; if(VDRAFT){ VDRAFT=null; MEDIT=null; MBUILD=false; if(TAB==='analytics') refreshAnalytics(); } }
// What the open sheet would lose when it is closed now: 'task', 'view', 'reward' or ''.
let EDIT_OPENED='', VDRAFT_OPENED='', MEDIT_OPENED='';
function sheetDirty(){
  const el=id=>document.getElementById(id), val=(id,was)=>{ const x=el(id); return x?x.value:was; };
  if(EDIT && el('eTitle')) return (ATT_ADDING===EDIT || JSON.stringify(EDIT)!==EDIT_OPENED)?'task':'';
  if(VDRAFT && MBUILD && MEDIT) return (JSON.stringify(VDRAFT)!==VDRAFT_OPENED || JSON.stringify(MEDIT)!==MEDIT_OPENED || val('mName',MEDIT.name)!==MEDIT.name || val('mKw',MEDIT.keyword)!==MEDIT.keyword)?'view':'';
  if(VDRAFT) return (JSON.stringify(VDRAFT)!==VDRAFT_OPENED || val('vName',VDRAFT.name)!==(VDRAFT.name||''))?'view':'';
  if(REDIT && el('rTitle') && !REP) return (el('rTitle').value!==(REDIT.title||'') || el('rCost').value!==String(REDIT.cost) || el('rNotes').value!==(REDIT.notes||''))?'reward':'';
  return '';
}
// Every way out of a sheet that does not save (Cancel, a tap beside it, Back, Escape, History).
// closeSheet() itself stays without a question: saving ends in it.
function askCloseSheet(then){
  const close=()=>{ closeSheet(); closeRepSheet(); if(typeof then==='function') then(); };
  const what=sheetDirty(); if(!what){ close(); return; }
  const ed=EDIT, vd=VDRAFT;
  confirmDialog(tr('Discard changes?'), what==='task'?tr('You have unsaved changes in this task.'):what==='view'?tr('You have unsaved changes in this view.'):tr('You have unsaved changes in this reward.')).then(ok=>{
    if(ok && EDIT===ed && VDRAFT===vd) close();
  });
}
let REDIT=null;
function openReward(id){
  // 2026-09-18: same stale-id guard as openEdit — a concurrently deleted reward made
  // JSON.parse(JSON.stringify(undefined)) throw before the sheet could open.
  const _r = id ? S.rewards.find(r=>r.id===id) : null;
  if(id && !_r){ toast(tr('That reward no longer exists')); render(); return; }
  REDIT = id? JSON.parse(JSON.stringify(_r)) : {id:null,title:'',cost:10,notes:''};
  const sheet=document.getElementById('sheet');
  let h='';
  if(S.prefs.saveBtnTop){
    h+='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">'+
       '<h3 style="margin:0">'+esc(REDIT.id?tr('Edit Reward'):tr('New Reward'))+'</h3>'+
       '<button class="btn primary" type="button" onclick="saveReward()" style="padding:6px 14px;height:auto">'+esc(tr('Save'))+'</button></div>';
  } else {
    h+='<h3>'+esc(REDIT.id?tr('Edit Reward'):tr('New Reward'))+'</h3>';
  }
  h+='<label>'+esc(tr('Reward'))+'</label><input type="text" id="rTitle" value="'+esc(REDIT.title)+'" placeholder="'+esc(tr('e.g. 30 min of gaming'))+'">'+
    '<label>'+esc(tr('Cost (gold)'))+'</label><input type="text" id="rCost" value="'+esc(String(REDIT.cost))+'">'+
    '<label>'+esc(tr('Notes'))+'</label><textarea id="rNotes">'+esc(REDIT.notes)+'</textarea>'+
    '<div class="rowBtns">'+(REDIT.id?'<button class="btn danger" onclick="delReward()">'+esc(tr('Delete'))+'</button>':'')+
    '<button class="btn ghost" onclick="askCloseSheet()">'+esc(tr('Cancel'))+'</button>'+
    (S.prefs.saveBtnTop?'':'<button class="btn primary" onclick="saveReward()">'+esc(tr('Save'))+'</button>')+'</div>';
  sheet.innerHTML=h;
  document.getElementById('scrim').classList.add('show');
}
function saveReward(){
  const _rawCost=document.getElementById('rCost').value.trim(), _cost=parseFloat(_rawCost.replace(',','.')); // "2,50" is 2.5, as in the Android app
  if(_rawCost && !Number.isFinite(_cost)){ toast(tr('The cost must be a number')); return; }
  REDIT.title=document.getElementById('rTitle').value.trim()||'Reward';
  REDIT.cost=Math.max(0,_cost||0);
  REDIT.notes=document.getElementById('rNotes').value;
  REDIT.updatedAt=now();
  const _rwNew=!REDIT.id;
  // 2026-09-18: guard the -1. S.rewards[-1]=REDIT does NOT insert into an array, so a
  // reward deleted by a concurrent sync while its sheet was open swallowed the edit
  // with a success-looking close+save+render and no message at all.
  if(REDIT.id){
    const i=S.rewards.findIndex(r=>r.id===REDIT.id);
    if(i<0){ toast(tr('That reward no longer exists')); closeSheet(); render(); return; }
    S.rewards[i]=REDIT;
  }
  else { REDIT.id=uid(); REDIT.createdAt=Date.now(); S.rewards.push(REDIT); }
  try{ logEvent({kind:_rwNew?'rewardCreate':'rewardEdit', rewardId:REDIT.id, taskTitle:REDIT.title, cost:REDIT.cost}); }catch(e){}
  closeSheet(); save(); render();
}
function delReward(){
  confirmDialog(tr('Delete Reward'), tr('Delete this reward?')).then(ok => {
    if(!ok || !REDIT) return;
    try{ logEvent({kind:'rewardDelete', rewardId:REDIT.id, taskTitle:REDIT.title, cost:REDIT.cost}); }catch(e){}
    delMark(REDIT.id); S.rewards=S.rewards.filter(r=>r.id!==REDIT.id);
    closeSheet(); save(); render();
  });
}
function buyReward(id){
  const r=S.rewards.find(x=>x.id===id); if(!r)return;
  // 2026-09-18 (round 2): validate the cost. A relational comparison with NaN is
  // always false, so `S.char.gold < r.cost` let a non-numeric cost through the
  // affordability guard and the subtraction turned S.char.gold into NaN --
  // permanently, since every later reward, purchase and death penalty is another
  // arithmetic op on NaN, it is saved, and it syncs to every device. migrate()
  // does not validate reward cost, so an imported backup or a synced peer can
  // deliver one. There is no UI to reset gold.
  const cost = Number(r.cost);
  if(!Number.isFinite(cost) || cost < 0){ toast(tr('That reward has an invalid cost')); return; }
  if(!Number.isFinite(Number(S.char.gold))){ toast(tr('Gold is corrupted — restore a backup')); return; }
  if(S.char.gold < cost){ toast(tr('Not enough gold')); return; }
  S.char.gold=+(S.char.gold-cost).toFixed(2);
  try{ logEvent({kind:'purchase', taskTitle:r.title, cost:r.cost}); }catch(e){}
  toast(tr('Bought: {title}', {title: r.title})); save(); render();
}
const SHOP_ITEMS = [
  { id:'potion', icon:'❤️', title:trKey('Health Potion'), cost:25, desc:trKey('Restore 15 HP.'),
    use:function(){ S.char.hp = clamp(S.char.hp+15,0,S.char.maxHp); toast('+15 HP'); } },
  { id:'bigpotion', icon:'💖', title:trKey('Greater Potion'), cost:60, desc:trKey('Fully restore HP.'),
    use:function(){ S.char.hp = S.char.maxHp; toast(tr('HP fully restored')); } }
];
// The Orb of Rebirth: level 1 and a new class. The same numbers are in RpgEngine.kt.
const REBIRTH = { title:trKey('Orb of Rebirth'), cost:100, freeFrom:50,
  desc:trKey('Start again at level 1 with a new class. Free from level 50.'),
  classes:[[trKey('Warrior'),trKey('Might')],[trKey('Mage'),trKey('Wit')],[trKey('Ranger'),trKey('Grit')],[trKey('Bard'),trKey('Heart')]] };
function rebirthCost(c){ return c.lvl >= REBIRTH.freeFrom ? 0 : REBIRTH.cost; }
// '' when it can be done, else what to tell the user.
function rebirthRefused(c, cls){
  if(c.lvl<=1 && !(c.xp>0) && (cls===undefined || cls===c.cls)) return trKey('You are at the start already');
  return c.gold>=rebirthCost(c) ? '' : trKey('Not enough gold');
}
function rebirth(c, cls){
  // The time of it makes the new level and class hold in every merge. One coin always stays, for
  // older versions: they take level 1 without XP and gold for a new installation.
  c.reborn = Math.max(Date.now(), _charReborn(c)+1);
  c.gold = +(c.gold-rebirthCost(c)).toFixed(2) || 1;
  c.lvl = 1; c.xp = 0; c.hp = c.maxHp; c.cls = cls;
}
async function openRebirth(){
  const c = S.char, cost = rebirthCost(c);
  if(c.gold < cost){ toast(tr('Not enough gold')); return; }
  const known = REBIRTH.classes.some(k=>k[0]===c.cls);
  const asked = confirmDialog(tr(REBIRTH.title), '');
  document.getElementById('confirmText').innerHTML =
    esc(tr('Level {n} becomes level 1, with 0 XP and full HP.', {n: c.lvl}))+'<br>'+esc(tr('Your tasks, streaks, history, rewards and story stay.'))+
    (cost ? '<br>'+esc(trn('It costs {n} gold.', 'It costs {n} gold.', cost)) : '')+
    '<br><br><b>'+esc(tr('Your new class'))+'</b><span role="radiogroup" aria-label="'+esc(tr('Your new class'))+'" style="display:block;text-align:left">'+
    REBIRTH.classes.map((k,i)=>'<label style="display:flex;align-items:center;gap:10px;padding:10px 4px;font-size:15px;color:var(--ink)">'+
      '<input type="radio" name="rebirthCls" value="'+k[0]+'"'+((known ? k[0]===c.cls : i===0)?' checked':'')+'>'+
      esc(tr(k[0]))+' <span class="small">'+esc(tr(k[1]))+'</span></label>').join('')+'</span>';
  document.getElementById('confirmYesBtn').textContent = tr('Be reborn');
  if(!await asked) return;
  const cls = document.querySelector('input[name="rebirthCls"]:checked').value;
  await doRebirth(cls);
}
async function doRebirth(cls){
  const refused = rebirthRefused(S.char, cls);
  if(refused){ toast(tr(refused)); return; }
  const c = S.char, was = c.lvl, cost = rebirthCost(c);
  rebirth(c, cls);
  try{ logEvent({kind:'purchase', taskTitle:REBIRTH.title, cost:cost, effect:'From level '+was+' to level 1, '+cls}); }catch(e){}
  toast(tr('Reborn: level 1, {name}', {name: tr(cls)})); save(); render();
  await lanternRebirth();
}
function buyShopItem(id){
  const item = SHOP_ITEMS.find(i=>i.id===id); if(!item) return;
  if((item.id==='potion'||item.id==='bigpotion') && S.char.hp>=S.char.maxHp){ toast(tr('Already at full HP')); return; }
  if(S.char.gold < item.cost){ toast(tr('Not enough gold')); return; }
  S.char.gold = +(S.char.gold-item.cost).toFixed(2);
  item.use();
  try{ logEvent({kind:'purchase', taskTitle:item.title, cost:item.cost, effect:item.desc}); }catch(e){}
  save(); render();
}
// Small "ⓘ" info icon that surfaces a tooltip (reuses the hoverTip system via
// data-tip; call bindTips('.infoTip') after injecting the markup). First line of
// the tip is the bold title, the rest is the body.
function infoIcon(tip){
  return '<span class="infoTip" '+btnA(tr('More info'))+' data-tip="'+esc(tip)+'">&#9432;</span>';
}
// The choice of language, on the settings sheet itself
function langRow(){
  const chosen = appLangChoice();
  return '<div class="catSetting">'+
    '<div class="catSettingMain"><div class="catSettingLabel">'+esc(tr('Language'))+'</div></div>'+
    '<div class="catSettingDesc">'+esc(tr('For the whole app and the stories, on this device only.'))+'</div>'+
    '<div class="seg" role="group" aria-label="'+esc(tr('Language'))+'" style="margin-top:8px">'+
    [['', tr('Same as this device')], ['en', 'English'], ['sk', 'Slovenčina']].map(function(o){
      return '<button type="button" class="'+(chosen===o[0]?'on':'')+'" aria-pressed="'+(chosen===o[0])+'"'+(o[0]?' lang="'+o[0]+'"':'')+' onclick="chooseAppLang(\''+o[0]+'\')">'+esc(o[1])+'</button>';
    }).join('')+'</div></div>';
}

function openSettings(){
  const sheet=document.getElementById('sheet');
  // Fix 4 (plan §4): a background sync can trigger render()/openSettings() while
  // the user is mid-edit in the device-name field. Capture the in-progress value
  // so a re-render doesn't discard typed text before the field's onchange fires.
  const _dnEl = document.getElementById('setDeviceName');
  const _dnFocused = !!(_dnEl && document.activeElement===_dnEl);
  const _dnVal = _dnFocused ? _dnEl.value : null;
  let h='<div class="settingsHead"><h3>'+esc(tr('Settings'))+'</h3><button class="btn primary" type="button" onclick="closeSheet()">'+esc(tr('Close'))+'</button></div>';
  const avatarTip=tr('Avatar')+'\n'+tr('Type an emoji, or upload a PNG, JPEG or GIF (max 1 MB) to use as your avatar. An uploaded image takes priority over the emoji.');
  h+='<div class="charAvatarRow">'+
       '<div class="caCol caName">'+
         '<div class="caLabelRow"><label>'+esc(tr('Character name'))+'</label></div>'+
         '<input type="text" id="setName" value="'+esc(S.char.name)+'" onchange="setCharName(this.value)">'+
       '</div>'+
       '<div class="caCol caAvatar">'+
         '<div class="caLabelRow">'+
           '<label id="avatarLbl">'+esc(tr('Avatar'))+'</label>'+
           '<div class="caLabelActions">'+
             (S.char.faceImg?'<a href="#" class="caRemove" onclick="removeFace();return false">'+esc(tr('Remove'))+'</a>':'')+
             infoIcon(avatarTip)+
           '</div>'+
         '</div>'+
         '<div class="caAvatarCtl">'+
           '<input type="text" id="setFace" class="caFace" value="'+esc(S.char.face)+'" placeholder="'+esc(tr('emoji'))+'" onchange="setCharFace(this.value)">'+
           '<div class="browseGroup">'+
             '<button class="btn ghost" type="button" onclick="document.getElementById(\'faceFile\').click()">'+esc(tr('Browse image'))+'</button>'+
           '</div>'+
         '</div>'+
       '</div>'+
     '</div>';
  h+='<input type="file" id="faceFile" accept="image/jpeg,image/png,image/gif,.jpg,.jpeg,.png,.gif" style="display:none" onchange="uploadFace(event)">';

  // Category buttons for grouped settings (replaces horizontal setList)
  h+='<div class="catBtnRow">';
  h+='<button class="catBtn" type="button" onclick="openCat(\'appearance\')"><span class="catIcon">🎨</span><span class="catLabel">'+esc(tr('Appearance'))+'</span><span class="catChev">›</span></button>';
  h+='<button class="catBtn" type="button" onclick="openCat(\'interaction\')"><span class="catIcon">⚙️</span><span class="catLabel">'+esc(tr('Interaction'))+'</span><span class="catChev">›</span></button>';
  h+='<button class="catBtn" type="button" onclick="openCat(\'activityFeed\')"><span class="catIcon">📋</span><span class="catLabel">'+esc(tr('Activity Feed'))+'</span><span class="catChev">›</span></button>';
  h+='</div>';
  h+=langRow();
  if(typeof lanternRow==="function") h+=lanternRow();
  const syncTip=tr('Sync via Dropbox (your account, no server) keeps this device and your other devices up to date automatically.');
  h+='<div class="colTitle"><h2 style="font-size:13px;flex:none">'+esc(tr('Sync'))+'</h2>'+infoIcon(tr('Sync')+'\n'+syncTip)+'</div>';
  if(typeof syncCfg==="function"){
    const scfg=syncCfg();
    if(!scfg.enabled){
      if(scfg.lastError) h+='<div class="settingsRow" style="color:#f74e52">'+esc(typeof syncShownError==="function"?syncShownError(scfg.lastError):scfg.lastError)+'</div>';   // F103
      h+='<div class="settingsRow" style="display:flex;gap:8px;">'+
             '<button class="btn ghost" style="flex:1;" onclick="syncConnect()">'+esc(tr('Connect Dropbox'))+'</button>'+
             '<button class="btn danger" style="flex:1;" onclick="confirmConnectForForcePush()">'+esc(tr('Connect & Force Push'))+'</button>'+
           '</div>';
    } else {
      const rel=(typeof syncRelativeTime==="function")?syncRelativeTime(scfg.lastSyncAt):(scfg.lastSyncAt?new Date(scfg.lastSyncAt).toLocaleString(appLocale()):tr('never'));
      const devId=scfg.deviceId||'';
      const devShort=devId.slice(0,6);
      const myDevEntry=(S.devices||[]).find(x=>x&&x.id===devId);
      const myDevName=(myDevEntry&&myDevEntry.name)?myDevEntry.name:'';
      h+='<div class="devNameWrap">'+
           '<div class="devNameHeader">'+
              '<div class="devSyncStatus">'+esc(tr('Last sync: {time}', {time: rel}))+
               (scfg.lastError?(' &middot; <span style="color:#f74e52">'+esc(typeof syncShownError==="function"?syncShownError(scfg.lastError):scfg.lastError)+'</span>'):'')+
               // 2026-09-18 (round 2): auto-backup failures have their own key now, so
               // a failed backup no longer reports itself as a sync error. Show it as
               // its own line rather than hiding it.
               (scfg.lastBackupError?('<br><span style="color:#f7a24e">'+esc(typeof syncShownError==="function"?syncShownError(scfg.lastBackupError):scfg.lastBackupError)+'</span>'):'')+
               // D5 PWA-24: until the next successful round (constant text, no user data).
               (typeof longOfflineSettingsLine==="function"?longOfflineSettingsLine(scfg):'')+'</div>'+
             '<label class="devNameLbl">'+esc(tr('Device name'))+'</label>'+
             '<div></div>'+
           '</div>'+
           '<div class="devNameRow">'+
             '<button class="btn ghost" onclick="syncNow()">'+esc(tr('Sync now'))+'</button>'+
             '<input type="text" id="setDeviceName" placeholder="'+esc(devShort)+'" value="'+esc(myDevName)+'" onchange="setDeviceName(this.value)">'+
              '<div class="devDisconnectCol">'+
             '<div class="devDisconnectLbl">'+esc(tr('Device {id}', {id: devShort}))+'</div>'+
             '<button class="btn ghost" onclick="confirmSyncDisconnect()">'+esc(tr('Disconnect'))+'</button>'+
              '</div>'+
           '</div>'+
         '</div>';
      if(typeof confirmForcePush==="function" || typeof confirmForcePull==="function"){
        h+='<div class="settingsRow">'+
           (typeof confirmForcePush==="function"?'<button class="btn danger" onclick="confirmForcePush()">'+esc(tr('Force push'))+'</button>':'')+
           (typeof confirmForcePull==="function"?'<button class="btn danger" onclick="confirmForcePull()">'+esc(tr('Force pull'))+'</button>':'')+
           // F4 (2026-08-18): label must match the shrink-block toast (sync.js) word for
           // word, so the instruction the app gives is literally followable. Always shown
           // when connected: evtPushBlocked is unreliable exactly when it matters, and the
           // toast's instruction must survive a reload.
           (typeof confirmEventsForcePush==="function"?'<button class="btn danger" onclick="confirmEventsForcePush()">'+esc(tr('Force Push Events'))+'</button>':'')+
           '</div>';
      }
      const _abtiers = S.prefs.autoBackupEnabled || {fourHour:false,daily:false,weekly:false,monthly:false};
      const _abLabels = [];
      if(_abtiers.fourHour) _abLabels.push(tr('backup|4-hourly'));
      if(_abtiers.daily) _abLabels.push(tr('backup|Daily'));
      if(_abtiers.weekly) _abLabels.push(tr('backup|Weekly'));
      if(_abtiers.monthly) _abLabels.push(tr('backup|Monthly'));
      const _abSummary = _abLabels.length ? _abLabels.join(', ') : tr('Off');
      h+='<div class="setList">'+settingRow('autoBackup',tr('Auto-backup tiers'),tr('Uploads a full backup file to Dropbox on each enabled cadence.'),_abSummary)+'</div>';
    }
  } else {
    h+='<div class="small">'+esc(tr('Sync module not loaded.'))+'</div>';
  }
  h+='<div class="colTitle"><h2 style="font-size:13px;flex:none">'+esc(tr('Backup & transfer'))+'</h2>'+infoIcon(tr('Backup & transfer')+'\n'+(typeof syncCfg==="function" && syncCfg().enabled ? tr('Your progress is kept on this device and synced with your Dropbox. Export a file to back up or move to another phone, then import it there to continue. Export now includes your full event log (subtask/tap/completion history), so one file is a complete backup.') : tr('Your progress lives only on this device. Export a file to back up or move to another phone, then import it there to continue. Export now includes your full event log (subtask/tap/completion history), so one file is a complete backup.')))+'</div>';
  h+='<div class="settingsRow"><button class="btn ghost" onclick="exportData()">'+esc(tr('Export'))+'</button>'+
    '<button class="btn ghost" onclick="document.getElementById(\'importFile\').click()">'+esc(tr('Import'))+'</button>'+
    '<button class="btn ghost" onclick="openRestorePicker()">'+esc(tr('Restore Snapshot'))+'</button></div>';
  h+='<input type="file" id="importFile" accept="application/json,.json,text/plain,.txt" style="display:none" onchange="importData(event)">';
  h+='<div class="backupMeta small"><span id="lastFullBackupDate"></span><span id="lastExportDate"></span></div>';
  // D5 PWA-03/PWA-04: eviction protection, last off-device copy, saved-data size.
  if(typeof durabilityRowsHtml==="function"){
    h+=durabilityRowsHtml((typeof storagePersistState==="function")?storagePersistState():null,
      (typeof storageUsage==="function")?storageUsage():null, lastOffDeviceCopy(), Date.now());
  }
  // K2 (2026-09-11): until now a forward clock excursion demoted this device to
  // read-only in every sync conflict with NO signal at all -- which is why it went
  // unnoticed for so long. No "resync clock" button on purpose: now() heals itself in
  // one call, so a button would have nothing left to do, and the real action lives in
  // the OS clock settings, not here. Plain language, no HLC jargon.
  if(typeof hlcSkewMs === "function" && hlcSkewMs() > HLC_RATCHET_TOLERANCE_MS){
    h+='<div class="small" style="color:#f74e52;margin-top:6px">'+esc(tr('This device’s clock is ahead of your other devices. Edits made here may lose to them until you correct the clock in your device settings.'))+'</div>';
  }
  h+='<div class="resetRow"><button class="btn resetMini" onclick="resetEverything()">'+esc(tr('Reset everything'))+'</button><div class="appVersion" onclick="tapVersionDebug()">'+APP_VERSION+'</div></div>';
  flushSnapshot();
  sheet.innerHTML=h;
  if(_dnFocused){
    const _newDn = document.getElementById('setDeviceName');
    if(_newDn){ _newDn.value = _dnVal; _newDn.focus(); }
  }
  bindTips('.infoTip');
  setTimeout(() => updateLastFullBackupText(), 100);
  setTimeout(() => updateLastExportText(), 100);
  if(typeof fillStorageEstimate==="function") fillStorageEstimate();
  if(typeof updateSyncBadge==="function"){ try{ updateSyncBadge(); }catch(_){} }
  checkExportStaleness();
  document.getElementById('scrim').classList.add('show');
  // Measured AFTER the scrim gets display:flex (was display:none until here) --
  // offsetWidth on a display:none ancestor tree is always 0, which previously
  // collapsed this box to just its CSS padding/border (~20px). Must measure
  // once the sheet is actually laid out.
  const _al=document.getElementById('avatarLbl');
  const _fi=document.getElementById('setFace');
  if(_al&&_fi) _fi.style.width=(_al.offsetWidth+6)+'px';
}
function checkExportStaleness(){
  const btn = document.getElementById('gearBtn');
  if(!btn) return;
  const lastExport = S.prefs.lastExportTs;
  if(!lastExport || (Date.now() - lastExport) > 7*86400000){
    btn.classList.add('stale');
  } else {
    btn.classList.remove('stale');
  }
}
/* BEGIN_DURABILITY_UX */
// D5 2026-09-26 (PWA-02, PWA-03, PWA-06, PWA-24 warning): app-side durability
// warnings. Every one is a MITIGATION that makes a platform limit visible; none
// calls a sync function or writes sync state (sync.js is unchanged on purpose).
// Their own stamps live in device-only localStorage keys, never in S.
const SYNC_STALE_MS = 3600000;               // 1 h: after this the badge shows "Last synced ..."
// Must equal sync.js TOMBSTONE_MAX_AGE_MS ("const TOMBSTONE_MAX_AGE_MS = 180 * 86400000"
// in sync.js's tombstone-expiry block). Copied, not imported: app.js loads first.
// tests/durability-ux.test.js T12j reads both sources and goes red if they drift.
const LONG_OFFLINE_MS = 180 * 86400000;
const OFF_DEVICE_NAG_MS = 7 * 86400000;
function _readSyncCfgRaw(){
  var c = {}; try{ c = JSON.parse(localStorage.getItem("questa.sync.v1") || "{}") || {}; }catch(e){ c = {}; }
  return c;
}
// Captured while app.js loads, i.e. BEFORE sync.js exists: its first round (about 2 s
// after it loads) rewrites lastSyncAt, and then the evidence of a long gap is gone.
const _bootSyncSnap = (function(){
  var c = _readSyncCfgRaw();
  return { enabled: !!c.enabled, lastSyncAt: (c.lastSyncAt ? Number(c.lastSyncAt) : null) };
})();
// Pure. Both sides of the unsynced rule are this device's Date.now() (see localEditAt
// in the durable block). Known limit: an edit made while a round is uploading can
// read as synced until the rerun that edit queued finishes (a few seconds).
function syncStatusFrom(cfg, editAt, nowMs){
  cfg = cfg || {};
  var enabled = !!cfg.enabled;
  var last = cfg.lastSyncAt ? Number(cfg.lastSyncAt) : null;
  var edit = Number(editAt) || 0;
  var ageMs = (last == null) ? null : (nowMs - last);
  return {
    enabled: enabled,
    lastSyncAt: last,
    ageMs: ageMs,
    unsynced: enabled && edit > 0 && (last == null || edit > last),
    stale: enabled && (last == null || ageMs > SYNC_STALE_MS),
    longOffline: enabled && last != null && ageMs > LONG_OFFLINE_MS,
    lost: !enabled && !!cfg.refreshToken && !!cfg.lastError,   // F103: Dropbox ended the connection; Disconnect leaves no token
    error: (enabled && cfg.lastError) ? String(cfg.lastError) : null
  };
}
function _agoText(ts, nowMs){
  var s = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if(s < 60) return tr('just now');
  var m = Math.floor(s / 60); if(m < 60) return trn('{n} minute ago', '{n} minutes ago', m);
  var h = Math.floor(m / 60); if(h < 24) return trn('{n} hour ago', '{n} hours ago', h);
  var d = Math.floor(h / 24); return trn('{n} day ago', '{n} days ago', d);
}
// Pure. "" while fresh (1 h or less).
function staleSyncLabel(lastSyncAt, nowMs){
  if(!lastSyncAt) return tr('Never synced');
  if(nowMs - lastSyncAt <= SYNC_STALE_MS) return '';
  var s = Math.max(0, Math.floor((nowMs - lastSyncAt) / 1000));   // whole sentences, not "Last synced " + _agoText
  if(s < 60) return tr('Last synced just now');
  var m = Math.floor(s / 60); if(m < 60) return trn('Last synced {n} minute ago', 'Last synced {n} minutes ago', m);
  var h = Math.floor(m / 60); if(h < 24) return trn('Last synced {n} hour ago', 'Last synced {n} hours ago', h);
  return trn('Last synced {n} day ago', 'Last synced {n} days ago', Math.floor(h / 24));
}
// Must never throw. syncCfg() once sync.js is loaded, the same inline read as
// _syncConfiguredForBoot before that.
function readSyncStatus(nowMs){
  if(nowMs == null) nowMs = Date.now();
  try{
    var cfg = (typeof syncCfg === "function") ? syncCfg() : _readSyncCfgRaw();
    var edit = (typeof localEditAt !== "undefined" && localEditAt) ? localEditAt : null;
    if(!edit){ try{ edit = Number(localStorage.getItem("questa.localEditAt.v1")) || null; }catch(e){ edit = null; } }
    return syncStatusFrom(cfg, edit, nowMs);
  }catch(e){ return syncStatusFrom({}, null, nowMs); }
}
// Header badge (index.html #syncBadge). Nothing at all when sync is off. Only reports:
// tapping opens Settings, where "Sync now" already is. There is no "round finished"
// hook in sync.js, so a 5 s poll runs ONLY while the page is visible and the badge is
// shown; it reads the small sync config key, never the state.
let _syncBadgeTimer = null;
function updateSyncBadge(st){
  var el = (typeof document !== "undefined" && document.getElementById) ? document.getElementById('syncBadge') : null;
  if(!el) return '';
  var nowMs = Date.now();
  st = st || readSyncStatus(nowMs);
  var mode = '', tip = '', text = '';
  if(st.lost){ mode = 'err'; tip = tr('Dropbox connection lost. Tap to see details.'); }
  else if(st.enabled){
    if(st.unsynced && st.error){ mode = 'err'; tip = tr('Sync problem. Tap to see details.'); }
    else if(st.unsynced){ mode = 'unsynced'; tip = tr('Not synced yet. Your latest changes are only on this device.'); }
    else if(st.stale){ mode = 'stale'; text = staleSyncLabel(st.lastSyncAt, nowMs); tip = text; }
  }
  el.className = mode;
  el.hidden = !mode;
  el.title = tip;
  el.setAttribute('aria-label', tip || tr('Sync status'));
  var lbl = document.getElementById('syncBadgeLbl');
  if(lbl) lbl.textContent = text;
  var visible = !(document.visibilityState && document.visibilityState !== 'visible');
  if(mode && visible){
    if(!_syncBadgeTimer) _syncBadgeTimer = setInterval(function(){ try{ updateSyncBadge(); }catch(e){} }, 5000);
  } else if(_syncBadgeTimer){ clearInterval(_syncBadgeTimer); _syncBadgeTimer = null; }
  return mode;
}
function isLongOffline(snap, nowMs){
  return !!(snap && snap.enabled && snap.lastSyncAt != null && (nowMs - snap.lastSyncAt) > LONG_OFFLINE_MS);
}
// PWA-02: one toast per session when the last sync is more than a day old, so the
// user knows before re-doing work. The long-offline dialog says more, so it wins.
let _staleToastShown = false;
function maybeStaleSyncToast(nowMs){
  if(_staleToastShown) return false;
  if(nowMs == null) nowMs = Date.now();
  var st = readSyncStatus(nowMs);
  if(!st.enabled || st.lastSyncAt == null || st.ageMs <= 86400000) return false;
  if(isLongOffline(_bootSyncSnap, nowMs) && st.lastSyncAt === _bootSyncSnap.lastSyncAt) return false;
  _staleToastShown = true;
  if(typeof toast === "function") toast(tr('{label}. What you see here may be out of date.', {label: staleSyncLabel(st.lastSyncAt, nowMs)}));
  return true;
}
// S3 review M2: at boot (and on return to the page) a sync round starts a moment
// later, so checking at once is a false alarm. Poll the small sync key: a new
// lastSyncAt means the round succeeded (no toast at all); a new lastError means it
// failed (check now); nothing after about 15 s (offline, no round) means check then.
// Reads only; calls no sync function.
const STALE_CHECK_POLL_MS = 1000, STALE_CHECK_MAX_POLLS = 15;
let _staleCheckPending = false;
function scheduleStaleSyncCheck(){
  if(_staleToastShown || _staleCheckPending) return false;
  var read = function(){ try{ return ((typeof syncCfg === "function") ? syncCfg() : _readSyncCfgRaw()) || {}; }catch(e){ return {}; } };
  var base = read();
  if(!base.enabled) return false;
  var baseSync = base.lastSyncAt ? Number(base.lastSyncAt) : null;
  var baseErr = base.lastError ? String(base.lastError) : '';
  var polls = 0;
  _staleCheckPending = true;
  var tick = function(){
    polls++;
    var c = read();
    var last = c.lastSyncAt ? Number(c.lastSyncAt) : null;
    if(last != null && last !== baseSync){ _staleCheckPending = false; return; }
    var failed = !!c.lastError && String(c.lastError) !== baseErr;
    if(!failed && polls < STALE_CHECK_MAX_POLLS){ setTimeout(tick, STALE_CHECK_POLL_MS); return; }
    _staleCheckPending = false;
    if(document.visibilityState === 'hidden') return;   // the visible path schedules again
    maybeStaleSyncToast(Date.now());
  };
  setTimeout(tick, STALE_CHECK_POLL_MS);
  return true;
}
// PWA-24 (decision A): WARNING ONLY. It calls no sync function and does not delay,
// gate or change the first merge; the text is true before and after that merge.
const LONG_OFFLINE_TITLE = trKey('This device has not synced for more than 6 months.');
const LONG_OFFLINE_TEXT = trKey('Items you deleted on your other devices during that time may come back here and on your other devices after this sync. If you see old items reappear, delete them again. If you would rather replace everything on this device with your Dropbox copy, open Settings and use Force pull.');
let _longOfflineShown = false;
// E2: at most one dialog per 24 h across page loads (device-only stamp). A successful
// round makes the stamp irrelevant: the next boot no longer sees a long gap.
const LONG_OFFLINE_WARN_KEY = 'questa.longOfflineWarnedAt.v1';
function longOfflineWarning(nowMs){
  if(_longOfflineShown) return false;
  if(nowMs == null) nowMs = Date.now();
  if(!isLongOffline(_bootSyncSnap, nowMs)) return false;
  var last = 0; try{ last = Number(localStorage.getItem(LONG_OFFLINE_WARN_KEY)) || 0; }catch(e){ last = 0; }
  if(last && nowMs >= last && nowMs - last < 86400000) return false;
  try{ localStorage.setItem(LONG_OFFLINE_WARN_KEY, String(nowMs)); }catch(e){}
  _longOfflineShown = true;
  if(typeof alertDialog === "function") alertDialog(tr(LONG_OFFLINE_TITLE), tr(LONG_OFFLINE_TEXT));
  return true;
}
// Settings sync section: shown until the next successful round changes lastSyncAt.
function longOfflineSettingsLine(cfg){
  if(!isLongOffline(_bootSyncSnap, Date.now())) return '';
  if(cfg && cfg.lastSyncAt && Number(cfg.lastSyncAt) !== _bootSyncSnap.lastSyncAt) return '';
  return '<br><span style="color:#f7a24e">' + esc(tr(LONG_OFFLINE_TITLE)) + ' ' + esc(tr('Items deleted on your other devices may come back. Delete them again if they do.')) + '</span>';
}
// PWA-03: the newest copy that survives a browser wipe of this device -- a backup
// file the user confirmed (lastExportTs) or, with sync on, the last Dropbox round.
function lastOffDeviceCopy(){
  var exp = (S && S.prefs && Number(S.prefs.lastExportTs)) || 0;
  var cfg = {}; try{ cfg = (typeof syncCfg === "function") ? syncCfg() : _readSyncCfgRaw(); }catch(e){ cfg = {}; }
  var sy = (cfg && cfg.enabled && Number(cfg.lastSyncAt)) || 0;
  if(!exp && !sy) return { ts: null, via: '' };
  return (sy > exp) ? { ts: sy, via: trKey('Dropbox sync') } : { ts: exp, via: trKey('backup file') };
}
function _offDeviceText(off, nowMs){
  return (off && off.ts) ? tr('{time} ({name})', {time: _agoText(off.ts, nowMs), name: tr(off.via)}) : tr('never');
}
// Non-blocking, at most once per 7 days (stamp "questa.persistNagAt.v1", device-only).
// Only for a definite "not protected" (false). Unknown (null: iOS, old browsers) never
// nags; the gear's backup nag still covers that case.
function maybeStorageNag(persisted, nowMs){
  if(persisted !== false) return false;
  if(nowMs == null) nowMs = Date.now();
  var off = lastOffDeviceCopy();
  if(off.ts && nowMs - off.ts <= OFF_DEVICE_NAG_MS) return false;
  var last = 0; try{ last = Number(localStorage.getItem("questa.persistNagAt.v1")) || 0; }catch(e){ last = 0; }
  if(last && nowMs >= last && nowMs - last < OFF_DEVICE_NAG_MS) return false;
  // S3 review M1: long toast; the 7-day stamp is written only once it was seen.
  var msg = tr('Your data is not protected from browser cleanup. Last copy outside this device: {time}. Export a backup or turn on Dropbox sync.', {time: off.ts ? _agoText(off.ts, nowMs) : tr('never')});
  if(typeof toastLong === "function") toastLong(msg, function(){ try{ localStorage.setItem("questa.persistNagAt.v1", String(nowMs)); }catch(e){} });
  return true;
}
// Settings "Backup & transfer" rows. Pure: every input is passed in.
function durabilityRowsHtml(persisted, usage, off, nowMs){
  var p = (persisted === true) ? tr('Yes') : (persisted === false) ? tr('No') : tr('Unknown (this browser does not say)');
  var h = '<div class="small durabilityRows" style="margin-top:6px">';
  h += '<div>' + esc(tr('Storage protected from browser cleanup: {state}', {state: p})) + '</div>';
  h += '<div>' + esc(tr('Last copy outside this device: {time}', {time: _offDeviceText(off, nowMs)})) + '</div>';
  if(usage && usage.chars){
    var used = (usage.chars / 1e6).toFixed(1), budget = usage.budget / 1e6;
    if(appLang() !== 'en'){ used = Number(used).toLocaleString(appLocale()); budget = budget.toLocaleString(appLocale()); }
    h += '<div>' + esc(tr('Saved data: {used} MB of about {budget} MB ({pct} %)', {used: used, budget: budget, pct: usage.pct})) + '</div>';
  }
  h += '<div id="storageEstimateRow"></div></div>';
  return h;
}
// Informational only (never drives a warning): the whole origin, events and snapshots included.
function fillStorageEstimate(){
  try{
    if(!(navigator && navigator.storage && typeof navigator.storage.estimate === "function")) return;
    navigator.storage.estimate().then(function(e){
      var el = document.getElementById('storageEstimateRow');
      if(!el || !e || typeof e.usage !== "number") return;
      var mb = e.usage / 1e6;
      var shown = mb < 10 ? mb.toFixed(1) : Math.round(mb);
      if(appLang() !== 'en') shown = Number(shown).toLocaleString(appLocale());
      el.textContent = tr('Browser storage for this site: {size} MB used', {size: shown});
    }).catch(function(){});
  }catch(e){}
}
/* END_DURABILITY_UX */
function resetEverything() {
  confirmDialog(tr('Reset Everything'), tr('Erase ALL progress on this device? This cannot be undone.')).then(async ok => {
    if(!ok) return;
    // #2 this-device-only reset: disconnect sync, wipe IDB syncmeta base +
    // state mirror. NO tombstone-all, NO destructive propagation to other devices.
    // Reconnecting later pulls the world back via keep-by-default merge.
    // 2026-07-15 event-log fix: a reset must also truly erase the event
    // log -- locally AND this device's own /events files in Dropbox -- or a
    // later reconnect resurrects the old Activity Feed entries. Other devices
    // keep their own copies (this-device-only scope, like the task reset).
    const oldDev = (typeof syncDeviceId==='function') ? syncDeviceId() : null;
    const cfgAtReset = (typeof syncCfg==='function') ? syncCfg() : {};
    if(oldDev && cfgAtReset.refreshToken && typeof syncEventsDeleteDevice==='function'){
      // Still connected: token is valid, so delete the remote own files now.
      await syncEventsDeleteDevice(oldDev).catch(function(){
        try{ localStorage.setItem("questa.events.pendingPurgeDev", oldDev); }catch(e){}   // F58: the next connection tries again
      });
    } else if(oldDev && typeof localStorage!=='undefined'){
      // Disconnected at reset time: stash so the delete runs on next connect.
      try{ localStorage.setItem("questa.events.pendingPurgeDev", oldDev); }catch(e){}
    }
    // Wipe the local event log (IndexedDB events store). resetEverything used
    // to leave it intact, contradicting "erase ALL progress".
    if(typeof clearAllEvents==='function'){ await clearAllEvents().catch(function(){}); }
    // Reset event-sync watermarks so no stale ts/rev state survives the reset.
    if(typeof syncCfgSave==='function') syncCfgSave({ evtLastUploadTs: 0, evtFileRevs: {},
      evtFileCounts: {}, evtPushBlocked: {} });   // F27: the old counts made the upload guard take the new log for a lost one
    // Keep deviceId (same device) -- do NOT null it. syncDisconnect preserves it.
    if(typeof syncDisconnect==='function') syncDisconnect();
    if(typeof syncBasePut==='function') syncBasePut(null);
    if(typeof _idbWriteState==='function') _idbWriteState(null).catch(function(){});
    localStorage.removeItem(STORE_KEY);
    try{ localStorage.removeItem(VIEW_KEY); _view.scroll = {}; _drawnTab = null; }catch(e){}
    const seq = _topSeq();
    S = freshState();
    S.__seq = seq;
    save();
    applyWidth();
    applyCardThick();
    closeSheet();
    render();
    // last: until here a failure left them for a restore
    if(typeof clearSnapshotsAndPictures==='function' && !(await clearSnapshotsAndPictures())) toast(tr('Reset done, but some old snapshots or pictures could not be deleted'));
    if(typeof lanternReset==='function') await lanternReset();
  }).catch(e => {
    // 2026-09-18 (round 2): the async body had no .catch, so its rejection was
    // unobserved. The destructive steps run FIRST — the remote /events files are
    // deleted and the local event store is cleared — while the state reset is last.
    // Anything in between (syncCfgSave, syncDisconnect, syncBasePut,
    // localStorage.removeItem) can throw on a storage-blocked origin such as Safari
    // private mode, and then the whole event log was already gone, locally and in
    // Dropbox, with the sheet still open, no toast and nothing in the log. The user
    // would reasonably conclude nothing had happened.
    try{ if(typeof _qDiagPush === "function") _qDiagPush('resetFailed', {error:(e && e.message) || String(e)}); }catch(_){}
    alertDialog(tr('Reset Error'),
      tr('The reset did not finish: {error}\n\nSome data may already have been erased. Check Settings before continuing.', {error: (e && e.message) || String(e)}));
  });
}
// Tooltip delay is fixed at Instant (0); the user-facing control was removed.
function setWidth(px){ S.prefs.width=px; applyWidth(); save(); closeOpt(); openSettings(); }
function setNotesLines(n){ S.prefs.notesLines=n; save(); closeOpt(); openSettings(); }
function setHaptics(n){ S.prefs.haptics=!!n; save(); closeOpt(); openSettings(); }
function setHideSyncDiag(n){ S.prefs.hideSyncDiag=!!n; save(); closeOpt(); openSettings(); render(); }
function setHideConflictDecisions(n){ S.prefs.hideConflictDecisions=!!n; save(); closeOpt(); openSettings(); render(); }
function setShowStreaks(n){ S.prefs.showStreaks=!!n; save(); closeOpt(); openSettings(); render(); }
function setSaveBtnTop(n){ S.prefs.saveBtnTop=!!n; save(); closeOpt(); if(EDIT) drawSheet(); else if(REDIT) openReward(REDIT.id); openSettings(); }
function setAutoBackupTiers(patch){ S.prefs.autoBackupEnabled = Object.assign({}, S.prefs.autoBackupEnabled||{fourHour:false,daily:false,weekly:false,monthly:false}, patch); save(); openSettings(); openOpt('autoBackup'); }   // several can be ticked: the menu stays
function setPause(n){
  // The slots up to now belong to the pause: noted now, so none of them comes right after it.
  if(!n && S.prefs.paused && typeof runReminderPass==='function') runReminderPass();
  S.prefs.paused=!!n; S.prefs.pausedAt=now(); if(n && !Array.isArray(S.prefs.pausedDays)) S.prefs.pausedDays=[]; save(); closeOpt(); openSettings(); renderStats();
}
function setCharName(v){ S.char.name=(v||'').trim()||'Adventurer'; save(); renderStats(); }
function setDeviceName(v){
  if(typeof syncDeviceId!=="function") return;
  const devId=syncDeviceId();
  const name=(v||'').trim();
  S.devices=Array.isArray(S.devices)?S.devices:[];
  let d=S.devices.find(x=>x&&x.id===devId);
  const prevName=d?(d.name||''):'';
  // No real change (e.g. blur without editing, or clearing a name that was
  // never set) — bail WITHOUT creating a junk {name:'',updatedAt:0} placeholder.
  // Fix: run the no-op check BEFORE pushing any placeholder so a stray empty
  // onchange/blur can never manufacture a blank entry that later sync-clobbers
  // a real name on another device (plan §3D).
  if(prevName===name) return;
  if(!d){
    if(!name) return; // clearing a name that doesn't exist yet — nothing to do
    d={id:devId,name:'',updatedAt:0};
    S.devices.push(d);
  }
  d.name=name;
  d.updatedAt=now();
  save();
  logEvent({kind:'devicename', taskTitle:'Device name',
    notes:'Device '+devId.slice(0,6)+' \u2192 "'+(name||'(cleared)')+'"'+(prevName?' (was "'+prevName+'")':''),
    deviceId:devId, deviceName:name, prevDeviceName:prevName});
  openSettings();
}
// One emoji as the eye sees it (many are longer than 2 characters), or up to two letters.
function faceText(v){
  v=(v||'').trim();
  let ch=Array.from(v);
  try{ ch=[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(v)].map(x=>x.segment); }catch(e){}
  return ch.slice(0, ch[0] && ch[0].length>1 ? 1 : 2).join('');
}
function setCharFace(v){
  S.char.face=faceText(v)||'🧙'; save(); renderStats();
  const el=document.getElementById('setFace'); if(el) el.value=S.char.face;
}
// --- Settings rows + foreground options menu -------------------------------
// Build one tappable row: a label + short description on the left, current
// value + chevron on the right. Tapping opens the matching options menu.
function settingRow(key,label,desc,val){
  return '<button class="setItem" type="button" onclick="openOpt(\''+key+'\')">'+
    '<span class="setLabel">'+esc(label)+'</span>'+
    '<span class="setVal">'+esc(val)+'<span class="chev">\u203a</span></span></button>';
}
function closeOpt(){ document.getElementById('optScrim').classList.remove('show'); document.getElementById('optMenu').innerHTML=''; }
function setNotificationsPref(enabled){
  S.prefs.notificationsEnabled = !!enabled;
  save();
  openSettings();
  openOpt('notifications');
}
function requestNotificationPermission(){
  if(!('Notification' in window)){
    toast(tr('Notifications not supported by this browser'));
    return;
  }
  Notification.requestPermission().then(perm=>{
    if(perm==='granted'){
      toast(tr('Permission granted!'));
      setNotificationsPref(true);
    } else {
      toast(perm==='denied' ? tr('Permission: denied') : tr('Permission: default'));
      setNotificationsPref(false);
    }
  }).catch(()=>{
    toast(tr('Permission request failed'));
  });
}
async function testNotification(){
  if(typeof Notification==='undefined' || Notification.permission!=='granted'){
    toast(tr('Notification permission not granted'));
    return;
  }
  if(navigator.serviceWorker && navigator.serviceWorker.controller){
    navigator.serviceWorker.controller.postMessage({
      type: 'SHOW_NOTIFICATION',
      title: tr('Questa Test'),
      body: tr('Notifications are working! ⚔️'),
      tag: 'questa-test'
    });
  } else {
    // No worker in control yet (first start, hard reload). Android's Chrome refuses new Notification().
    const opts = { body: tr('Notifications are working! ⚔️'), tag: 'questa-test' };
    try{
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if(reg && reg.active) await reg.showNotification(tr('Questa Test'), opts);
      else new Notification(tr('Questa Test'), opts);
    }catch(e){ toast(tr('The notification could not be shown')); return; }
  }
  toast(tr('Test notification sent'));
}
// Category definitions for Level 2 settings modal
const CATS = {
  appearance: {
    icon: '🎨', title: trKey('Appearance'),
    settings: [
      { key: 'width', type: 'multi', label: trKey('Interface width'), desc: trKey('Caps the width on a monitor and keeps it centered.') },
      { key: 'notes', type: 'multi', label: trKey('Note lines'), desc: trKey('Lines of a task\'s notes shown in the list preview.') },
      { key: 'cardThick', type: 'slider', label: trKey('Card thickness'), desc: trKey('Minimum height of each card.'), min: 0, max: 60, step: 1, unit: 'px', defLabel: trKey('Default') },
      { key: 'showStreaks', type: 'toggle', label: trKey('Streak badges'), desc: trKey('Show the 🔥 streak count on daily cards. Streaks keep counting either way.') }
    ]
  },
  interaction: {
    icon: '⚙️', title: trKey('Interaction'),
    settings: [
      { key: 'haptics', type: 'toggle', label: trKey('Haptics'), desc: trKey('Vibration on taps and completions.') },
      { key: 'saveBtnTop', type: 'toggle', label: trKey('Save button position'), desc: trKey('Top = centered next to title; Bottom = at foot of sheet.') },
      { key: 'notifications', type: 'multi', label: trKey('Notifications'), desc: trKey('Browser-based notification permission and status.') }
    ]
  },
  activityFeed: {
    icon: '📋', title: trKey('Activity Feed'),
    settings: [
      { key: 'hideSyncDiag', type: 'toggle', label: trKey('Hide sync & diagnostic events'), desc: trKey('Hide background sync (conflict resolved) and diagnostic events from the Activity Feed.') },
      { key: 'hideConflictDecisions', type: 'toggle', label: trKey('Hide conflict decisions'), desc: trKey('Hide sync conflict resolution events from the Activity Feed.') },
      { key: 'pause', type: 'toggle', label: trKey('Pause tracking'), desc: trKey('Prevent HP loss and streak breaks when away. Dailies still give rewards.') }
    ]
  }
};

// Render the category modal (Level 2) for grouped settings
function openCat(catKey){
  const cat = CATS[catKey];
  if(!cat) return;
  let h = '<h4>'+cat.icon+' '+esc(tr(cat.title))+'</h4>';
  cat.settings.forEach(function(s){
    if(s.type === 'toggle'){
      let val;
      if(s.key === 'pause') val = !!S.prefs.paused;
      else if(s.key === 'haptics') val = (S.prefs.haptics !== false);
      else if(s.key === 'showStreaks') val = (S.prefs.showStreaks !== false);
      else val = !!S.prefs[s.key];
      h += '<div class="catSetting">'+
        '<div class="catSettingMain">'+
          '<div class="catSettingLabel">'+esc(tr(s.label))+'</div>'+
          '<label class="toggle"><input type="checkbox" aria-label="'+esc(tr(s.label))+'" '+(val?'checked':'')+' onchange="setCatToggle(\''+s.key+'\',this.checked);openCat(\''+catKey+'\')"><span class="slider"></span></label>'+
        '</div>'+
        '<div class="catSettingDesc">'+esc(tr(s.desc))+'</div>'+
      '</div>';
    } else if(s.type === 'multi'){
      let curVal = '';
      if(s.key === 'width'){
        const widthLabels={430:trKey('Slim'),560:trKey('width|Medium'),720:trKey('Wide'),3000:trKey('Full')};
        const wv=(S.prefs.width||480);
        curVal = tr(widthLabels[wv]||trKey('Custom'));
      } else if(s.key === 'notes'){
        const nl=(S.prefs.notesLines==null?3:S.prefs.notesLines);
        curVal = nl===0?tr('Off'):trn('{n} line', '{n} lines', nl);
      } else if(s.key === 'notifications'){
        curVal = S.prefs.notificationsEnabled?tr('On'):tr('Off');
      }
      h += '<div class="catSetting" onclick="openOpt(\''+s.key+'\')"'+btnA()+'>'+
        '<div class="catSettingMain">'+
          '<div class="catSettingLabel">'+esc(tr(s.label))+'</div>'+
          '<div class="catSettingVal">'+esc(curVal)+' ›</div>'+
        '</div>'+
        '<div class="catSettingDesc">'+esc(tr(s.desc))+'</div>'+
      '</div>';
    } else if(s.type === 'slider'){
      const cp = (S.prefs.cardThick==null?0:Math.min(60,Math.max(0,S.prefs.cardThick)));
      const disp = cp===0?tr(s.defLabel):('+'+cp+' '+s.unit);
      h += '<div class="catSetting">'+
        '<div class="catSettingMain">'+
          '<div class="catSettingLabel">'+esc(tr(s.label))+'</div>'+
          '<div class="catSettingSlider">'+
            '<input type="range" min="'+s.min+'" max="'+s.max+'" step="'+s.step+'" value="'+cp+'" id="catCardThick" oninput="S.prefs.cardThick=+this.value;applyCardThick();document.getElementById(\'catSliderVal\').textContent=(this.value===\'0\'?\''+jsq(tr(s.defLabel))+'\':(\'+\'+this.value+\' '+esc(s.unit)+'\'))" onchange="save()">'+
            '<span class="catSliderVal" id="catSliderVal">'+esc(disp)+'</span>'+
          '</div>'+
        '</div>'+
        '<div class="catSettingDesc">'+esc(tr(s.desc))+'</div>'+
      '</div>';
    }
  });
  h += '<button class="btn ghost optClose" type="button" onclick="closeOpt()">'+esc(tr('Done'))+'</button>';
  document.getElementById('optMenu').innerHTML = h;
  document.getElementById('optScrim').classList.add('show');
}

// Helper to set toggle values from category modal
function chooseAppLang(code){
  setAppLang(code).then(function(){ openSettings(); });
}

function setCatToggle(key, val){
  if(key === 'haptics') setHaptics(val?1:0);
  else if(key === 'saveBtnTop') setSaveBtnTop(val);
  else if(key === 'hideSyncDiag') setHideSyncDiag(val?1:0);
  else if(key === 'hideConflictDecisions') setHideConflictDecisions(val?1:0);
  else if(key === 'pause') setPause(val?1:0);
  else if(key === 'showStreaks') setShowStreaks(val?1:0);
}

// Render the foreground menu for a given setting key over a dim backdrop.
function openOpt(key){
  let h='';
  if(key==='width'){
    const wv=(S.prefs.width||480);
    h+='<h4>'+esc(tr('Interface width'))+'</h4>';
    h+='<p class="optHint">'+esc(tr('On a phone it always fills the screen. This caps the width on a monitor and keeps it centered.'))+'</p>';
    h+='<div class="optChoices">'+
      [[trKey('Slim'),430],[trKey('width|Medium'),560],[trKey('Wide'),720],[trKey('Full'),3000]].map(o=>
        '<button type="button" class="'+(wv===o[1]?'on':'')+'" onclick="setWidth('+o[1]+')"><span>'+esc(tr(o[0]))+'</span></button>').join('')+
      '</div>';
  } else if(key==='notes'){
    const nl=(S.prefs.notesLines==null?3:S.prefs.notesLines);
    h+='<h4>'+esc(tr('Note lines on cards'))+'</h4>';
    h+='<p class="optHint">'+esc(tr('How many lines of a task\'s notes preview on the list (default 3, like Habitica).'))+'</p>';
    h+='<div class="optChoices">'+
      [[tr('Off'),0]].concat([1,2,3,5].map(n=>[trn('{n} line', '{n} lines', n),n])).map(o=>
        '<button type="button" class="'+(nl===o[1]?'on':'')+'" onclick="setNotesLines('+o[1]+')"><span>'+esc(o[0])+'</span></button>').join('')+
      '</div>';
  } else if(key==='notifications'){
    const ne=S.prefs.notificationsEnabled;
    const perm=typeof Notification!=='undefined'?Notification.permission:'default';
    h+='<h4>'+esc(tr('Notifications'))+'</h4>';
    h+='<p class="optHint">'+esc(tr('Local reminders for habits, dailies, and to-dos. They fire only while Questa is open (or through the Android app) — a web app cannot wake itself once closed. A reminder that passed today is shown marked {state} when you come back; ones from earlier days (up to 7) are listed at the top of the app.')).replace('{state}', () => '<b>'+esc(tr('Missed'))+'</b>')+'</p>';
    h+='<div class="optChoices">';
    h+='<button type="button" class="'+(ne?'on':'')+'" onclick="setNotificationsPref(true)">'+esc(tr('On'))+'</button>';
    h+='<button type="button" class="'+(ne?'':'on')+'" onclick="setNotificationsPref(false)">'+esc(tr('Off'))+'</button>';
    h+='</div>';
    const permName={granted:trKey('permission|granted'), denied:trKey('permission|denied'), default:trKey('permission|default')}[perm];
    h+='<p class="optHint" style="margin-top:8px">'+esc(tr('System Permission: {state}')).replace('{state}', () => '<b>'+esc(permName?tr(permName):perm)+'</b>')+'</p>';
    if(perm!=='granted'){
      h+='<button type="button" class="btn primary" style="margin-top:10px;width:100%" onclick="requestNotificationPermission()">'+esc(tr('Request Permission'))+'</button>';
    } else {
      h+='<button type="button" class="btn ghost" style="margin-top:10px;width:100%" onclick="testNotification()">'+esc(tr('Send Test Notification'))+'</button>';
    }
  } else if(key==='drag'){
    const ddv=(S.prefs.dragDelay==null?DRAG_DELAY_DEFAULT:Math.min(300,Math.max(100,S.prefs.dragDelay)));
    h+='<h4>'+esc(tr('Card drag delay'))+'</h4>';
    h+='<p class="optHint">'+esc(tr('How long to hold a card still before it lifts for reordering on touch (default 100\u00a0ms). Lower = quicker pickup; higher values can make the card freeze while the page scrolls on some phones.'))+'</p>';
    h+='<div class="optSlide">'+
      '<div class="sVal"><span id="ddVal">'+ddv+'</span> ms</div>'+
      '<input type="range" id="ddRange" min="100" max="300" step="10" value="'+ddv+'" '+
        'oninput="document.getElementById(\'ddVal\').textContent=this.value" '+
        'onchange="setDragDelay(this.value)">'+
      '<div class="sEnds"><span>100</span><span>300</span></div>'+
      '</div>';
  } else if(key==='autoBackup'){
    const _ab=S.prefs.autoBackupEnabled||{fourHour:false,daily:false,weekly:false,monthly:false};
    h+='<h4>'+esc(tr('Auto-backup to Dropbox'))+'</h4>';
    h+='<p class="optHint">'+esc(tr('A full backup (same as Export) goes to Dropbox on each cadence you check. Each tier keeps its own cycling window on this device. Multiple devices each keep separate files (by device id). Missed windows don\u2019t stack.'))+'</p>';
    h+='<div class="optTiers">';
    [['fourHour',trKey('backup|4-hourly'),trKey('Fires at most once per sync, ~4h apart'),10],
     ['daily',trKey('backup|Daily'),trKey('Runs on first sync after local midnight'),7],
     ['weekly',trKey('backup|Weekly'),trKey('Runs on first sync after Monday midnight'),4],
     ['monthly',trKey('backup|Monthly'),trKey('Runs on first sync after 1st-of-month'),4]].forEach(function(t){
      h+='<div class="optTier" onclick="setAutoBackupTiers({'+t[0]+':!S.prefs.autoBackupEnabled.'+t[0]+'})"'+btnA('','checked',_ab[t[0]])+'>'+
        '<span class="optTierCheck" aria-hidden="true">'+(_ab[t[0]]?'\u2611':'\u2610')+'</span>'+
        '<span class="optTierLabel">'+esc(tr(t[1]))+'</span>'+
        '<span class="optTierMeta">('+esc(trn('keeps last {n}', 'keeps last {n}', t[3]))+')</span>'+
        '<div class="optTierDesc">'+esc(tr(t[2]))+'</div>'+
        '</div>';
    });
    h+='</div>';
    h+='<p class="optHint" style="margin-top:12px">'+esc(tr('Local IndexedDB snapshots (automatic) are separate from these Dropbox export backups.'))+'</p>';
  }
  else if(key==='pause'){
    const pv=!!S.prefs.paused;
    h+='<h4>'+esc(tr('Pause tracking'))+'</h4>';
    h+='<p class="optHint">'+esc(tr('When On, your character does not lose HP and your streak counters do not break while you are away. Dailies can still be completed for rewards.'))+'</p>';
    h+='<div class="optChoices">';
    h+='<button type="button" class="'+(pv?'on':'')+'" onclick="setPause(1)">'+esc(tr('On'))+'</button>';
    h+='<button type="button" class="'+(pv?'':'on')+'" onclick="setPause(0)">'+esc(tr('Off'))+'</button>';
    h+='</div>';
  }
  h+='<button class="btn ghost optClose" type="button" onclick="closeOpt()">'+esc(tr('Done'))+'</button>';
  document.getElementById('optMenu').innerHTML=h;
  document.getElementById('optScrim').classList.add('show');
}
// Slider commit for card drag delay: clamp to 100-300, persist live, refresh display.
function setDragDelay(v){
  let n=parseInt(v,10); if(!isFinite(n)) n=DRAG_DELAY_DEFAULT;
  n=Math.min(300,Math.max(100,n));
  S.prefs.dragDelay=n; save(); openSettings();
}
// Complete single-file backup: the localStorage S object PLUS the IndexedDB
// event log, embedded under an `events` key. Async because reading IDB is async;
// localStorage stays lean (events are only added to the export blob, never back
// into S — migrate() strips `events` on import). Falls back to S-only if IDB is
// unavailable so export never fails outright.
// --- Tokenized export (schema 2) -----------------------------------------
// Shrinks the on-disk backup without zip: replace repeated field names,
// enum strings (kind/source) and task titles/ids with dictionary indices.
// Tokenized form lives ONLY in the export file; IndexedDB keeps full objects.
// See .kilo/plans/1784185676821-tokenized-export-archiving-handover.md.
const _EXPORT_FIELD_MAP = {
  ts:'t', uid:'u', dev:'d', kind:'k', taskTitle:'n', notes:'no', id:'i',
  taskType:'ty', taskId:'ti', streak:'st', reward:'rw', repeat:'rp',
  checklist:'cl', changes:'ch', subId:'si', subText:'sx', done:'do',
  clawback:'cb', deviceId:'di', deviceName:'dn', prevDeviceName:'pn',
  createdAt:'ca', completedAt:'co', dir:'dr', reps:'rs', value:'v',
  dmg:'dg', cost:'ct', effect:'ef', counter:'cr', preBumpSeq:'ps',
  storedSeq:'ss', granted:'gr', log:'lg', detail:'dt', visibilityState:'vs',
  hidden:'hd', dirty:'dy', found:'fd', idbSeq:'is', liveSeq:'ls',
  winner:'wn', loser:'lo', charTitle:'ctt', day:'dyy', late:'lt',
  source:'o', synthetic:'sy', repCounted:'rc', inferred:'in'
};
// Three event fields with short names that no code stands for (the Android app and older
// versions wrote src, _hlcHeal writes was and to). Reading accepts them, because
// existing backups hold them; buildBackupFile leaves them out, because every older
// version refuses a file that has them. A NEW event field needs a longer name.
const _EXPORT_KNOWN_LONG = ['src','was','to'];
function _tokenizeEvents(eventsArr){
  const events = eventsArr||[];
  const kindArr=[], srcArr=[], tidArr=[], titleArr=[];
  // Object.create(null): no inherited keys, so a task titled "constructor" or
  // "__proto__" behaves like any other string. See idx() below (2026-09-18 round 2).
  const kindIdx=Object.create(null), srcIdx=Object.create(null), tidIdx=Object.create(null), titleIdx=Object.create(null);
  // 2026-09-18: -1 means "this field was null". _detokenizeEvents restores it AS
  // null instead of indexing past the end of the dictionary. Previously K[-1] was
  // undefined, JSON.stringify dropped the key entirely, and because the integrity
  // hash is computed on the DETOKENIZED object the backup then failed its own hash
  // gate and was refused with "corrupted or tampered with".
  // 2026-09-18 (round 2): OWN-property lookup, not `v in map`. `in` walks the
  // prototype chain, so a taskTitle of "constructor", "toString", "valueOf",
  // "hasOwnProperty", "isPrototypeOf", "toLocaleString" or "propertyIsEnumerable"
  // was already "in" a plain {} — never added to the dictionary — and map[v]
  // returned the inherited FUNCTION, which JSON.stringify drops. "__proto__" was
  // worse: map[v]=n is a silent prototype write and map[v] reads back
  // Object.prototype. Task titles are free user text, so this is user-reachable,
  // and because the integrity hash is computed on the DETOKENIZED object the
  // result is that EVERY backup that user ever writes is refused on import as
  // "corrupted or tampered with" — the restore path is gone entirely.
  // The maps below are Object.create(null); the emitted token dictionary is
  // unchanged, so older builds still read these files.
  function idx(arr,map,v){ if(v==null) return -1; if(!Object.prototype.hasOwnProperty.call(map,v)){ map[v]=arr.length; arr.push(v); } return map[v]; }
  const out = events.map(function(e){
    const o={};
    for(const f in e){
      const v=e[f];
      if(f==='uid'||f==='dev'||f==='id'){ o[f]=v; continue; }
      const sk=_EXPORT_FIELD_MAP[f];
      if(!sk){ o[f]=v; continue; }
      if(f==='kind') o[sk]=idx(kindArr,kindIdx,v);
      else if(f==='source') o[sk]=idx(srcArr,srcIdx,v);
      else if(f==='taskId') o[sk]=idx(tidArr,tidIdx,v);
      else if(f==='taskTitle') o[sk]=idx(titleArr,titleIdx,v);
      // 2026-09-19 (round 3, review item 7): an explicit null used to be
      // squashed to 0 and read back as false, so "not known" became "no". It
      // is now carried as JSON null. A -1 sentinel was the obvious fix and is
      // the WRONG one: an older build's detokenizer is `e[f] = !!v`, and
      // !!(-1) is TRUE, so every null would have flipped to yes on an older
      // device. !!null is false, so an older build degrades to exactly the
      // lossy-but-safe behaviour it has today instead of inventing a value.
      else if(f==='synthetic'||f==='repCounted'||f==='inferred'||f==='done') o[sk]=(v==null)?null:(v?1:0);
      else o[sk]=v;
    }
    return o;
  });
  return { E: out, K: kindArr, SRC: srcArr, TID: tidArr, TT: titleArr };
}
// Reverse _tokenizeEvents. Returns an array of full event objects.
function _detokenizeEvents(env){
  if(!env || !Array.isArray(env.E)) return [];
  const K=env.K||[], SRC=env.SRC||[], TID=env.TID||[], TT=env.TT||[];
  const RM = (function(){ const m={}; for(const k in _EXPORT_FIELD_MAP) m[_EXPORT_FIELD_MAP[k]]=k; return m; })();
  return env.E.map(function(o){
    const e={};
    for(const sk in o){
      const v=o[sk];
      if(sk==='uid'||sk==='dev'||sk==='id'){ e[sk]=v; continue; }
      // 2026-09-19 (round 3, review item 5): this was `RM[sk] || sk`, which
      // RENAMED an unknown code instead of rejecting it. A newer build adds a
      // field code, this build does not know it, and `|| sk` kept the raw token
      // as the field name -- so the record silently changed shape and imported
      // as a half-readable ghost with no warning at all.
      //
      // `|| sk` was doing TWO jobs, which is why it looked harmless. A key in E
      // is either a SHORT CODE (a value of _EXPORT_FIELD_MAP) or a LONG field
      // name that the tokenizer passed through untouched, because
      // _tokenizeEvents writes `o[f]=v` for any field the map does not cover
      // (e.g. `winnerDev`). Only the first kind can be 'from a newer build'.
      //
      // The two namespaces are told apart by shape: EVERY value in
      // _EXPORT_FIELD_MAP is 1-3 lowercase letters, and no long event field
      // name is, except the three in _EXPORT_KNOWN_LONG. So a key that LOOKS like
      // a short code but is not in the map can only come from a build that knows
      // a code this one does not.
      // INVARIANT: keep every _EXPORT_FIELD_MAP value inside /^[a-z]{1,3}$/ and
      // keep every long event field name outside it (AGENTS.md section 6).
      let f = RM[sk];
      if(f === undefined){
        if(/^[a-z]{1,3}$/.test(sk) && _EXPORT_KNOWN_LONG.indexOf(sk)===-1){
          const err = new Error('Unknown export field code "' + sk + '"');
          err.code = 'QUESTA_UNKNOWN_FIELD_CODE';
          err.fieldCode = sk;
          throw err;
        }
        f = sk;   // untokenized long field name: carried through as it always was
      }
      // 2026-09-18: `v === -1` is the tokenizer's encoding of null (see idx() in
      // _tokenizeEvents). Restore null rather than reading past the dictionary,
      // which yielded undefined and silently dropped the key — breaking the
      // round-trip the hash gate depends on.
      if(sk==='k') e.kind = (v===-1) ? null : K[v];
      else if(sk==='o') e.source = (v===-1) ? null : SRC[v];
      else if(sk==='ti') e.taskId = (v===-1) ? null : TID[v];
      else if(sk==='n') e.taskTitle = (v===-1) ? null : TT[v];
      // 2026-09-19 (round 3, review item 7): null means null. `!!v` alone
      // turned the tokenizer's null into false and lost the distinction.
      else if(sk==='sy'||sk==='rc'||sk==='in'||sk==='do') e[f] = (v===null) ? null : !!v;
      else e[f]=v;
    }
    return e;
  });
}
// Generic recursive field-name tokenizer for the snapshot. Builds a
// frequency-ordered field map (most common field names get the shortest codes)
// so the embedded map is small and the hash stays stable across re-exports.
// Applied recursively to tasks/rewards/tags/charHistory/history/deletions/
// devices/monthlyBackups/habiticaHistory/prefs.an/_joinConflicts etc. This is
// what actually shrinks the multi-MB snapshot (tasks + habiticaHistory dominate).
// Tokenized form is export-only; live S / IndexedDB keep full field names, and
// importData detokenizes fully before migrate() consumes the object.
function _buildFieldMap(snap){
  // Object.create(null) for the same reason as _tokenizeEvents' dictionaries
  // (2026-09-18 round 2): a snapshot key named __proto__ or constructor otherwise
  // never becomes an own property, so it silently drops out of the field map.
  const freq=Object.create(null);
  (function walk(o){
    if(Array.isArray(o)){ for(let i=0;i<o.length;i++) walk(o[i]); }
    else if(o && typeof o==='object'){ for(const k in o){ freq[k]=(freq[k]||0)+1; walk(o[k]); } }
  })(snap);
  const keys=Object.keys(freq).sort(function(a,b){ return freq[b]-freq[a]; });
  const map={}; let i=0;
  function nextCode(){ let s='', n=i; do{ s=String.fromCharCode(97+(n%26))+s; n=Math.floor(n/26); }while(n>0); i++; return s; }
  for(let j=0;j<keys.length;j++) map[keys[j]]=nextCode();
  return map;
}
function _tokDeep(o, fm){
  if(Array.isArray(o)){ const r=[]; for(let i=0;i<o.length;i++) r.push(_tokDeep(o[i], fm)); return r; }
  if(o && typeof o==='object'){ const r={}; for(const k in o){ r[fm[k]||k]=_tokDeep(o[k], fm); } return r; }
  return o;
}
function _detDeep(o, rmap){
  if(Array.isArray(o)){ const r=[]; for(let i=0;i<o.length;i++) r.push(_detDeep(o[i], rmap)); return r; }
  if(o && typeof o==='object'){ const r={}; for(const k in o){ r[rmap[k]||k]=_detDeep(o[k], rmap); } return r; }
  return o;
}
function _tokenizeSnapshot(s){
  const snap={};
  for(const k in s){ if(k!=='events') snap[k]=s[k]; }
  const fm=_buildFieldMap(snap);
  return { S: _tokDeep(snap, fm), FM: fm };
}
function _detokenizeSnapshot(tok){
  const fm = (tok && tok.FM) || {};
  // Reverse the long->short field map into short->long for detokenization.
  const rmap={}; for(const k in fm) rmap[fm[k]]=k;
  const s = (tok && tok.S) || {};
  return _detDeep(s, rmap);
}

/* BEGIN_GRANULAR_IO_HELPERS */
// --- Granular export / import sections ---------------------------------------
// ONE registry drives both directions: the export picker, the import picker, the
// counts shown in each, slicing a snapshot down to the ticked boxes, and applying
// a file's section back onto live state. A new section means ONE new entry here.
//
// Load-bearing design notes:
//  * pick(src) returns ONLY the top-level keys its section owns, and returns an
//    EMPTY object when it owns nothing in that state. A partial export therefore
//    OMITS an unselected key entirely instead of writing an empty array --
//    absence is exactly how detectExportSections() decides "that box is not in
//    this file". Writing `tasks: []` would read back as "import zero tasks",
//    which on Replace means "delete them all".
//  * has(data) must succeed on a legacy schema-1 file that carries no
//    _backup.sections manifest, so the three task sections key off the presence
//    of the `tasks` ARRAY, not off a non-zero count. A full backup holding zero
//    habits still offers the Habits box, so Replace can legitimately empty it.
//  * merge never treats a missing timestamp as a losing value. Unknown resolves
//    to "keep the local record", never to "drop it" -- the same polarity rule the
//    sync.js merge sites live under, where clamping to 0 destroys data rather
//    than losing a tiebreak.
function _tasksOfType(list, ty){
  return (list||[]).filter(function(t){ return t && t.type===ty; });
}
// Recency score for one record. Absent stamps score 0, and 0 can only ever LOSE
// a comparison below (strictly-greater), never win one -- so an unstamped
// incoming record can never evict a local one.
function _ioRecTs(r){
  if(!r) return 0;
  const u = (typeof r.updatedAt==='number') ? r.updatedAt : 0;
  const c = (typeof r.createdAt==='number') ? r.createdAt : 0;
  return u>c ? u : c;
}
// Union two id-keyed lists. Incoming replaces local ONLY when strictly newer; a
// tie -- including the 0/0 "neither side is stamped" case -- keeps local. Records
// present only locally are always kept, so this can never shrink a list. That is
// the whole point of Merge mode.
function _ioMergeById(local, incoming){
  const out = (local||[]).slice();
  const at = {};
  out.forEach(function(r,i){ if(r && r.id!=null) at[String(r.id)]=i; });
  (incoming||[]).forEach(function(r){
    if(!r) return;
    if(r.id==null){ out.push(r); return; }
    const k = String(r.id);
    const i = at[k];
    if(i===undefined){ at[k]=out.length; out.push(r); return; }
    if(_ioRecTs(r) > _ioRecTs(out[i])) out[i] = r;
  });
  return out;
}
// Object sections under Merge: LOCAL wins field by field, incoming only fills
// keys the local object does not already have. Nothing the user can see on this
// device changes value; the file can only add what is missing.
function _ioMergeObj(local, incoming){
  const out = Object.assign({}, incoming||{});
  const l = local||{};
  for(const k in l) out[k] = l[k];
  return out;
}
// Merge keeps the character of this device, unless it is the untouched one of a new
// installation (same rule as the first sync: level 1, no XP, no gold, 50 HP).
function _ioTakesChar(local, mode){
  const c = local||{};
  return mode!=='merge' || (!c.reborn && (c.lvl||1)<=1 && !c.xp && !c.gold && (c.maxHp||50)<=50);
}
function _ioChar(local, incoming, mode){
  if(_ioTakesChar(local, mode)) return incoming;
  const kept = _ioMergeObj(local, incoming);
  if(!(local && local.reborn)) delete kept.reborn;   // a rebirth that is only in the file is none here
  return kept;
}
// Replace/merge one task TYPE without disturbing the other two. The new block is
// dropped in at the position the first task of that type occupied, so manual
// ordering of the surrounding types survives an import of just one type.
function _ioApplyTaskType(tgt, data, ty, mode){
  let inc = _tasksOfType(data.tasks, ty);
  // The day marker (lastCron) stays the one of this device, so a tick from an
  // earlier day in the file must not count as done today.
  if(ty==='daily' && typeof normalizeDailyResets==='function') inc = normalizeDailyResets(inc, tgt.lastCron);
  const cur = tgt.tasks || [];
  const next = (mode==='merge') ? _ioMergeById(_tasksOfType(cur, ty), inc) : inc;
  const out = []; let placed = false;
  cur.forEach(function(t){
    if(t && t.type===ty){
      if(!placed){ placed = true; next.forEach(function(x){ out.push(x); }); }
      return;
    }
    out.push(t);
  });
  if(!placed) next.forEach(function(x){ out.push(x); });
  tgt.tasks = out;
}
// Concat + de-duplicate a plain log array by JSON identity. Used for the history
// group, whose records carry no stable id.
function _ioMergeLog(local, incoming){
  const out = (local||[]).slice();
  const seen = {};
  out.forEach(function(r){ try{ seen[JSON.stringify(r)]=1; }catch(e){} });
  (incoming||[]).forEach(function(r){
    let k; try{ k = JSON.stringify(r); }catch(e){ k = null; }
    if(k!==null && seen[k]) return;
    if(k!==null) seen[k]=1;
    out.push(r);
  });
  return out;
}
const IO_SECTIONS = [
  { key:'char', label:trKey('Character'), hint:trKey('Level, XP, gold, HP and class.'),
    count:function(s){ return (s && s.char) ? 1 : 0; },
    has:function(d){ return !!(d && d.char && typeof d.char==='object'); },
    pick:function(s){ return (s && s.char) ? {char:s.char} : {}; },
    apply:function(tgt, d, mode){ tgt.char = _ioChar(tgt.char, d.char, mode); } },

  { key:'habits', label:trKey('Habits'), hint:trKey('Repeatable good/bad habit buttons.'),
    count:function(s){ return _tasksOfType(s && s.tasks, 'habit').length; },
    has:function(d){ return !!(d && Array.isArray(d.tasks)); },
    pick:function(s){ const a=_tasksOfType(s && s.tasks,'habit'); return a.length?{tasks:a}:{tasks:[]}; },
    apply:function(tgt, d, mode){ _ioApplyTaskType(tgt, d, 'habit', mode); } },

  { key:'dailies', label:trKey('Dailies'), hint:trKey('Tasks that repeat on a schedule, with streaks.'),
    count:function(s){ return _tasksOfType(s && s.tasks, 'daily').length; },
    has:function(d){ return !!(d && Array.isArray(d.tasks)); },
    pick:function(s){ const a=_tasksOfType(s && s.tasks,'daily'); return a.length?{tasks:a}:{tasks:[]}; },
    apply:function(tgt, d, mode){ _ioApplyTaskType(tgt, d, 'daily', mode); } },

  { key:'todos', label:trKey('To-dos'), hint:trKey('One-off tasks and their checklists.'),
    count:function(s){ return _tasksOfType(s && s.tasks, 'todo').length; },
    has:function(d){ return !!(d && Array.isArray(d.tasks)); },
    pick:function(s){ const a=_tasksOfType(s && s.tasks,'todo'); return a.length?{tasks:a}:{tasks:[]}; },
    apply:function(tgt, d, mode){ _ioApplyTaskType(tgt, d, 'todo', mode); } },

  { key:'rewards', label:trKey('Rewards'), hint:trKey('Things you spend gold on.'),
    count:function(s){ return ((s && s.rewards)||[]).length; },
    has:function(d){ return !!(d && Array.isArray(d.rewards)); },
    pick:function(s){ return {rewards:((s && s.rewards)||[])}; },
    apply:function(tgt, d, mode){ tgt.rewards = (mode==='merge') ? _ioMergeById(tgt.rewards, d.rewards) : (d.rewards||[]); } },

  { key:'tags', label:trKey('Tags'), hint:trKey('Labels you sort tasks by.'),
    count:function(s){ return ((s && s.tags)||[]).length; },
    has:function(d){ return !!(d && Array.isArray(d.tags)); },
    pick:function(s){ return {tags:((s && s.tags)||[])}; },
    apply:function(tgt, d, mode){ tgt.tags = (mode==='merge') ? _ioMergeById(tgt.tags, d.tags) : (d.tags||[]); } },

  { key:'prefs', label:trKey('Settings'), hint:trKey('Layout, sync options and app preferences.'),
    count:function(s){ return (s && s.prefs) ? Object.keys(s.prefs).length : 0; },
    has:function(d){ return !!(d && d.prefs && typeof d.prefs==='object'); },
    pick:function(s){ const o={}; if(s && s.prefs) o.prefs=s.prefs; if(s && s.lastCron!=null) o.lastCron=s.lastCron; return o; },
    apply:function(tgt, d, mode){
      // lastCron is in the file, but it belongs to the dailies: taking it here would
      // run today's rollover a second time.
      const an = (tgt.prefs && tgt.prefs.an)||{}, inAn = (d.prefs && d.prefs.an)||{};
      tgt.prefs = (mode==='merge') ? _ioMergeObj(tgt.prefs, d.prefs) : (d.prefs||{});
      if(mode==='merge') tgt.prefs.an = Object.assign(_ioMergeObj(an, inAn),
        {views:_ioMergeById(an.views, inAn.views), metrics:_ioMergeById(an.metrics, inAn.metrics)});
    } },

  { key:'history', label:trKey('History'), hint:trKey('Daily/character history and monthly backup records.'),
    count:function(s){ return (((s&&s.history)||[]).length) + (((s&&s.charHistory)||[]).length) + (((s&&s.monthlyBackups)||[]).length); },
    has:function(d){ return !!(d && (Array.isArray(d.history) || Array.isArray(d.charHistory) || Array.isArray(d.monthlyBackups))); },
    pick:function(s){ const o={};
      if(s && Array.isArray(s.history)) o.history=s.history;
      if(s && Array.isArray(s.charHistory)) o.charHistory=s.charHistory;
      if(s && Array.isArray(s.monthlyBackups)) o.monthlyBackups=s.monthlyBackups;
      return o; },
    apply:function(tgt, d, mode){
      if(Array.isArray(d.history)) tgt.history = (mode==='merge') ? _ioMergeLog(tgt.history, d.history) : d.history;
      if(Array.isArray(d.charHistory)) tgt.charHistory = (mode==='merge') ? _ioMergeLog(tgt.charHistory, d.charHistory) : d.charHistory;
      if(Array.isArray(d.monthlyBackups)) tgt.monthlyBackups = (mode==='merge') ? _ioMergeLog(tgt.monthlyBackups, d.monthlyBackups) : d.monthlyBackups;
    } },

  { key:'devices', label:trKey('Devices'), hint:trKey('Known devices and deletion tombstones.'),
    count:function(s){ return (((s&&s.devices)||[]).length) + (((s&&s.deletions)||[]).length); },
    has:function(d){ return !!(d && (Array.isArray(d.devices) || Array.isArray(d.deletions))); },
    pick:function(s){ const o={};
      if(s && Array.isArray(s.devices)) o.devices=s.devices;
      if(s && Array.isArray(s.deletions)) o.deletions=s.deletions;
      return o; },
    apply:function(tgt, d, mode){
      if(Array.isArray(d.devices)) tgt.devices = (mode==='merge') ? _ioMergeById(tgt.devices, d.devices) : d.devices;
      // Tombstones are never merged away: dropping a deletion record resurrects a
      // task the user deleted, so even Replace keeps the union of both sides.
      if(Array.isArray(d.deletions)) tgt.deletions = _ioMergeLog(tgt.deletions, d.deletions);
    } },

  { key:'events', label:trKey('Event log'), hint:trKey('Every tap, completion and subtask change.'),
    count:function(s){ return ((s && s.events)||[]).length; },
    has:function(d){ return !!(d && Array.isArray(d.events)); },
    pick:function(){ return {}; },  // events ride in their own envelope slot, not the snapshot
    // Events are written to IndexedDB by the async union-add path in
    // applyImportSections(), never from here. Both modes append; neither removes.
    apply:function(){} }
];
function ioSectionByKey(k){
  for(let i=0;i<IO_SECTIONS.length;i++){ if(IO_SECTIONS[i].key===k) return IO_SECTIONS[i]; }
  return null;
}
function ioAllSectionKeys(){ return IO_SECTIONS.map(function(s){ return s.key; }); }
function ioIsFullSelection(keys){
  const sel={}; (keys||[]).forEach(function(k){ sel[k]=true; });
  return IO_SECTIONS.every(function(s){ return s.optional || !!sel[s.key]; });
}
// Build the export snapshot from only the ticked sections. Arrays contributed by
// more than one section under the same key (the three task types all write
// `tasks`) are concatenated, not overwritten.
function sliceStateForExport(s, keys){
  const sel={}; (keys||[]).forEach(function(k){ sel[k]=true; });
  const out={};
  if(s && s.version!=null) out.version = s.version;   // schema marker; join_exports.py reads it
  IO_SECTIONS.forEach(function(sec){
    if(!sel[sec.key]) return;
    const part = sec.pick(s) || {};
    for(const k in part){
      const v = part[k];
      if(Array.isArray(v) && Array.isArray(out[k])) out[k] = out[k].concat(v);
      else out[k] = v;
    }
  });
  return out;
}
// Which boxes does this FILE contain? A manifest (_backup.sections, written by
// this build) is authoritative. Without one -- every legacy schema-1 and schema-2
// full backup -- fall back to inspecting the payload, which is why has() keys off
// container presence rather than item counts.
function detectExportSections(data){
  const out=[];
  if(!data || typeof data!=='object') return out;
  const man = (data._backup && Array.isArray(data._backup.sections)) ? data._backup.sections : null;
  IO_SECTIONS.forEach(function(sec){
    // An optional box is found by its key alone, not by the manifest.
    if(sec.optional){ if(sec.has(data)) out.push(sec.key); return; }
    if(man){ if(man.indexOf(sec.key)!==-1) out.push(sec.key); return; }
    if(sec.has(data)) out.push(sec.key);
  });
  return out;
}
// Sections a newer version wrote and this one cannot read.
function _ioUnknownSections(data){
  const man = (data && data._backup && Array.isArray(data._backup.sections)) ? data._backup.sections : [];
  return man.filter(function(k){ return !ioSectionByKey(k); });
}
// Item count for one section AS IT SITS IN A FILE. Same shape as count(), which
// reads live state -- the file is just another state-shaped object.
function countExportSection(key, data){
  const sec = ioSectionByKey(key);
  if(!sec || !data) return 0;
  try{ return sec.count(data)||0; }catch(e){ return 0; }
}
// Apply the ticked sections of `data` onto `tgt` (live state) in the given mode.
// Returns the same object. Sections NOT ticked are never read and never written,
// which is the guarantee the import dialog makes to the user.
function applySectionsToState(tgt, data, keys, mode){
  const sel={}; (keys||[]).forEach(function(k){ sel[k]=true; });
  IO_SECTIONS.forEach(function(sec){
    if(!sel[sec.key]) return;
    if(!sec.has(data)) return;
    sec.apply(tgt, data, (mode==='merge') ? 'merge' : 'replace');
  });
  return tgt;
}
/* END_GRANULAR_IO_HELPERS */

// ---- The Lantern Road: what the app gives the game, and its part in backups --------
// The game is kept by lantern-store.js, which loads after this file.
// Its box is added here: the helpers above work on the state S only, the game is not in S.
IO_SECTIONS.push({ key:'lantern', label:trKey('The Lantern Road'), hint:trKey('The story game.'), optional:true,
  count:function(d){ return (d && d.lantern) ? 1 : 0; },
  has:function(d){ return !!d && Object.prototype.hasOwnProperty.call(d, 'lantern'); },
  pick:function(){ return {}; },
  apply:function(){} });   // lanternImport() does it

var _lanternBook = null, _lanternBookLoad = null, _lanternStarted = false;
var _lanternTimer = null, _lanternCounting = false, _lanternAgain = false;
var _lanternFiles = new WeakMap();   // import data -> the game taken out of it

// The switch of this device; on unless switched off, as on Android.
function lanternOn(){
  try{ return localStorage.getItem('questa.lantern.on')!=='0'; }catch(e){ return false; }
}
function lanternZone(){ return Intl.DateTimeFormat().resolvedOptions().timeZone; }

function lanternFetch(path){
  return fetch(path).then(function(r){
    if(!r.ok) throw new Error(path + ': ' + r.status);
    return r.json();
  });
}
// Resolves {full}, the book of The Lantern Road, or null.
function lanternBook(){
  if(typeof LanternStory==="undefined") return Promise.resolve(null);
  if(!_lanternBookLoad) _lanternBookLoad = LanternStory.load(lanternFetch).then(function(full){
    _lanternBook = { full: full };
    return _lanternBook;
  }).catch(function(e){ console.warn('lantern story', e); _lanternBookLoad = null; return null; });
  return _lanternBookLoad;
}

// Resolves {packId: book} of the stories on this device, also while the game is switched off.
function lanternBooks(){
  const packs = typeof LanternStore==="undefined" ? Promise.resolve({})
    : LanternStore.packsReady().then(function(){ return LanternStore.books(); });
  return Promise.all([packs, lanternBook()]).then(function(got){
    const all = Object.assign({}, got[0]);
    if(got[1]) all['lantern-road'] = got[1].full;
    return all;
  });
}

// [time, class] of the last rebirth, or null.
function lanternReborn(){
  const at = _charReborn(S.char);
  return at && REBIRTH.classes.some(k=>k[0]===S.char.cls) ? [at, S.char.cls] : null;
}

// rebornAt: the last rebirth the story knows of.
function lanternSetClass(classId, rebornAt){
  const born = lanternReborn();
  if(S.char.cls===classId || born && born[0] > (rebornAt||0)) return;
  S.char.cls = classId;
  // Not connected: no new stamp, or this old character would beat the one in Dropbox later.
  const c = syncCfg();
  if(!(c.enabled && c.refreshToken)) _adoptStateStamps();   // else save() stamps it
  save(); renderStats();
}

// The class of a rebirth to the story, also while the game is switched off. When that fails, the
// next count does it.
async function lanternRebirth(){
  const born = lanternReborn();
  if(!born || typeof LanternStore==="undefined" || typeof Lantern==="undefined") return;
  try{
    await LanternStore.change(function(held){
      if(held.status!=='ok' || held.local.newer) return null;
      const next = Lantern.rebirth(held.game, born[1], born[0]);
      if(next===held.game) return null;
      held.game = next;
      next.saved = Date.now();
      return held;
    });
  }catch(e){ console.warn('lantern', e); }
}

function lanternHost(){
  return {
    events: function(q){ return getEvents({from: q.from, strict: true}); },
    tasks: function(){ return S.tasks || []; },
    tags: function(){ return S.tags || []; },
    rewards: function(){ return S.rewards || []; },
    pause: function(){ return { paused: !!S.prefs.paused, pausedDays: S.prefs.pausedDays || [], pausedAt: S.prefs.pausedAt }; },
    book: function(){
      if(!lanternOn()) return null;
      if(!_lanternBook){ lanternBook(); return null; }
      return _lanternBook.full;
    },
    now: function(){ return Date.now(); },
    zone: lanternZone,
    dev: function(){ return syncDeviceId(); },
    connected: function(){ const c = syncCfg(); return !!(lanternOn() && c.enabled && c.refreshToken); },
    enabled: lanternOn,
    setClass: lanternSetClass,
    reborn: lanternReborn,
    toast: function(msg){ toast(msg, LanternUI.lang()); },
    // Gear of the story game, paid like a potion. write() gives true when the gear is stored; else
    // the gold comes back. Gives 'done', 'short' (not enough gold) or 'failed'.
    gold: function(){ return S.char.gold; },
    confirm: function(title, text, yes, no){ return confirmDialog(title, text, yes, no, LanternUI.lang()); },
    spend: async function(item, write){
      if(S.char.gold < item.cost) return 'short';
      S.char.gold = +(S.char.gold-item.cost).toFixed(2);
      save(); render();
      let written = false;
      try{ written = await write(); }catch(e){ console.warn('lantern gear', e); }
      if(!written){ S.char.gold = +(S.char.gold+item.cost).toFixed(2); save(); render(); return 'failed'; }
      try{ logEvent({kind:'purchase', taskTitle:item.title, cost:item.cost, effect:item.effect}); }catch(e){}
      save(); render();
      return 'done';
    },
    askSync: function(){ if(typeof scheduleSync==="function") scheduleSync(); }
  };
}

// Whether there is a started game, for the row of the export dialog.
function lanternSeen(){
  return LanternStore.exportGame().then(function(g){ _lanternStarted = !!g; }, function(e){ console.warn('lantern', e); });
}
function lanternHave(){ return _lanternStarted; }

function lanternStart(){
  if(typeof LanternStore==="undefined") return;
  LanternStore.use(lanternHost());
  if(typeof LanternPackStore!=="undefined") LanternPackStore.start();
  if(typeof LanternUI!=="undefined") LanternUI.use(lanternHost());
  LanternStore.onChange(lanternSeen);
  LanternStore.onChange(lanternBadge);
  if(typeof LanternPackStore!=="undefined" && LanternPackStore.onChange) LanternPackStore.onChange(lanternBadge);   // new files may draw the hero anew
  lanternSeen();
  lanternBadge();
  if(lanternOn()) lanternBook().then(lanternSoon);
}
if(typeof document!=="undefined" && document.addEventListener) document.addEventListener('DOMContentLoaded', lanternStart);

// The quick count a moment after a tap, one at a time.
function lanternSoon(){
  if(typeof LanternStore==="undefined" || !lanternOn() || _lanternTimer) return;
  _lanternTimer = setTimeout(lanternQuick, 400);
}
function lanternQuick(){
  _lanternTimer = null;
  if(_lanternCounting){ _lanternAgain = true; return; }
  _lanternCounting = true;
  let before = null;
  LanternStore.read().then(function(got){ before = got; return LanternStore.countNow(); }).then(function(r){
    if(!r || !(r.embers>0 || r.strikes>0 || r.fell || r.find)) return;
    return Promise.all([LanternStore.read(), lanternBooks()]).then(function(both){
      if(lanternOn()) lanternChip(lanternChipText(r, before, both[0], both[1]));
      return lanternBadge();
    });
  }).catch(function(e){ console.warn('lantern count', e); }).then(function(){
    _lanternCounting = false;
    if(_lanternAgain){ _lanternAgain = false; lanternSoon(); }
  });
}
function lanternFall(){
  if(typeof LanternStore==="undefined" || !lanternOn()) return;
  LanternStore.noteFall().catch(function(e){ console.warn('lantern fall', e); });
}

function lanternForExport(){
  return typeof LanternStore==="undefined" ? Promise.resolve(null) : LanternStore.exportGame();
}
function lanternSnapshotText(){
  if(typeof LanternStore==="undefined") return Promise.resolve(null);
  return LanternStore.snapshotText().catch(function(e){ console.warn('lantern snapshot', e); return null; });
}
function lanternReset(){
  try{ localStorage.removeItem('questa.lantern.on'); localStorage.removeItem('questa.lantern.invite'); }catch(e){}
  _lanternStarted = false;
  if(typeof LanternStore==="undefined") return Promise.resolve();
  return LanternStore.reset().then(function(after){
    if(after.status==='blocked') throw new Error('blocked');
    if(typeof LanternPackStore!=="undefined") return LanternPackStore.clear();   // the files of the packages
  }).catch(function(e){
    console.warn('lantern reset', e);
    alertDialog(tr('The Lantern Road'), tr('The Lantern Road could not be erased on this device. Restart the app and reset again.'));
  });
}

// ---- The Lantern Road in the app: header entry, chip and settings row ----
var _lanternHero = '', _lanternHeroTurn = 0;   // the drawn head of the hero, as svg
var _lanternFresh = false;   // The Lantern Road is there and nothing of it has been read
var _lanternEmbers = 0, _lanternChipTimer = null, _lanternSaid = false, _lanternFromSheet = false;
var _lanternState = { error: '', newer: false, continued: false, copy: 0 };
const LANTERN_TIP = trKey('Finished tasks give sparks, and sparks open new scenes. The game never changes your tasks, gold or HP. A Questa backup contains the game too.');

// Reads the game for the badge and the settings row.
function lanternBadge(){
  if(typeof LanternStore==="undefined" || typeof Lantern==="undefined") return Promise.resolve();
  if(!lanternOn()){ lanternDraw(); return Promise.resolve(); }
  return LanternStore.packsReady().catch(function(){}).then(function(){ return LanternStore.read(); }).then(function(got){
    const local = got.local || {};
    _lanternEmbers = got.status==='ok' ? Lantern.balance(got.game) : 0;
    _lanternFresh = lanternUnread(got);
    _lanternState = { error: local.lastError || '', newer: got.status==='newer' || !!local.newer, continued: !!local.continued, copy: LanternStore.safetySaved(got) };
    lanternDraw();
    return lanternPortrait(got);
  }).catch(function(e){ console.warn('lantern', e); });
}
function lanternDraw(){ lanternHeader(); lanternRowDraw(); }

// Nobody has begun: no game yet, or The Lantern Road before its first scene.
function lanternUnread(got){
  if(got.status==='none') return true;
  if(got.status!=='ok' || got.local && got.local.newer || got.game.class[0]) return false;
  const story = Lantern.activePack(got.game)===Lantern.LANTERN_ROAD && Lantern.storyOf(got.game, Lantern.LANTERN_ROAD);
  return !!story && !story.open && !story.prologueWalked;
}
// The invitation above the task lists, until the story has begun or it is closed on this device.
function lanternInvite(){
  const el = document.getElementById('lanternInvite');
  if(!el) return;
  let closed = false;
  try{ closed = localStorage.getItem('questa.lantern.invite')==='0'; }catch(e){}
  el.hidden = closed || !_lanternFresh || typeof LanternUI==="undefined" || !lanternOn() || ['habits','dailies','todos'].indexOf(TAB)<0;
  const html = el.hidden ? '' : '<button type="button" class="go" onclick="lanternShow()">\u{1F3EE} '+esc(tr('Your tasks can light a road. See how.'))+'</button>'+
    '<button type="button" class="no" aria-label="'+esc(tr('Hide this invitation'))+'" onclick="lanternNoInvite()">\u2715</button>';
  if(el._html!==html){ el._html = html; el.innerHTML = html; }
}
function lanternNoInvite(){
  try{ localStorage.setItem('questa.lantern.invite', '0'); }catch(e){}
  _lanternFresh = false;   // also without storage, until the next start
  lanternInvite();
  const a = document.getElementById('avatarFace');   // the way in that stays
  if(a && a.focus) a.focus();
}

// Draws the hero for the header again. The last call wins: an older one may end later.
function lanternPortrait(got){
  if(typeof LanternUI==="undefined" || !LanternUI.portrait) return;
  const mine = ++_lanternHeroTurn;
  return Promise.resolve(got.status==='ok' ? LanternUI.portrait(got.game) : '').then(function(svg){
    if(mine!==_lanternHeroTurn || svg===_lanternHero) return;
    _lanternHero = svg;
    lanternHeader();
  });
}
// Puts the hero in the place of the emoji; false when there is none to show.
function lanternFace(a){
  if(!_lanternHero || !lanternOn()) return false;
  if(a._hero!==_lanternHero){ a.innerHTML = _lanternHero; a._hero = _lanternHero; }
  return true;
}

// The avatar is the way in, with the number of sparks while some wait. Off: the header as it was.
function lanternHeader(){
  lanternInvite();
  const a = document.getElementById('avatarFace');
  if(!a || !a.setAttribute) return;
  const old = document.getElementById('lanternBadge');
  if(old && old.remove) old.remove();
  // An uploaded picture stays; without a hero the emoji comes back.
  if(!S.char.faceImg && !lanternFace(a) && a._hero){ a.textContent = S.char.face; a._hero = ''; }
  if(typeof LanternUI==="undefined" || !lanternOn()){
    if(a.getAttribute && a.getAttribute('onclick')==="lanternShow('gear')"){
      ['onclick','role','tabindex','aria-label'].forEach(function(n){ a.removeAttribute(n); });
      a.style.position = ''; a.style.cursor = '';
    }
    return;
  }
  const n = _lanternEmbers;
  a.setAttribute('onclick', "lanternShow('gear')");
  a.setAttribute('role', 'button');
  a.setAttribute('tabindex', '0');
  a.setAttribute('aria-label', n>0 ? trn('Open The Lantern Road, {n} spark waiting', 'Open The Lantern Road, {n} sparks waiting', n) : tr('Open The Lantern Road'));
  a.style.position = 'relative'; a.style.cursor = 'pointer';
  if(n>0){
    const b = document.createElement('span');
    b.id = 'lanternBadge';
    b.textContent = '\u2728' + n;
    b.style.cssText = 'position:absolute;right:-4px;bottom:-4px;font-size:9px;font-weight:700;color:var(--gold);background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:0 3px;white-space:nowrap';
    a.appendChild(b);
  }
}
function lanternCount(n){ return trn('{n} scene', '{n} scenes', n); }

// Opens the game, on the named page or the road. A window of the app is closed first: its step back would shut the game.
function lanternShow(page){
  // As a listener of the step back it gets an event instead.
  const to = typeof page==='string' ? page : undefined;
  if(typeof LanternUI==="undefined" || !lanternOn()) return;
  if(layerShown('confirmOverlay') || layerShown('deathOverlay') || layerShown('yScrim')) return;
  if(layerShown('optScrim')) closeOpt();
  if(layerShown('scrim')){ closeSheet(); _lanternFromSheet = true; }
  layerSync();
  if(_layerBacking){ window.addEventListener('popstate', function(){ lanternShow(to); }, {once:true}); return; }
  _lanternSaid = false;
  // The game gives the focus back to what had it. A button in the closed Settings can't take it: the gear can.
  const gear = _lanternFromSheet && document.getElementById('gearBtn');
  if(gear) gear.focus();
  _lanternFromSheet = false;
  LanternUI.open(to);
}

// The one short message after a task, as on Android; '' when there is nothing to say.
function lanternChipText(report, before, after, books){
  if(typeof LanternUI==="undefined") return '';
  // In the language and the words of the story that is played.
  const parts = [], id = after && after.status==='ok' ? Lantern.activePack(after.game) : undefined;
  const say = function(text, values){ return LanternUI.tr(text, values, id); };
  const some = function(one, other, values){ return LanternUI.trn(one, other, values, id); };
  if(report.embers > 0) parts.push(some('+{n} spark', '+{n} sparks', { n: report.embers }));
  const shadeOf = function(got){
    return got && got.status==='ok' && books && typeof LanternStory!=="undefined"
      ? LanternStory.view(got.game, books, S.tasks || [], got.notes, Date.now(), lanternZone(),
          LanternUI.screen(got.game)).shade : null;
  };
  const shade = shadeOf(after), was = shadeOf(before);
  const fellBefore = !!(shade && was && was.fallen && was.name===shade.name);
  const forNext = fellBefore && shade.moreToCome;
  if(shade && report.fell) parts.push(say('{name} has fallen!', { name: shade.name }));
  else if(shade && report.strikes > 0 && (!fellBefore || forNext))
    parts.push((report.fullLantern ? say('All dailies done!') + ' ' : '') + (forNext
      ? some('{n} strike for the next {opponent}', '{n} strikes for the next {opponent}', { n: report.strikes })
      : some('{n} strike, {name} {damage}/{health}', '{n} strikes, {name} {damage}/{health}',
          { n: report.strikes, name: shade.name, damage: shade.damage, health: shade.health })));
  if(report.find) parts.push(say('A find on the {road}'));
  return parts.join('\n');
}
// Above the toasts, so it never covers Undo. A newer message replaces the old one.
function lanternChip(text){
  if(!text || (typeof LanternUI!=="undefined" && LanternUI.isOpen())) return;
  let chip = document.getElementById('lanternChip');
  if(!chip){
    chip = document.createElement('div');
    chip.id = 'lanternChip';
    chip.setAttribute('role', 'status');
    chip.style.cssText = 'position:fixed;left:50%;top:60%;transform:translateX(-50%);z-index:200;pointer-events:none;white-space:pre-line;text-align:center;max-width:90%;width:max-content;background:var(--panel);border:1px solid var(--gold);color:var(--gold);border-radius:20px;padding:7px 14px;font-size:13px;font-weight:700';
    document.body.appendChild(chip);
  }
  if(typeof LanternUI!=='undefined') chip.lang = LanternUI.lang();
  chip.textContent = text;
  chip.hidden = false;
  clearTimeout(_lanternChipTimer);
  _lanternChipTimer = setTimeout(function(){ chip.hidden = true; chip.textContent = ''; }, 2800);
}

// The settings row. The switch stays in place when the rest is drawn again, so it keeps the focus.
function lanternRow(){
  if(typeof LanternStore==="undefined") return '';
  const sheet = document.getElementById('scrim');
  if(!(sheet && sheet.classList.contains('show'))) _lanternSaid = false;   // a new visit
  lanternBadge();
  return '<div class="catSetting"><div class="catSettingMain">'+
      '<div class="catSettingLabel">'+esc(tr('The Lantern Road'))+' '+infoIcon(tr('The Lantern Road')+'\n'+tr(LANTERN_TIP))+'</div>'+
      '<label class="toggle"><input type="checkbox" aria-label="'+esc(tr('The Lantern Road'))+'" '+(lanternOn()?'checked':'')+' onchange="setLantern(this.checked)"><span class="slider"></span></label>'+
    '</div><div class="catSettingDesc">'+esc(tr('The story game behind your avatar. Turning it off hides it and keeps your progress.'))+'</div>'+
    '<div id="lanternMore">'+lanternMore()+'</div></div>';
}
function lanternMore(){
  if(!lanternOn()) return '';
  const s = _lanternState;
  let h = typeof LanternUI==="undefined" ? '' : '<button class="btn ghost" type="button" aria-label="'+esc(tr('Open The Lantern Road'))+'" onclick="lanternShow()">'+esc(tr('verb|Open'))+'</button>';
  if(s.newer) h += '<div class="catSettingDesc" role="status" style="color:#f7a24e">'+esc(tr('Update Questa to continue the game here'))+'</div>';
  else if(s.error) h += '<div class="catSettingDesc" role="status" style="color:#f74e52">'+esc(typeof syncShownError==="function" ? syncShownError(s.error) : s.error)+'</div>';
  if(_lanternSaid) h += '<div class="catSettingDesc" role="status">'+esc(tr('The story continued on another device'))+'</div>';
  if(s.copy){
    const from = new Date(s.copy).toLocaleString(appLocale());
    h += '<div class="catSettingDesc">'+esc(tr('Safety copy of the game from {time}, kept before another game replaced it.', {time: from}))+'</div>'+
      '<button class="btn ghost" type="button" style="min-height:44px" aria-label="'+esc(tr('Go back to the safety copy of the game from {time}', {time: from}))+'" onclick="lanternGoBack()">'+esc(tr('Go back to the safety copy'))+'</button>';
  }
  return h + '<div class="catSettingDesc">'+esc(tr('Art: the fox, the moth, the other Shades and the small lantern drawn as SVG by Claude; the river, the road, the ferrywoman and the large lantern generated with Google Gemini.'))+'</div>';
}
function lanternRowDraw(){
  const more = document.getElementById('lanternMore');
  if(!more) return;
  if(_lanternState.continued && !_lanternSaid && lanternOn() && layerShown('scrim')){
    _lanternSaid = true;                      // said once
    _lanternState.continued = false;
    LanternStore.change(function(h){ h.local.continued = false; return h; }).catch(function(e){ console.warn('lantern', e); });
  }
  const html = lanternMore();
  if(more._html !== html){ more._html = html; more.innerHTML = html; }
}

// On: load the book and count everything. Off: stop counting; the game stays.
function setLantern(on){
  try{ localStorage.setItem('questa.lantern.on', on ? '1' : '0'); }catch(e){}
  if(!on){
    clearTimeout(_lanternTimer); _lanternTimer = null; _lanternAgain = false;
    const chip = document.getElementById('lanternChip');
    if(chip) chip.hidden = true;
  }
  lanternDraw();
  if(!on || typeof LanternStore==="undefined") return Promise.resolve();
  return lanternBook().then(function(){ return LanternStore.countNow({full:true}); })
    .catch(function(e){ console.warn('lantern count', e); })
    .then(function(){ if(typeof scheduleSync==="function") scheduleSync(); return lanternBadge(); });
}

// Takes the game out of import data: {status:'ok'|'newer'|'damaged'|'none', game}, or null without the key.
function lanternTake(data){
  if(!data || !Object.prototype.hasOwnProperty.call(data, 'lantern')) return null;
  const raw = data.lantern;
  delete data.lantern;
  if(typeof Lantern==="undefined") return { status: raw ? 'unloaded' : 'none', game: null };
  const parsed = Lantern.parseFile(raw);
  return { status: parsed.result, game: parsed.game };
}
function lanternFileOf(data){ return _lanternFiles.get(data) || null; }

// Shows a message about the game, or adds it to `said` so the caller shows one dialog.
function lanternTell(text, said){
  if(said) said.push(text); else alertDialog(tr('The Lantern Road'), text);
}
function lanternSkipped(status, where, said){
  if(status==='none') return;
  const snap = where==='this snapshot';
  lanternTell(status==='unloaded' ? (snap ? tr('The Lantern Road in this snapshot was skipped: the story game is not loaded. Restart the app and import again.')
                                          : tr('The Lantern Road in this file was skipped: the story game is not loaded. Restart the app and import again.'))
    : status==='newer' ? (snap ? tr('The Lantern Road in this snapshot needs a newer Questa and was skipped.') : tr('The Lantern Road in this file needs a newer Questa and was skipped.'))
    : (snap ? tr('The Lantern Road in this snapshot is damaged and was skipped.') : tr('The Lantern Road in this file is damaged and was skipped.')), said);
}

// "stage 2, 7 scenes"; without the story files only the scenes. With story packages each story has its
// name: "Moss: stage 1, 2 of 5 scenes; The Lantern Road: stage 2, 7 of 12 scenes".
function lanternWhere(game, books){
  const road = Lantern.LANTERN_ROAD, stageOf = function(n, scenes){ return n ? tr('stage {stage}, {scenes}', {stage: n, scenes: scenes}) : scenes; };
  const rows = Lantern.progress(game, books || {});
  if(!rows.length){
    const pack = Lantern.packOf(game, road), book = books && books[road];
    return pack && pack.on[0]===1 ? stageOf(book && book.stages[0] ? book.stages[0].number : 0, lanternCount(0)) : tr('no story');
  }
  if(rows.length===1 && rows[0][0]===road) return stageOf(rows[0][2], lanternCount(rows[0][3]));
  return rows.map(function(r){
    return (r[1] || r[0]) + ': ' + stageOf(r[2], r[4] ? trn('{walked} of {n} scene', '{walked} of {n} scenes', {n: r[4], walked: r[3]}) : lanternCount(r[3]));
  }).join('; ');
}

// Adds what the dialog shows about both games, then opens it.
function lanternShowPicker(data, detected, file){
  _lanternFiles.set(data, file);
  // A game here that can't be read: exportGame throws, so ask what is stored.
  const state = typeof LanternStore==="undefined" ? Promise.resolve(null) : LanternStore.read().catch(function(){ return null; });
  return Promise.all([lanternForExport().catch(function(){ return null; }), lanternBooks(), state]).catch(function(e){ console.warn('lantern import', e); return [null, null, null]; })
    .then(function(got){
      const own = got[0], books = got[1], status = got[2] && got[2].status;
      // A newer game starts unticked, like one that is further.
      file.ownFurther = status==='newer' || (!!own && Lantern.compareProgress(own, file.game, Lantern.activePack(file.game) || Lantern.LANTERN_ROAD) > 0);
      file.line = (status==='damaged' ? tr('Here: a damaged game. It will be replaced; a safety copy is kept.') + ' '
          : status==='newer' ? tr('Here: a game from a newer Questa. It will be replaced; a safety copy is kept.') + ' '
          : own ? tr('Here: {where}.', {where: lanternWhere(own, books)}) + ' ' : '') +
        tr('In the file: {where}.', {where: lanternWhere(file.game, books)});
      showImportSectionPicker(data, detected);
    });
}

function lanternOffer(data, detected){
  const file = lanternTake(data);
  if(file && file.status==='ok') return lanternShowPicker(data, detected, file);
  const keys = detected.filter(function(k){ return k!=='lantern'; });
  if(file) lanternSkipped(file.status, 'this file');
  if(keys.length) showImportSectionPicker(data, keys);
}

// An old "lantern-road-save" file: offered as a file with only the game.
function lanternOfferSave(text, version){
  if(typeof LanternStore==="undefined" || typeof Lantern==="undefined"){ alertDialog(tr('Import Error'), tr('The story game is not loaded. Restart the app and import again.')); return; }
  const game = Lantern.legacyToGame(text, lanternZone(), Date.now(), syncDeviceId(), LanternStore.newId());
  if(!game){ lanternSkipped(version > 2 ? 'newer' : 'damaged', 'this file'); return; }
  lanternShowPicker({ _backup: { partial: true } }, ['lantern'], { status: 'ok', game: game });
}

// After another game was taken: count, give the class to the character, ask for a sync.
async function lanternReplaced(){
  if(lanternOn()){
    await lanternBook();
    await LanternStore.countNow({ full: true });
  }
  const held = await LanternStore.read();
  const cls = held.game && held.game.class;
  if(cls && cls[0]!=='') lanternSetClass(cls[0], cls[1]);
  if(typeof scheduleSync==="function") scheduleSync();
  await lanternSeen();
}

// Names the stories that came with a game, but whose files are not on this device.
async function lanternMissing(said){
  const missing = await LanternStore.missingPacks();
  const lines = missing.map(function(p){ return tr('Install here: {story}', {story: p.title || p.id}); });
  if(said) lines.forEach(function(line){ said.push(line); });
  else if(lines.length) lanternTell(lines.join('. '));
}

// The button of the settings row: back to the game that was replaced last.
async function lanternGoBack(){
  let loaded = false;
  try{
    const at = LanternStore.safetySaved(await LanternStore.read());
    if(!at) return lanternBadge();
    if(!(await confirmDialog(tr('Go back'), tr('Replace the game on this device with the safety copy from {time}? A copy of the present game is kept first.', {time: new Date(at).toLocaleString(appLocale())})))) return;
    if(!(await LanternStore.restoreSafety(at))){ lanternTell(tr('The safety copy could not be loaded. It may have changed in another tab.')); await lanternBadge(); return; }
    loaded = true;
    await lanternReplaced();
    toast(tr('Game loaded'));
    await lanternMissing();
    await lanternBadge();
  }catch(e){
    // Not "could not be loaded" once it is stored: a second try would swap the games again.
    const error = (e && e.message) || String(e);
    lanternTell(loaded ? tr('The game was loaded, but the count after it failed: {error}', {error: error}) : tr('The safety copy could not be loaded: {error}', {error: error}));
  }
}

// Merge or Replace with a parsed game, then count and give the class to the character.
async function lanternImport(game, mode, said){
  if(typeof LanternStore==="undefined"){
    lanternTell(tr('The Lantern Road was not imported: the story game is not loaded. Restart the app and import again.'), said);
    return false;
  }
  try{
    if(!(await LanternStore.importGame(game, mode==='merge'))){
      lanternTell(tr('The Lantern Road could not be saved on this device.'), said);
      return false;
    }
    await lanternReplaced();
    await lanternMissing(said);
    return true;
  }catch(e){
    lanternTell(tr('The import of the game did not finish: {error}', {error: (e && e.message) || String(e)}), said);
    return false;
  }
}

function lanternRestore(text, said){
  const parsed = typeof Lantern==="undefined" ? { result: 'unloaded' } : Lantern.parseFile(text);
  if(parsed.result!=='ok'){ lanternSkipped(parsed.result, 'this snapshot', said); return Promise.resolve(); }
  return lanternImport(parsed.game, 'replace', said);
}

// Call between putting restored data into S and save(). `prev` is S from before.
// Restored records keep their old stamps, so the next sync would take the newer
// (unwanted) copies from Dropbox and undo the restore. What came from the file is
// therefore stamped as edited now. Records that are missing in the file are kept:
// sync would bring them back anyway, except those that were never uploaded.
function _ioStampImported(prev, keys, mode){
  const wins = syncCfg().enabled && mode!=='merge';   // the backup has to win on the other devices too
  const has = function(k){ return keys.indexOf(k)!==-1; };
  // One deletion mark per id, the newest. A full Replace would drop the local ones.
  const gone = {}, live = migrate(JSON.parse(JSON.stringify(prev)));   // S is migrated too: compare like with like
  [].concat(prev.deletions||[], S.deletions||[]).forEach(function(d){
    if(d && d.id!=null && !(gone[d.id]>=d.at)) gone[d.id] = d.at;
  });
  S.deletions = Object.keys(gone).map(function(id){ return {id:id, at:gone[id]}; });
  const stamp = function(was, list){
    const old = {}; (was||[]).forEach(function(x){ if(x) old[x.id] = x; });
    (list||[]).forEach(function(x){
      if(gone[x.id]>=(x.updatedAt||0) || (wins && !deepEqual(x, old[x.id]))) x.updatedAt = now();
    });
  };
  [['habits','habit'],['dailies','daily'],['todos','todo']].forEach(function(p){
    if(has(p[0])) stamp(_tasksOfType(live.tasks, p[1]), _tasksOfType(S.tasks, p[1]));
  });
  if(has('rewards')) stamp(live.rewards, S.rewards);
  if(has('tags')) stamp(live.tags, S.tags);
  if(has('prefs')) ['views','metrics'].forEach(function(k){
    stamp(((live.prefs||{}).an||{})[k], ((S.prefs||{}).an||{})[k]);
  });
  if(wins){
    const missing = function(was, list){
      const have = {}; (list||[]).forEach(function(x){ have[x.id] = 1; });
      return (was||[]).filter(function(x){ return !have[x.id] && !(gone[x.id]>=(x.updatedAt||0)); });
    };
    const sec = {habit:'habits', daily:'dailies', todo:'todos'};
    // New tasks stand at the top of the list, so they go back there.
    S.tasks = missing(live.tasks, S.tasks).filter(function(t){ return has(sec[t.type]); }).concat(S.tasks);
    ['rewards','tags'].forEach(function(k){ if(has(k)) S[k] = (S[k]||[]).concat(missing(live[k], S[k])); });
    if(has('prefs')){
      const was = live.prefs.an||{}, an = S.prefs.an || (S.prefs.an = {});
      ['views','metrics'].forEach(function(k){ const add = missing(was[k], an[k]); if(add.length) an[k] = (an[k]||[]).concat(add); });
      if(!!live.prefs.paused !== !!S.prefs.paused) S.prefs.pausedAt = now();   // merged by its own stamp
    }
  }
  if(has('char') && _ioTakesChar(prev.char, mode)){
    // Not connected: the character keeps the stamp from the file, or an old backup
    // would beat the current character when Dropbox is connected later.
    // Merge: the same, the first sync decides between it and the one in Dropbox.
    _adoptStateStamps();
    // 'char' is the mark of a fresh start that was pushed by force (sync.js CHAR_MARK).
    if(wins || gone.char>=(S.char.updatedAt||0)) S.char.updatedAt = _charStamp();
    // From before the last rebirth: it counts as a newer one, or the class would come back.
    const born = wins ? _charReborn(prev.char) : 0;
    if(born && born > _charReborn(S.char)) S.char.reborn = Math.max(Date.now(), born+1);
  }
}
// Added to the question before a restore: sync changes what Replace means.
function _ioSyncNote(){
  return syncCfg().enabled
    ? ' ' + tr('Dropbox is connected: the backup wins on all your devices. Tasks made after the backup are kept.')
    : '';
}

// `sectionKeys` omitted (or listing every section) reproduces the historic full
// backup byte-for-byte: same filename prefix, same envelope, no partial flag, so
// nothing downstream that already reads these files has to change.
async function buildBackupFile(eventsArr, sectionKeys){
  let keys = (Array.isArray(sectionKeys) && sectionKeys.length) ? sectionKeys.slice() : ioAllSectionKeys();
  const wantGame = keys.indexOf('lantern')!==-1 && typeof LanternStore!=="undefined";
  if(!wantGame) keys = keys.filter(function(k){ return k!=='lantern'; });
  const isFull = ioIsFullSelection(keys);
  const wantEvents = keys.indexOf('events') !== -1;
  // Before the hash, so that the file and its hash agree. See _EXPORT_KNOWN_LONG.
  const evts = wantEvents ? (eventsArr||[]).map(function(e){
    const c = Object.assign({}, e);
    _EXPORT_KNOWN_LONG.forEach(function(f){ delete c[f]; });
    return c;
  }) : [];
  let src = Object.assign({}, isFull ? S : sliceStateForExport(S, keys));
  delete src.lantern;
  let gameTrouble = '';
  if(wantGame){
    src = JSON.parse(JSON.stringify(src));   // S as it is now: it can change while the game is read
    let game = null;
    try{ game = await lanternForExport(); }
    catch(e){
      gameTrouble = 'The Lantern Road could not be read: ' + e.message + '.';
      // The automatic backup names no sections: skip it, or it would replace a good one.
      // With only the game picked there is nothing to write.
      if(!Array.isArray(sectionKeys) || keys.length===1) throw new Error(gameTrouble);
    }
    if(game) src.lantern = game;   // directly before "events"
    else keys = keys.filter(function(k){ return k!=='lantern'; });   // no started game: no key
  }
  const backup=Object.assign({}, src, {events: evts});
  const _lastMs=function(arr){let mx=0;(arr||[]).forEach(x=>{const c=(x.createdAt||0),u=(x.updatedAt||0);if(c>mx)mx=c;if(u>mx)mx=u;});return mx;};
  // Counts describe what is IN THE FILE, not what is on the device. On a partial
  // export `src` is the slice, so a file holding only To-dos reports only those.
  backup._backup={ schema:2, exportedAt:new Date().toISOString(), appVersion:APP_VERSION,
                   eventCount:evts.length,
                   items:{ tasks:(src.tasks||[]).length, rewards:(src.rewards||[]).length,
                           tags:(src.tags||[]).length,
                           views:((src.prefs&&src.prefs.an&&src.prefs.an.views)||[]).length,
                           lastActivityAt:new Date(Math.max(_lastMs(src.tasks),_lastMs(src.rewards))||Date.now()).toISOString() } };
  // The manifest is what makes a partial file self-describing: detectExportSections()
  // trusts it over payload inspection, so a section the user ticked but that happened
  // to be empty is still offered on import (and can therefore be Replaced with empty).
  if(!isFull){
    backup._backup.partial = true;
    backup._backup.sections = keys;
  }
  // Compute hash over the DETOKENIZED (legacy-shaped) backup string (without hash
  // field), then inject it. Hashing the detokenized form keeps the hash stable
  // across re-exports regardless of dictionary ordering, and keeps old schema-1
  // backups valid (their hash was always on the detokenized form).
  // 2026-09-19 (round 3, review item 6): record WHICH algorithm produced the
  // hash. hashAlgo is written BEFORE the hash is computed, so it is inside the
  // hashed bytes and importData can trust it. Older files carry no hashAlgo;
  // importData infers those from the fallback digest's own prefix.
  // Tokenize the SLICE, not S: the envelope must carry exactly what the hash is
  // computed over, or a partial export fails its own integrity gate on import. And
  // before the await below: S changes while the digest runs (a tap, a day change), and
  // the file would then not match its hash. Both functions build new objects.
  const tok = _tokenizeEvents(evts);
  const snapTok = _tokenizeSnapshot(src);
  let hash = null;
  try{
    backup._backup.hashAlgo = hashAlgoName();
    const preJson = JSON.stringify(backup);
    hash = await computeHashWith(preJson, backup._backup.hashAlgo);
    backup._backup.hash = hash;
  }catch(e){ /* hash optional; export proceeds without it */ }
  // Build the schema-2 tokenized envelope (tokenized form is export-only).
  const env = {
    _backup: backup._backup,
    K: tok.K, SRC: tok.SRC, TID: tok.TID, TT: tok.TT, FM: snapTok.FM,
    S: snapTok.S,
    E: tok.E
  };
  const finalJson = JSON.stringify(env);
  const blob = new Blob([finalJson], {type:'application/json'});
  const stamp=_fileStamp();
  // A partial file is named differently on purpose: it is NOT a backup, and the
  // filename is the only thing the user sees in their downloads folder a year later.
  const filename = (isFull ? 'questa-backup-' : 'questa-partial-')+stamp+'.json';
  return {blob, filename, eventCount: evts.length, partial: !isFull, sections: keys, gameTrouble};
}

// --- Plain-text exports (CSV / Markdown) -------------------------------------
// A SIBLING of the backup path, never a replacement. These files are for OTHER
// apps -- spreadsheets, Todoist, Asana, Obsidian, Notion. They are lossy and
// cannot be imported back, which is why they are never hashed, never tokenized,
// and never clear the "back up your data" reminder.
//
// Nothing here may touch _EXPORT_FIELD_MAP, the snapshot tokenizer or
// computeHash: adding a field code makes new files unreadable by older builds,
// and tools/join_exports.py depends on that map not moving.
const PLAIN_TASK_SECTIONS = ['todos','dailies','habits'];
const _PLAIN_DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

function ioHasTaskSection(keys){
  return (keys||[]).some(function(k){ return PLAIN_TASK_SECTIONS.indexOf(k) !== -1; });
}

// Shared filename stamp: local time, YYYYMMDD-HHMM. Used by the backup builder
// too, so a backup and a CSV written in the same minute carry the same stamp.
function _fileStamp(d){
  d = d || new Date();
  const p = (n)=>String(n).padStart(2,'0');
  return ''+d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes());
}

// RFC 4180 cell. EVERY cell is quoted: an unquoted cell that later gains a
// comma, a quote or a newline is the classic silent column shift, and quoting
// unconditionally costs only bytes. Inner quotes are doubled.
function _csvCell(v){
  if(v==null) return '""';
  return '"' + String(v).replace(/"/g,'""') + '"';
}

// Tag ids -> human names. An importing app cannot resolve a Questa uid, so the
// id form is useless outside this app; an unknown id is dropped rather than
// leaked as a raw uid.
function _tagNames(ids){
  const all = (S && S.tags) || [];
  return (ids||[]).map(function(id){
    const t = all.find(function(x){ return x && x.id===id; });
    return t ? t.name : null;
  }).filter(Boolean);
}

// repeat[] is 7 booleans, index 0 = Sunday, and it is the ONLY recurrence
// Questa stores. There is no due-date field anywhere in the model, so this
// column is the closest honest answer to "when" -- which is also why there is
// no iCalendar export: it would have nothing real to put in DTSTART.
function _repeatText(t){
  const r = (t && t.repeat) || [];
  if(!Array.isArray(r) || r.length!==7) return '';
  const on = [];
  for(let i=0;i<7;i++) if(r[i]) on.push(_PLAIN_DAY_NAMES[i]);
  if(on.length===0) return '';
  if(on.length===7) return 'Every day';
  return on.join(',');
}

function _reminderText(t){
  return ((t && t.reminders) || []).map(function(r){
    if(!r) return null;
    if(r.kind==='once')   return (r.date||'') + (r.time ? (' ' + r.time) : '');
    if(r.kind==='weekly') return 'weekly ' + ((r.days||[]).map(function(d){ return _PLAIN_DAY_NAMES[d]||d; }).join(',')) + (r.time ? (' ' + r.time) : '');
    return 'daily' + (r.time ? (' ' + r.time) : '');
  }).filter(Boolean).join('; ');
}

function _checklistText(t){
  return ((t && t.checklist) || []).map(function(c){
    if(!c) return null;
    return (c.done ? '[x] ' : '[ ] ') + (c.text||'');
  }).filter(Boolean).join(' | ');
}

// difficulty -> a 1..4 priority most importers understand (1 = highest).
// 'log' is a habit-only no-score marker and has no priority meaning.
function _priorityOf(t){
  const d = (t && t.difficulty) || '';
  if(d==='hard')    return '1';
  if(d==='medium')  return '2';
  if(d==='easy')    return '3';
  if(d==='trivial') return '4';
  return '';
}

function _listLabel(t){
  const ty = (t && t.type) || '';
  if(ty==='todo')  return 'To-dos';
  if(ty==='daily') return 'Dailies';
  if(ty==='habit') return 'Habits';
  return ty;
}

function _isoOrEmpty(ms){
  if(typeof ms!=='number' || !isFinite(ms) || ms<=0) return '';
  try{ return new Date(ms).toISOString(); }catch(e){ return ''; }
}

const _CSV_HEADERS = ['title','notes','type','status','list','priority','tags',
                      'repeat','reminder','checklist','streak','created','completed','id'];

// `src` is the slice from sliceStateForExport(S, keys) -- the SAME input
// buildBackupFile() consumes, which is what lets one section picker drive both
// paths. That slice already concatenates the ticked task types into src.tasks.
function buildTasksCsv(src){
  const rows = [];
  rows.push(_CSV_HEADERS.map(_csvCell).join(','));
  ((src && src.tasks) || []).forEach(function(t){
    if(!t) return;
    rows.push([
      t.title || '',
      t.notes || '',
      t.type || '',
      t.done ? 'completed' : 'needs action',
      _listLabel(t),
      _priorityOf(t),
      _tagNames(t.tags).join('; '),
      _repeatText(t),
      _reminderText(t),
      _checklistText(t),
      (typeof t.streak==='number' ? String(t.streak) : ''),
      _isoOrEmpty(t.createdAt),
      _isoOrEmpty(t.completedAt),
      t.id || ''
    ].map(_csvCell).join(','));
  });
  // CRLF row ends: what RFC 4180 asks for and what Excel is happiest with.
  return rows.join('\r\n') + '\r\n';
}

// Markdown title text. Square brackets would break the "- [ ] " checkbox and a
// backtick or pipe can break a title out of its line, so those are escaped and
// embedded newlines are flattened.
function _mdEsc(s){
  return String(s==null?'':s).replace(/([\\`*_\[\]|])/g, '\\$1').replace(/\r?\n/g,' ');
}

function buildTasksMarkdown(src){
  const out = [];
  // Local day, like the file name.
  const day = function(ms){ return _fileStamp(new Date(ms)).replace(/^(\d{4})(\d\d)(\d\d).*/, '$1-$2-$3'); };
  out.push('# Questa export - ' + day(Date.now()));
  out.push('');
  PLAIN_TASK_SECTIONS.forEach(function(key){
    const ty = (key==='todos') ? 'todo' : (key==='dailies') ? 'daily' : 'habit';
    const list = _tasksOfType((src && src.tasks) || [], ty);
    if(!list.length) return;
    const sec = (typeof ioSectionByKey==='function') ? ioSectionByKey(key) : null;
    out.push('## ' + ((sec && sec.label) || key));
    out.push('');
    list.forEach(function(t){
      const tags = _tagNames(t.tags).map(function(n){ return '`#' + n + '`'; }).join(' ');
      const bits = [];
      const rep = _repeatText(t); if(rep) bits.push(rep);
      if(typeof t.streak==='number' && t.streak>0) bits.push('streak ' + t.streak);
      const doneDay = (t.done && _isoOrEmpty(t.completedAt)) ? day(t.completedAt) : '';
      if(doneDay) bits.push('done ' + doneDay);
      out.push('- [' + (t.done?'x':' ') + '] ' + _mdEsc(t.title||'(untitled)') +
               (tags ? ('  ' + tags) : '') +
               (bits.length ? ('  - ' + bits.join(' | ')) : ''));
      (t.notes||'').split(/\r?\n/).forEach(function(line){
        if(line.trim()) out.push('  - ' + _mdEsc(line));
      });
      ((t.checklist)||[]).forEach(function(c){
        if(!c) return;
        out.push('  - [' + (c.done?'x':' ') + '] ' + _mdEsc(c.text||''));
      });
    });
    out.push('');
  });
  return out.join('\r\n') + '\r\n';
}

// fmt is 'csv' or 'md'. Returns the {blob, filename} shape buildBackupFile
// returns, so showExportChooser() consumes it unchanged.
function buildPlainExportFile(src, fmt){
  const stamp = _fileStamp();
  if(fmt==='csv'){
    // The BOM is not decoration: without it Excel reads the file in the local
    // ANSI code page and every accented task title comes out mangled.
    const text = '\uFEFF' + buildTasksCsv(src);
    return { blob: new Blob([text], {type:'text/csv;charset=utf-8'}),
             filename: 'questa-tasks-'+stamp+'.csv' };
  }
  const md = buildTasksMarkdown(src);
  return { blob: new Blob([md], {type:'text/markdown;charset=utf-8'}),
           filename: 'questa-tasks-'+stamp+'.md' };
}

// opts (all optional): {isBackup, title, hint, logNote}. Defaults keep the
// historic backup behaviour for every existing caller.
function showExportChooser(blob, filename, eventCount, opts) {
  opts = opts || {};
  const isBackup = (opts.isBackup !== false);
  const sheet = document.getElementById('sheet');
  const shareName = filename.replace(/\.(json|csv|md)$/, '.txt');
  const shareFile = new File([blob], shareName, {type: 'text/plain'});
  const canShareFiles = !!(navigator.canShare && navigator.canShare({files: [shareFile]}));

  // Dropbox uploads to the fixed backup path in sync.js, so it is offered for
  // backups only -- a CSV must never land where a restore looks for a backup.
  const dbxAvailable = (isBackup && typeof syncCfg==="function" && typeof exportSaveDropbox==="function" && syncCfg().enabled);

  let h = '<h3>' + esc(opts.title || tr('Export backup')) + '</h3>';
  h += '<div class="small" style="margin-bottom:12px">' + esc(opts.hint || tr('Choose where to save your backup.')) + '</div>';
  h += '<div class="settingsRow">';
  h += '<button class="btn ghost" id="exportShareBtn"' + (canShareFiles ? '' : ' disabled') + '>' + esc(tr('Share')) + '</button>';
  h += '<button class="btn ghost" id="exportSaveBtn">' + esc(tr('Save to this device')) + '</button>';
  if (dbxAvailable) {
    h += '<button class="btn ghost" id="exportDropboxBtn">' + esc(tr('Save to Dropbox')) + '</button>';
  }
  h += '<button class="btn ghost" id="exportCancelBtn">' + esc(tr('Cancel')) + '</button>';
  h += '</div>';
  if (!canShareFiles) {
    h += '<div class="small" style="margin-top:8px">' + esc(tr("Sharing isn't available in this browser (needs Android Chrome over HTTPS). Use 'Save to this device'.")) + '</div>';
  }
  
  sheet.innerHTML = h;

  document.getElementById('exportShareBtn').onclick = () => {
    if (canShareFiles) exportShare(blob, filename, eventCount, opts);
  };
  document.getElementById('exportSaveBtn').onclick = () => {
    exportSaveDevice(blob, filename, eventCount, opts);
  };
  if (dbxAvailable) {
    document.getElementById('exportDropboxBtn').onclick = () => {
      exportSaveDropbox(blob, filename, eventCount);
    };
  }
  document.getElementById('exportCancelBtn').onclick = () => {
    closeSheet();
  };

  document.getElementById('scrim').classList.add('show');
}

async function exportShare(blob, filename, eventCount, opts) {
  opts = opts || {};
  const isBackup = (opts.isBackup !== false);
  const shareName = filename.replace(/\.(json|csv|md)$/, '.txt');
  const shareFile = new File([blob], shareName, {type: 'text/plain'});
  let shared = false;
  try {
    await navigator.share({files: [shareFile]});
    shared = true;
  } catch(e) {
    // the chooser stays open, so the file can be saved in another way
    if (e.name !== 'AbortError') toast(tr('Share failed: {error}', {error: e.name}));
  }
  if (shared) {
    // A CSV or Markdown file is NOT a backup: it is lossy and cannot be
    // imported. Stamping lastExportTs here would silence the "back up your
    // data" nag on the strength of a file that can restore nothing.
    if (isBackup) {
      S.prefs.lastExportTs = Date.now();
      save();
      checkExportStaleness();
    }
    toast(eventCount ? trn('Exported ({n} events)', 'Exported ({n} events)', eventCount) : tr('Exported'));
    closeSheet();
    logEvent({kind: 'export', taskTitle: 'Export Data', notes: (opts.logNote || 'Created backup file via Share')});
  }
}

function exportSaveDevice(blob, filename, eventCount, opts) {
  opts = opts || {};
  const isBackup = (opts.isBackup !== false);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  // D5 EXTRA-1 (2026-09-26): <a download> reports nothing -- the browser gives no
  // saved/blocked signal, and the TWA (Brave) can block a download silently. So say
  // only that the download STARTED, and never clear the backup nag on our own.
  toast(eventCount ? trn('Download started ({n} events). Check your Downloads folder.', 'Download started ({n} events). Check your Downloads folder.', eventCount) : tr('Download started. Check your Downloads folder.'));
  closeSheet();
  logEvent({kind: 'export', taskTitle: 'Export Data', notes: (opts.logNote || 'Created backup file via Download')});
  // See exportShare: only a real backup may clear the staleness nag -- and here only
  // after the user says the file is really there. Cancel leaves the nag on.
  if (isBackup) {
    confirmDialog(tr('Did the backup file save?'), tr('Look in your Downloads folder for {file}. Tap Yes only if the file is there. Until then Questa keeps reminding you to back up.', {file: filename})).then(function (ok) {
      if (!ok) return;
      S.prefs.lastExportTs = Date.now();
      save();
      checkExportStaleness();
    });
  }
}

// --- Section picker dialogs (export + import) --------------------------------
// Both pickers render from IO_SECTIONS, so a new section appears in both dialogs
// with no dialog code change. Checkbox state is held in a plain object and mutated
// in place by the change handler rather than by repainting, so ticking a box never
// steals focus or scrolls the list back to the top on a long list.
function _ioRowsHTML(keys, counts, sel){
  let h='<div class="ioPick">';
  keys.forEach(function(k){
    const sec = ioSectionByKey(k); if(!sec) return;
    const n = counts[k];
    h+='<label class="ioPickRow">'+
       '<input type="checkbox" class="ioPickBox" data-iokey="'+esc(k)+'"'+(sel[k]?' checked':'')+'>'+
       '<span class="ioPickMain"><strong>'+esc(tr(sec.label))+'</strong>'+
       '<span class="small">'+esc(tr(sec.hint))+'</span></span>'+
       '<span class="ioPickCount small">'+(n==null?'…':n)+'</span>'+
       '</label>';
  });
  h+='</div>';
  return h;
}
function _ioBindRows(sel, onChange){
  const boxes = document.querySelectorAll('.ioPickBox');
  for(let i=0;i<boxes.length;i++){
    boxes[i].onchange = function(){
      sel[this.getAttribute('data-iokey')] = this.checked;
      if(onChange) onChange();
    };
  }
}
function _ioSetAll(sel, keys, val, onChange){
  keys.forEach(function(k){ sel[k]=val; });
  const boxes = document.querySelectorAll('.ioPickBox');
  for(let i=0;i<boxes.length;i++) boxes[i].checked = val;
  if(onChange) onChange();
}
function _ioSelected(sel, keys){ return keys.filter(function(k){ return !!sel[k]; }); }

function showExportSectionPicker(){
  const sheet = document.getElementById('sheet');
  // Without a game its row is not shown; the export itself still looks for one.
  const hidden = typeof lanternHave==="function" && !lanternHave();
  const keys = ioAllSectionKeys().filter(function(k){ return !(hidden && k==='lantern'); });
  const sel = {}; keys.forEach(function(k){ sel[k]=true; });
  const counts = {};
  keys.forEach(function(k){
    if(k==='lantern'){ counts[k]=1; return; }
    if(k==='events'){ counts[k]=null; return; }   // filled in async below
    const sec = ioSectionByKey(k);
    try{ counts[k] = sec.count(S)||0; }catch(e){ counts[k] = 0; }
  });

  let h = '<h3>'+esc(tr('What do you want to export?'))+'</h3>';
  h += '<div class="small" style="margin-bottom:10px">'+esc(tr('Everything is ticked, which writes a normal full backup. Untick a box to leave it out.'))+'</div>';
  h += _ioRowsHTML(keys, counts, sel);
  h += '<div class="settingsRow" style="margin-top:10px">'+
       '<button class="btn ghost" id="ioExpAll">'+esc(tr('select|All'))+'</button>'+
       '<button class="btn ghost" id="ioExpNone">'+esc(tr('select|None'))+'</button>'+
       '<button class="btn ghost" id="ioExpGo">'+esc(tr('Continue'))+'</button>'+
       '<button class="btn ghost" id="ioExpCancel">'+esc(tr('Cancel'))+'</button>'+
       '</div>';
  h += '<div class="small" id="ioExpNote" style="margin-top:8px"></div>';
  sheet.innerHTML = h;

  function refresh(){
    const picked = _ioSelected(sel, keys);
    const note = document.getElementById('ioExpNote');
    const go = document.getElementById('ioExpGo');
    if(go) go.disabled = (picked.length===0);
    if(!note) return;
    if(picked.length===0){
      note.textContent = tr('Tick at least one box.');
    } else if(ioIsFullSelection(picked)){
      note.textContent = tr('Full backup · questa-backup-….json');
    } else {
      note.textContent = tr('Partial export · questa-partial-….json · restores only the ticked boxes.');
    }
  }
  _ioBindRows(sel, refresh);
  document.getElementById('ioExpAll').onclick = function(){ _ioSetAll(sel, keys, true, refresh); };
  document.getElementById('ioExpNone').onclick = function(){ _ioSetAll(sel, keys, false, refresh); };
  document.getElementById('ioExpCancel').onclick = function(){ closeSheet(); };
  document.getElementById('ioExpGo').onclick = function(){
    const picked = _ioSelected(sel, keys);
    if(!picked.length) return;
    showExportFormatPicker(hidden ? picked.concat('lantern') : picked);
  };
  refresh();
  // Event count needs IndexedDB, so the row shows an ellipsis until it lands. A
  // failure leaves the ellipsis rather than a wrong "0" the user would read as
  // "my history is gone".
  if(typeof countEvents === 'function'){
    countEvents().then(function(n){
      if(n==null) return;
      counts.events = n;
      const rows = document.querySelectorAll('.ioPickRow');
      for(let i=0;i<rows.length;i++){
        const box = rows[i].querySelector('.ioPickBox');
        if(box && box.getAttribute('data-iokey')==='events'){
          const c = rows[i].querySelector('.ioPickCount');
          if(c) c.textContent = String(n);
        }
      }
    }).catch(function(){});
  }
  document.getElementById('scrim').classList.add('show');
}

// Public entry point kept under its historic name: the Settings button, and
// anything else already wired to it, now opens the picker instead of exporting
// straight away.
function exportData(){ showExportSectionPicker(); }

// For results that come late: a test whether the sheet still shows the step it was started from.
function sheetStep(){
  const head=()=>{ const h=document.querySelector('#sheet h2, #sheet h3'); return h ? h.textContent : ''; };
  const open=()=>document.getElementById('scrim').classList.contains('show');
  const was=open(), title=head();
  return ()=> !was || (open() && head()===title);
}
function runExport(sectionKeys){
  const still = sheetStep(), btn = document.getElementById('expFmtJson');
  const label = btn ? btn.textContent : '';
  if(btn){ btn.disabled = true; btn.textContent = tr('Preparing…'); }
  const keys = (Array.isArray(sectionKeys) && sectionKeys.length) ? sectionKeys : ioAllSectionKeys();
  const wantEvents = keys.indexOf('events') !== -1;
  const shown = function(m){   // the errors stay English where they are thrown and logged
    if(m==='the event log could not be read. Restart the app and try again. If it happens again, untick Event log to save everything else.') return tr('the event log could not be read. Restart the app and try again. If it happens again, untick Event log to save everything else.');
    if(m==='The Lantern Road could not be read: it is damaged.') return tr('The Lantern Road could not be read: it is damaged.');
    if(m==='The Lantern Road could not be read: it is from a newer Questa.') return tr('The Lantern Road could not be read: it is from a newer Questa.');
    const game = /^The Lantern Road could not be read: ([\s\S]*)\.$/.exec(m);
    return game ? tr('The Lantern Road could not be read: {reason}.', {reason: game[1]}) : m;
  };
  // backups are for debugging: user-facing export downloads must include
  // diagnostic-kind events, not just the Activity-Feed-visible subset.
  //
  // 2026-09-18: two ways this used to hand the user a backup that was quietly
  // incomplete, and no later check could ever detect it.
  //
  //  (a) an unreadable event log used to look like an empty or a short one.
  //      buildBackupFile then stamps _backup.eventCount from whatever it got, so
  //      the file is internally self-consistent: 300 of 7,250 events, labelled
  //      "300 events", verifying fine on import. Now a failed read stops the
  //      export (strict), and the number is checked against countEvents().
  //
  //  (b) the .catch was chained AFTER showExportChooser, so a throw inside the
  //      chooser (missing DOM node, navigator.canShare throwing) discarded the
  //      real backup and re-opened the chooser with a 0-event one. The recovery
  //      path now wraps only the build, never the chooser.
  //
  // 2026-09-18 (granular): when the Event log box is UNTICKED the store is never
  // read, so the short-read guard below has nothing to guard and must not fire —
  // otherwise leaving events out would always prompt "0 of 7,250 events missing".
  Promise.all([ wantEvents ? getEvents({includeDiag:true, strict:true}) : Promise.resolve([]),
                wantEvents ? countEvents() : Promise.resolve(null) ])
    .then(([events, stored]) => {
      if(!events) throw new Error('the event log could not be read. Restart the app and try again. If it happens again, untick Event log to save everything else.');
      const got = events.length;
      if(wantEvents && stored != null && got < stored){
        const missing = stored - got;
        return confirmDialog(tr('Incomplete backup'),
          trn('Only {got} of {n} events could be read from this device ({missing} missing). The backup file would be incomplete.\n\nWrite it anyway?', 'Only {got} of {n} events could be read from this device ({missing} missing). The backup file would be incomplete.\n\nWrite it anyway?', {n: stored, got: got, missing: missing})).then(ok => {
            if(!ok){ toast(tr('Export cancelled')); return null; }
            return events;
          });
      }
      return events;
    })
    .then(events => {
      if(events === null || !still()) return null;  // user declined a short export, or left
      // 2026-09-18 (round 2): NO empty-shell fallback. This used to be
      // `.catch(() => buildBackupFile([]))`, which turned any build failure — a
      // RangeError from JSON.stringify on a huge store, an OOM in new Blob() on a
      // low-memory phone — into a backup containing ZERO events, stamped
      // `_backup.eventCount: 0`, handed to the chooser as a normal success. It
      // passed its own hash gate, exportSaveDevice toasted a plain "Exported"
      // because 0 is falsy, lastExportTs was stamped and the staleness nag cleared.
      // That is precisely the undetectable-truncation failure the guard above asks
      // the user about, taken to 100% loss. Let it reach the outer .catch, which
      // already shows an Export Error dialog and pushes a diagnostic.
      return buildBackupFile(events, keys);
    })
    .then(res => {
      if(!res || !still()) return;
      // Only a full backup may go to the fixed Dropbox path and stop the reminder.
      const opts = res.partial ? { isBackup:false, title:tr('Export part of your data'),
        hint:tr('Restores only the parts you ticked. This is not a full backup.'), logNote:'Created partial export' } : {};
      if(res.gameTrouble){   // without the game it must not replace the backup in Dropbox
        if(!res.partial) Object.assign(opts, { isBackup:false, title:tr('Export without The Lantern Road'), logNote:'Created export without The Lantern Road' });
        opts.hint = shown(res.gameTrouble) + ' ' + tr('This file is without it.') + (opts.hint ? ' ' + opts.hint : '');
      }
      const inFile = [['habits','habit'],['dailies','daily'],['todos','todo']]
        .some(p => keys.indexOf(p[0])!==-1 && _tasksOfType(S.tasks, p[1]).some(t => attList(t).length));
      if(inFile) opts.hint = (opts.hint || tr('Choose where to save your backup.')) + ' ' +
        (syncCfg().enabled ? tr('Pictures are not in this file. They stay on this device and in Dropbox.') : tr('Pictures are not in this file. They stay on this device.'));
      showExportChooser(res.blob, res.filename, res.eventCount, opts);
    })
    .catch(e => {
      try{ if(typeof _qDiagPush === "function") _qDiagPush('exportFailed', { error: (e && e.message) || String(e) }); }catch(_){}
      alertDialog(tr('Export Error'), tr('Could not create the backup file: {error}', {error: shown((e && e.message) || String(e))}));
    })
    .then(()=>{ if(btn){ btn.disabled = false; btn.textContent = label; } });
}
// --- Format step -------------------------------------------------------------
// Sits between the section picker and the save chooser. Backup JSON is the
// default and takes the byte-for-byte path that already existed; CSV and
// Markdown are a separate, read-only branch that cannot be imported back.
function showExportFormatPicker(keys){
  const sheet = document.getElementById('sheet');
  const hasTasks = ioHasTaskSection(keys);
  let h = '<h3>'+esc(tr('What kind of file?'))+'</h3>';
  h += '<div class="small" style="margin-bottom:12px">'+esc(tr('Backup restores Questa. The other two are for other apps.'))+'</div>';
  h += '<div class="ioPick">';
  h += '<div class="ioPickRow"><span class="ioPickMain"><strong>'+esc(tr('Backup (JSON)'))+'</strong>'+
       '<span class="small">'+esc(tr('Restores Questa. Only Questa can read it.'))+'</span></span>'+
       '<button class="btn ghost" id="expFmtJson">'+esc(tr('Choose'))+'</button></div>';
  h += '<div class="ioPickRow"><span class="ioPickMain"><strong>'+esc(tr('Spreadsheet (CSV)'))+'</strong>'+
       '<span class="small">'+esc(tr('Opens in Excel or Sheets. Most task apps import this.'))+'</span></span>'+
       '<button class="btn ghost" id="expFmtCsv"'+(hasTasks?'':' disabled')+'>'+esc(tr('Choose'))+'</button></div>';
  h += '<div class="ioPickRow"><span class="ioPickMain"><strong>'+esc(tr('Checklist (Markdown)'))+'</strong>'+
       '<span class="small">'+esc(tr('Plain text checklist for Obsidian, Notion or GitHub.'))+'</span></span>'+
       '<button class="btn ghost" id="expFmtMd"'+(hasTasks?'':' disabled')+'>'+esc(tr('Choose'))+'</button></div>';
  h += '</div>';
  if(!hasTasks){
    h += '<div class="small" style="margin-top:8px">'+esc(tr('CSV and Markdown hold tasks only. Tick To-dos, Dailies or Habits to use them.'))+'</div>';
  }
  h += '<div class="settingsRow" style="margin-top:10px">'+
       '<button class="btn ghost" id="expFmtBack">'+esc(tr('Back'))+'</button>'+
       '<button class="btn ghost" id="expFmtCancel">'+esc(tr('Cancel'))+'</button>'+
       '</div>';
  sheet.innerHTML = h;
  document.getElementById('expFmtJson').onclick = function(){ runExport(keys); };
  if(hasTasks){
    document.getElementById('expFmtCsv').onclick = function(){ runPlainExport(keys, 'csv'); };
    document.getElementById('expFmtMd').onclick  = function(){ runPlainExport(keys, 'md'); };
  }
  document.getElementById('expFmtBack').onclick = function(){ showExportSectionPicker(); };
  document.getElementById('expFmtCancel').onclick = function(){ closeSheet(); };
  document.getElementById('scrim').classList.add('show');
}

function runPlainExport(sectionKeys, fmt){
  const keys = (Array.isArray(sectionKeys) && sectionKeys.length) ? sectionKeys : ioAllSectionKeys();
  // No IndexedDB read and no short-read guard here: a plain export never
  // carries events, so there is nothing that could come back truncated. A
  // failure still reaches the same diagnostic + dialog path runExport uses --
  // an export that dies silently is the one failure this file cannot afford.
  try{
    const src = sliceStateForExport(S, keys);
    const n = ((src && src.tasks) || []).length;
    if(!n){ toast(tr('Nothing to export')); return; }
    const res = buildPlainExportFile(src, fmt);
    const label = (fmt==='csv') ? 'CSV' : 'Markdown';
    showExportChooser(res.blob, res.filename, 0, {
      isBackup: false,
      title: fmt==='csv' ? tr('Export CSV') : tr('Export Markdown'),
      hint: tr('For other apps. This file cannot be imported back into Questa.'),
      logNote: 'Created ' + label + ' export'
    });
  }catch(e){
    try{ if(typeof _qDiagPush === "function") _qDiagPush('exportFailed', { error: (e && e.message) || String(e), fmt: fmt }); }catch(_){}
    alertDialog(tr('Export Error'), tr('Could not create the {format} file: {error}', {format: String(fmt).toUpperCase(), error: (e && e.message) || String(e)}));
  }
}

// --- Granular import ---------------------------------------------------------
// Applies ONLY the ticked sections of `data`, in the chosen mode. A section the
// user left unticked is never read and never written -- that is the promise the
// import dialog makes, and it is the whole reason offering a partial restore is
// safe. Async so the caller can report a failure exactly once, in one place.
async function applyImportSections(data, keys, mode){
  // The game leaves the data first, always: it never becomes part of S.
  const found = typeof lanternFileOf==="function" ? lanternFileOf(data) || lanternTake(data) : null;
  const game = found && found.status==='ok' && (keys||[]).indexOf('lantern')!==-1 ? found.game : null;
  keys = (keys||[]).filter(function(k){ return k!=='lantern'; });
  if(!keys.length){   // only the game: tasks and character are not touched
    closeSheet();
    if(game && await lanternImport(game, mode)){
      logEvent({kind: 'import', taskTitle: 'Import Data', notes: 'Imported The Lantern Road'});
      toast(tr('Imported'));
    }
    return;
  }
  const sel = {}; keys.forEach(function(k){ sel[k]=true; });
  const full = ioIsFullSelection(keys||[]);
  const replacing = (mode !== 'merge');
  const embeddedEvents = (sel.events && Array.isArray(data.events)) ? data.events : null;

  // Work on the newest state. Otherwise save() below would take over what another tab
  // stored and drop the import. From here to save() everything is synchronous.
  if(typeof _adoptSecondCopy==='function') await _adoptSecondCopy();
  _adoptStoredIfNewer();
  // A file from before the stamps: migrate() would date its character to now.
  if(data.char && data.char.updatedAt==null) data.char.updatedAt = 0;
  const prev = Object.assign({}, S);   // the sections replace top-level keys only
  if(full && replacing){
    const seq = _topSeq();
    S = migrate(data);
    S.__seq = seq;
  } else {
    applySectionsToState(S, data, keys, replacing ? 'replace' : 'merge');
    S = migrate(S);
  }
  _ioStampImported(prev, keys, replacing ? 'replace' : 'merge');
  save(); applyWidth(); applyCardThick(); closeSheet(); render();
  if(await _stateWritePromise === false){   // neither store took it
    alertDialog(tr('Import not saved'), tr('The storage of this device is full. You see the imported data now, but it is lost when you close the app. Free up space, then import again.'));
    return;
  }

  // null: no events in the import, or the log on this device cannot be read. Without
  // it a duplicate cannot be recognised, and nothing would remove a second copy again.
  const existing = embeddedEvents ? await getEvents({includeDiag:true, strict:true}) : null;
  if(existing){
    // The existing local event store is read BEFORE reparenting, same house
    // pattern as confirmRestore(): getEvents() reads IndexedDB directly and is
    // unaffected by the S/migrate() reassignment above, so this is read first
    // purely to capture the pre-import baseline.
    // Union-insert only -- clearAllEvents() must NEVER be called on this path;
    // that used to wipe every local event absent from the import. Neither Replace
    // nor Merge removes an event: the Event log box means "add these", never
    // "make my log look like this file".
    // uid -> content signature, not a bare uid Set: eventMergeFilter() needs the
    // signature of the record ALREADY holding a uid so it can tell a real
    // duplicate from a hash collision (see eventUidOf()).
    const existingUidSet = new Map(); const existingSigSet = new Set();
    existing.forEach(r=>{ const s = eventMergeSig(r); if(r && r.uid) existingUidSet.set(r.uid, s); existingSigSet.add(s); });
    const reparented = reparentEventsForImport(embeddedEvents);
    const impSum = eventImportSummary(reparented);
    // The signature key (eventMergeSig; ts/kind/taskId/dir/reps) is MANDATORY
    // here, not optional: reparentEventsForImport() above overwrites e.dev to
    // THIS device and rehashes e.uid via eventUidOf(), which hashes dev as one
    // of its input fields. A foreign event that already arrived locally via sync
    // carries its ORIGINATING device's uid, while the SAME logical event coming
    // in via THIS import path gets a fresh 'rep-...' uid -- the two never
    // uid-match, so uid-only dedup would let the duplicate through.
    // Residual, accepted risk: the signature (ts,kind,taskId,dir,reps) could in
    // principle collide for two genuinely distinct taps on the same
    // task/direction/rep-count within the same millisecond -- not real user
    // behaviour.
    const merge = eventMergeFilter(reparented, existingUidSet, existingSigSet);
    const add = merge.add, skipped = merge.skipped;
    // Report what bulkAddEvents ACTUALLY wrote. It returns {added, failed,
    // aborted} on every path including its four failure paths; using add.length
    // instead told a user whose IndexedDB quota was exhausted that 4000 events
    // were restored when zero were, so they deleted the backup file.
    const bulkRes = await bulkAddEvents(add);
    const added = (bulkRes && typeof bulkRes.added === 'number') ? bulkRes.added : add.length;
    const note = 'Restored ' + added + ' events (' + eventImportSummaryText(impSum) + '; ' + skipped + ' already present, skipped) [' +
                 (full ? 'all sections' : keys.join('+')) + '; ' + (replacing ? 'replace' : 'merge') + ']';
    logEvent({kind: 'import', taskTitle: 'Import Data', notes: note});
    const gameSaid = [];   // the game first: one dialog tells about both
    if(game) await lanternImport(game, mode, gameSaid);
    toast(trn('Imported · {n} events restored', 'Imported · {n} events restored', added));
    if(bulkRes && (bulkRes.aborted || bulkRes.failed)){
      _ioImportSaid(tr('Import incomplete'),
        trn('The sections you picked were restored, but only {added} of {n} events could be written to this device. Keep your backup file and free up storage, then import again.', 'The sections you picked were restored, but only {added} of {n} events could be written to this device. Keep your backup file and free up storage, then import again.', {n: add.length, added: added}),
        gameSaid, true, eventImportSummaryHTML(impSum));
    } else {
      _ioImportSaid(tr('Import complete'),
        trn('{n} events restored to this device.', '{n} events restored to this device.', added),
        gameSaid, false, eventImportSummaryHTML(impSum));
    }
    if(TAB==='analytics'||TAB==='activity') render();
    // F-import: run the same startup day-rollover the app runs on normal load
    // (app.js startDay) so imported dailies get reset / the missed-yesterday
    // prompt fires if the device calendar has advanced. Without this, importing
    // a state that still carried done:true dailies from a prior day showed stale
    // "yesterday" completion with no start-of-day correction.
    startDay();
  } else {
    const gameSaid = [];
    const gameIn = game ? await lanternImport(game, mode, gameSaid) : false;
    if(embeddedEvents) _ioImportSaid(tr('Import incomplete'), keys.length>1
      ? tr('The other parts you picked were restored, the event log was not: it could not be read on this device. Restart the app and import again with only Event log ticked.')
      : gameIn
      ? tr('The Lantern Road was imported. The event log on this device could not be read, so the events were not imported. Restart the app and import again with only Event log ticked.')
      : tr('The event log on this device could not be read, so nothing was imported. Restart the app and import again.'), gameSaid);
    const what = embeddedEvents ? 'Event log not imported: the log on this device could not be read'
               : full ? 'Imported from backup'
                      : ('Imported sections: ' + keys.join('+') + ' (' + (replacing ? 'replace' : 'merge') + ')');
    logEvent({kind: 'import', taskTitle: 'Import Data', notes: what});
    if(!embeddedEvents) toast(tr('Imported'));
    if(TAB==='analytics'||TAB==='activity') render();
    if(!full && !embeddedEvents){
      _ioImportSaid(tr('Import complete'),
        tr('Restored: {parts}.\n\nEverything else on this device was left as it was.', {parts: keys.map(function(k){ const s=ioSectionByKey(k); return s?tr(s.label):k; }).join(', ')}), gameSaid);
    } else if(!embeddedEvents && gameSaid.length) alertDialog(tr('The Lantern Road'), gameSaid.join('\n\n'));
    startDay();
  }
}

// One dialog at the end of an import: what happened to the tasks, then to the game. There is only
// one window for it: a second dialog would replace the first. The summary hides the plain text,
// so what has to be read goes into it too.
function _ioImportSaid(title, text, gameSaid, trouble, html){
  const all = [text].concat(gameSaid);
  const shown = trouble ? all : gameSaid;
  if(html && shown.length) html = shown.map(function(t){ return '<p>' + esc(t) + '</p>'; }).join('') + html;
  alertDialog(title, all.join('\n\n'), html);
}

// The import counterpart of showExportSectionPicker(). Offers only the sections
// the FILE actually contains, names the ones it does not, and makes the user pick
// Replace or Merge before anything is touched.
function showImportSectionPicker(data, detected){
  const sheet = document.getElementById('sheet');
  const keys = (detected||[]).slice();
  const sel = {}; keys.forEach(function(k){ sel[k]=true; });
  const counts = {}; keys.forEach(function(k){ counts[k] = countExportSection(k, data); });
  const game = typeof lanternFileOf==="function" ? lanternFileOf(data) : null;
  if(game && sel.lantern){ counts.lantern = 1; sel.lantern = !game.ownFurther; }
  const missing = ioAllSectionKeys().filter(function(k){ return keys.indexOf(k)===-1 && !ioSectionByKey(k).optional; });
  const isPartialFile = !!(data._backup && data._backup.partial);
  const MODE = {v:'replace'};

  let h = '<h3>'+esc(tr('What do you want to restore?'))+'</h3>';
  h += '<div class="small" style="margin-bottom:10px">'+
       esc(isPartialFile ? tr('This is a partial export.') : tr('This is a full backup.'))+' '+
       esc(tr('Only the parts found in the file are listed. Untick anything you want to keep as it is now.'))+'</div>';
  h += _ioRowsHTML(keys, counts, sel);
  if(game && game.line) h += '<div class="small" style="margin-top:8px">'+esc(game.line)+'</div>';
  if(missing.length){
    h += '<div class="small" style="margin-top:8px">'+
         esc(tr('Not in this file, so it will not be touched: {parts}.', {parts: missing.map(function(k){ const s=ioSectionByKey(k); return s?tr(s.label):k; }).join(', ')}))+'</div>';
  }
  const unknown = _ioUnknownSections(data);
  if(unknown.length){
    h += '<div class="small" style="margin-top:8px">'+esc(tr('Made by a newer version, cannot be read here: {parts}. Update Questa to restore it.', {parts: unknown.join(', ')}))+'</div>';
  }
  h += '<div class="colTitle" style="margin-top:12px"><h2 style="font-size:13px;flex:none">'+esc(tr('How should it be applied?'))+'</h2></div>';
  h += '<div class="ioPick">'+
       '<label class="ioPickRow"><input type="radio" class="ioModeRadio" name="ioImpMode" value="replace" checked>'+
       '<span class="ioPickMain"><strong>'+esc(tr('Replace'))+'</strong><span class="small">'+esc(tr('Each ticked part is swapped for the copy in the file. Unticked parts stay exactly as they are now.'))+'</span></span></label>'+
       '<label class="ioPickRow"><input type="radio" class="ioModeRadio" name="ioImpMode" value="merge">'+
       '<span class="ioPickMain"><strong>'+esc(tr('Merge'))+'</strong><span class="small">'+esc(tr('Nothing is removed. Items are matched by id and the newer one wins; anything that exists only on this device is kept. Character and Settings of this device are kept.'))+'</span></span></label>'+
       '</div>';
  h += '<div class="settingsRow" style="margin-top:10px">'+
       '<button class="btn ghost" id="ioImpAll">'+esc(tr('select|All'))+'</button>'+
       '<button class="btn ghost" id="ioImpNone">'+esc(tr('select|None'))+'</button>'+
       '<button class="btn ghost" id="ioImpGo">'+esc(tr('Import'))+'</button>'+
       '<button class="btn ghost" id="ioImpCancel">'+esc(tr('Cancel'))+'</button>'+
       '</div>';
  h += '<div class="small" id="ioImpNote" style="margin-top:8px"></div>';
  sheet.innerHTML = h;

  function refresh(){
    const picked = _ioSelected(sel, keys);
    const note = document.getElementById('ioImpNote');
    const go = document.getElementById('ioImpGo');
    if(go) go.disabled = (picked.length===0);
    if(!note) return;
    if(picked.length===0){ note.textContent = tr('Tick at least one part.'); return; }
    const parts = trn('{n} part', '{n} parts', picked.length);
    let t = MODE.v==='merge' ? tr('{parts} · Merge.', {parts: parts}) : tr('{parts} · Replace.', {parts: parts});
    if(sel.events) t += ' ' + tr('Your event log is only added to, never cleared.');
    note.textContent = t;
  }
  _ioBindRows(sel, refresh);
  const radios = document.querySelectorAll('.ioModeRadio');
  for(let i=0;i<radios.length;i++){
    radios[i].onchange = function(){ if(this.checked) MODE.v = this.value; refresh(); };
  }
  document.getElementById('ioImpAll').onclick = function(){ _ioSetAll(sel, keys, true, refresh); };
  document.getElementById('ioImpNone').onclick = function(){ _ioSetAll(sel, keys, false, refresh); };
  document.getElementById('ioImpCancel').onclick = function(){ closeSheet(); };
  document.getElementById('ioImpGo').onclick = function(){
    const picked = _ioSelected(sel, keys);
    if(!picked.length) return;
    confirmDialog(tr('Import'),
      (MODE.v==='merge'
        ? trn('Merge {n} part from this file into your current data? Nothing will be removed.', 'Merge {n} parts from this file into your current data? Nothing will be removed.', picked.length)
        : trn('Replace {n} part with the copy in this file? Anything you did not tick stays as it is.', 'Replace {n} parts with the copy in this file? Anything you did not tick stays as it is.', picked.length) + _ioSyncNote())
    ).then(function(ok){
      if(!ok) return;
      return applyImportSections(data, picked, MODE.v);
    }).catch(function(e){
      // The outer try/catch around importData only covers the SYNCHRONOUS parse +
      // hash gate. Everything below runs in an async callback whose promise would
      // otherwise be discarded, so a throw after the state was already replaced
      // left the live state persisted, the event store untouched, the sheet closed
      // and startDay() never run -- with no dialog, no toast and nothing in the log.
      try{ if(typeof _qDiagPush === "function") _qDiagPush('importFailed', { error: (e && e.message) || String(e) }); }catch(_){}
      alertDialog(tr('Import Error'),
        tr('The import did not finish: {error}\n\nSome of your data may already have been replaced. Keep your backup file and try importing it again.', {error: (e && e.message) || String(e)}));
    });
  };
  refresh();
  document.getElementById('scrim').classList.add('show');
}

// PWA-25: peak memory while importing is about 3-4x the file size. 8 MB is about
// twice today's real backup, so a normal backup never asks. Size is known before
// anything is read (an event count is not -- counting needs the very parse).
const IMPORT_LARGE_WARN_BYTES = 8 * 1024 * 1024;
function importData(ev){
  const f=ev.target.files[0]; if(!f)return;
  if(f.size > IMPORT_LARGE_WARN_BYTES && !ev.__largeOk){
    ev.target.value=''; // so the same file can be picked again
    confirmDialog(tr('Large backup'), tr('This backup is large ({size} MB). Import may be slow or fail on this phone. Continue?', {size: (f.size / (1024 * 1024)).toFixed(1)}))
      .then(function(ok){ if(ok) importData({target:{files:[f], value:''}, __largeOk:true}); });
    return;
  }
  const rd=new FileReader();
  rd.onload=()=>{ try{ const parsed=JSON.parse(rd.result);
      if(parsed && parsed.format==='lantern-road-save' && typeof lanternOfferSave==="function"){
        lanternOfferSave(rd.result, parsed.version);
        return;
      }
      // Detect tokenized schema-2 export and expand it to the legacy shape
      // (full event objects + long snapshot keys) BEFORE any validation or
      // consumption. Schema-1 files (no _backup.schema===2) pass through.
      let data;
      if(parsed && parsed._backup && parsed._backup.schema===2){
        data = _detokenizeSnapshot(parsed);
        data.events = _detokenizeEvents(parsed);
        if(parsed._backup){
          data._backup = Object.assign({}, parsed._backup);
        }
      } else {
        data = parsed;
      }
      const detected = detectExportSections(data);
      // Was `if(!data.char||!Array.isArray(data.tasks)) throw 0;`. That gate refused
      // every legitimate partial export -- a file holding only To-dos has no `char`
      // and carries no `tasks` array at all. A file is valid when it carries AT LEAST
      // ONE recognised section. detectExportSections() trusts the _backup.sections
      // manifest when one is present and otherwise infers the sections from the
      // payload, so legacy schema-1 files and schema-2 full backups pass exactly as
      // they did before, and both are now granularly importable.
      if(!detected.length && _ioUnknownSections(data).length){
        alertDialog(tr('Import Error'), tr('This backup was made by a newer version of Questa. Update Questa, then import it again.'));
        return;
      }
      if(!detected.length) throw 0;
      const doImport = () => {
        // A row that is not an object would stay in the stored state and stop the app
        // at every later start. Dropped after the hash check, which covers the file as it is.
        const clean = (o, ks)=>ks.forEach(k=>{ if(o && Array.isArray(o[k])) o[k] = o[k].filter(r=>r && typeof r==='object'); });
        clean(data, ['tasks','rewards','tags','devices']);
        clean(data.prefs && data.prefs.an, ['views','metrics']);
        if(typeof lanternOffer==="function") lanternOffer(data, detected);
        else showImportSectionPicker(data, detected);
      };
      // Hash check: re-stringify the DETOKENIZED legacy-shaped object. For
      // schema-2 this is the same canonical form that buildBackupFile hashed
      // (it hashes the legacy-shaped backup, not the tokenized envelope).
      if(data._backup && data._backup.hash){
        const expectedHash = data._backup.hash;
        delete data._backup.hash;
        const cleanStr = JSON.stringify(data);
        data._backup.hash = expectedHash;
        // 2026-09-19 (round 3, review item 6): verify with the algorithm the
        // FILE used, not with the best one this context happens to offer. A
        // backup written over plain HTTP was re-hashed with SHA-256 here and
        // refused as corrupt. computeHashWith rejects when the named algorithm
        // is unavailable, and the existing .catch() below then SKIPS the gate
        // rather than condemning a good backup.
        const hashAlgo = data._backup.hashAlgo
          || (/^fallback-/.test(String(expectedHash)) ? 'fallback32' : 'sha256');
        computeHashWith(cleanStr, hashAlgo).then(check => {
          if(check !== expectedHash){
            alertDialog(tr('Import Error'), tr('This file appears to be corrupted or tampered with (hash mismatch). Import cancelled.'));
            return;
          }
          doImport();
        }).catch(() => doImport());
      } else {
        doImport();
      }
    }catch(e){
      // 2026-09-19 (round 3, review item 5): an unrecognised export field code
      // can only mean the file came from a NEWER build. Say so. The old
      // `RM[sk] || sk` said nothing and imported a reshaped record instead.
      if(e && e.code === 'QUESTA_UNKNOWN_FIELD_CODE'){
        alertDialog(tr('Import Error'), tr('This backup was made by a newer version of Questa. It uses a field this build does not understand ("{code}"). Update Questa, then import it again.', {code: e.fieldCode}));
        return;
      }
      // A CSV or Markdown export is text, not JSON, so it lands here as a
      // parse error. Name it, rather than saying "not valid", which reads as
      // "your file is broken".
      let head = '';
      try{ head = String(rd.result||'').replace(/^\uFEFF/,'').replace(/^\s+/,'').charAt(0); }catch(_){}
      if(head && head !== '{'){
        alertDialog(tr('Error'), tr('That looks like a CSV or Markdown export. Those are for other apps and cannot be imported. Only a backup .json file can be imported.'));
      } else {
        alertDialog(tr('Error'), tr('That file does not look like a valid Questa backup.'));
      }
    } };
  rd.onerror=()=>alertDialog(tr('Import Error'), tr('This file could not be read. If it is in a cloud storage, download it to this device first.'));
  rd.readAsText(f); ev.target.value='';
}
// --- Snapshot restore picker & logic ----------------------------------------
async function updateLastFullBackupText(){
  const el = document.getElementById('lastFullBackupDate');
  if(!el) return;
  try {
    const snapshots = await listSnapshots();
    const last = snapshots.find(s => s.type === "full" && s.verified);
    if(last){
      const d = new Date(last.ts);
      el.textContent = tr('Last local snapshot (on this device only): {time}', {time: d.toLocaleDateString(appLocale()) + ' ' + d.toLocaleTimeString(appLocale(), {hour:'2-digit', minute:'2-digit'})});
    } else {
      el.textContent = tr('Last local snapshot (on this device only): None');
    }
  } catch(e) {
    el.textContent = tr('Last local snapshot (on this device only): (unavailable)');
  }
}

async function updateLastExportText(){
  const el = document.getElementById('lastExportDate');
  if(!el) return;
  const ts = S.prefs && S.prefs.lastExportTs;
  if(ts){
    const d = new Date(ts);
    el.textContent = tr('Last export: {time}', {time: d.toLocaleDateString(appLocale()) + ' ' + d.toLocaleTimeString(appLocale(), {hour:'2-digit', minute:'2-digit'})});
  } else {
    el.textContent = tr('Last export: None');
  }
}

function openRestorePicker(){
  const still = sheetStep();
  (async () => {
    if(_flushPromise) await _flushPromise;
    try {
      const snapshots = await listSnapshots();
      if(!still()) return; // Settings was closed meanwhile
      const verified = snapshots.filter(s => s.verified);
      if(verified.length === 0){
        alertDialog(tr('Restore'), tr('No verified local snapshots found. Save your progress first (it auto-saves), then snapshots are created when you close the app.'));
        return;
      }
      const sheet = document.getElementById('sheet');
      let h = '<div class="colTitle"><h2>'+esc(tr('Select a snapshot to restore'))+'</h2></div>';
      h += '<div style="max-height:300px;overflow-y:auto">';
      verified.forEach(s => {
        const d = new Date(s.ts);
        const dateStr = d.toLocaleDateString(appLocale()) + ' ' + d.toLocaleTimeString(appLocale(), {hour:'2-digit', minute:'2-digit'});
        const sizeKB = (s.size ? (s.size / 1024).toFixed(1) : '?');
        const typeLabel = s.type === 'full' ? tr('backup|Full') : tr('Tasks and recent events');
        const items = s.counts ? ' &middot; ' + esc(trn('{n} events', '{n} events', s.counts.events||0)) : '';
        h += '<div style="padding:8px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:8px">' +
          '<span>&#x2705;</span>' +
          '<span style="flex:1"><strong>' + esc(dateStr) + '</strong> &middot; ' + esc(typeLabel) + items + ' &middot; ' + sizeKB + 'KB</span>' +
          '<button class="btn ghost" onclick="confirmRestore(' + s.id + ')">' + esc(tr('Restore')) + '</button>' +
          '</div>';
      });
      h += '</div>';
      h += '<div class="small" style="margin-top:8px">' + esc(tr('Select a snapshot to restore. Your current progress will be replaced.')) + '</div>';
      h += '<button class="btn ghost" onclick="closeSheet()" style="margin-top:8px">' + esc(tr('Cancel')) + '</button>';
      sheet.innerHTML = h;
      document.getElementById('scrim').classList.add('show');
    } catch(e) {
      alertDialog(tr('Restore'), tr('Could not read backup store.'));
    }
  })();
}
async function confirmRestore(id){
  try{
    const snap = await readSnapshot(id);
    if(!snap || !snap.verified){
      alertDialog(tr('Restore Error'), tr('Snapshot not found or not verified.'));
      return;
    }
    const ok = await confirmDialog(tr('Confirm Restore'), tr('This will replace ALL current progress with the snapshot from {time}.', {time: new Date(snap.ts).toLocaleString(appLocale())}) + _ioSyncNote() + ' ' + tr('Continue?'));
    if(!ok) return;

    let data;
    try{ data = JSON.parse(snap.payload); } catch(e){ alertDialog(tr('Restore Error'), tr('Snapshot data is corrupted.')); return; }

    const stateSnapshot = data.stateSnapshot;
    const events = data.events || [];

    if(!stateSnapshot || !stateSnapshot.char || !Array.isArray(stateSnapshot.tasks)){
      alertDialog(tr('Restore Error'), tr('Snapshot does not contain valid state.'));
      return;
    }

    // 2026-09-19 (round 3, item 15): rehydrate a parked avatar. Older snapshots
    // carry faceImg inline and have no avatarRef, so they skip this untouched.
    // A missing parked image is NOT a restore failure -- the avatar is
    // decoration, and refusing to restore a user's tasks over a lost picture
    // would be the wrong trade. It restores blank and they pick a new one.
    if(data.avatarRef && !stateSnapshot.char.faceImg){
      try{
        const _img = await avatarGet(data.avatarRef);
        if(_img) stateSnapshot.char.faceImg = _img;
      }catch(e){ /* restore proceeds without the avatar */ }
    }

    // Chain continuity check for delta snapshots
    if(snap.type === 'delta'){
      const allSnapshots = await listSnapshots();
      const hasBaseline = allSnapshots.some(s => s.type === 'full' && s.ts < snap.ts);
      if(!hasBaseline){
        const oldest = events.reduce(function(m, e){ return (e && e.ts < m) ? e.ts : m; }, snap.ts);
        const proceed = await confirmDialog(tr('Older events may be missing'), tr('All tasks and your character are complete. Events older than {date} may be missing if they were deleted on this device. Continue?', {date: new Date(oldest).toLocaleDateString(appLocale())}));
        if(!proceed) return;
      }
    }

    // Read the existing event store BEFORE touching anything else. getEvents()
    // reads IndexedDB directly and is unaffected by the S/migrate() reassignment
    // below (migrate() is a synchronous in-memory state normalizer that makes
    // zero IDB calls and explicitly deletes any .events field -- events live
    // only in IndexedDB). This is read first purely so the merge below has the
    // pre-restore baseline; not because migrate() would otherwise empty it.
    const existing = await getEvents({includeDiag:true, strict:true});   // null: could not be read
    // uid -> content signature (see the twin at importData()): a Map lets
    // eventMergeFilter() separate a duplicate from a uid collision.
    const existingUidSet = new Map(); const existingSigSet = new Set();
    (existing||[]).forEach(r=>{ const s = eventMergeSig(r); if(r && r.uid) existingUidSet.set(r.uid, s); existingSigSet.add(s); });

    // Apply state
    if(typeof _adoptSecondCopy==='function') await _adoptSecondCopy();
    _adoptStoredIfNewer();
    const prev = S, seq = _topSeq();
    S = migrate(stateSnapshot);
    S.__seq = seq;
    _ioStampImported(prev, ioAllSectionKeys(), 'replace');
    save();
    const stored = await _stateWritePromise;   // false: neither store took it, save() has said so
    applyWidth();
    applyCardThick();

    // Merge events: do NOT clear the local store here. clearAllEvents()
    // followed by bulkAddEvents(events) used to destroy every local event not
    // present in the restored backup -- this is the mechanism that wiped
    // independent per-device event history when a stale backup was restored.
    // Union-insert only: existing local events are left untouched, and only
    // genuinely new backup events (by uid, falling back to content signature)
    // are added.
    let eventsOk = true, told = '';   // said at the end, in one dialog with what the game says
    if(events.length > 0 && !existing){
      eventsOk = false;
      told = tr('Your tasks and your character were restored. The event log on this device could not be read, so no events were added from the snapshot.');
    } else if(events.length > 0 && typeof indexedDB !== "undefined"){
      const merge = eventMergeFilter(events, existingUidSet, existingSigSet);
      const add = merge.add, skipped = merge.skipped;
      const bulkResult = await bulkAddEvents(add);
      // 2026-09-18 (round 2): read the RESULT, the way the import path does. This
      // reported bulkResult.added unguarded and never looked at .failed/.aborted, so
      // a quota-exhausted or aborted transaction still produced a cheerful "Restored
      // snapshot from ..." toast with an empty Activity Feed — the same failure that
      // made a user delete their backup file believing 4000 events had landed.
      const added = (bulkResult && typeof bulkResult.added === 'number') ? bulkResult.added : 0;
      logEvent({kind: 'restore', taskTitle: 'Restore from snapshot', notes: 'Restored ' + added + ' events (' + skipped + ' already present, skipped)'});
      if(bulkResult && (bulkResult.aborted || bulkResult.failed)){
        eventsOk = false;
        told = trn('The character and tasks were restored, but only {added} of {n} events could be written to this device. Keep the snapshot and free up storage, then restore again.', 'The character and tasks were restored, but only {added} of {n} events could be written to this device. Keep the snapshot and free up storage, then restore again.', {n: add.length, added: added});
      }
    }

    const gameSaid = [];
    if(data.lantern && typeof lanternRestore==='function') await lanternRestore(data.lantern, gameSaid);
    if(told || gameSaid.length) alertDialog(told ? tr('Restore incomplete') : tr('The Lantern Road'), [told].concat(gameSaid).filter(Boolean).join('\n\n'));
    closeSheet();
    startDay();   // renders; a snapshot of an earlier day must not show its ticks as today's
    if(stored && eventsOk) toast(tr('Restored snapshot from {time}', {time: new Date(snap.ts).toLocaleString(appLocale())}));
  } catch(e){
    console.error('Restore failed:', e);
    alertDialog(tr('Restore Error'), tr('Restore failed: {error}', {error: e.message}));
  }
}
function uploadFace(ev){
  const f=ev.target.files[0]; ev.target.value=''; if(!f) return;
  if(!/^image\/(jpeg|png|gif)$/.test(f.type)){ alertDialog(tr('Error'), tr('Please choose a PNG, JPEG or GIF image.')); return; }
  if(f.size>1048576){ alertDialog(tr('Error'), tr('That image is {size} MB. Please use one under 1 MB.', {size: (f.size/1048576).toFixed(1)})); return; }
  const rd=new FileReader();
  rd.onload=()=>{ S.char.faceImg=rd.result; save(); renderStats(); openSettings(); toast(tr('Avatar image set')); };
  rd.onerror=()=>alertDialog(tr('Error'), tr('Could not read that file.'));
  rd.readAsDataURL(f);
}
function removeFace(){ delete S.char.faceImg; save(); renderStats(); openSettings(); toast(tr('Image removed')); }
function esc(s){ return (s||'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
// Escape a value that lands inside a SINGLE-quoted JS string literal within a
// double-quoted inline handler, e.g. onclick="f('<here>')". esc() is not enough:
// the HTML parser decodes entities BEFORE the JS is compiled, so &#39; becomes a
// live quote again. Escape for JS first (backslash, then quote), then for HTML.
// Order matters — the backslash pass must run before the quote pass.
function jsq(s){
  return String(s==null?'':s)
    .replace(/\\/g,'\\\\')
    .replace(/'/g,"\\'").replace(/\n/g,'\\n').replace(/\r/g,'\\r').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
// Allow a synced colour into a style="" value only if it cannot leave the
// declaration: #hex, var(--name) or a plain colour name. Anything else (url(),
// ';', quotes) falls back. Pure: tests slice it out on its own.
function cssColor(c,fallback){
  const s=String(c==null?'':c);
  return (/^#[0-9a-f]{3,8}$/i.test(s)||/^var\(--[a-z0-9-]+\)$/.test(s)||/^[a-z]{3,20}$/i.test(s)) ? s : (fallback||'var(--muted)');
}
// Ordered list of screens; used by both the nav bar and swipe navigation.
const TABS=['habits','dailies','todos','analytics','rewards','activity'];
// Switch to a tab by name. dir (-1 left / +1 right) drives an optional slide anim.
function switchTab(tab,dir){
  if(!tab||tab===TAB) return;
  saveScroll();
  TAB=tab;
  savePlace();
  if(typeof scheduleSync==='function') scheduleSync();   // changes from other devices; debounced
  if(dir){
    const v=document.getElementById('view');
    if(v){
      v.classList.remove('slideInL','slideInR');
      // force reflow so re-adding the class restarts the animation
      void v.offsetWidth;
      v.classList.add(dir>0?'slideInR':'slideInL');
    }
  }
  render();
}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{ switchTab(b.dataset.tab,0); });

// ---- Swipe navigation between screens ----------------------------------
// A horizontal swipe anywhere on #view moves to the previous / next tab.
// Implemented as PASSIVE touch listeners: we only read coordinates and never
// call preventDefault(), so card drag-and-drop (which owns its own non-passive
// listeners) and vertical scrolling are completely unaffected. We commit a tab
// change only on touchend, and only when the gesture is clearly horizontal and
// no card drag is in progress.
(function(){
  const SWIPE_MIN=60;       // min horizontal travel (px) to count as a swipe
  const SWIPE_RATIO=1.7;    // |dx| must exceed |dy| by this factor
  let sx=0, sy=0, tracking=false, multi=false;
  const view=document;   // bind to the whole document so swipes on empty area work regardless of content height
  // Elements that own their own horizontal touch gestures — never swipe-nav from them.
  function inHGesture(t){ return !!(t && t.closest && t.closest('#anSlider, input[type=range], .anSlider, .seg, .anHeat')); }

  view.addEventListener('touchstart',e=>{
    if(e.touches.length!==1){ multi=true; tracking=false; return; }
    multi=false;
    if(inHGesture(e.target)){ tracking=false; return; }
    if(document.querySelector('.scrim.show, .optScrim.show, .yScrim.show, .deathOverlay.show, #attViewer.show')){ tracking=false; return; }
    sx=e.touches[0].clientX; sy=e.touches[0].clientY; tracking=true;
  },{passive:true});

  view.addEventListener('touchmove',e=>{
    if(e.touches.length!==1) multi=true;
  },{passive:true});

  view.addEventListener('touchend',e=>{
    if(!tracking || multi){ tracking=false; return; }
    tracking=false;
    // A card drag was active for this gesture — that's not a swipe.
    if(typeof _tActive!=='undefined' && _tActive) return;
    const t=(e.changedTouches&&e.changedTouches[0]); if(!t) return;
    const dx=t.clientX-sx, dy=t.clientY-sy;
    if(Math.abs(dx)<SWIPE_MIN) return;
    if(Math.abs(dx)<Math.abs(dy)*SWIPE_RATIO) return;
    const i=TABS.indexOf(TAB); if(i<0) return;
    // swipe left (dx<0) => next tab; swipe right (dx>0) => previous tab
    const ni=dx<0 ? i+1 : i-1;
    if(ni<0||ni>=TABS.length) return;
    switchTab(TABS[ni], dx<0 ? 1 : -1);
  },{passive:true});

  view.addEventListener('touchcancel',()=>{ tracking=false; },{passive:true});
})();

// Tier 1 backup: snapshot on visibility change if dirty
document.addEventListener('visibilitychange', () => { if(document.hidden) flushSnapshot(); });
window.addEventListener('pagehide', () => { flushSnapshot(); });

// Only a press that also began beside the sheet closes it: selecting text with the mouse and
// letting go outside gives a click on the scrim too.
let _scrimDown=null;
document.getElementById('scrim').onpointerdown=e=>{ _scrimDown=e.target; };
document.getElementById('scrim').onclick=e=>{
  const from=_scrimDown; _scrimDown=null;
  if(e.target.id==='scrim' && (!from || from===e.target)) askCloseSheet();
};
// Back key and Escape close the top window instead of leaving the app. While a window is open
// there is one extra history entry ({layer:1}); the picture viewer has its own.
const LAYERS=['scrim','optScrim','confirmOverlay','deathOverlay'];
const layerShown=id=>{ const el=document.getElementById(id); return !!(el && el.classList.contains('show')); };
let _layerPushed=false, _layerBacking=false;   // our entry is in the history / our own history.back() is on its way
try{ _layerPushed=!!(history.state && history.state.layer); }catch(e){}
// Closing a window goes one step back: the browser must not scroll to an older place then.
try{ history.scrollRestoration='manual'; }catch(e){}
function layerSync(){
  if(_layerBacking) return;                     // popstate calls this again
  const open=LAYERS.some(layerShown);
  try{
    if(open && !_layerPushed){ history.pushState({layer:1}, ''); _layerPushed=true; }
    else if(!open && _layerPushed){ _layerPushed=false; _layerBacking=true; history.back(); }
  }catch(e){ _layerBacking=false; }
}
function closeTopLayer(){
  if(layerShown('confirmOverlay')){
    const no=document.getElementById('confirmNoBtn'), yes=document.getElementById('confirmYesBtn');
    (no.style.display==='none' ? yes : no).click();   // a notice has only OK
  }
  else if(layerShown('deathOverlay')) document.getElementById('deathOverlay').classList.remove('show');
  else if(layerShown('yScrim')) return;               // the question about yesterday needs an answer
  else if(layerShown('optScrim')) closeOpt();
  else if(layerShown('scrim')) askCloseSheet();
}
window.addEventListener('popstate', e=>{
  if(_layerBacking){ _layerBacking=false; layerSync(); return; }
  if((e.state && e.state.layer) || !_layerPushed) return;   // the viewer's entry, or none of ours
  _layerPushed=false; closeTopLayer(); layerSync();
});
document.addEventListener('keydown', e=>{
  if(e.key!=='Escape' || e.defaultPrevented || e.isComposing || layerShown('attViewer')) return;
  closeTopLayer();
});
(function(){
  if(typeof MutationObserver!=='function') return;
  const mo=new MutationObserver(layerSync);
  LAYERS.forEach(id=>{ const el=document.getElementById(id); if(el) mo.observe(el, {attributes:true, attributeFilter:['class']}); });
  layerSync();
})();
// Long-press on a habit's +/− button opens the bulk reps sheet (no scoring).
(function(){
  let timer=null, startX=0, startY=0, targetId=null, sign=0;
  function clear(){ if(timer){ clearTimeout(timer); timer=null; } targetId=null; sign=0; }
  function begin(el, x, y){
    if(el.classList.contains('off')) return;            // disabled +/− button
    const card=el.closest('.habit'); if(!card) return;
    targetId=card.dataset.id; sign=el.classList.contains('down')?-1:1;
    startX=x; startY=y;
    timer=setTimeout(()=>{
      timer=null;
      if(!targetId) return;
      _suppressHabitClick=targetId;                      // swallow the trailing click
      buzz(15);
      openRepSheet(targetId, sign);
    }, REP_LONGPRESS_MS);
  }
  document.addEventListener('touchstart', e=>{
    const el=e.target.closest('.habit .check.hbtn');
    if(!el || e.touches.length!==1) return;
    clear(); begin(el, e.touches[0].clientX, e.touches[0].clientY);
  }, {passive:true});
  document.addEventListener('touchmove', e=>{
    if(!timer) return;
    const t=e.touches[0]; if(!t) return;
    if(Math.abs(t.clientX-startX)>10 || Math.abs(t.clientY-startY)>10) clear();
  }, {passive:true});
  document.addEventListener('touchend', clear, {passive:true});
  document.addEventListener('touchcancel', clear, {passive:true});
  document.addEventListener('mousedown', e=>{
    const el=e.target.closest('.habit .check.hbtn');
    if(!el) return;
    clear(); begin(el, e.clientX, e.clientY);
  });
  document.addEventListener('mouseup', clear);
  document.addEventListener('mouseleave', clear);
  document.addEventListener('dragstart', clear);
  document.addEventListener('contextmenu', e=>{ if(e.target.closest('.habit .check.hbtn')) e.preventDefault(); });
})();
window.addEventListener('resize', updateHeaderHeightVar);
window.addEventListener('touchend', () => { if (typeof _tActive !== 'undefined' && _tActive) endTouchDrag(); }, { passive: true });
window.addEventListener('touchcancel', () => { if (typeof _tActive !== 'undefined' && _tActive) endTouchDrag(); }, { passive: true });
applyWidth();
applyCardThick();
// 2026-09-18 (round 2): if load() could not read the stored state, say so. The
// original bytes are kept under LOAD_FAILED.key so they can still be recovered by
// hand; without this the user just saw a brand-new empty character.
_hlcHeal();
if(LOAD_FAILED) reconcileDurableState().then(function(){
  try{
    toastLong(_mirrorUsed ? tr('The saved data was damaged. The second copy on this device was used.')
        : (LOAD_FAILED.partial ? tr('Saved data could not be read completely.') : tr('Saved data could not be read.')) + (LOAD_FAILED.key ? ' ' + tr('The original is kept in this browser as "{name}".', {name: LOAD_FAILED.key}) : '') + ' ' + tr('Restore a backup before adding anything.'));
  }catch(e){}
});
bootStartDay(); // D3 todo 13: gates only the day-rollover decision, never the paint
try{ if(typeof location!=='undefined' && location && typeof location.search==='string'){ var _tab=parseTabParam(location.search); if(_tab){ TAB=_tab; try{ history.replaceState(null,'','./'); }catch(e){} render(); } } }catch(e){} // ?tab= deep link from the web-manifest shortcuts
updateHeaderHeightVar();
// 2026-09-26 (design D4, DEC-P06 option A): sw.js still auto-activates
// (skipWaiting + clients.claim), so a new build takes over this page's fetches
// while the page keeps running the old app.js. That takeover is now VISIBLE: when
// the controller changes on a page that already had one at boot, a persistent
// "Update ready" banner appears and the page reloads ONLY when the user taps it.
// No automatic reload exists anywhere, so a reload loop cannot happen. A first
// install also fires controllerchange (clients.claim with no previous
// controller); hadController is read before register() so that shows nothing.
function shouldOfferSwUpdate(hadController, alreadyShown){
  return !!hadController && !alreadyShown;
}
function showSwUpdateBanner(){
  try{
    var w=document.getElementById('toast'); if(!w) return;
    var e=document.createElement('div');
    e.className='toastMsg'; e.style.animation='none';   // stays until tapped, no 2.4 s fade
    e.textContent=tr('Update ready');
    var b=document.createElement('button');
    b.textContent=tr('Tap to reload'); b.onclick=onSwUpdateTap;
    e.appendChild(b); w.appendChild(e);
  }catch(err){}
}
// An open sheet may hold unsaved typing: refuse, like the new-day reload does.
// A sync in flight is waited for, capped at 5 s (same shape as reloadApp's cap).
// reloadApp itself saves first and logs lifecycle reload:swUpdate.
// D4 review F1: the sheet is checked again right before the delayed reload (it
// may have opened during the wait), and only one tap waits at a time.
var _swTapPending = false;
function onSwUpdateTap(){
  if(_swTapPending) return;
  var sheetOpen=function(){ var s=document.getElementById('scrim'); return !!(s && s.classList.contains('show')); };
  if(sheetOpen()){ toast(tr('Close the editor first')); return; }
  var p=(typeof _syncInFlight!=='undefined' && _syncInFlight && typeof _syncInFlight.then==='function') ? _syncInFlight : null;
  if(!p){ reloadApp('swUpdate'); return; }
  _swTapPending=true;
  var done=false;
  var go=function(){
    if(done) return; done=true; _swTapPending=false;
    if(sheetOpen()){ toast(tr('Close the editor first')); return; }
    reloadApp('swUpdate');
  };
  setTimeout(go, 5000);
  p.then(go, go);
}
function registerServiceWorker(){
  // F69: a due reminder saves, so the second copy of the state is read first.
  var startReminders=function(){ if(typeof reconcileDurableState==="function") reconcileDurableState().then(startReminderScheduler); else startReminderScheduler(); };
  if(!('serviceWorker' in navigator)){ startReminders(); return; }
  var sw=navigator.serviceWorker;
  var hadController=!!sw.controller, shown=false;
  try{
    sw.addEventListener('controllerchange', function(){
      // D4 review F2: booted uncontrolled (first install, Shift+reload), the
      // first takeover is silent; from then on a controller exists, so a
      // later update in this session still gets the banner.
      if(!hadController){ hadController=true; return; }
      if(!shouldOfferSwUpdate(hadController, shown)) return;
      shown=true;
      showSwUpdateBanner();
    });
  }catch(e){}
  sw.register('sw.js', { updateViaCache: 'none' })
    .then(startReminders)
    .catch(function(err){
      try{ if(typeof logEvent==="function") logEvent({kind:'lifecycle', detail:'swRegisterFail', error:String(err && err.message || err).slice(0,200)}); }catch(e){}
      startReminders();
    });
}
// A TWA or installed PWA kept in memory never navigates, so the browser never
// checks for a new sw.js and the banner above would never appear. Ask on
// foregrounding, at most once per 30 min.
var _swLastUpdateCheck = 0;
function maybeCheckSwUpdate(nowMs){
  if(nowMs - _swLastUpdateCheck < 30*60*1000) return;
  _swLastUpdateCheck = nowMs;
  try{
    if(navigator.serviceWorker && navigator.serviceWorker.getRegistration){
      navigator.serviceWorker.getRegistration().then(function(r){ return r && r.update(); }).catch(function(){});
    }
  }catch(e){}
}
registerServiceWorker();
// Show missed reminders kept from an earlier pass right away, before the
// scheduler's first pass (which waits for the service worker registration).
try{ renderMissedReminders(); }catch(e){}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    runReminderPass();
    maybeCheckSwUpdate(Date.now());
  }
});

// 2026-09-24: day-change reload. The day rollover (and so the morning screen) runs
// ONCE per page load -- _runDayRollover() is once-only by design, see its comment.
// A TWA kept in memory overnight never reloads, so coming back to it after midnight
// showed yesterday's board with no morning screen until the user swiped the app away.
// Instead of drawing the new day into a live page, reload the page: the same thing a
// swipe-away + reopen does, but automatic. `>` not `!==`, matching runCron's rewind
// hardening: a clock that moved BACKWARDS is not a new day. An open sheet defers the
// reload so unsaved typing in an edit sheet is never thrown away; the next
// foregrounding (or the refresh button) retries.
var _loadDayStamp = dayStamp(new Date());
function shouldReloadForNewDay(loadStamp, nowStamp, sheetOpen){
  return nowStamp > loadStamp && !sheetOpen;
}
// Save, then reload. The header refresh button (reason 'button') also asks the
// service worker to check for a new build first, capped at 3 s so a hung network
// never blocks the reload. The page comes from the stored copy, so when a new build is
// being stored the reload waits until its worker has taken over (F75). If that takes
// longer than the cap, the "Update ready" banner offers it after the reload.
function reloadApp(reason){
  if(typeof logEvent==="function") logEvent({kind:'lifecycle', detail:'reload:'+reason});
  try{ saveScroll(); save(); }catch(e){}
  var done = false;
  var go = function(){ if(done) return; done = true; try{ location.reload(); }catch(e){} };
  try{
    if(reason==='button' && typeof navigator!=='undefined' && navigator.serviceWorker && navigator.serviceWorker.getRegistration){
      setTimeout(go, 3000);
      navigator.serviceWorker.getRegistration().then(function(r){
        return r && Promise.resolve(r.update()).then(function(){
          if(r.installing || r.waiting) return new Promise(function(res){ navigator.serviceWorker.addEventListener('controllerchange', res); });
        });
      }).then(go, go);
      return;
    }
  }catch(e){}
  go();
}
document.addEventListener('visibilitychange', () => {
  if(document.visibilityState !== 'visible') return;
  var scrim = document.getElementById('scrim');
  if(shouldReloadForNewDay(_loadDayStamp, dayStamp(new Date()), !!(scrim && scrim.classList.contains('show')))) reloadApp('newDay');
});
setInterval(checkDay, 60000); // F67: a window that stays open over midnight never becomes visible again

// One-time cleanup (2026-07-11, lifecycle-spam fix): purge any 'lifecycle'
// diagnostic events an earlier build already wrote before getEvents()
// learned to filter them out. Gated the same way as sync.js's
// questa.baseReset.v1 one-time purge -- runs at most once per device.
try{
  // 2026-09-18: set the "done" flag only on SUCCESS. The .catch(()=>{}) used to sit
  // BEFORE the .then(), converting a rejection into a fulfilment, so a boot where
  // IndexedDB was briefly unavailable marked the purge done and the stale lifecycle
  // spam it exists to remove stayed on that device forever.
  if(localStorage.getItem("questa.lifecycleCleanup.v1") !== "done"){
    clearLifecycleEvents().then(()=>{
      try{ localStorage.setItem("questa.lifecycleCleanup.v1", "done"); }catch(e){}
    }).catch(()=>{});
  }
}catch(e){ /* best-effort */ }
checkExportStaleness();
// #11b: Request persistent storage to reduce browser-eviction risk (Safari ITP
// 7-day wipe, Chrome eviction under pressure). PWAs get this automatically;
// browser-tab usage does not (MDN: all-or-nothing per origin).
/* BEGIN_STORAGE_PERSIST */
// D5 PWA-03 (2026-09-26): the answer is now KEPT, so Settings can show it and the
// gentle nag can use it: null = unknown / API missing, true, false. The diagnostic
// storagePersist log entry is unchanged. persisted() first (no prompt, cheap), then
// persist() only when not yet persisted. Tests eval this block from the source
// (tests/quota-persist.test.js P1-P5, tests/durability-ux.test.js T1/T2).
let _storagePersisted = null;
function storagePersistState(){ return _storagePersisted; }
function requestStoragePersist(){
  try{
    var st = navigator && navigator.storage;
    if(!st || typeof st.persist !== "function") return Promise.resolve(_storagePersisted);
    var first = (typeof st.persisted === "function") ? Promise.resolve().then(function(){ return st.persisted(); }) : Promise.resolve(false);
    return first.then(function(already){
      return already ? true : st.persist();
    }).then(function(granted){
      _storagePersisted = !!granted;
      if(typeof logEvent==="function") logEvent({kind:"storagePersist", granted:!!granted});
      return _storagePersisted;
    }).catch(function(){ return _storagePersisted; });
  }catch(_){ return Promise.resolve(_storagePersisted); }
}
// Re-ask when the app gets installed (a browser may grant it to an installed app). A
// TWA install fires no appinstalled; its launches run in display-mode standalone,
// where the every-launch ask below covers it. "questa.persistAskedStandalone.v1"
// records that the first standalone launch has asked; it is set only after the ask
// resolved, so a launch killed mid-ask asks again next time.
function _persistBootAsk(){
  try{ window.addEventListener("appinstalled", function(){ requestStoragePersist(); }); }catch(_){}
  var standalone = false;
  try{ standalone = !!(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches); }catch(_){}
  var askedStandalone = null;
  try{ askedStandalone = localStorage.getItem("questa.persistAskedStandalone.v1"); }catch(_){}
  var p = requestStoragePersist();
  if(standalone && !askedStandalone){
    p = p.then(function(v){ try{ localStorage.setItem("questa.persistAskedStandalone.v1", "1"); }catch(_){} return v; });
  }
  return p;
}
try{ _persistBootAsk().then(function(p){ if(typeof maybeStorageNag==="function") maybeStorageNag(p, Date.now()); }).catch(function(){}); }catch(_){}
/* END_STORAGE_PERSIST */
// D5 PWA-06/PWA-02/PWA-24 boot: badge, one stale toast, the long-offline warning.
// Runs before sync.js loads (index.html loads app.js first), so the long-offline
// check still sees the pre-sync lastSyncAt (_bootSyncSnap). None of these calls sync.
try{
  if(!longOfflineWarning(Date.now())) scheduleStaleSyncCheck();   // waits for the first round (M2)
  updateSyncBadge();
  document.addEventListener('visibilitychange', function(){
    try{
      if(document.visibilityState === 'visible'){ updateSyncBadge(); scheduleStaleSyncCheck(); }
      else updateSyncBadge();   // stops the 5 s poll while hidden
    }catch(_){}
  });
}catch(_){}

setTimeout(()=>{
  if(_flushPromise) return;
  // F6 (2026-08-18): a no-op open no longer writes a snapshot. See _shouldStartupSnapshot().
  _shouldStartupSnapshot().then(go=>{
    if(go) flushSnapshot(true);
  }).catch(()=>{});
}, 5000);
