// ============================================================================
// sync.js — Dropbox-backed cross-device sync for Questa
// build: v2026.12.30-0941   (the version stamp; sw.js refuses another one)
// ============================================================================
// Loads AFTER app.js (see index.html). References app.js globals directly:
// S, save, uid, idbOpen, toast, render, esc, STORE_KEY. Every entry point that
// app.js calls into this file is guarded with typeof checks on the app.js
// side, so if this file fails to load (or is deliberately removed) the app
// keeps working with sync simply disabled.
//
// Design reference: .omo/plans/2026-07-10-dropbox-sync.md (read that first).
// Nothing here should surprise you if you've read the plan; comments below
// mostly flag the handful of places where this implementation had to make a
// judgment call the plan didn't pin down exactly.
// ============================================================================

// ---- 2.1 Constants ---------------------------------------------------------
const DBX_APP_KEY = "9bmdhb7j1b5nuke"; // not a secret — public PKCE client_id
// 2026-09-18: the app key a fork should actually use. syncCfgDefaults() has carried
// an `appKey` field since the start, but all three OAuth call sites hardcoded the
// constant, so the field was write-only — a fork that set it got the ORIGINAL app's
// consent screen, and Dropbox rejects any redirect_uri not registered on that app.
// Reading it here is what lets someone self-host this at their own origin.
function dbxAppKey(){
  try{ return (syncCfg().appKey || DBX_APP_KEY); }catch(e){ return DBX_APP_KEY; }
}
const SYNC_KEY = "questa.sync.v1";
const PKCE_KEY = "questa.sync.pkce";
// F7 (2026-08-18): derived from app.js's HLC_RATCHET_TOLERANCE_MS so exactly ONE
// tolerance exists across both files. Literal fallback kept because both files are
// classic scripts in one document and sync.js must still work if app.js is older --
// the same pattern EVENT_AGE_LIMIT_MS uses below.
// J3 (2026-08-19): try-guarded IIFE, not a bare ternary. `typeof` does NOT protect
// against the temporal dead zone: app.js's top-level `const` binding is created when
// app.js is INSTANTIATED, so if app.js throws before reaching that declaration the
// binding exists but is uninitialised and this lookup throws a ReferenceError at
// script-parse time -- killing all of sync.js. Under the old plain literal, sync
// survived a broken app.js (AGENTS.md §1). The bare identifier is deliberate: it
// resolves through the shared global LEXICAL environment where app.js's const lives,
// which `typeof globalThis.HLC_RATCHET_TOLERANCE_MS` would not. The fallback literal is
// repeated in the catch on purpose, keeping the `: <N>;` shape that
// tests/hlc-ratchet-tolerance.test.js 5e pins; both copies are asserted equal to
// app.js's value by tests/max-future-skew-derive.test.js T3i.
const MAX_FUTURE_SKEW_MS = (function(){ try{ return (typeof HLC_RATCHET_TOLERANCE_MS !== "undefined") ? HLC_RATCHET_TOLERANCE_MS : 120000; }catch(e){ return 120000; } })(); // 120s future-skew tolerance (shared with _ua/_ca)
const STATE_PATH = "/state.json";
const SYNC_DEBOUNCE_MS = 5000;
const SYNC_CONFLICT_RETRY_LIMIT = 3;
const SYNC_TRANSIENT_RETRY_DELAYS_MS = [1000, 5000, 25000]; // 429/5xx backoff
const SYNC_CONFLICT_BACKOFF_MS = 30000; // 30s backoff after conflict retry exhaustion
// 2026-09-19 (round 3, item 9): the longest Retry-After this file will actually
// sleep on. Anything longer holds the questa-sync lock for more than a minute,
// which blocks every other tab, so those abort with an honest message instead.
const SYNC_RETRY_AFTER_MAX_MS = 60000;

// ---- 2.2 Config read/patch --------------------------------------------------
function syncCfgDefaults(){
  return {
    enabled: false,
    appKey: DBX_APP_KEY,
    refreshToken: null,
    accessToken: null,
    accessExpiresAt: 0,
    accountId: null,
    picturesLink: null,      // the account this device's pictures went to
    picturesDue: false,      // another account: all of them go up again
    gameUnlink: null,        // the story game's link to Dropbox is to clear (_lanternUnlink)
    lastRev: null,
    baseSeen: false,         // a merge base was stored or read on this device once (F65)
    baseFails: 0,            // app starts in a row that could not read it
    baseFailAt: 0,           // when the last one was counted
    lastSyncAt: null,
    lastError: null,
    lastBackupError: null,   // auto-backup failures only; never clobbers lastError (2026-09-18 round 2)
    deviceId: null,
    evtLastUploadTs: 0,   // watermark: max ts of own events already uploaded
    evtFileRevs: {},      // filename -> Dropbox rev of last successfully PARSED+INSERTED pull
    evtLastPullAt: 0,     // throttle: last time we ran a pull
    evtFullScanAt: 0,     // periodic full re-scan watermark (ignores evtFileRevs/evtBadRevs)
    evtBadRevs: {},        // filename -> {rev, at} for corrupt/failed payloads (slower retry, never pins)
    evtFullPushAt: 0,        // periodic full re-push watermark (ignores evtLastUploadTs)
    evtFileCounts: {},       // filename -> {count, hash, uids, rev} of last successfully uploaded month
    evtPushBlocked: {}       // filename -> {at, local, known} for blocked pushes
  };
}
function syncCfg(){
  try{
    const raw = localStorage.getItem(SYNC_KEY);
    if(raw){ return Object.assign(syncCfgDefaults(), JSON.parse(raw)); }
  }catch(e){ /* fall through to defaults */ }
  return syncCfgDefaults();
}
// 2026-09-19 (round 3, item 10): the write used to be swallowed and `next`
// returned unconditionally, so no caller could tell a landed write from a lost
// one. syncHandleRedirect then toasted "Dropbox connected" after a quota error
// had dropped the refresh token on the floor. _syncCfgWrite reports the
// outcome; syncCfgSave keeps the old return shape for the many callers whose
// patch really is non-fatal (watermarks, lastError, lastSyncAt).
function _syncCfgWrite(patch){
  const next = Object.assign(syncCfg(), patch);
  try{
    localStorage.setItem(SYNC_KEY, JSON.stringify(next));
  }catch(e){
    return { cfg: next, ok: false, err: (e && e.message) || String(e) };
  }
  return { cfg: next, ok: true, err: null };
}
function syncCfgSave(patch){
  return _syncCfgWrite(patch).cfg;
}

// ---- 2.3 Device id / event uid ---------------------------------------------
function syncDeviceId(){
  const cfg = syncCfg();
  if(cfg.deviceId) return cfg.deviceId;
  const id = (typeof uid === "function")
    ? uid()
    : (Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
  syncCfgSave({ deviceId: id });
  return id;
}
function syncEventUid(){
  return syncDeviceId() + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

// ---- 2.4 PKCE helpers -------------------------------------------------------
function b64url(bufferLike){
  const bytes = new Uint8Array(bufferLike);
  let str = "";
  for(let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  const b64 = (typeof btoa === "function") ? btoa(str) : Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function pkceVerifier(){
  const arr = new Uint8Array(64);
  crypto.getRandomValues(arr);
  return b64url(arr); // ~86 chars, within the 43-128 char PKCE range
}
async function pkceChallenge(verifier){
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return b64url(digest);
}

// ---- 2.5 syncConnect() — full-page redirect (no popups) --------------------
async function syncConnect(keepPendingForcePush){
  try{
    // A normal connect must never inherit a leftover force-push intent from an
    // abandoned "Connect & Force Push" attempt. Only confirmConnectForForcePush()
    // passes keepPendingForcePush=true (right after it sets the flag) to preserve it.
    if(!keepPendingForcePush){
      localStorage.removeItem("questa.sync.pendingForcePush");
    }
    const verifier = pkceVerifier();
    const challenge = await pkceChallenge(verifier);
    const redirectUri = location.origin + location.pathname;
    // Persist the EXACT redirect_uri used for this authorize call alongside the
    // verifier, and reuse it verbatim during token exchange in
    // syncHandleRedirect(). Recomputing location.pathname fresh at redirect time
    // is fragile: static servers/browsers can normalize "/index.html" vs "/" or
    // trailing slashes differently between the two moments, and Dropbox's
    // /oauth2/token endpoint requires the redirect_uri to match byte-for-byte
    // what was used at /oauth2/authorize — a mismatch here fails the token
    // exchange silently (caught, logged to lastError) even though the user
    // already saw and approved the consent screen.
    localStorage.setItem(PKCE_KEY, JSON.stringify({ v: verifier, r: redirectUri }));
    const params = new URLSearchParams({
      client_id: dbxAppKey(),
      response_type: "code",
      code_challenge_method: "S256",
      code_challenge: challenge,
      token_access_type: "offline",
      redirect_uri: redirectUri
    });
    location.href = "https://www.dropbox.com/oauth2/authorize?" + params.toString();
  }catch(e){
    syncCfgSave({ lastError: "connect failed: " + (e && e.message || e) });
    if(typeof toast === "function") toast(tr("Dropbox connect failed"));
  }
}

// ---- 2.6 syncHandleRedirect() — exchange ?code= for tokens -----------------
async function syncHandleRedirect(){
  let params;
  try{ params = new URLSearchParams(location.search); }catch(e){ localStorage.removeItem("questa.sync.pendingForcePush"); return; }
  const code = params.get("code");
  const pkce = (function(){
    try{
      const raw = localStorage.getItem(PKCE_KEY);
      if(!raw) return null;
      const parsed = JSON.parse(raw);
      // tolerate the pre-2026-07-10 plain-string format (verifier only, no
      // stored redirectUri) in case a connect attempt was in flight during
      // the upgrade — falls back to recomputing, same as before.
      if(typeof parsed === "string") return { v: parsed, r: null };
      return parsed;
    }catch(e){ return null; }
  })();
  const verifier = pkce && pkce.v;
  if(!code || !verifier){
    // 2026-09-18: this is the path Dropbox takes when the user presses Cancel on the
    // consent screen (?error=access_denied). The verifier used to survive here
    // forever, and the ?error= querystring stayed in the address bar across reloads
    // because the cleanup below only ran on success. Clear both.
    // 2026-09-18 (round 2): this branch is also taken on EVERY ordinary boot, because
    // syncInit() calls syncHandleRedirect() unconditionally and a normal load has no
    // ?code=. Clearing the verifier there destroyed an in-flight connect started in
    // another tab: tab A navigates to the consent screen, tab B reloads (refresh, SW
    // update, tab restore), tab B wipes PKCE_KEY, and tab A returns with a code it
    // can no longer exchange -- silently, since this path writes no lastError. Only
    // clear when this load really is an OAuth return.
    // The stale force-push intent is still dropped on EVERY load — that is the
    // documented behaviour (T4/T8 in tests/force-push-on-connect.test.js, and
    // syncInit clears it on a normal load too). Only the PKCE secret is protected.
    try{ localStorage.removeItem("questa.sync.pendingForcePush"); }catch(e){}
    const _isOAuthReturn = !!(code || params.get("error"));
    if(_isOAuthReturn){
      try{ localStorage.removeItem(PKCE_KEY); }catch(e){}
      // ...and strip the querystring for a ?code= too, not just ?error=. A failed
      // exchange used to leave the authorization code in the address bar, in history,
      // in any bookmark or PWA shortcut made from there, and in the Referer of every
      // later outbound request, across every future reload.
      try{ history.replaceState(null, "", location.pathname); }catch(e){}
      if(typeof toast === "function") toast(tr("Dropbox was not connected"));
    }
    return;
  }

  const redirectUri = (pkce && pkce.r) || (location.origin + location.pathname);
  // The code leaves the address bar before the wait, whether the exchange works or not:
  // a window opened meanwhile adds a history entry, and a later strip would clean only that one.
  try{ history.replaceState(null, "", location.pathname); }catch(e){}
  try{
    const body = new URLSearchParams({
      code: code,
      grant_type: "authorization_code",
      code_verifier: verifier,
      client_id: dbxAppKey(),
      redirect_uri: redirectUri
    });
    const res = await _dbxFetch("https://api.dropboxapi.com/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });
    const data = await res.json().catch(() => ({}));
    if(!res.ok || !data.access_token){
      throw new Error((data && (data.error_description || data.error)) || ("token exchange failed: " + res.status));
    }
    // Consume the "connect with intent to force push" flag BEFORE syncNow() can
    // run. This is the crux of Option A: a normal connect merges the remote down
    // first, which would defeat a user who connected specifically to overwrite the
    // remote with THIS device's data. Read it, clear it, then branch on it.
    const pendingForcePush = localStorage.getItem("questa.sync.pendingForcePush") === "true";
    localStorage.removeItem("questa.sync.pendingForcePush");
    const _sameAccount = !!data.account_id && data.account_id === syncCfg().accountId;
    const _wrote = _syncCfgWrite({
      // In the same write as the login: the unlink is not lost when the app dies now.
      gameUnlink: _sameAccount ? syncCfg().gameUnlink : _lanternMark(),
      refreshToken: data.refresh_token,
      accessToken: data.access_token,
      accessExpiresAt: Date.now() + Math.max(0, (data.expires_in || 14400) - 60) * 1000,
      accountId: data.account_id || null,
      picturesDue: !data.account_id || data.account_id !== syncCfg().picturesLink,
      enabled: true,
      lastError: null
    });
    // 2026-09-19 (round 3, item 10): these tokens are the whole point of the
    // exchange and the authorization code behind them is already spent, so a
    // lost write is fatal, not cosmetic. Read the key back too -- a storage
    // layer that accepts setItem and then drops the value would otherwise sail
    // straight through the try/catch and be toasted as a success.
    let _tokensLanded = _wrote.ok;
    if(_tokensLanded){
      try{
        const _back = JSON.parse(localStorage.getItem(SYNC_KEY) || "null");
        _tokensLanded = !!(_back && _back.refreshToken === data.refresh_token);
      }catch(e2){ _tokensLanded = false; }
    }
    localStorage.removeItem(PKCE_KEY);
    if(!_tokensLanded){
      throw new Error("could not save the Dropbox tokens (storage full?) — free some space and connect again");
    }
    if(!_sameAccount) _lanternUnlinkNow();
    if(typeof toast === "function") toast(tr("Dropbox connected"));
    if(pendingForcePush){
      if(typeof toast === "function") toast(tr("Performing initial force push\u2026"));
      syncForcePush();
    } else {
      syncNow();
    }
  }catch(e){
    try{ localStorage.removeItem(PKCE_KEY); }catch(e2){}
    localStorage.removeItem("questa.sync.pendingForcePush"); // never leave a sticky force-push intent behind on failure
    syncCfgSave({ lastError: "connect failed: " + (e && e.message || e) });
    if(typeof toast === "function") toast(tr("Dropbox connect failed"));
  }
}

// ---- 2.7 syncToken() — valid access token, refreshing as needed -----------
const SYNC_LOST_TEXT = trKey("Dropbox connection lost — connect again in Settings");
async function syncToken(forceRefresh){
  const cfg = syncCfg();
  if(!cfg.refreshToken) throw new Error("not connected");
  if(!forceRefresh && cfg.accessToken && cfg.accessExpiresAt && Date.now() < cfg.accessExpiresAt){
    return cfg.accessToken;
  }
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: cfg.refreshToken,
    client_id: dbxAppKey()
  });
  const res = await _dbxFetch("https://api.dropboxapi.com/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString()
  });
  const data = await res.json().catch(() => ({}));
  // F51: disconnected or connected anew meanwhile: this answer belongs to the old login.
  if(syncCfg().refreshToken !== cfg.refreshToken) throw new Error("the Dropbox connection changed");
  if(!res.ok || !data.access_token){
    if(data && data.error === "invalid_grant"){
      syncCfgSave({ enabled: false, lastError: SYNC_LOST_TEXT });
      if(typeof toast === "function") toast(tr(SYNC_LOST_TEXT));
      throw new Error(SYNC_LOST_TEXT);
    }
    throw new HttpError((data && (data.error_description || data.error)) || ("refresh failed: " + res.status), res.status, _retryAfterMs(res));
  }
  const patched = syncCfgSave({
    accessToken: data.access_token,
    accessExpiresAt: Date.now() + Math.max(0, (data.expires_in || 14400) - 60) * 1000
  });
  return patched.accessToken;
}

// ---- 2.8 Dropbox API wrappers -----------------------------------------------
function dbxArgHeader(obj){
  return JSON.stringify(obj).replace(/[-￿]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}
class ConflictError extends Error{ constructor(msg){ super(msg); this.name = "ConflictError"; } }
class HttpError extends Error{
  constructor(msg, status, retryAfterMs){
    super(msg);
    this.name = "HttpError";
    this.status = status;
    // 2026-09-19 (round 3, item 9): 0 when the server sent no Retry-After.
    this.retryAfterMs = Number(retryAfterMs) || 0;
  }
}
// 2026-09-19 (round 3, item 9): Dropbox answers a 429 with Retry-After, and
// this file used to ignore the header completely -- the fixed 1s/5s/25s ladder
// burned all three retries inside 31s of a 300s throttle window, so the user
// was told the sync had failed while the server was only asking them to wait.
// RFC 9110 allows either delta-seconds or an HTTP-date, so accept both, treat
// anything negative or unparseable as absent, and clamp to one day so a broken
// header cannot arm an absurd timer.
function _retryAfterMs(res){
  let raw = null;
  try{ raw = (res && res.headers && res.headers.get) ? res.headers.get("Retry-After") : null; }
  catch(e){ return 0; }
  if(raw == null) return 0;
  const s = String(raw).trim();
  if(s === "") return 0;
  if(/^\d+$/.test(s)){
    const secs = parseInt(s, 10);
    if(!isFinite(secs) || secs < 0) return 0;
    return Math.min(secs, 86400) * 1000;
  }
  const when = Date.parse(s);
  if(isNaN(when)) return 0;
  const delta = when - Date.now();
  return delta > 0 ? Math.min(delta, 86400000) : 0;
}

// F95 (2026-12-23): every request has a time limit. The round holds the lock of all tabs, so a
// connection that hangs without an error stopped the sync everywhere. Generous, for slow mobile
// data: one minute, for an upload also its size at 16 KB/s, for a download five minutes.
function _dbxFetch(url, opts){
  if(typeof AbortSignal !== "undefined" && AbortSignal.timeout){
    const size = opts.body ? new Blob([opts.body]).size : 0;   // bytes, not characters
    opts.signal = AbortSignal.timeout(/\/download$/.test(url) ? 300000 : 60000 + Math.ceil(size / 16));
  }
  return fetch(url, opts);
}
function _syncErrText(e){
  if(e && (e.name === "TimeoutError" || e.name === "AbortError")) return "Dropbox did not answer in time — the next sync tries again";
  return (e && e.message) || String(e);
}

async function dbxDownload(path, _retriedAuth, _freshTok){
  // 2026-09-19 (round 3, item 11): every 401 retry in this file used to call
  // syncToken(true) purely for its side effect, drop the token it returned, and
  // then re-read the token back out of localStorage. When that write had been
  // lost (item 10, or a second tab racing the same key) the retry re-sent the
  // SAME dead token and a recoverable 401 became a permanent one. All six sites
  // now carry the freshly minted token straight into the retry call.
  const tok = _freshTok || await syncToken();
  const res = await _dbxFetch("https://content.dropboxapi.com/2/files/download", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + tok,
      "Dropbox-API-Arg": dbxArgHeader({ path: path })
    }
  });
  if(res.status === 401 && !_retriedAuth){
    return dbxDownload(path, true, await syncToken(true));
  }
  if(res.status === 409){
    // F6 (2026-07-11): only path/not_found means "nothing uploaded yet". Any
    // other 409 (e.g. restricted_content) must surface as an error, not be
    // misread as an empty remote. Unreadable body keeps legacy behavior.
    let summary = "";
    try{ summary = String((((await res.json()) || {}).error_summary) || ""); }catch(e){}
    if(!summary || summary.indexOf("not_found") !== -1) return null;
    throw new HttpError("download failed: 409 " + summary.slice(0, 200), 409);
  }
  if(!res.ok){
    // Surface Dropbox's actual error body (e.g. "missing_scope",
    // "invalid_access_token") instead of a bare status code — this is the
    // difference between a self-diagnosing error message in Settings and a
    // round of "check DevTools and paste what you see" back-and-forth.
    let detail = "";
    try{ detail = (await res.text()).slice(0, 200); }catch(e){}
    throw new HttpError("download failed: " + res.status + (detail ? " " + detail : ""), res.status, _retryAfterMs(res));
  }

  const metaHeader = res.headers.get("dropbox-api-result");
  let meta = {};
  try{ meta = metaHeader ? JSON.parse(metaHeader) : {}; }catch(e){ /* ignore */ }

  const text = await res.text();
  let wrapper;
  try{ wrapper = JSON.parse(text); }
  catch(e){ throw new Error("remote corrupt"); }
  if(!wrapper || typeof wrapper !== "object" || typeof wrapper.state !== "object"){
    throw new Error("remote corrupt");
  }
  // F96: this version would delete everything it does not know. Also a force push stops here.
  if((Number(wrapper.schema) || 1) > 1){
    const e = new Error("Dropbox data was written by a newer Questa. Update this device."); e.newer = true; throw e;
  }
  return { state: wrapper.state, savedAt: wrapper.savedAt || 0, deviceId: wrapper.deviceId || null, rev: meta.rev || null };
}

async function dbxUpload(path, wrapperObj, rev, _retriedAuth, _freshTok){
  const tok = _freshTok || await syncToken(); // item 11: see dbxDownload
  const res = await _dbxFetch("https://content.dropboxapi.com/2/files/upload", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + tok,
      "Content-Type": "application/octet-stream",
      "Dropbox-API-Arg": dbxArgHeader({
        path: path,
        mode: rev ? { ".tag": "update", "update": rev } : { ".tag": "add" },
        autorename: false,
        mute: true
      })
    },
    body: typeof wrapperObj === "string" ? wrapperObj : JSON.stringify(wrapperObj)   // the game sends its own text
  });
  if(res.status === 401 && !_retriedAuth){
    return dbxUpload(path, wrapperObj, rev, true, await syncToken(true));
  }
  if(res.status === 409){
    // F6 parity (upload, 2026-07-12): inspect the 409 body to distinguish
    // a genuine rev conflict from other 409 errors (e.g. restricted_content).
    // Only rev mismatches feed the retry loop; anything else surfaces as an
    // HttpError — no retry burn.
    //
    // 2026-09-18: this used to test for the literal "update/conflict", which is
    // NOT a tag the Dropbox API emits. Its WriteError union is
    // {malformed_path, conflict, no_write_permission, insufficient_space,
    //  disallowed_name, team_folder, operation_suppressed,
    //  too_many_write_operations} — a real stale-rev upload returns
    // "path/conflict/file/...". So every genuine conflict became an HttpError,
    // `e instanceof ConflictError` was false in _pushWithConflictRetry, nothing
    // retried, and the device was left with the merge APPLIED to S but never
    // uploaded and syncBasePut never called: a stale base plus an advanced
    // local, which is the amplifier for every accumulating-rule bug in this file.
    // Match a `conflict` path SEGMENT instead, which covers the real string and
    // still accepts the old one, while never matching restricted_content or
    // insufficient_space.
    let summary = "";
    try{ summary = String((((await res.json()) || {}).error_summary) || ""); }catch(e){}
    if(!summary || /(^|\/)conflict(\/|$)/.test(summary)){
      throw new ConflictError("upload conflict: rev");
    }
    throw new HttpError("upload failed: 409 " + summary.slice(0, 200), 409);
  }
  if(!res.ok){
    let detail = "";
    try{ detail = (await res.text()).slice(0, 200); }catch(e){}
    throw new HttpError("upload failed: " + res.status + (detail ? " " + detail : ""), res.status, _retryAfterMs(res));
  }
  return await res.json();
}

// Delete a file/folder at path. 409 path/not_found is treated as success
// (already gone); any other error surfaces. Pre-flight 401 refreshes the
// token once. Used by the event-log purge on "Reset everything".
async function dbxDelete(path, _retriedAuth, _freshTok){
  const tok = _freshTok || await syncToken(); // item 11: see dbxDownload
  const res = await _dbxFetch("https://api.dropboxapi.com/2/files/delete_v2", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + tok,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ path: path })
  });
  if(res.status === 401 && !_retriedAuth){
    return dbxDelete(path, true, await syncToken(true));
  }
  if(res.status === 409){
    let summary = "";
    try{ summary = String((((await res.json()) || {}).error_summary) || ""); }catch(e){}
    if(!summary || summary.indexOf("not_found") !== -1) return; // already deleted
    throw new HttpError("delete failed: 409 " + summary.slice(0, 200), 409);
  }
  if(!res.ok){
    let detail = ""; try{ detail = (await res.text()).slice(0, 200); }catch(e){}
    throw new HttpError("delete failed: " + res.status + (detail ? " " + detail : ""), res.status, _retryAfterMs(res));
  }
  return true;
}

// 2026-09-19 (round 3, item 12): disconnect used to be purely local. It wiped
// the tokens out of this browser and left the refresh token valid at Dropbox
// forever, so "Disconnect" never actually ended the app's access to the
// account -- /2/auth/token/revoke appeared nowhere in the repo. Dropbox revokes
// the whole grant behind whichever access token it is handed. Best effort by
// design: the local wipe must never depend on the network, so every failure
// here is swallowed and the user is disconnected either way.
async function dbxRevokeGrant(cfg){
  if(!cfg) return false;
  let tok = cfg.accessToken || null;
  const stillFresh = tok && cfg.accessExpiresAt && Date.now() < cfg.accessExpiresAt;
  if(!stillFresh && cfg.refreshToken){
    // Mint one from the CAPTURED refresh token. syncToken() cannot be used here
    // because it reads the live config, which syncDisconnect has already reset.
    try{
      const res = await _dbxFetch("https://api.dropboxapi.com/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: cfg.refreshToken,
          client_id: cfg.appKey || DBX_APP_KEY
        }).toString()
      });
      const data = await res.json().catch(() => ({}));
      if(res.ok && data && data.access_token) tok = data.access_token;
    }catch(e){ /* offline: fall through and try whatever token we still hold */ }
  }
  if(!tok) return false;
  try{
    const res = await _dbxFetch("https://api.dropboxapi.com/2/auth/token/revoke", {
      method: "POST",
      headers: { "Authorization": "Bearer " + tok }
    });
    return !!(res && res.ok);
  }catch(e){ return false; }
}

function syncDisconnect(){
  const cfg = syncCfg();
  syncCfgSave(Object.assign(syncCfgDefaults(), {
    deviceId: cfg.deviceId || null,
    lastSyncAt: cfg.lastSyncAt || null,
    picturesLink: cfg.picturesLink || null,
    // 2026-09-18 (round 2): these two describe REMOTE content, not credentials, and
    // deviceId is deliberately preserved -- so after a reconnect this device pushes
    // to the very same <deviceId>-<YYYYMM>.json filenames. Resetting them to {}
    // disarmed the event-push shrink guard (`const known = fileCounts[fname]; if
    // (known != null ...)`), so a locally shrunken month would overwrite a fuller
    // remote file with no diagnostic. Nothing on the pull side ever repopulates them.
    evtFileCounts: cfg.evtFileCounts || {},
    evtPushBlocked: cfg.evtPushBlocked || {},
    gameUnlink: _lanternMark()
  }));
  _lanternUnlinkNow();
  // 2026-09-18: also drop the one-shot OAuth leftovers. The PKCE verifier is a
  // secret for a single in-flight authorize/exchange pair; disconnecting used to
  // leave it (and a stale pendingForcePush flag) in localStorage indefinitely.
  try{ localStorage.removeItem(PKCE_KEY); }catch(e){}
  try{ localStorage.removeItem("questa.sync.pendingForcePush"); }catch(e){}
  // item 12: local state is already clean above, so the user is disconnected
  // whether or not this reaches Dropbox. Returned so callers and tests CAN
  // await the revoke; every existing caller ignores the return value.
  return dbxRevokeGrant(cfg).catch(function(){ return false; });
}

// ============================================================================
// PHASE 3 — sync engine: subset extraction, merge, orchestration
// ============================================================================

// ---- stable deep-equal (key-order independent) -----------------------------
function stableClone(o, seen){
  if(o === null || typeof o !== "object") return o;
  seen = seen || new WeakSet();
  if(seen.has(o)) return null; // circular guard — should never trigger on plain JSON data
  seen.add(o);
  if(Array.isArray(o)) return o.map(x => stableClone(x, seen));
  const out = {};
  Object.keys(o).sort().forEach(k => { out[k] = stableClone(o[k], seen); });
  return out;
}
function stableStringify(o){ return JSON.stringify(stableClone(o)); }
// F116 (2026-12-23): compares directly instead of sorting and writing out both sides (17 times faster
// at 6 MB). Same answer as comparing the JSON: an undefined field is no field, NaN is null.
function deepEqual(a, b){
  if(a === b) return true;
  if(typeof a === "number" && !isFinite(a)) a = null;
  if(typeof b === "number" && !isFinite(b)) b = null;
  if(!a || !b || typeof a !== "object" || typeof b !== "object") return a === b;
  if(Array.isArray(a) !== Array.isArray(b)) return false;
  if(Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x === undefined ? null : x, b[i] === undefined ? null : b[i]));
  let n = 0;
  for(const k of Object.keys(a)){
    if(a[k] === undefined) continue;
    if(!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) return false;
    n++;
  }
  for(const k of Object.keys(b)) if(b[k] !== undefined) n--;
  return n === 0;
}

// ---- 3.1 syncSubset() -------------------------------------------------------
// NOTE: S.history (top-level) exists in freshState() but is never populated —
// per-task history lives at t.history and rides along with each task object,
// which already merges by id/updatedAt as part of `tasks` below. We still
// carry the top-level `history` key for forward schema compatibility even
// though today it is always []. Do not confuse this with t.history.
function syncSubset(){
  const an = (S.prefs && S.prefs.an) ? { views: S.prefs.an.views || [], metrics: S.prefs.an.metrics || [] } : { views: [], metrics: [] };
  const pause = { paused: !!(S.prefs && S.prefs.paused), pausedDays: (S.prefs && Array.isArray(S.prefs.pausedDays)) ? S.prefs.pausedDays : [], at: (S.prefs && S.prefs.pausedAt) || 0 };
  const raw = {
    char: S.char || {},
    tasks: S.tasks || [],
    rewards: S.rewards || [],
    tags: S.tags || [],
    devices: cleanDevices(S.devices || []),
    lastCron: S.lastCron || 0,
    history: S.history || [],
    charHistory: S.charHistory || [],
    an: an,
    pause: pause,
    monthlyBackups: S.monthlyBackups || [],
    deletions: S.deletions || []
  };
  return JSON.parse(JSON.stringify(raw)); // deep copy, strips functions/undefined
}

// ---- 3.2 syncApply(subset) --------------------------------------------------
// Goes through the real save() (not a raw localStorage write) so IS_DIRTY and
// the Tier-1 backup-snapshot system behave exactly as they do for any other
// mutation. The re-entrancy guard (SYNC_APPLYING) is read by app.js's save()
// hook to skip scheduling another sync while we're applying one.
let SYNC_APPLYING = false;
function syncIsApplying(){ return SYNC_APPLYING; }
function syncApply(subset){
  if(!subset || !Array.isArray(subset.tasks)){
    syncCfgSave({ lastError: "merge produced invalid state; sync aborted" });
    return false;
  }
  // Snapshot the on-screen state BEFORE we overwrite it, so an ordinary
  // no-op sync (remote identical to local — the common case, and the case a
  // 5s post-save debounce fires on every scroll) does NOT re-run save()/
  // render(). render() rebuilds #view and restoreScroll()s, which was
  // collapsing an open analytics event-detail and jumping the page up every
  // few seconds. Only touch state + repaint when the merge actually changed
  // something.
  const _before = (typeof syncSubset === "function") ? syncSubset() : null;
  SYNC_APPLYING = true;
  try{
    // FIX 2026-07-11: deep-copy the incoming subset so S never shares object
    // identity with the caller's merged state. Without this, user edits during
    // an in-flight upload mutate the pending base snapshot (base poisoning —
    // see .omo/plans/2026-07-11-todo-completion-revert-analysis.md §2).
    subset = JSON.parse(JSON.stringify(subset));
    S.char = subset.char || S.char;
    S.tasks = subset.tasks;
    // 2026-09-18: an ABSENT key means "the writer expressed no opinion", not "empty".
    // These six used to fall back to [] while their neighbours (char, lastCron,
    // deletions, pause) correctly preserve local. merge() always emits all 12 keys so
    // the normal round was safe, but _syncForcePullAttempt applies the RAW remote: a
    // /state.json written by a build predating monthlyBackups/an — or hand-edited in
    // the user's own Dropbox folder — wiped every saved analytics view, metric,
    // reward, tag and history row on this device. Preserve local instead.
    S.rewards = Array.isArray(subset.rewards) ? subset.rewards : (S.rewards || []);
    S.tags = Array.isArray(subset.tags) ? subset.tags : (S.tags || []);
    S.devices = cleanDevices(Array.isArray(subset.devices) ? subset.devices : (S.devices || []));
    if(subset.lastCron) S.lastCron = subset.lastCron;
    S.history = Array.isArray(subset.history) ? subset.history : (S.history || []);
    S.charHistory = Array.isArray(subset.charHistory) ? subset.charHistory : (S.charHistory || []);
    S.monthlyBackups = Array.isArray(subset.monthlyBackups) ? subset.monthlyBackups : (S.monthlyBackups || []);
    S.deletions = Array.isArray(subset.deletions) ? subset.deletions : (S.deletions || []);
    S.prefs = S.prefs || {};
    S.prefs.an = S.prefs.an || {};
    if(subset.an){
      S.prefs.an.views = Array.isArray(subset.an.views) ? subset.an.views : (S.prefs.an.views || []);
      S.prefs.an.metrics = Array.isArray(subset.an.metrics) ? subset.an.metrics : (S.prefs.an.metrics || []);
    }
    if(subset.pause){
      S.prefs.paused = !!subset.pause.paused;
      // 2026-09-18 (round 2): the absent-key rule above listed `pause` among the keys
      // that "correctly preserve local". It did not. A /state.json written by a build
      // predating pausedDays -- or hand-edited in the user's own Dropbox folder --
      // reached _syncForcePullAttempt's syncApply(raw remote) and wiped pausedDays to
      // []. runCron's _cov cover then vanished, so every daily left unticked during
      // the pause took miss damage and lost its streak, and mergePause's union of
      // three now-empty lists made it unrecoverable. `at` was a clamp-to-0 of a
      // timestamp on top of that -- the polarity this repo treats as a hard rule.
      S.prefs.pausedDays = Array.isArray(subset.pause.pausedDays) ? subset.pause.pausedDays.slice() : (S.prefs.pausedDays || []);
      if(subset.pause.at) S.prefs.pausedAt = subset.pause.at;
    }
    const _after = (typeof syncSubset === "function") ? syncSubset() : null;
    const _changed = (_before === null || _after === null) ? true : !deepEqual(_before, _after);
    if(_changed){
      const mine = S;
      if(typeof save === "function") save();
      else if(typeof STORE_KEY !== "undefined") localStorage.setItem(STORE_KEY, JSON.stringify(S));
      if(S !== mine) return false;   // F40: save() took over a newer state of another tab
      if(typeof render === "function") render();
    }
  } finally {
    SYNC_APPLYING = false;
  }
  return true;
}

// ---- 3.3 base snapshot (IndexedDB `syncmeta` store, key "base") -----------
// _baseUnsaved: a base the database refused, kept for this session. `over` is what the database
// held at that time; when another tab has stored a base since, that one counts.
let _baseUnsaved = null, _baseStored = null;
function _baseParse(text){
  if(!text) return null;
  try{
    const parsed = JSON.parse(text);
    // New format (#5): {b: <json-string>, r: <rev-string>, n: <S.__seq at its apply>}
    if(parsed && typeof parsed === "object" && "b" in parsed) return { base: JSON.parse(parsed.b), lastRev: parsed.r || null, seq: parsed.n || null };
    // Old format (backward compat): the parsed value IS the base
    return { base: parsed, lastRev: null };
  }catch(e){ return null; }
}
// F65 (2026-12-23): "could not be read" is not "there is none". Without the base a merge lets one
// side win, and the gold and XP of the other are lost. So a failed read is tried once more on a new
// connection, then it throws and the round ends before the merge. Not for ever: a device on which a
// base was never seen, or which could not read it in three app starts, goes on without one.
const BASE_FAIL_LIMIT = 3;
let _baseFailCounted = false;   // once per app start, and once a minute for all tabs together:
                                // a restart often repairs the database
async function syncBaseGet(){
  if(typeof idbOpen !== "function") return _baseUnsaved ? _baseParse(_baseUnsaved.text) : null;
  let text;
  try{ text = await _baseRead(); }
  catch(e){
    if(typeof _idbPromise !== "undefined") _idbPromise = null;   // app.js keeps a dead connection
    try{ text = await _baseRead(); }
    catch(e2){
      if(_baseUnsaved) return _baseParse(_baseUnsaved.text);
      const cfg = syncCfg(); let fails = Number(cfg.baseFails) || 0;
      if(!_baseFailCounted && Math.abs(Date.now() - (Number(cfg.baseFailAt) || 0)) > 60000){
        _baseFailCounted = true; syncCfgSave({ baseFails: ++fails, baseFailAt: Date.now() });
      }
      if(!cfg.baseSeen || fails >= BASE_FAIL_LIMIT) return null;
      throw new Error("could not read this device's copy of the last sync — the next sync tries again. If this stays, close and reopen the app, twice if needed");
    }
  }
  _baseStored = text;
  if(_baseUnsaved && _baseUnsaved.over !== _baseStored) _baseUnsaved = null;
  if(syncCfg().baseFails) syncCfgSave({ baseFails: 0 });   // only a read shows that reading works
  if(text) _baseSeen();
  return _baseParse(_baseUnsaved ? _baseUnsaved.text : text);
}
async function _baseRead(){
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("syncmeta", "readonly");
    const req = tx.objectStore("syncmeta").get("base");
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
    tx.onabort = () => reject(tx.error);
  });
}
function _baseSeen(){ if(!syncCfg().baseSeen) syncCfgSave({ baseSeen: true }); }
// `seq`: S.__seq when this base was applied, see _syncMergeIn (F63).
function syncBasePut(subset, rev, seq){
  // Accepts an object OR a pre-serialized JSON string (fix 2026-07-11).
  // Serializing HERE, before the idbOpen await, also closes the small window
  // where object callers could be mutated during that await.
  // FIX 2026-07-12 (#5): store rev alongside base for poisoned-base self-check.
  const payload = (typeof subset === "string") ? subset : JSON.stringify(subset);
  const envelope = JSON.stringify({b: payload, r: rev || null, n: seq || null});
  const done = ok => { if(ok){ _baseStored = envelope; if(subset) _baseSeen(); } _baseUnsaved = ok ? null : { text: envelope, over: _baseStored }; return ok; };
  if(typeof idbOpen !== "function") return Promise.resolve(done(false));
  return idbOpen().then(db => new Promise((resolve) => {
    try{
      const tx = db.transaction("syncmeta", "readwrite");
      tx.objectStore("syncmeta").put(envelope, "base");
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    }catch(e){ resolve(false); }
  })).catch(() => false).then(done);
}

// The time of the character's last rebirth (app.js rebirth()), 0 = never.
function _charReborn(c){
  const at = c && c.reborn;
  return Number.isInteger(at) && at > 0 && at <= 8640000000000000 ? at : 0;
}
// A character without any progress, and the id its deletion mark uses (no record has this id).
const CHAR_MARK = "char";
function _charUntouched(c){
  return !_charReborn(c) && (Number(c.lvl)||0) <= 1 && (Number(c.xp)||0) <= 0 && (Number(c.gold)||0) <= 0 && (Number(c.maxHp)||50) <= 50;
}

// ---- 3.4 merge(base, local, remote, remoteSavedAt) -------------------------
// Implements plan §2.2 per-id three-way merge for id-keyed collections, plus
// the scalar/section rules from the §2.1 table.
//
// char.updatedAt IS now reliably stamped on every stat change (app.js save()
// chokepoint via _charSig, 2026-07-12). The F6 merge tiebreak (sync.js) uses
// it: strictly-newer remote wins; ties use a deterministic deviceId tiebreak.
// Residual clock-skew is char-lossy-accepted per plan §0.
// ---- F3 (2026-07-11) daily-aware conflict resolution -----------------------
// See .omo/plans/2026-07-11-cron-merge-recency.md. Cron (app.js runCron) no
// longer bumps t.updatedAt on reset/miss -- it is a deterministic day-boundary
// transform, not a user edit. That means updatedAt alone can no longer
// arbitrate a completion-vs-reset conflict for dailies in mergeCollection's
// both-changed branch; these two fields carry that signal instead:
//   t.doneAt   -- ms timestamp of the last time this daily was marked done
//                 (completeTask / creditYesterday backdated); cleared on uncheck.
//   t.missedOn -- dayStamp() int of the last day runCron judged this daily
//                 missed; cleared on completion/credit.
// dayStampOf: LOCAL calendar day from ms timestamp — same semantics as app.js dayStamp().
// Cross-device: two TZs computing dayStampOf on the same ms may get different YYYYMMDD.
// Cross-TZ merge correctness verified in tests/daystamp.test.js.
function dayStampOf(ms){
  if(!ms) return 0;
  const d = new Date(ms);
  return d.getFullYear()*10000 + (d.getMonth()+1)*100 + d.getDate();
}
// 2026-09-18: the completion day, in the frame it was RECORDED in.
// dayStampOf(doneAt) re-derives the day in the MERGING device's timezone, while
// missedOn is a frozen int minted in the RECORDING device's. Comparing the two
// made resolveDailyConflict ambient-timezone dependent, so two devices in
// different zones read the same pair of records and returned opposite winners —
// the completion survived on one and was replaced by the miss (streak zeroed,
// damage charged) on the other, with no round able to converge them.
// app.js completeTask/creditYesterday now freeze t.doneDay the same way runCron
// freezes t.missedOn. Records written by older builds have no doneDay, so fall
// back to the old derivation for them.
function doneDayOf(x){
  if(!x) return 0;
  const d = Number(x.doneDay) || 0;
  return d || dayStampOf(x.doneAt || 0);
}
// F53: a day later than tomorrow comes from a wrong clock and decides nothing (tomorrow is
// possible in another time zone).
function _dayIsWrong(day){ return day > dayStampOf(Date.now() + 86400000); }
function dailyEventDay(x){
  if(!x) return 0;
  const done = doneDayOf(x), missed = x.missedOn || 0;
  return Math.max(_dayIsWrong(done) ? 0 : done, _dayIsWrong(missed) ? 0 : missed);
}
// Both-changed-both-present tiebreak for type==='daily' entries only (called
// from mergeCollection below). Pure function of (l, r) -- no S/base access --
// so conflict-retry re-merges stay convergent (analysis Sec5/Sec8 invariant).
// localDeviceId / remoteDeviceId are OPTIONAL trailing parameters (added 2026-08-18 for
// F1's tie-convergence). Omitting them keeps the exact pre-existing behaviour, so the
// existing 2-argument callers in tests/ and archive/tests/ need no edit.
// F64: an un-tick leaves no day behind, so rule 1 would always bring the tick back. With the
// base it is visible: u took back the very tick that the other side only still has.
function _isUntick(b, u, o){
  const day = doneDayOf(b);
  return !!(b && b.done && day && u && o) && !u.done && !u.doneAt && !u.doneDay && _uaRaw(u) > _uaRaw(b) &&
    dailyEventDay(o) === day && doneDayOf(o) === day && Number(o.doneAt) === Number(b.doneAt);
}
function resolveDailyConflict(l, r, localDeviceId, remoteDeviceId, b){
  if(_isUntick(b, l, r)) return l;
  if(_isUntick(b, r, l)) return r;
  const led = dailyEventDay(l), red = dailyEventDay(r);
  if(led !== red) return led > red ? l : r; // rule 1: newer event day wins
  // rule 2: same event day -- a completion beats a miss recorded for that same
  // day (the miss was, by definition, computed from stale data on that side).
  const lDoneToday = !!(l && led && doneDayOf(l) === led);
  const rDoneToday = !!(r && red && doneDayOf(r) === red);
  const lMissToday = !!(l && led && (l.missedOn || 0) === led);
  const rMissToday = !!(r && red && (r.missedOn || 0) === red);
  const won = lDoneToday && rMissToday && !rDoneToday ? l : rDoneToday && lMissToday && !lDoneToday ? r : null;
  if(won){
    const key = 'miss:' + won.id;   // once per round, like conflictResolved
    if(typeof logEvent === "function" && !_conflictLogThrottle.has(key)){
      _conflictLogThrottle.add(key);
      logEvent({kind:'missReverted', taskType:'daily', taskId:won.id, taskTitle:won.title, day:led});
    }
    return won;
  }
  // rule 3: no day-level signal distinguishes them -- fall back to the original
  // updatedAt tiebreak (remote wins on tie/missing), unchanged from before F3.
  const lu = (l && l.updatedAt) || 0, ru = (r && r.updatedAt) || 0;
  // F1 (2026-08-18): clamp future-skewed stamps so a fast clock cannot win this
  // tiebreak. Both sides carry a real competing value here, so 0 only loses.
  const luc = _clampFuture(lu), ruc = _clampFuture(ru);
  // Clamping makes ties far more likely (two skewed sides both become 0), and the
  // old unconditional "remote wins the tie" is non-convergent: "remote" is the OTHER
  // device from each side, so A would adopt B's copy while B adopts A's. Break the tie
  // on the lexically greater deviceId, which is the same answer on both devices.
  // Same pattern as the char merge below. Dailies are the app's primary task type.
  if(luc === ruc && remoteDeviceId != null){
    const _ld = (localDeviceId != null) ? localDeviceId
      : ((typeof syncDeviceId === "function") ? syncDeviceId() : null);
    if(_ld != null && _ld !== remoteDeviceId) return (remoteDeviceId > _ld) ? r : l;
  }
  return luc > ruc ? l : r;
}
// Idempotent post-decision overlay applied to EVERY merged daily regardless of
// which mergeCollection branch produced it (one-sided branches can also carry
// a stale done=true from a device that hasn't cronned past it yet). Pure: does
// not mutate its input.
// Cross-TZ: if mergedLastCron > dayStampOf(t.doneAt) the daily is reset. This is
// correct even when a completion happened behind — the other device's cron already
// transitioned. The completing device's char stats (XP/gold) are preserved via HLC merge.
function normalizeDailyResets(tasks, mergedLastCron){
  if(!Array.isArray(tasks)) return tasks;
  return tasks.map(t=>{
    // Known limit: an old subtask tick can survive here. Its day is unknown (touchedAt is only a time), so clearing it lost ticks of today in other time zones.
    if(!t || t.type!=='daily' || !t.done) return t;
    // 2026-09-18: doneDayOf, not dayStampOf(doneAt) — same cross-timezone frame
    // problem as resolveDailyConflict. mergedLastCron is a frozen local day stamp,
    // so the value it is compared against must be frozen too, or a device one zone
    // away un-ticks a completion that is still current.
    if(doneDayOf(t) < (mergedLastCron || 0)){
      const nt = Object.assign({}, t, {done:false});
      if(Array.isArray(t.checklist)) nt.checklist = t.checklist.map(c=>Object.assign({}, c, {done:false}));
      return nt;
    }
    return t;
  });
}
// K5 (2026-09-11): recognise the CROSS-TZ ECHO of the overlay directly above.
// normalizeDailyResets builds Object.assign({}, t, {done:false}) -- it KEEPS doneAt and
// it never bumps updatedAt. A device in a later timezone therefore uploads a record that
// differs from base by the done flag ALONE, which makes mergeCollection's one-sided
// branch apply it on a device whose own day has NOT rolled over yet, erasing a
// completion the user really made today plus every subtask tick with it. K1 fixed the
// sibling case (a remote lastCron in this device's future) in mergedLastCron; the echo
// arrives on the record itself and never reaches that rule.
// A deliberate retraction is a DIFFERENT SHAPE on disk: uncompleteDaily/uncompleteTodo
// (app.js:1818-1821, 1829-1831) BOTH `delete t.doneAt` AND set `t.updatedAt = now()`,
// so neither test below holds and a real un-tick still wins. That is the whole
// discriminator -- do not relax either half.
// INVERTED POLARITY: returning false KEEPS the remote reset and DESTROYS local data, so
// every operand reads RAW and the day test is `>=`, not `>`. This is deliberately NOT a
// clamp site; see the _uaRaw block comment below and D5. `today` is a pure read of the
// physical clock, exactly as mergedLastCron's own is (see J1 finding 4).
function _isCronEchoReset(l, r){
  if(!l || !r) return false;
  if(l.type !== 'daily' && r.type !== 'daily') return false;
  if(l.done !== true || r.done !== false) return false;
  if(_uaRaw(l) !== _uaRaw(r)) return false;        // a real edit always bumps updatedAt
  const da = Number(r.doneAt) || 0;
  if(!da) return false;                            // doneAt retracted -> a real un-tick
  // 2026-09-18 (round 2): use the FROZEN completion day, not a re-derivation of
  // doneAt in the merging device's timezone. doneDayOf() was introduced for exactly
  // this and applied to resolveDailyConflict and normalizeDailyResets; this third
  // sibling was left on the old derivation, so the two could disagree about whether
  // the same record is current. A completion recorded 26h ago on a device 13h ahead
  // has doneDay == TODAY but dayStampOf(doneAt) == TODAY-1: normalizeDailyResets kept
  // it while this guard declined, and the echo erased it.
  const day = doneDayOf(r);
  return day >= dayStampOf(Date.now()) && !_dayIsWrong(day); // completion still current HERE
}

// ---- F4 (2026-07-11) subtask-granular merge --------------------------------
// Base-aware three-way per-subtask merge, keyed by stable item id. Called
// from mergeCollection's both-changed-both-present branch (below) in place of
// letting the whole-task winner silently discard the losing side's entire
// checklist. Plan: .omo/plans/2026-07-11-subtask-granular-merge.md
//
// preferLocal: which side WON the enclosing task's whole-object tiebreak
// (mergeCollection passes true iff its chosen winner === l). Used only (a) as
// the last-resort tiebreak when a genuine same-field conflict has no usable
// touchedAt evidence, and (b) to pick primary ordering. Defaults to false
// (prefer remote) — matches the remote-wins-exact-ties convention used
// throughout this file (resolveDailyConflict, mergeCollection, mergeDevices).
function mergeChecklist(baseArr, localArr, remoteArr, preferLocal){
  const baseMap = new Map((baseArr || []).filter(x => x && x.id != null).map(x => [x.id, x]));
  const localArrSafe = (localArr || []).filter(x => x && x.id != null);
  const remoteArrSafe = (remoteArr || []).filter(x => x && x.id != null);
  const localMap = new Map(localArrSafe.map(x => [x.id, x]));
  const remoteMap = new Map(remoteArrSafe.map(x => [x.id, x]));
  // Union of LOCAL + REMOTE ids only -- base ids are never unioned in here,
  // so an item deleted on both sides simply never appears (matches
  // mergeCollection's own "both deleted -> stays deleted" rule).
  const ids = new Set([...localMap.keys(), ...remoteMap.keys()]);

  const resultMap = new Map();
  ids.forEach(id => {
    // null/undefined baseArr (first sync, post-force-push) -> baseMap is
    // empty -> b is always null here -> every id below falls into "pure
    // addition" (never "deletion"), per plan §1: no deletion inference
    // without base evidence.
    const b = baseMap.has(id) ? baseMap.get(id) : null;
    const l = localMap.has(id) ? localMap.get(id) : null;
    const r = remoteMap.has(id) ? remoteMap.get(id) : null;

    if(l && r){
      if(deepEqual(l, r)){ resultMap.set(id, l); return; }
      const bText = b ? b.text : undefined;
      const bDone = b ? !!b.done : undefined;
      const lTextChanged = l.text !== bText, rTextChanged = r.text !== bText;
      const lDoneChanged = !!l.done !== bDone, rDoneChanged = !!r.done !== bDone;
      const lt = l.touchedAt || 0, rt = r.touchedAt || 0;
      // F1 (2026-08-18): SEPARATE clamped operands, used ONLY by the two comparisons
      // below. Do NOT clamp lt/rt themselves: they also feed Math.max(lt, rt) further
      // down, and two skewed sides would give Math.max(0,0) === 0, which executes
      // "delete merged.touchedAt". The record would then persist with no edit-recency
      // metadata, and in a LATER one-sided round the survivor-vs-deletion test reads
      // survivor.touchedAt || 0, fails, and DROPS THE SUBTASK. Keep Math.max raw.
      const ltc = _clampFuture(lt), rtc = _clampFuture(rt);
      // text: exactly one side changed it from base -> take that side
      // (matches mergeCollection's own one-sided-change rule, at field
      // granularity); both changed it to the SAME value -> no conflict;
      // both changed it to DIFFERENT values -> genuine conflict, resolved by
      // touchedAt (higher wins; equal/missing falls back to preferLocal).
      let text;
      if(lTextChanged && !rTextChanged) text = l.text;
      else if(!lTextChanged && rTextChanged) text = r.text;
      else if(!lTextChanged && !rTextChanged) text = (bText !== undefined ? bText : (r.text != null ? r.text : l.text));
      else if(l.text === r.text) text = l.text;
      else if(ltc !== rtc) text = ltc > rtc ? l.text : r.text;
      else text = preferLocal ? l.text : r.text;
      // done: see the design note above -- a shared boolean base can't
      // produce a genuine two-sided disagreement once both sides "changed"
      // it; the touchedAt fallback below only fires for an inconsistent
      // legacy/imported state, defensively.
      // A new day clears `done` but not touchedAt. Against that, a tick of the user counts even
      // when it only brings back the value of the base (ticked yesterday and again today).
      const bt = (b && b.touchedAt) || 0;
      let done;
      if(lDoneChanged && !rDoneChanged) done = (lt === bt && rtc > bt) ? !!r.done : !!l.done;
      else if(!lDoneChanged && rDoneChanged) done = (rt === bt && ltc > bt) ? !!l.done : !!r.done;
      else if(!lDoneChanged && !rDoneChanged) done = (bDone !== undefined ? bDone : !!r.done);
      else if(!!l.done === !!r.done) done = !!l.done;
      else if(ltc !== rtc) done = ltc > rtc ? !!l.done : !!r.done;
      else done = preferLocal ? !!l.done : !!r.done;
      const touchedAt = Math.max(lt, rt);
      const merged = Object.assign({}, preferLocal ? l : r, { id: id, text: text, done: done });
      if(touchedAt) merged.touchedAt = touchedAt; else delete merged.touchedAt;
      resultMap.set(id, merged);
      return;
    }

    // present on exactly one side only
    const survivor = l || r;
    if(!b){ resultMap.set(id, survivor); return; } // pure addition, or null base -- never a deletion (plan §1)
    // was in base, missing on the other side -> deletion, UNLESS the
    // surviving side edited it strictly after the base snapshot -- edit wins.
    const survivorTouchedAt = survivor.touchedAt || 0;
    const baseTouchedAt = b.touchedAt || 0;
    // Site 1 of 4 -- DIAGNOSTIC ONLY, never clamp here. The else-branch below is
    // "deletion wins", so clamping a real-but-skewed edit to 0 would DELETE the subtask.
    _skewDiagNote('skewChecklistSurvivor', survivorTouchedAt, id);
    if(survivorTouchedAt > baseTouchedAt){ resultMap.set(id, survivor); return; }
    // else: deletion wins -- item dropped, nothing added to resultMap
  });

  // Ordering: the winning parent's array order first, then the other side's
  // pure additions appended in their original relative order.
  const winnerArr = preferLocal ? localArrSafe : remoteArrSafe;
  const otherArr = preferLocal ? remoteArrSafe : localArrSafe;
  const out = [];
  const placed = new Set();
  winnerArr.forEach(x => { if(resultMap.has(x.id) && !placed.has(x.id)){ out.push(resultMap.get(x.id)); placed.add(x.id); } });
  otherArr.forEach(x => { if(resultMap.has(x.id) && !placed.has(x.id)){ out.push(resultMap.get(x.id)); placed.add(x.id); } });
  return out;
}

// CR-KT-015: per-image merge for task.attachments. Items are immutable
// ({id, sha, mime, w, h, bytes, addedAt}) so there is no field conflict: only
// membership. Union of local + remote ids; an id that is in base and missing on
// ONE side was removed there. base null/undefined = pure union (first sync, GUARD 1,
// force push): no removal is ever inferred without base evidence. An id present on
// both sides keeps the LOCAL item. Order: addedAt ascending, then id (string compare).
// Idempotent, so the conflict-retry re-merge is safe. Returns [] when empty -- the
// caller OMITS the key then (never writes []). No timestamp is clamped here.
function mergeAttachments(baseArr, localArr, remoteArr){
  const clean = function(a){ return (Array.isArray(a) ? a : []).filter(function(x){ return x && x.id != null; }); };
  const hasBase = Array.isArray(baseArr);
  const baseIds = new Set(clean(baseArr).map(function(x){ return x.id; }));
  const lm = new Map(clean(localArr).map(function(x){ return [x.id, x]; }));
  const rm = new Map(clean(remoteArr).map(function(x){ return [x.id, x]; }));
  const out = [];
  new Set([...lm.keys(), ...rm.keys()]).forEach(function(id){
    const l = lm.get(id), r = rm.get(id);
    if(l && r){ out.push(l); return; }
    // present on one side only: dropped iff base had it (the other side removed it)
    if(hasBase && baseIds.has(id)) return;
    out.push(l || r);
  });
  out.sort(function(a, b){
    const ta = Number(a.addedAt) || 0, tb = Number(b.addedAt) || 0;
    if(ta !== tb) return ta < tb ? -1 : 1;
    const ia = String(a.id), ib = String(b.id);
    return ia < ib ? -1 : (ia > ib ? 1 : 0);
  });
  return out;
}
// Returns a COPY of task with attachments set to arr, or the key deleted when arr is empty.
function _withAttachments(task, arr){
  const t = Object.assign({}, task);
  if(arr.length) t.attachments = arr; else delete t.attachments;
  return t;
}

// recency helpers (2026-07-11 recency-guard). _ua = effective edit time,
// _ca = creation time. Numeric-safe; missing fields -> 0. Clamped (D3): a
// timestamp more than 2 min ahead of the trust ceiling is untrusted -> treated
// as 0 so a future-skewed clock cannot win a guard or mint an undeletable record.
// K2 (2026-09-11): that ceiling is now the PHYSICAL clock, not app.js's HLC. It used
// to be `_hlcNow()`, bound to now(), which is monotonic-FORWARD ONLY and persisted to
// S.__hlcLast -- so (a) ONE clock excursion raised this device's ceiling permanently,
// surviving both a clock correction and a reboot, and (b) now() is not a pure read (it
// does lastIssued = Math.max(p, lastIssued+1) and writes S.__hlcLast), so the ceiling
// crept ~1ms per comparison and the guard grew MORE permissive the bigger the state.
// Physical is also strictly TIGHTER: ratchetHlc admits a peer up to physical+120s and
// now() then bumps past it, so the old ceiling was worth up to 240s PLUS unbounded
// per-merge drift, where MAX_FUTURE_SKEW_MS is the 120s the rest of the fleet actually
// honours. Same reasoning and same per-round capture that J1 finding 4 applied to the
// diagnostics path below; this NARROWS that fix's SCOPE line, which excluded these
// three helpers on the grounds that "a 0 there destroys data" -- true of the
// inverted-polarity sites, but those call _uaRaw/_caRaw or read raw values and never
// reach here. The one site that did have inverted polarity is GUARD 1's sibling
// GUARD 3, reclassified below. Paired with app.js now()'s heal: the heal may only drop
// lastIssued because every value it drops reads as 0 HERE too, on every device
// including the poisoned one, so no already-issued stamp can beat the new lower one.
// See .omo/plans/K2-hlc-future-lock.md.
var _clampCeil = 0;
// The `||` fallback is LOAD-BEARING, not defensive. _clampCeil is stamped per round in
// _skewDiagReset() and cleared in _skewDiagFlush(), but mergeCollection/mergeChecklist
// are also reachable OUTSIDE a round -- the unit tests call them directly -- where a
// 0 ceiling would clamp every timestamp in the suite to 0.
function _futureCeil(){ return _clampCeil || (Date.now() + MAX_FUTURE_SKEW_MS); }
// _ua/_ca: use them where 0 means "loses a tiebreak"; use _uaRaw/_caRaw where 0 would destroy data.
function _ua(x){ var v = (x && (Number(x.updatedAt) || Number(x.createdAt) || 0)) || 0; return v > _futureCeil() ? 0 : v; }
function _ca(x){ var v = (x && Number(x.createdAt)) || 0; return v > _futureCeil() ? 0 : v; }
// K1 (2026-09-11): the UNCLAMPED twin of _ua, for the inverted-polarity sites where a
// clamped 0 DESTROYS data instead of losing a tiebreak. Same field precedence and the
// same numeric coercion as _ua -- the only difference is that it never returns 0 for a
// future-skewed value. Three sites use it: the tombstone overlay's ENTITY operand,
// mergeCollection's GUARD 1, and (K2) GUARD 3. See the block comments at each site.
function _uaRaw(x){ return (x && (Number(x.updatedAt) || Number(x.createdAt) || 0)) || 0; }
// 2026-09-19 (round 3, item 14): _caRaw is GONE. It was K2's unclamped twin of _ca,
// added for GUARD 3's local-absent arm -- and that arm was a no-op, so this was the
// only caller. Not a drive-by: unlike _ua/_ca above, _caRaw had no test poking it and
// no "canonical shape" role, so deleting it costs no coverage. If a future arbitration
// site needs an unclamped createdAt, classify the polarity FIRST (see _uaRaw) and
// re-add it with the reasoning written down.
// F1 (2026-08-18): clamp a RAW scalar timestamp for ARBITRATION only.
// Use this ONLY where 0 means "loses the tiebreak". There are four sites where 0
// means "destroy data" instead -- mergeChecklist's survivor-vs-deletion test, the
// cleanDevices/mergeDevices isJunk+score pair, the tombstone overlay, and the
// one-sided char guard. Those must NOT share this helper, and must keep reading raw
// values. See the plan's Scope OUT section before adding a caller.
function _clampFuture(v){ v = Number(v) || 0; return v > _futureCeil() ? 0 : v; }
// Per-ROUND skew diagnostics for the four INVERTED-POLARITY sites (2026-08-18).
// Those sites are deliberately left unclamped -- 0 there destroys data rather than
// losing a tiebreak -- so this adds observability and NOTHING else. No merge result
// changes. Aggregated per round on purpose: three of the four sit inside per-record
// loops, and _qDiagPush (app.js:9) is a 50-entry ring with blind FIFO eviction, so
// per-record pushes would evict the uncaught-error records the buffer exists for plus
// evtWatermarkRepaired, which is _qDiagPush-only. One entry per site per round.
// _skewDiag is null outside a merge() round, so a direct mergeCollection/mergeChecklist
// call (as the unit tests make) accumulates nothing and cannot grow unbounded.
var _skewDiag = null;
// J1 finding 4 (2026-08-19): the tolerance boundary is captured ONCE PER ROUND here,
// as a pure read of Date.now(). _skewDiagNote() used to call _hlcNow(), which is
// bound to app.js's now() and is NOT a pure read -- it does
// lastIssued = Math.max(p, lastIssued+1) and persists S.__hlcLast -- so every noted
// record advanced the HLC and wrote it. Stamped in _skewDiagReset(), never at module
// load: a long-lived tab would otherwise compare against a stale boundary forever.
// NOT a literal no-op: Date.now() + MAX_FUTURE_SKEW_MS is not the same number as the
// ratcheting _hlcNow() one, so which records get noted shifts slightly. That is
// diagnostic-only and accepted -- no merge result depends on it.
// SCOPE (superseded by K2, 2026-09-11): this used to read "_hlcNow()'s other three call
// sites (_ua, _ca, _clampFuture) are the inverted-polarity clamp operands and MUST NOT
// be touched -- a 0 there destroys data." The conclusion was right for the
// inverted-polarity sites and wrong about which helpers they use: they call
// _uaRaw/_caRaw or read raw values, so they never reach _ua/_ca/_clampFuture. Those
// three now share this same physical ceiling (see _futureCeil above), _hlcNow is gone,
// and no path from a merge can advance the HLC any more.
var _skewDiagThreshold = 0;
// J1 finding 3 (2026-08-19): cross-round throttle, mirroring _evtPullLastThrottleDiag.
// There was none. merge() runs once per round and again on a conflict retry,
// SYNC_DEBOUNCE_MS is 5000, and _qDiagPush is a 50-entry ring with blind FIFO
// eviction -- so a peer more than 120 s fast (far likelier since todo 17 tightened the
// ratchet tolerance from 1 h to 2 min) flushed 4-8 entries per round and evicted every
// uncaught-error and evtWatermarkRepaired record in roughly 7-13 rounds, well under
// two minutes of use. Keyed PER KIND deliberately: a single global key would let a
// skewDeviceMerge burst silently suppress a skewCharGuard note.
var SKEW_DIAG_MIN_INTERVAL_MS = 60000; // matches EVT_PULL_MIN_INTERVAL_MS
var _skewDiagLastPush = {};
// K2: _clampCeil rides along with _skewDiagThreshold -- deliberately the SAME number,
// so the clamp and the diagnostic that reports on it can never disagree about what
// "future" means within one round. Constant for the whole round, so it cannot creep
// with state size the way the old _hlcNow() ceiling did.
function _skewDiagReset(){ _skewDiag = {}; _skewDiagThreshold = Date.now() + MAX_FUTURE_SKEW_MS; _clampCeil = _skewDiagThreshold; }
function _skewDiagNote(kind, ts, id){
  if(!_skewDiag) return;
  var t = Number(ts) || 0;
  // Same tolerance _ua uses, WITHOUT clamping the value and WITHOUT touching the HLC.
  if(t <= _skewDiagThreshold) return;
  var e = _skewDiag[kind] || (_skewDiag[kind] = { n: 0, maxTs: 0, worstId: null });
  e.n++;
  if(t > e.maxTs){ e.maxTs = t; e.worstId = (id == null) ? null : String(id); }
}
function _skewDiagFlush(){
  if(!_skewDiag) return;
  var d = _skewDiag; _skewDiag = null;
  _clampCeil = 0; // K2: end of round -- any later out-of-round clamp re-reads the clock
  var nowMs = Date.now(); // pure read; see finding 4 above
  Object.keys(d).forEach(function(k){
    var e = d[k];
    if(e.n > 0 && typeof _qDiagPush === "function"){
      if(nowMs - (_skewDiagLastPush[k] || 0) < SKEW_DIAG_MIN_INTERVAL_MS) return; // finding 3
      _skewDiagLastPush[k] = nowMs;
      _qDiagPush(k, { n: e.n, maxTs: e.maxTs, worstId: e.worstId });
    }
  });
}
// remoteDeviceId is an OPTIONAL trailing parameter (added 2026-08-18). It defaults to
// undefined, and every consumer treats a missing id as "no remote id available" and
// degrades to the pre-existing behaviour, so the older 3-, 4-, 5- and 6-argument call
// sites in tests/ and archive/tests/ keep working unchanged. It must never reach the
// user as a printed value.
// 2026-09-19 (round 3, item 14): `remoteSavedAt` is UNUSED. Nothing in this body reads
// it, and there is no `staleRemote` counterpart to `staleLocal` anywhere in the file --
// the remote side is arbitrated by GUARD 1's per-record recency instead, not by the
// whole-snapshot timestamp. It is kept on purpose. Owner's call 2026-09-19: removing a
// positional parameter from the merge core shifts the argument list at all five call
// sites (tasks, rewards, tags, an.views, an.metrics), and a silently shifted argument
// there is precisely how the inverted-polarity bugs got in. If a `staleRemote` guard is
// ever written, the value is already threaded through and waiting.
// F48: the order both devices agree on. "Local order first" gave every device its own order, so
// they uploaded in turns for ever. This side's order counts only if this side moved something
// since the base; else the remote order. What only the other list has goes behind the entry it
// follows there, at the top if it is first (new tasks are added at the top).
function _mergeOrder(baseArr, localArr, remoteArr, resultMap){
  const ids = a => [...new Set((a || []).map(x => x.id))];
  const b = ids(baseArr), l = ids(localArr), r = ids(remoteArr);
  const inBase = new Set(b), inLocal = new Set(l);
  const before = b.filter(id => inLocal.has(id)), now = l.filter(id => inBase.has(id));
  const moved = now.some((id, i) => id !== before[i]);
  const main = (moved ? l : r).filter(id => resultMap.has(id)), inMain = new Set(main);
  const top = [], behind = new Map();
  let list = top;
  (moved ? r : l).forEach(id => {
    if(inMain.has(id)){ if(!behind.has(id)) behind.set(id, []); list = behind.get(id); }
    else if(resultMap.has(id)) list.push(id);
  });
  const out = new Set(top);
  main.forEach(id => { out.add(id); (behind.get(id) || []).forEach(x => out.add(x)); });
  resultMap.forEach((v, id) => out.add(id));   // only in the base
  return [...out].map(id => resultMap.get(id));
}
function mergeCollection(baseArr, localArr, remoteArr, remoteSavedAt, localSavedAt, tombstoneMap, remoteDeviceId){
  // Resolved ONCE per call, never per record: syncDeviceId() reads localStorage and
  // lazily PERSISTS a new id when none exists, so calling it inside the per-task loop
  // below would mean one localStorage read per task.
  const _localDev = (typeof syncDeviceId === "function") ? syncDeviceId() : null;
  const baseMap = new Map((baseArr || []).map(x => [x.id, x]));
  const localMap = new Map((localArr || []).map(x => [x.id, x]));
  const remoteMap = new Map((remoteArr || []).map(x => [x.id, x]));
  const ids = new Set([].concat([...baseMap.keys()], [...localMap.keys()], [...remoteMap.keys()]));
  const resultMap = new Map();

  ids.forEach(id => {
    const b = baseMap.has(id) ? baseMap.get(id) : null;
    const localHad = localMap.has(id), remoteHad = remoteMap.has(id);
    const l = localHad ? localMap.get(id) : null;
    const r = remoteHad ? remoteMap.get(id) : null;
    // F4: the echo of the other device's new day (see _isCronEchoReset) is no change.
    const localChanged = !deepEqual(l, b) && !(!b && _isCronEchoReset(r, l));
    const remoteChanged = !deepEqual(r, b) && !_isCronEchoReset(b || l, r);

    if(!localChanged && !remoteChanged){
      if(b) resultMap.set(id, b);
      return;
    }
    if(localChanged && !remoteChanged){
      // GUARD 3 (2026-07-11 persistence-loss fix, Phase B): `local` here is
      // the WHOLE captured S snapshot, which on Android can be a stale
      // localStorage revert (the disk flush the OS never got to run before a
      // kill -- see .omo/plans/2026-07-11-persistence-loss-fix-plan.md §1).
      // Without this guard, a reverted local looks exactly like a genuine
      // edit/deletion and this branch happily propagates it -- including
      // uploading it to Dropbox, i.e. permanent cross-device loss (the
      // "amplifier" in the plan §1.2). Only fires when the caller supplies a
      // real localSavedAt AND base's own record is at least as new as that
      // whole-snapshot timestamp, i.e. local could not possibly have known
      // about this record's current state -- so its disagreement is stale,
      // not authoritative. A genuine edit/deletion always comes from a local
      // snapshot saved AFTER the record it touched, so this never suppresses
      // real user changes.
      // K2 (2026-09-11) -- INVERTED POLARITY, and it was never classified as one.
      // This operand used to run through _ua. It compares ONE clamped value against an
      // UNCLAMPED scalar (localSavedAt), and the operand is `b` -- the agreed ANCESTOR,
      // not a competitor trying to win a tiebreak. So a clamped 0 does not "lose": it
      // makes staleLocal FALSE, this guard FAILS OPEN, and the stale local revert is
      // kept AND uploaded -- exactly the amplifier loss the guard exists to stop. The
      // question here is factual ("could local have known about base's current
      // state?"), so a future-skewed base must be compared as it is. The operand reads
      // RAW. This was already live on any peer whose HLC had not ratcheted to the
      // skewed value; K2's physical ceiling would have made it fire on the skewed
      // device too. Same reasoning as GUARD 1 above. Test: K2-D.
      //
      // 2026-09-19 (round 3, item 14): the guard now runs ONLY when localHad. K2 gave
      // it a second arm for the local-absent case (_caRaw(b) >= localSavedAt), and
      // that arm could not change the outcome: when local is absent, a TRUE staleLocal
      // set resultMap to `b` and returned, and a FALSE one fell straight through to
      // `else if(b) resultMap.set(id, b)` -- the same value, by the same `b` truthiness
      // this block already requires. Both paths agreed, so the test was decoration.
      // Removing it is provably behaviour-preserving; R3-H pins that.
      if(b && localHad && localSavedAt != null){
        if(_uaRaw(b) >= Number(localSavedAt)){ resultMap.set(id, b); return; }
      }
      if(localHad) resultMap.set(id, l);
      else if(b) resultMap.set(id, b); // TOMBSTONE MODEL (2026-07-12): local absence is NOT a deletion signal; keep -- the S.deletions overlay removes it iff a real tombstone exists
      return;
    }
    if(!localChanged && remoteChanged){
      if(remoteHad){
        // Both sides still have it; remote differs from base. GUARD 1 (recency):
        // never let an OLDER remote overwrite a NEWER local. When base is honest,
        // an untouched local has updatedAt == base < any real remote edit, so
        // remote still wins -- identical to old behavior. Only a poisoned base
        // (base == new local, remote older) is changed, and that is the bug.
        // K1 (2026-09-11) -- INVERTED POLARITY, site 5 of 6. This branch fires ONLY
        // when local did NOT change vs base, so `r` holds the one and only real edit
        // and `l` is just a copy of the agreed ancestor. Clamping r.updatedAt to 0
        // here makes the guard true, keeps the stale local copy AND pushes it back
        // over the remote edit -- the edit is discarded, not merely out-tiebroken.
        // This is the exact reasoning the char one-sided guard already carries at
        // "Site 4 of 4" below; that site was left raw and this one was not. Both
        // operands must stay RAW. Skew protection here needs a different rule.
        _skewDiagNote('skewGuard1', r && r.updatedAt, id);
        // F63 (2026-12-23): only the LOCAL side is clamped. A stamp from the future on the
        // unchanged copy made this device refuse, and undo, every real edit of the others
        // until that date was reached. `r` stays raw as K1 above demands.
        if(localHad && _ua(l) > _uaRaw(r)){
          let w = l;
          if(Array.isArray(l && l.checklist) || Array.isArray(r && r.checklist)){
            // still merge subtasks so a remote toggle is not lost (F4 parity)
            // 2026-09-18 (round 2): pass NO base. This branch requires !localChanged,
            // so `l` is deep-equal to `b` by construction -- handing `b` in makes
            // mergeChecklist read every remote/local subtask difference as "remote
            // changed, local didn't" and adopt the remote value one-sidedly, without
            // ever consulting touchedAt. GUARD 1 has just declared this base
            // unreliable; using it as the per-subtask authority let a demonstrably
            // OLDER remote revert a tick, which is what the guard exists to prevent.
            // With base absent, both-present items fall to the touchedAt comparison
            // (newer edit wins) and no id can be inferred as a deletion.
            w = Object.assign({}, l, { checklist: mergeChecklist(null, (l&&l.checklist)||[], (r&&r.checklist)||[], true) });
          }
          // CR-KT-015: GUARD 1 declared the base unreliable -> pure union (base = null),
          // same as the checklist above. A removal may come back; no image is lost.
          if(Array.isArray(l && l.attachments) || Array.isArray(r && r.attachments)){
            w = _withAttachments(w, mergeAttachments(null, l && l.attachments, r && r.attachments));
          }
          resultMap.set(id, w);
        } else {
          resultMap.set(id, r);
        }
      } else {
        // Remote no longer has it (deletion) while local is unchanged vs base.
        // TOMBSTONE MODEL (2026-07-12): a record merely absent from the remote
        // snapshot is NOT proof of deletion -- a stale/partial remote must never
        // silently drop it (this was the bug that lost 500+ day dailies). Keep
        // the local copy; real deletions are applied by the S.deletions overlay.
        if(localHad) resultMap.set(id, l);
      }
      return;
    }
    // both changed relative to base
    if(localHad && !remoteHad){ resultMap.set(id, l); return; }   // remote deleted, local modified -> modification wins
    if(!localHad && remoteHad){ resultMap.set(id, r); return; }   // local deleted, remote modified -> modification wins
    if(!localHad && !remoteHad){ if(b) resultMap.set(id, b); return; } // TOMBSTONE MODEL (2026-07-12): keep; only the S.deletions overlay deletes
    // both modified and both still present -> daily-aware tiebreak (F3, 2026-07-11):
    // cron no longer bumps updatedAt (app.js runCron), so a plain updatedAt race
    // can't arbitrate completion-vs-reset conflicts for dailies any more; hand
    // those off to resolveDailyConflict (doneAt/missedOn channel). Every other
    // type (todos, habits, rewards, tags, an.views/metrics) is unaffected.
    let winner, missed = null, unticked = null;
    if((l && l.type==='daily') || (r && r.type==='daily')){
      winner = resolveDailyConflict(l, r, _localDev, remoteDeviceId, b);
      // An un-tick decides only what belongs to the tick: a newer copy keeps its note, title, ...
      const kept = winner === l ? r : l;
      if(_isUntick(b, winner, kept) && _ua(kept) > _ua(winner)){ unticked = winner; winner = kept; }
      // Won only by the miss that a new day wrote (no edit): the newer copy of the user counts,
      // with the result of that new day (see runCron).
      const other = winner === l ? r : l, day = dailyEventDay(winner);
      if(!unticked && !winner.done && day > dailyEventDay(other) && winner.missedOn === day && _ua(other) > _ua(winner)){ missed = winner; winner = other; }
    } else {
      const lu = (l && l.updatedAt) || 0;
      const ru = (r && r.updatedAt) || 0;
      // F1 (2026-08-18): clamp so a fast clock cannot win. Both sides are gated as
      // changed-since-base above, so each carries a real competing value and 0 only loses.
      const luc = _clampFuture(lu), ruc = _clampFuture(ru);
      // Deterministic tie-break on the lexically greater deviceId, so both devices
      // compute the SAME winner. The old unconditional "remote wins the tie" is
      // non-convergent: A would adopt B's copy while B adopts A's, forever.
      if(luc === ruc && remoteDeviceId != null){
        const _ld = _localDev;
        if(_ld != null && _ld !== remoteDeviceId){ winner = (remoteDeviceId > _ld) ? r : l; }
        else { winner = luc > ruc ? l : r; }
      } else {
        winner = luc > ruc ? l : r;
      }
    }
    // 2026-09-18 (round 2): capture the winner's identity ONCE, before the two
    // Object.assign rebuilds below. Both the checklist splice and _accumCounters
    // return a fresh object, so a later `winner === l` test is false for every task
    // that carries a checklist or habit counters -- i.e. every todo, every daily and
    // every habit. The conflictResolved event therefore always reported "remote won"
    // and swapped winnerDev/loserDev. tests/conflict-attribution.test.js T5 missed it
    // because its fixture is a checklist-less todo, so identity happened to survive.
    const _winIsLocal = (winner === l);
    if(unticked){
      winner = Object.assign({}, winner, { done: false, streak: unticked.streak, value: unticked.value, history: unticked.history, _gr: null });
      delete winner.doneAt; delete winner.doneDay; delete winner._histCreated;
      if(unticked.missedOn) winner.missedOn = unticked.missedOn; else delete winner.missedOn;
    }
    if(missed) winner = Object.assign({}, winner, { done: false, missedOn: missed.missedOn, streak: missed.streak, value: missed.value, history: missed.history });
    // F4 (2026-07-11): the whole-object winner above still discards the
    // OTHER side's checklist wholesale. Splice in a per-subtask merge
    // whenever either side carries a checklist array (todos and dailies;
    // habits carry an always-empty one; rewards/tags/an.views/an.metrics have
    // no checklist field at all, so Array.isArray guards them out here --
    // this is intentionally NOT gated on task `type`).
    if(Array.isArray(l && l.checklist) || Array.isArray(r && r.checklist)){
      winner = Object.assign({}, winner, {
        checklist: mergeChecklist(b && b.checklist, (l && l.checklist) || [], (r && r.checklist) || [], _winIsLocal)
      });
    }
    // CR-KT-015: image attachments are membership, not a field of the winner, so the
    // whole-object winner would drop the other side's added image.
    if(Array.isArray(l && l.attachments) || Array.isArray(r && r.attachments)){
      winner = _withAttachments(winner, mergeAttachments(b && b.attachments, l && l.attachments, r && r.attachments));
    }
    // K3 (2026-09-11): same shape as the F4 splice above -- the whole-object winner also
    // discarded the OTHER side's habit taps. cUp/cDown are additive quantities, not
    // properties of the winning snapshot. MUST run AFTER the checklist splice, which
    // tests `winner === l` by identity. See _accumCounters for the reset handling.
    // 2026-09-18: the device ids feed the absorbed-watermark guard that stops a
    // 409 conflict retry re-adding the peer's taps (see _accumCounters).
    winner = _accumCounters(b, l, r, winner, _localDev, remoteDeviceId);
    // A daily can win with the older stamp (by its day). The other device would then keep its
    // own newer copy (GUARD 1) and undo this result, so the winner takes the newer stamp.
    const _newest = Math.max(_ua(l), _ua(r));
    if(_uaRaw(winner) < _newest) winner = Object.assign({}, winner, { updatedAt: _newest });
    // T4: throttle conflictResolved to one per (kind, entityId) per round
    const _conflictKey = 'task:' + id;
    if(typeof logEvent === "function" && !_conflictLogThrottle.has(_conflictKey)){
      _conflictLogThrottle.add(_conflictKey);
      // F5 (2026-08-18): winner/loser are RELATIVE words, so the same event reads as a
      // different device on each side -- wrongly on one of them. Emit ABSOLUTE device ids
      // too. LONG-FORM only: do NOT add these to app.js's _EXPORT_FIELD_MAP, or a
      // new-build backup becomes unimportable by an old build (hash refusal).
      // tools/join_exports.py already documents and maps these three names.
      // Legacy winner/loser stay so older readers keep rendering.
      const _byDay = !!(winner && winner.type==='daily') && dailyEventDay(_winIsLocal ? l : r) > dailyEventDay(_winIsLocal ? r : l);
      const _cLd = _localDev;
      const _cRd = (remoteDeviceId != null) ? remoteDeviceId : null;
      logEvent({kind:'conflictResolved', taskType:(winner&&winner.type)||'task', taskId:id, taskTitle:(winner&&winner.title)||'', winner:_winIsLocal?'local':'remote', loser:_winIsLocal?'remote':'local', winnerDev:_winIsLocal?_cLd:_cRd, loserDev:_winIsLocal?_cRd:_cLd, reason:_byDay?'daily event day':'updatedAt recency'});
    }
    resultMap.set(id, winner);
    return;
  });

  // ---- TOMBSTONE OVERLAY (2026-07-12) --------------------------------------
  // Deletion is driven ONLY by explicit tombstones (S.deletions), never by an
  // entity being absent from one side. Remove an id iff a tombstone's timestamp
  // is >= the surviving entity's own effective edit time, so an edit/re-create
  // made AFTER the delete still wins (resurrects).
  if(tombstoneMap && tombstoneMap.size){
    resultMap.forEach((v, id) => {
      const ts = tombstoneMap.get(id);
      // Site 3 of 4 -- DIAGNOSTIC ONLY, never clamp `ts`. Clamping it to 0 makes the
      // test 0 >= <positive> false, the delete never fires, and the deleted task
      // survives every future merge.
      // K1 (2026-09-11) -- the ENTITY operand is inverted-polarity too (site 6 of 6),
      // and it used to read _ua(v). A task re-created or edited AFTER the delete, on a
      // device more than MAX_FUTURE_SKEW_MS fast, clamps to 0 on every SLOWER device;
      // `ts >= 0` is then always true, so the slower device deletes a live task and
      // uploads the deletion, while the fast device keeps it -- a permanent ping-pong
      // that loses the task on one side. Raw on BOTH operands: whoever acted last wins,
      // which is exactly what the "resurrects" rule above promises.
      _skewDiagNote('skewTombstoneOverlay', ts, id);
      if(ts != null && Number(ts) >= _uaRaw(v)) resultMap.delete(id);
    });
  }

  return _mergeOrder(baseArr, localArr, remoteArr, resultMap);
}

// Devices merge: a device name is a single scalar the user sets. The generic
// mergeCollection() above takes "remote unconditionally" whenever the local side
// didn't change (plan 2026-07-10-device-name-sync-revert-fix.md §3C) — so a stale
// blank {name:'',updatedAt:0} from one device could silently wipe a real name on
// every other device (the reported revert). This rule instead:
//   - never lets a junk placeholder (blank name AND updatedAt:0, i.e. an entry
//     that was never actually named) win over a real name,
//   - otherwise picks the most-recently-updated entry (updatedAt), so a
//     deliberate clear (updatedAt>0) still propagates by recency.
function cleanDevices(arr){
  if(!Array.isArray(arr)) return [];
  const byId = new Map();
  arr.forEach(d => {
    if(!d || !d.id) return;
    // Site 2 of 4 -- DIAGNOSTIC ONLY, never clamp. A blank name with updatedAt > 0 is a
    // DELIBERATE clear meant to win on recency; clamping it to 0 makes it
    // indistinguishable from a never-touched placeholder (score -1), so it loses to the
    // stale old name and a name the user deleted reappears.
    // J1 finding 7 (2026-08-19): this note MUST sit BEFORE the !prev early return.
    // It used to sit after it, so it only ever observed duplicate-id entries and a
    // skewed device with a unique id was never reported here at all. cleanDevices() is
    // now the SINGLE observer of device skew -- mergeDevices' two per-side notes were
    // removed, because they fired once for `l` and once for `r` on the same id and
    // double-counted one device as two. Since mergeDevices ends in cleanDevices(out)
    // and `out` carries exactly one entry per id, n is now a true DEVICE COUNT.
    _skewDiagNote('skewDeviceMerge', d && d.updatedAt, d && d.id);
    const prev = byId.get(d.id);
    if(!prev){ byId.set(d.id, d); return; }
    const nameOf = x => x && typeof x.name === "string" ? x.name.trim() : "";
    const isJunk = x => !nameOf(x) && ((x.updatedAt) || 0) === 0;
    const score = x => isJunk(x) ? -1 : ((x.updatedAt) || 0) + (nameOf(x) ? 0.5 : 0);
    if(score(d) > score(prev)) byId.set(d.id, d);
  });
  return [...byId.values()];
}

function mergeDevices(baseArr, localArr, remoteArr, localDeviceId, remoteDeviceId){
  const baseMap = new Map((baseArr || []).map(x => [x.id, x]));
  const localMap = new Map((localArr || []).map(x => [x.id, x]));
  const remoteMap = new Map((remoteArr || []).map(x => [x.id, x]));
  const ids = new Set([].concat([...baseMap.keys()], [...localMap.keys()], [...remoteMap.keys()]));
  const resultMap = new Map();
  const nameOf = d => d && typeof d.name === "string" ? d.name.trim() : "";
  const isJunk = d => !nameOf(d) && ((d && d.updatedAt) || 0) === 0;
  const score = d => !d ? -2 : (isJunk(d) ? -1 : ((d.updatedAt) || 0) + (nameOf(d) ? 0.5 : 0));
  ids.forEach(id => {
    const b = baseMap.has(id) ? baseMap.get(id) : null;
    const l = localMap.has(id) ? localMap.get(id) : null;
    const r = remoteMap.has(id) ? remoteMap.get(id) : null;
    const localChanged = !deepEqual(l, b);
    const remoteChanged = !deepEqual(r, b);
    if(!localChanged && !remoteChanged){
      if(b) resultMap.set(id, b);
      return;
    }
    // Winner: junk never wins; otherwise most-recent (updatedAt) wins, real
    // names get a tiny bonus so an equal-timestamp name beats an equal-timestamp
    // blank. Local breaks any remaining tie.
    const sl = score(l), sr = score(r);
    // Site 2 of 4 (second location) -- DIAGNOSTIC ONLY, never clamp. Same polarity
    // trap as cleanDevices above; the arbitration below is deliberately untouched.
    // J1 finding 7 (2026-08-19): the two per-side _skewDiagNote calls that used to sit
    // here were REMOVED. They noted `l` and `r` separately for the same device id, so
    // one skewed device present on both sides counted as two, and then
    // cleanDevices(out) re-noted every survivor on top. cleanDevices() is now the
    // single observer -- see the comment there. Residual, stated rather than implied: a
    // skewed entry that LOSES arbitration is no longer noted, because `out` holds only
    // winners. That is the price of making n a true device count, and the merged state
    // in that case is clean anyway.
    let winner;
    if(sl > sr) winner = l;
    else if(sr > sl) winner = r;
    else {
      // Exact tie (equal score). Use a deterministic deviceId tiebreak so the
      // merge converges symmetrically instead of ping-ponging: the higher
      // deviceId (the merging device vs the remote device that wrote this
      // entry) wins. Falls back to local if the remote device id is unknown.
      const _ld = (localDeviceId != null) ? localDeviceId : syncDeviceId();
      const _rd = (remoteDeviceId != null) ? remoteDeviceId
        : (((remoteArr||[]).map(function(d){return d && d.id;})
             .filter(function(id){return id && id !== _ld;}))[0]) || null;
      if(_rd != null && _ld !== _rd) winner = (_rd > _ld) ? r : l;
      else winner = l;
    }
    if(winner) resultMap.set(id, winner);
  });
  return cleanDevices(_mergeOrder(baseArr, localArr, remoteArr, resultMap));
}

// ---- K3 (2026-09-11) earnings accumulate helpers ---------------------------
// P10c / docs row 4.28: char was one indivisible LWW record, so when two devices both
// earned offline ONE snapshot won and the other device's xp/gold/mp was thrown away.
// The tasks all merged correctly (mergeCollection unions by id), so the user saw five
// completed tasks and the earnings of two. Design, costed alternatives and the reasons
// the event-log replay was REJECTED: .omo/plans/K3-earnings-design.md
//
// The level curve lives in app.js (xpToLevel). sync.js loads after app.js and reads its
// globals, so prefer the live function; the literal fallback exists only for the vm
// sandbox the tests build. tests/earnings-accumulate.test.js K3-H asserts the two agree,
// so a curve change in app.js cannot drift away from this copy unnoticed.
function _xpNeed(lvl){
  if(typeof xpToLevel === "function") return xpToLevel(lvl);
  return Math.round(0.25 * lvl * lvl + 10 * lvl + 139.75);
}
const _XP_LVL_CAP = 9999; // loop bound only; the curve is quadratic so this is unreachable
function _num(v){ return Number(v) || 0; }
// char.xp is NOT lifetime xp: gainXp (app.js) subtracts xpToLevel(lvl) on every
// level-up, so .xp is the residual INSIDE the current level. Summing two residuals adds
// numbers on two different scales, so the accumulating quantity is the TOTAL and
// (lvl, xp) is re-derived from it afterwards.
function _charTotalXp(c){
  const lvl = Math.max(1, Math.floor(_num(c && c.lvl) || 1));
  let tot = Math.max(0, _num(c && c.xp));
  for(let k = 1; k < lvl && k <= _XP_LVL_CAP; k++) tot += _xpNeed(k);
  return tot;
}
// Exact inverse of _charTotalXp, using gainXp's own `>=` boundary.
function _charFromTotalXp(total){
  let rem = Math.max(0, _num(total)), lvl = 1, need = _xpNeed(1);
  while(rem >= need && lvl <= _XP_LVL_CAP){ rem -= need; lvl++; need = _xpNeed(lvl); }
  return { lvl: lvl, xp: rem };
}
// gainXp's invariant is xp < xpToLevel(lvl). A Habitica-imported character can carry a
// TOTAL in .xp instead, and re-levelling one of those would rewrite a character nobody
// edited. A single non-canonical side disqualifies the whole reconcile -> today's LWW.
function _charCanonical(c){
  if(!c || typeof c !== "object") return false;
  return Math.max(0, _num(c.xp)) < _xpNeed(Math.max(1, Math.floor(_num(c.lvl) || 1)));
}
function _charTotals(c){
  return { xp: _charTotalXp(c), gold: Math.max(0, _num(c && c.gold)), mp: Math.max(0, _num(c && c.mp)) };
}
// char.abs[deviceId] = {ua, xp, gold, mp} is only WRITTEN, for devices with an older version;
// delete it once none is left. LONG-FORM only: do NOT add `abs` to app.js's _EXPORT_FIELD_MAP, or a
// new-build backup becomes unimportable by an older build (hash refusal). join_exports.py maps it.
// F1 (2026-12-23): no longer read. These records are never lowered by spending, undoing or the
// daily reset, so an old high value was subtracted later and gold fell to 0. The base is now
// right after every merge (_syncMergeIn), which is all the arithmetic below needs.
// Returns the accumulating fields to overlay on the arbitration winner, or null for
// "not applicable" -- in which case the caller keeps exact pre-K3 LWW behaviour.
function _charAccumulate(b, l, r, localDeviceId, remoteDeviceId){
  // Precondition 1 -- a real common ancestor. With an empty base EVERY field reads as
  // "changed", so both whole totals would be added onto 0 and the character DOUBLES.
  // IDB loss with localStorage intact (docs/SYNC-MULTI-DEVICE-CASES.md 1.3) and the #5
  // poisoned-base self-check both produce exactly that. No base -> no reconcile.
  if(!b || typeof b !== "object" || !Object.keys(b).length) return null;
  // Precondition 2 -- canonical level form on all three sides (see _charCanonical).
  if(!_charCanonical(b) || !_charCanonical(l) || !_charCanonical(r)) return null;
  // Precondition 3 -- two distinct device ids. Without both
  // the two sides may be the same contribution.
  if(localDeviceId == null || remoteDeviceId == null || localDeviceId === remoteDeviceId) return null;

  const bT = _charTotals(b), lT = _charTotals(l), rT = _charTotals(r);
  // F22 (2026-12-23): each side is tested, not the sum. +30 here and -30 there is a conflict too.
  const same = t => t.xp === bT.xp && t.gold === bT.gold && t.mp === bT.mp;
  if(same(lT) && same(rT)) return null; // no numeric conflict -> leave LWW alone
  // Both sides were reborn since the base: its XP is gone on both, so it must not be taken off twice.
  // The same rebirth on both: what they have in common is not added twice either.
  const bornB = _charReborn(b), bornL = _charReborn(l), bornR = _charReborn(r);
  if(bornL > bornB && bornR > bornB) bT.xp = bornL === bornR ? Math.min(lT.xp, rT.xp) : 0;
  const sum = k => Math.max(0, bT[k] + (lT[k] - bT[k]) + (rT[k] - bT[k]));
  let totXp = sum("xp"), mp = sum("mp");
  const gold = sum("gold");
  // Safety floor, EARNINGS-ONLY. mp has no consumer anywhere in app.js and xp only
  // falls on death(), so when NEITHER side lost ground the merged total cannot
  // legitimately sit below either side -- a floor there means an arithmetic slip in an
  // exotic 3-device ordering loses nothing. gold is a SPENDABLE balance (rewards,
  // potions, death's *0.75) and must be free to fall, so it never gets a floor; and a
  // side that DID lose ground must keep that loss, so the floor is skipped entirely.
  const lostGround = (lT.xp < bT.xp) || (rT.xp < bT.xp) || (lT.mp < bT.mp) || (rT.mp < bT.mp);
  if(!lostGround){ totXp = Math.max(totXp, lT.xp, rT.xp); mp = Math.max(mp, lT.mp, rT.mp); }
  const relv = _charFromTotalXp(totXp);
  const abs = {};   // for older versions, see above
  abs[localDeviceId]  = { ua: _uaRaw(l), xp: lT.xp, gold: lT.gold, mp: lT.mp };
  abs[remoteDeviceId] = { ua: _uaRaw(r), xp: rT.xp, gold: rT.gold, mp: rT.mp };
  return { lvl: relv.lvl, xp: relv.xp, gold: +gold.toFixed(2), mp: mp, abs: abs };
}
function _charOver(winner, acc){ return acc ? Object.assign({}, winner, acc) : winner; }
// K3 (2026-09-11) habit period counters (prompt K3b). cUp/cDown live inside the task
// object and had no special handling, so mergeCollection's whole-object winner
// discarded one device's taps. They are NOT monotone: runCron zeroes them on the
// resetFreq boundary (app.js:2243) and deliberately does not bump updatedAt, so a plain
// base-delta goes NEGATIVE across a reset (base 10, both reset, A taps 6 / B taps 3 ->
// 10-4-7 = -1). effBase collapses to 0 when BOTH sides sit below base, which is the
// only shape a reset-on-both-devices can produce.
// 2026-09-18: did THIS side's cron zero the tallies since the base snapshot?
// app.js runCron stamps t.cResetOn with the local day stamp whenever it resets a
// habit's cUp/cDown. Comparing a side's stamp against the base's is robust to
// clock skew between devices, because each side is only ever compared with the
// shared ancestor.
function _counterDidReset(side, base){
  return (Number(side && side.cResetOn) || 0) > (Number(base && base.cResetOn) || 0);
}
// t.cAbs[deviceId] = {ua, cUp, cDown} is only written, like char.abs above.
// `lReset`/`rReset` are booleans, or NULL meaning "no reset markers available —
// use the legacy heuristic". See _accumCounters for when that applies.
function _accumCounter(bv, lv, rv, lReset, rReset){
  const b = Math.max(0, _num(bv)), l = Math.max(0, _num(lv)), r = Math.max(0, _num(rv));
  if(lReset == null || rReset == null){
    // Pre-2026-09-18 behaviour for records whose base carries no reset marker (data
    // written before this build, or before the first cron after upgrading): infer a
    // reset from "value below the base" on BOTH sides.
    if(l < b && r < b) return Math.max(l + r, l, r);   // both restarted from 0
    return Math.max(b + Math.max(0, l - b) + Math.max(0, r - b), l, r);
  }
  // F23: only one side has started the new period: its count is the new period's, and the taps
  // of the other side belong to the old one, whatever the order of the syncs.
  if(lReset !== rReset) return lReset ? l : r;
  // Both reset: both counts are new taps. Neither: `base` is already inside both values.
  //
  // The deltas are deliberately SIGNED. The old code clamped them with
  // Math.max(0, ...) and floored the result at Math.max(l, r), which meant a user
  // lowering a tally on the edit sheet could never propagate: base 10, local 8,
  // remote 10 came back as 10, and with both sides lowered it INFLATED (base 10,
  // local 8, remote 7 -> 15) because two ordinary decrements were misread as a
  // double cron reset. Only the final value is floored, at zero.
  return lReset ? l + r : Math.max(0, l + r - b);
}
function _accumCounters(b, l, r, winner, localDeviceId, remoteDeviceId){
  const has = k => (l && typeof l[k] === "number") || (r && typeof r[k] === "number");
  const hU = has("cUp"), hD = has("cDown");
  // Gated on FIELD PRESENCE, not on task `type` -- same precedent as F4's checklist
  // splice, so dailies/todos/rewards/tags/an.views are untouched.
  if(!hU && !hD) return winner;
  // Markers are only trustworthy once the BASE carries one. Without that anchor a
  // side's stamp would compare against 0 and every side would look like it had just
  // reset, so the very first merge after upgrading would sum both sides in full.
  const useMarkers = (Number(b && b.cResetOn) || 0) > 0;
  const lReset = useMarkers ? _counterDidReset(l, b) : null;
  const rReset = useMarkers ? _counterDidReset(r, b) : null;

  const patch = {};
  // F35 (2026-12-23): without a base both sides hold copies of the same count (a second device
  // set up from a backup, a lost base). The higher one is right, the sum doubles it.
  const count = k => b ? _accumCounter(b[k], l && l[k], r && r[k], lReset, rReset)
                       : Math.max(0, _num(l && l[k]), _num(r && r[k]));
  if(hU) patch.cUp = count("cUp");
  if(hD) patch.cDown = count("cDown");
  // Carry the newest reset stamp forward, or a merge whose winner happened to be the
  // side that had NOT reset would hand the next round a stale anchor.
  //
  // 2026-09-18 (round 2): drop a stamp that lies in THIS device's future before
  // taking the max -- the same rule mergedLastCron already applies to lastCron, and
  // for the same reason. cResetOn is a local day stamp merged with a plain max, so
  // one device with a wrong date pinned the shared marker at a day nobody can ever
  // exceed. _counterDidReset (side.cResetOn > base.cResetOn) was then false for every
  // subsequent genuine cron reset while useMarkers stayed true, so effL/effR kept
  // subtracting the stale pre-reset base and the result clamped to 0. Measured:
  // remote stamped 20270101, next real period local 3 + remote 2 came back as cUp 0.
  const _todayStamp = dayStampOf(Date.now());
  const _lRes = Number(l && l.cResetOn) || 0, _rRes = Number(r && r.cResetOn) || 0;
  const newest = Math.max(_lRes > _todayStamp ? 0 : _lRes, _rRes > _todayStamp ? 0 : _rRes);
  if(newest > 0) patch.cResetOn = newest;
  else if(Number(b && b.cResetOn) || 0) patch.cResetOn = Number(b.cResetOn) || 0;

  if(localDeviceId != null && remoteDeviceId != null && localDeviceId !== remoteDeviceId){
    const own = t => ({ ua: _uaRaw(t), cUp: Math.max(0, _num(t && t.cUp)), cDown: Math.max(0, _num(t && t.cDown)) });
    patch.cAbs = { [localDeviceId]: own(l), [remoteDeviceId]: own(r) };
  }
  return Object.assign({}, winner, patch);
}

// One row per LOCAL day for S.charHistory ({date:<ms>, lvl, xp, hp, ...}; S.history is always
// empty). A row is one observation: it wins or loses as a whole, never mixed from two rows.
// F36: the later row counts, because a death lowers level and XP. If only the other side changed
// the day since the base its row counts, or an app with the old rule (higher level) and this one
// would upload in turns. Not so for the own side: its older row comes from storage that fell back.
// A row missing on one side is no deletion; a malformed row is skipped.
function mergeDayArray(localArr, remoteArr, baseArr){
  const later = (a, b) => (a.date || 0) !== (b.date || 0) ? (a.date || 0) > (b.date || 0)
    : stableStringify(a) > stableStringify(b);
  const byDay = arr => {
    const days = new Map();
    (Array.isArray(arr) ? arr : []).forEach(x => {
      if(!x || typeof x !== "object") return;
      const day = dayStampOf(x.date || 0);
      if(!days.has(day) || later(x, days.get(day))) days.set(day, x);
    });
    return days;
  };
  const base = byDay(baseArr), out = byDay(localArr);
  byDay(remoteArr).forEach((r, day) => {
    const l = out.get(day), b = base.get(day);
    if(!l || (b && deepEqual(l, b)) || later(r, l)) out.set(day, r);
  });
  return [...out.values()].map(x => Object.assign({}, x)).sort((a, b) => (a.date || 0) - (b.date || 0));
}

// J1 finding 8 (2026-08-19): the flush now runs in a `finally`. If merge() threw
// between _skewDiagReset() and _skewDiagFlush(), _skewDiag stayed non-null -- and
// cleanDevices() is also reachable from syncSubset() and syncApply() OUTSIDE any merge
// round, so those calls then wrote into the orphaned object and were misattributed to a
// later round's flush. `finally`, never `catch`: the throw must still propagate
// untouched, because the caller's error handling must not change.
// The body lives in _mergeInner() rather than being wrapped in place purely to keep the
// diff reviewable -- indenting ~145 lines of arbitration code into a try block would
// bury the real change. merge() keeps its name, signature and registry entry.
function merge(base, local, remote, remoteSavedAt, localSavedAt, localDeviceId, remoteDeviceId){
  _skewDiagReset(); // one merge() call == one round; see _skewDiagNote
  try{
    return _mergeInner(base, local, remote, remoteSavedAt, localSavedAt, localDeviceId, remoteDeviceId);
  } finally {
    _skewDiagFlush(); // exactly one diagnostic entry per site per round, throw or not
  }
}
// F86, F90 (2026-12-23): one damaged row (null, no id) or a list that is none stopped the sync on every
// device for good. Such rows are skipped; what is no list counts as missing, never as empty.
function _rows(list, byId){
  return Array.isArray(list) ? list.filter(x => x && typeof x === "object" && (!byId || x.id != null)) : undefined;
}
function _soundState(st){
  st = Object.assign({}, st);
  ["tasks", "rewards", "tags", "devices"].forEach(k => { st[k] = _rows(st[k], true); });
  st.deletions = _rows(st.deletions);
  if(!Array.isArray(st.monthlyBackups)) st.monthlyBackups = undefined;
  st.an = Object.assign({}, st.an);
  ["views", "metrics"].forEach(k => { st.an[k] = _rows(st.an[k], true); });
  return st;
}
function _mergeInner(base, local, remote, remoteSavedAt, localSavedAt, localDeviceId, remoteDeviceId){
  base = _soundState(base);
  local = _soundState(local);
  remote = _soundState(remote);
  // A task whose checklist is no list: another copy of the task counts; without one it loses only the list.
  const whole = t => t.checklist == null || Array.isArray(t.checklist), sides = [base, local, remote];
  if(sides.some(st => !(st.tasks || []).every(whole))){
    const ids = new Set();
    sides.forEach(st => (st.tasks || []).forEach(t => { if(whole(t)) ids.add(t.id); }));
    sides.forEach(st => { st.tasks = (st.tasks || []).filter(t => whole(t) || !ids.has(t.id)).map(t => whole(t) ? t : Object.assign({}, t, { checklist: [] })); });
  }
  const baseAn = base.an || {}, localAn = local.an || {}, remoteAn = remote.an || {};

  // K1 (2026-09-11): a plain max here was the single widest data-loss path in the
  // engine. lastCron feeds normalizeDailyResets, which force-unchecks every daily
  // whose dayStampOf(doneAt) is BELOW it AND clears that daily's whole checklist.
  // max() never decreases, so one device with a wrong date (say 2027) pinned the
  // shared lastCron in the future permanently: from then on EVERY daily and EVERY
  // subtask tick on EVERY device unchecked itself on EVERY sync round, and the
  // poisoned value came straight back on the next pull. The same shape, one day
  // wide instead of years, is the cross-timezone case: a peer that has already
  // crossed local midnight wiped this device's still-current completion.
  //
  // Rule: a remote cron day that lies in THIS device's future carries no authority
  // over this device's own day boundary. Fall back to the local value; do not clamp
  // to "today", because that could silently raise a local lastCron that is legitimately
  // behind and make startDay() skip a real cron run (runCron early-returns on
  // S.lastCron === today). A device with its own bad clock still poisons only itself,
  // which is the most any peer can fix from the outside.
  const mergedLastCron = (function(){
    const l = local.lastCron || 0, r = remote.lastCron || 0;
    const today = dayStampOf(Date.now()); // pure read; NOT _hlcNow() -- see _skewDiagNote J1 finding 4
    const rEff = (r > today) ? l : r;     // implausible/ahead remote day -> no authority
    return l >= rEff ? l : rEff;          // dayStamp() is a lexically-sortable integer (YYYYMMDD-ish) -> plain max
  })();

  // Union all tombstones (base+local+remote), keeping the newest 'at' per id.
  // Passed into every id-keyed mergeCollection so deletion is tombstone-driven.
  const mergedDeletions = (function(){
    const acc = new Map();
    // Dropbox first: with the order of the own base two devices uploaded the same marks in turns, for ever.
    [].concat(remote.deletions||[], local.deletions||[], base.deletions||[]).forEach(d=>{
      if(!d || d.id==null) return;
      const at = Number(d.at)||0;
      const prev = acc.get(d.id);
      if(prev==null || at>prev) acc.set(d.id, at);
    });
    return acc; // Map(id -> at)
  })();
  // Tombstone GC: drop tombstones older than 180 days to bound deletions growth.
  // Accepted residual: a device offline >180d may resurrect a deleted entity.
  const TOMBSTONE_MAX_AGE_MS = 180 * 86400000;
  const _gcNow = Date.now();
  for(const [_id, _at] of mergedDeletions){
    if(_gcNow - Number(_at) > TOMBSTONE_MAX_AGE_MS) mergedDeletions.delete(_id);
  }
  const _tomb = mergedDeletions;

  const merged = {
    tasks: normalizeDailyResets(mergeCollection(base.tasks, local.tasks, remote.tasks, remoteSavedAt, localSavedAt, _tomb, remoteDeviceId), mergedLastCron), // F3 (2026-07-11): reset overlay keyed to merged lastCron
    rewards: mergeCollection(base.rewards, local.rewards, remote.rewards, remoteSavedAt, localSavedAt, _tomb, remoteDeviceId),
    tags: mergeCollection(base.tags, local.tags, remote.tags, remoteSavedAt, localSavedAt, _tomb, remoteDeviceId),
    devices: mergeDevices(base.devices, local.devices, remote.devices, localDeviceId, remoteDeviceId),
    an: {
      views: mergeCollection(baseAn.views, localAn.views, remoteAn.views, remoteSavedAt, localSavedAt, _tomb, remoteDeviceId),
      metrics: mergeCollection(baseAn.metrics, localAn.metrics, remoteAn.metrics, remoteSavedAt, localSavedAt, _tomb, remoteDeviceId)
    },
    pause: (function(){
      const baseP = base.pause || {}, localP = local.pause || {}, remoteP = remote.pause || {};
      const lAt = Number(localP.at) || 0, rAt = Number(remoteP.at) || 0;
      // F1 (2026-08-18): clamped copies for the WINNER choice only. Safe here because
      // the returned `at` below keeps Math.max(lAt, rAt) on the RAW values, so the field
      // is never deleted, and no consumer treats at === 0 as "never paused" -- they all
      // branch on the paused boolean or on pausedDays. Do not clamp the raw pair.
      const lAtc = _clampFuture(lAt), rAtc = _clampFuture(rAt);
      // F41: who changed it since the base decides, so a wrong clock cannot make both sides keep
      // their own value. But a later `at` of the other side wins (paused and back is a change too),
      // and a local state from before the base (storage fell back, see GUARD 3) changed nothing.
      // Without a base: the newer `at`; on a tie "paused", it costs no streak.
      const known = [baseP, localP, remoteP].every(p => typeof p.paused === 'boolean');
      const back = localSavedAt != null && (Number(baseP.at) || 0) >= Number(localSavedAt);
      const localWins = !back && localP.paused !== baseP.paused;
      const first = localWins ? localP : remoteP, other = localWins ? remoteP : localP;
      const later = !back && (Number(other.at) || 0) !== (Number(baseP.at) || 0) && _clampFuture(other.at) > _clampFuture(first.at);
      const paused = known ? (later ? other : first).paused
        : lAtc === rAtc ? !!(localP.paused || remoteP.paused) : !!(lAtc > rAtc ? localP : remoteP).paused;
      const _union = [].concat(baseP.pausedDays || [], localP.pausedDays || [], remoteP.pausedDays || [])
        .filter(v => typeof v === "number" && isFinite(v));
      const pausedDays = Array.from(new Set(_union)).sort((a, b) => a - b).slice(-7);
      return { paused: paused, pausedDays: pausedDays, at: Math.max(lAt, rAt) };
    })(),
    history: mergeDayArray(local.history, remote.history, base.history), // DEAD WORK: S.history is never populated by app.js (per-task history lives at t.history). Kept for schema compat; syncApply writes it back to S.history.
    charHistory: mergeDayArray(local.charHistory, remote.charHistory, base.charHistory),
    monthlyBackups: (function(){
      const l = local.monthlyBackups || [];
      const r = remote.monthlyBackups || [];
      return Array.from(new Set([...l, ...r])).sort();
    })(),
    lastCron: mergedLastCron,
    deletions: Array.from(mergedDeletions, ([id, at]) => ({id: id, at: at})),
    char: (function(){
      const b = base.char || {}, l = local.char || {}, r = remote.char || {};
      // F5 (2026-07-12) fresh-sync fix: a brand-new / just-"reset everything"
      // browser has an EMPTY sync base, so BOTH its default char and the real
      // remote char differ from base -> the both-changed branch below returned
      // local and clobbered the synced character back to level 1. (Tasks were
      // unaffected: they union by id via mergeCollection.) An UNTOUCHED default
      // character carries no real progress and must always yield to a real one.
      // K5 (2026-09-11) -- D14. This used to read: "death() keeps gold (>0) and elevated
      // maxHp (>50), so a died character is NOT 'untouched'." BOTH halves are false at
      // 2e346ac. maxHp has exactly two write sites, app.js:107 and app.js:1731, and both
      // write the literal 50 -- nothing raises it, so the maxHp conjunct below can never
      // be false. death() (app.js:1737-1742) never touches maxHp, and gold*0.75 of 0 is 0.
      // So a character that dies at lvl <= 2 holding no gold DOES read as untouched(),
      // and because untouched() is tested BEFORE the three-way merge its death is
      // discarded and the pre-death snapshot comes back. That is silent wrong behaviour
      // but NOT data loss -- the outcome restores progress rather than destroying it --
      // so it is tracked as MINOR, not fixed here. See
      // .omo/evidence/K5-sync-backlog/cycle-1-findings.md §1 (D14).
      // The maxHp conjunct is KEPT deliberately: it costs one term and becomes live again
      // the day maxHp is level-scaled (gainXp already owns the write site).
      // 2026-12-24: a fresh start that was pushed by force leaves a deletion mark for the character
      // it replaced. That one, and any older, is gone; one that was changed later still wins.
      const lU = _charUntouched(l), rU = _charUntouched(r);
      const gone = c => _tomb.has(CHAR_MARK) && _tomb.get(CHAR_MARK) >= (Number(c.updatedAt)||0);
      if(lU && !rU) return gone(r) ? l : r;   // local is fresh/reset; remote is a real character
      if(rU && !lU) return gone(l) ? r : l;   // symmetric: protect real local from a stale default
      // The class of the last rebirth holds, whichever side wins below: a device that did not know
      // of it yet, or an older version that dropped the mark, does not bring the old class back.
      const bornL = gone(l) ? 0 : _charReborn(l), bornR = gone(r) ? 0 : _charReborn(r);
      const last = bornL > bornR ? l : bornR > bornL ? r : null;
      const born = c => last && c !== last ? Object.assign({}, c, { cls: last.cls, reborn: last.reborn }) : c;
      const localChanged = !deepEqual(l, b);
      const remoteChanged = !deepEqual(r, b);
      if(!localChanged && !remoteChanged) return b;
      if(localChanged && !remoteChanged) return born(l);
      if(!localChanged && remoteChanged){
        // Site 4 of 4 -- DIAGNOSTIC ONLY, never clamp. This branch fires ONLY when local
        // made no edit at all, so there is no competing value: r.updatedAt belongs to
        // remote's only real edit. Clamping it to 0 fails the guard, returns the untouched
        // local char, and silently discards remote's real XP/gold/level/maxHp. The current
        // unclamped behaviour here is CORRECT. Skew protection here needs a different rule.
        _skewDiagNote('skewCharGuard', r && r.updatedAt, (r && r.id) || 'char');
        // GUARD (recency): accept remote char only if it is not OLDER than local.
        // F21 (2026-12-23): the unchanged local side is clamped, or a stamp from a clock that
        // was ahead throws away every later gain of the other devices. `r` stays raw.
        // A rebirth over there holds also when the clock here was ahead.
        return born((last === r || (Number(r.updatedAt)||0) >= _clampFuture(l.updatedAt)) ? r : l);
      }
      // K3 (2026-09-11) -- P10c / docs row 4.28. The arbitration below is UNCHANGED and
      // still decides which snapshot CARRIES the non-accumulating fields (name, face,
      // cls, hp, maxHp, updatedAt); all four of its guards still hold. _charAccumulate
      // then folds the ACCUMULATING quantities (total xp -> lvl+xp, gold, mp) in on top
      // of that winner via _charOver, so the loser's earnings are no longer discarded.
      // It returns null -- i.e. exact pre-K3 behaviour -- whenever its preconditions do
      // not hold (no base, non-canonical levels, missing device ids, no numeric delta).
      const _acc = _charAccumulate(b, l, r, localDeviceId, remoteDeviceId);
      if(!_acc && last) return last;   // nothing to add up: else the old level could win
      // F6 (2026-07-12): both sides are REAL characters edited since base — a
      // genuine conflict. char.updatedAt is reliably stamped per stat change
      // (app.js save() chokepoint via _charSig), so resolve by newest edit:
      // remote wins ONLY if strictly newer. On an exact updatedAt tie, use a
      // deterministic deviceId tiebreak (below) so two devices editing offline
      // with equal timestamps converge in ONE round instead of ping-ponging.
      // A future-skewed remote cannot win a tie (anti-skew bias preserved).
      // F1 (2026-08-18): clamped. This is the BOTH-changed branch, so each side carries a
      // real competing value and 0 only loses; an equal result falls through to the
      // deterministic deviceId tiebreak below. NOTE: the ONE-SIDED branch above
      // (!localChanged && remoteChanged) must stay UNCLAMPED -- there remote holds the
      // only real edit, so clamping it to 0 would discard remote's real XP/gold/level.
      // K4 (2026-09-11): clamp each side ONCE and reuse both results. _futureCeil() is
      // Date.now()-derived, so two separate _clampFuture calls on the same value can
      // disagree across a millisecond tick; the tiebreak gate below must compare exactly
      // the same pair this branch compared. No new clamp is introduced -- both operands
      // were already clamped here (F1, 2026-08-18); see the _uaRaw block comment above.
      const _lUa = _clampFuture(l.updatedAt), _rUa = _clampFuture(r.updatedAt);
      if(_rUa > _lUa){
        // T4: throttle conflictResolved to one per (kind, entityId) per round
        const _conflictKey1 = 'char:' + ((l&&l.id)||(r&&r.id));
        if(typeof logEvent === "function" && !_conflictLogThrottle.has(_conflictKey1)){
          _conflictLogThrottle.add(_conflictKey1);
          // F5: absolute device ids alongside the relative words. Computed inline rather
          // than hoisted, because syncDeviceId() persists a new id when none exists and
          // must stay inside the branch that actually emits.
          const _e1Ld = (localDeviceId != null) ? localDeviceId : ((typeof syncDeviceId === "function") ? syncDeviceId() : null);
          const _e1Rd = (remoteDeviceId != null) ? remoteDeviceId : null;
          logEvent({kind:'conflictResolved', taskType:'char', winner:'remote', loser:'local', winnerDev:_e1Rd, loserDev:_e1Ld, reason:'updatedAt recency', charId:(l&&l.id)||(r&&r.id), charTitle:(l&&l.name)||(r&&r.name), day: mergedLastCron||0});
        }
        return born(_charOver(r, _acc)); // K3: winner carries the scalars, _acc the earnings
      }
      // Deterministic tiebreak: the higher deviceId string wins, on BOTH sides,
      // so merge(b,L,R) and merge(b,R,L) pick the same winner (total order).
      const _ld = (localDeviceId != null) ? localDeviceId : syncDeviceId();
      const _rd = (remoteDeviceId != null) ? remoteDeviceId
        : (((remote.devices||[]).map(function(d){return d && d.id;})
             .filter(function(id){return id && id !== _ld;}))[0]) || null;
      // K4 (2026-09-11) -- docs row 4.33. The deviceId tiebreak must fire ONLY on an
      // EXACT clamped updatedAt tie, which is what the other three tiebreak sites in this
      // file already do (resolveDailyConflict, mergeCollection's non-daily arm,
      // mergeDevices). Without the `_lUa === _rUa` gate this site also fired when LOCAL was
      // strictly newer, so each device adopted the OTHER device's name/face/cls/hp/maxHp/id
      // and the pair swapped them on every sync round, forever. hp is the non-cosmetic one:
      // a device that took damage had its HP restored by a peer that did not.
      // With the gate, local-strictly-newer falls through to the local return below, which
      // is the correct mirror of the strictly-newer-remote branch above.
      if(_lUa === _rUa && _rd != null && _ld !== _rd){
        // T4: throttle conflictResolved to one per (kind, entityId) per round
        const _conflictKey2 = 'char:' + ((l&&l.id)||(r&&r.id));
        if(typeof logEvent === "function" && !_conflictLogThrottle.has(_conflictKey2)){
          _conflictLogThrottle.add(_conflictKey2);
          logEvent({kind:'conflictResolved', taskType:'char', winner:(_rd>_ld)?'remote':'local', loser:(_rd>_ld)?'local':'remote', winnerDev:(_rd>_ld)?_rd:_ld, loserDev:(_rd>_ld)?_ld:_rd, reason:'deviceId tiebreak', charId:(l&&l.id)||(r&&r.id), charTitle:(l&&l.name)||(r&&r.name), day: mergedLastCron||0});
        }
        return born(_charOver((_rd > _ld) ? r : l, _acc)); // K3: see the note above the F6 block
      }
      // T4: throttle conflictResolved to one per (kind, entityId) per round
      const _conflictKey3 = 'char:' + ((l&&l.id)||(r&&r.id));
      if(typeof logEvent === "function" && !_conflictLogThrottle.has(_conflictKey3)){
        _conflictLogThrottle.add(_conflictKey3);
        // F5: loserDev may be null here, and the renderer's || chain keeps the legacy
        // wording when it is.
        // K4 (2026-09-11): TWO distinct paths now reach this return, so name the real one.
        //   a) local is strictly newer  -> local wins on recency, same rule as the remote
        //      branch above. This is the path the K4 gate newly routes here.
        //   b) exact clamped tie with no usable remote device id -> the F2 local bias
        //      (C7's shape). _rd is null on this path only.
        logEvent({kind:'conflictResolved', taskType:'char', winner:'local', loser:'remote', winnerDev:_ld, loserDev:_rd, reason:(_lUa > _rUa) ? 'updatedAt recency' : 'unresolved tie, local kept', charId:(l&&l.id)||(r&&r.id), charTitle:(l&&l.name)||(r&&r.name), day: mergedLastCron||0});
      }
      // K3: _acc is null here whenever the tie is unresolved because remoteDeviceId was
      // missing (precondition 3), so this stays exactly the pre-K3 F2 bias.
      return born(_charOver(l, _acc)); // unresolved tie (no remote device id available) -> local (F2 bias)
    })()
  };
  return merged; // the flush is merge()'s finally -- see J1 finding 8 above
}

function wrap(subset){
  return { schema: 1, savedAt: Date.now(), deviceId: syncDeviceId(), state: subset };
}

// 2026-09-19 (round 3, item 2): ONE definition of the cross-tab sync lock.
// syncNow() took the 'questa-sync' Web Lock; the two force paths did not -- they
// only checked `_syncInFlight`, a per-tab variable no other tab can see. So a
// force push in tab A ran fully concurrently with tab B's ordinary sync, and B's
// conflict retry then re-merged and re-uploaded exactly the stale records the
// force push was invoked to remove. Route every remote-mutating round through
// this helper instead.
//
// Deadlock note: a caller's tail may fire syncNow() again, which requests the same
// lock. That is safe ONLY because the tail calls it fire-and-forget (it does not
// await or return it), so the locked chain settles and releases before the nested
// request is granted. Do not make any such tail call awaited.
function _withSyncLock(run){
  if(typeof navigator!=='undefined' && navigator.locks && typeof navigator.locks.request==='function'){
    return navigator.locks.request('questa-sync', {mode:'exclusive'}, run);
  }
  return Promise.resolve().then(run);
}

// ---- 3.5 syncNow() — the only orchestrator ---------------------------------
let _syncInFlight = null;
let _syncRerunQueued = false;
// T4: per-round throttle for conflictResolved logs (one per kind:entityId per sync round)
let _conflictLogThrottle = new Set();

function syncNow(){
  if(!navigator.onLine) return Promise.resolve();
  const cfg = syncCfg();
  if(!cfg.enabled || !cfg.refreshToken) return Promise.resolve();

  if(_syncInFlight){
    _syncRerunQueued = true;
    return _syncInFlight;
  }
  clearTimeout(_syncDebounceTimer); _syncDebounceTimer = null;   // F112: this round takes the edit along
  return _syncRun(() => {
    // T4: clear conflict log throttle at the start of each sync round
    _conflictLogThrottle.clear();
    return _syncNowAttempt(0);
  }, "", () => {
    // Only piggyback the auto-export check onto a sync that actually
    // succeeded — a failed sync's lastError would otherwise get clobbered
    // by an unrelated "auto backup failed" if the same underlying
    // connectivity problem hit both.
    if(syncCfg().lastError) return;
    _syncAfterRound();
  });
}
// One after the other: the game counts what the events brought, the backup takes the counted game.
// Never awaited by the round; a failure of one does not stop the next.
async function _syncAfterRound(){
  for(const step of [() => syncEventsSync(), () => _lanternRun("gameStep"),
      () => syncCfg().refreshToken && syncMaybeAutoExport()]){   // not after a disconnect in the round
    try{ await step(); }catch(e){ console.warn("after the sync round", e); }
  }
}
// ---- 3.52 The story game (lantern-store.js) ---------------------------------
// Its errors stay in its own notes and never touch lastError here.
const _lanternDbx = {
  download: path => dbxDownloadRaw(path),
  upload: (path, text, rev) => dbxUpload(path, text, rev),
  uploadText: (path, text) => dbxUploadText(path, text),
  isConflict: e => e instanceof ConflictError,
  errorText: e => _syncErrText(e)
};
// name: gameStep, gameForcePush or gameForcePull. One tab at a time.
async function _lanternRun(name){
  if(typeof LanternStore === "undefined") return;
  const run = async () => {
    if(syncCfg().gameUnlink) await _lanternUnlink();
    const cfg = syncCfg();
    if(cfg.enabled && cfg.refreshToken && !cfg.gameUnlink) await LanternStore[name](_lanternDbx);
  };
  if(typeof navigator !== "undefined" && navigator.locks && typeof navigator.locks.request === "function"){
    return navigator.locks.request("questa-lantern", {mode:"exclusive"}, run);
  }
  return run();
}
function _lanternMark(){ return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); }
// A game step that still runs then writes nothing more. The mark goes once the unlink is stored.
async function _lanternUnlink(){
  if(typeof LanternStore === "undefined") return;
  const mark = syncCfg().gameUnlink;
  const after = await LanternStore.unlink();
  if(after && after.status === "blocked") return;
  if(syncCfg().gameUnlink === mark) syncCfgSave({ gameUnlink: null });
}
function _lanternUnlinkNow(){ _lanternUnlink().catch(e => console.warn("lantern unlink", e)); }
// The one way to start a round in this tab: normal sync, force push and force pull.
// F7 (2026-12-23): _syncInFlight is set BEFORE the wait for the lock of all tabs. It used to be set
// after it: a force push started in between waited for the lock, and the lock for the force push.
// It is always cleared, also when the round or the lock request itself fails.
let _syncForceWaiting = 0;
// F104: a round that failed for a reason that passes (no network, Dropbox busy) is repeated by itself. It used
// to wait for the next edit or return to the app. While Dropbox asks to wait, only a tap on "Sync now" goes out.
let _syncRetryTimer = null, _syncRetryCount = 0, _syncNotBefore = 0;
function _syncRetryLater(e){
  if(!(e && (e.name === "TypeError" || e.name === "TimeoutError" || e.name === "AbortError" || e.status === 429 || e.status >= 500))) return;
  const asked = Number(e.retryAfterMs) || 0;
  if(asked) _syncNotBefore = Date.now() + asked;
  clearTimeout(_syncRetryTimer);
  _syncRetryTimer = setTimeout(() => { _syncNotBefore = 0; syncNow(); }, Math.max(asked, [30000, 120000, 600000][Math.min(_syncRetryCount++, 2)]));
}
function _syncAuto(){ return Date.now() < _syncNotBefore ? Promise.resolve() : syncNow(); }
function _syncRun(run, errPrefix, after){
  const login = syncCfg().refreshToken;
  _syncInFlight = _withSyncLock(run)
    .then(() => { _syncRetryCount = 0; }, e => {
      if(syncCfg().refreshToken !== login) return;   // F51: nothing to say about a login that is gone
      syncCfgSave({ lastError: errPrefix + _syncErrText(e) });
      if(!errPrefix) _syncRetryLater(e);   // a force action is not followed by a merge
    })
    .then(() => {
      _syncInFlight = null;
      try{ if(after) after(); }
      finally{
        if(typeof syncRefreshSettingsUI==="function") syncRefreshSettingsUI();
        try{ if(typeof onQuestaSyncRound==="function") onQuestaSyncRound(); }catch(e){}
        // Honour a sync queued meanwhile. A waiting force action goes first, its own end does this.
        if(_syncRerunQueued && !_syncForceWaiting){ _syncRerunQueued = false; syncNow(); }
      }
    });
  return _syncInFlight;
}
// F10 (2026-12-23): a force push or pull waits for the running round. It used to be dropped, and
// the running round then cleared the message about it.
async function _syncForce(what, run){
  _syncForceWaiting++;
  try{ while(_syncInFlight) await _syncInFlight.catch(() => {}); }
  finally{ _syncForceWaiting--; }
  if(typeof navigator!=="undefined" && navigator.onLine===false){
    syncCfgSave({ lastError: "offline — can't " + what + " right now" });
    if(typeof syncRefreshSettingsUI==="function") syncRefreshSettingsUI();
    return;
  }
  const cfg = syncCfg();
  if(!cfg.enabled || !cfg.refreshToken){ syncCfgSave({ lastError: what + " failed: not connected to Dropbox" }); return; }
  return _syncRun(run, what + " failed: ");
}

// The game follows only when the task part is done; run() then resolves true.
async function _syncForceWithGame(what, run, gameAction){
  let done = false;
  await _syncForce(what, async () => { done = await run() === true; });
  if(done) await _lanternRun(gameAction).catch(e => console.warn("lantern " + what, e));
}

// HLC receive ratchet: compute the max ordering timestamp across a state
// object so ratchetHlc (app.js) can pull the local clock forward.
// F9 (2026-12-23): a row stamped beyond the tolerance is skipped, it used to make ratchetHlc refuse
// the whole call. This device then never followed the clocks of the others again.
let _skewReported = false;
function _maxOrderingTs(st){
  if(!st) return 0;
  const limit = Date.now() + MAX_FUTURE_SKEW_MS, an = st.an || {};
  let mx = 0, ahead = 0;
  const see = v => { v = Number(v) || 0; if(v > limit) ahead = Math.max(ahead, v); else if(v > mx) mx = v; };
  [st.tasks, st.rewards, st.tags, st.devices, an.views, an.metrics].forEach(list => (_rows(list) || []).forEach(x => {
    see(x.updatedAt); (_rows(x.checklist) || []).forEach(c => see(c.touchedAt));
  }));
  (_rows(st.deletions) || []).forEach(d => see(d.at));
  see(st.char && st.char.updatedAt); see(st.pause && st.pause.at);
  if(ahead && !_skewReported){   // once per start, not in every round
    _skewReported = true;
    if(typeof logEvent === "function") logEvent({ kind: "clockSkew", remoteTs: ahead, localTs: Date.now() });
  }
  return mx;
}
// CR-KT-015: pictures go up BEFORE the state that names them, and before the state is READ:
// syncApply would overwrite what the user does during the upload (F50). A picture added
// meanwhile goes up in the next pass. A throw ends the round with nothing applied.
async function _syncPicturesFirst(){
  const done = new Set();
  while(typeof S !== "undefined" && await syncUploadPendingAttachments(S, done));
}
// Merges `remote` into this device and applies the result: the shared step of the first pass
// and of the conflict retry. Returns null when nothing was applied.
//
// F1 (2026-12-23): /state.json is one chain of revisions, so the last remote that was merged
// in is the common ancestor of all that follows. It becomes the base as soon as the result is
// applied, not only after the upload. With the old base a failed upload, a closed page or a
// conflict counted the gains of the other device again in the next round.
async function _syncMergeIn(remote, stored){
  let base = stored ? stored.base : null, baseIsRemote = false;
  // Written out before merge(), for the comparison and the new base.
  const remoteStr = remote ? JSON.stringify(remote.state) : null;
  // FIX 2026-07-12 (#5, Fraser-lite): if remote.rev matches the rev stored
  // with the base but the actual state differs, the base is poisoned/stale.
  // Discard it — degrades to 2-way keep-by-default (tombstones make safe).
  if(remote && stored && stored.lastRev && remote.rev === stored.lastRev){
    baseIsRemote = deepEqual(remote.state, base);
    if(!baseIsRemote) base = null;
  }
  await _syncPicturesFirst();
  // Phase B (2026-07-11 persistence-loss fix): captured from the live S
  // object (app.js global) BEFORE syncSubset() builds the whitelisted
  // upload payload -- syncSubset() never copies __savedAt, by design, so it
  // must be read here or not at all.
  // F63 (2026-12-23): merge's stale-local guard is for a state that fell back to before the last
  // applied one. After a later save it is a real edit. __seq tells, not a time: clocks get corrected.
  const live = (typeof S !== "undefined" && S) || {}, seq = Number(live.__seq) || 0;
  const localSavedAt = stored && stored.seq && seq >= stored.seq ? null : live.__savedAt || null;
  const local = syncSubset();
  if(remote && stored && stored.base){
    // The last upload came from here but its answer got lost: this state descends from it.
    // Not without a stored base: after a reset or on first contact this device does not.
    const own = remote.deviceId && remote.deviceId === syncDeviceId();
    // The same when this state has that revision in it already, but its base never got stored.
    if(own || (live.__baseRev && live.__baseRev === remote.rev)) base = remote.state;
    // Without a save since the stored base (or fallen back to before it) this state has nothing
    // that its own upload lacks, so the upload wins.
    if(own && remote.rev !== stored.lastRev && stored.seq && seq <= stored.seq) base = local;
  }
  const merged = remote ? merge(base, local, remote.state, remote.savedAt, localSavedAt, syncDeviceId(), remote.deviceId || null) : local;
  if(!merged || !Array.isArray(merged.tasks)){
    syncCfgSave({ lastError: "merge produced invalid state; sync aborted" });
    return null;
  }
  if(remote) S.__baseRev = remote.rev;   // stored together with the merged state
  // F40: another tab saved first and its state is now S. Start again from that one.
  if(!syncApply(merged)){ _syncRerunQueued = true; return null; }
  // FIX 2026-07-11: freeze ONE serialization of merged before any await.
  // This exact string is the single source for BOTH the upload body and the
  // base snapshot, so base ≡ uploaded remote content by construction.
  const m = { json: JSON.stringify(merged), rev: remote ? remote.rev : null, baseOk: true,
              same: !!remote && deepEqual(merged, JSON.parse(remoteStr)),
              seq: (typeof S !== "undefined" && S && S.__seq) || null };
  // Also when a base of an older version has no save number yet.
  if(remote && !(baseIsRemote && stored.seq)) m.baseOk = await syncBasePut(remoteStr, remote.rev, m.seq);
  return m;
}
// Dropbox already has exactly this state: note the time, no upload.
function _syncNothingToPush(m){
  if(!m.same) return false;
  syncCfgSave({ lastSyncAt: Date.now(), lastRev: m.rev,
                lastError: m.baseOk ? null : "base snapshot write failed — sync degraded" });
  return true;
}
async function _syncNowAttempt(transientRetryCount){
  try{
    const remote = await dbxDownload(STATE_PATH);
    if(remote && remote.state && typeof ratchetHlc==='function'){ ratchetHlc(_maxOrderingTs(remote.state)); }
    const stored = await syncBaseGet();
    const m = await _syncMergeIn(remote, stored);
    if(!m) return;
    if(!_syncNothingToPush(m)) await _pushWithConflictRetry(m.json, m.rev, 0, m.seq);
  }catch(e){
    if(e && e.status && (e.status === 429 || e.status >= 500) && transientRetryCount < SYNC_TRANSIENT_RETRY_DELAYS_MS.length){
      // 2026-09-19 (round 3, item 9): obey Retry-After when the server sends
      // one. The bare ladder retried at 1s/5s/25s, so a 300s Dropbox throttle
      // ate all three attempts inside 31s and surfaced as a plain failure. Wait
      // the longer of the two. If the server asks for longer than we are
      // willing to hold the questa-sync lock, stop now and say how long the
      // wait is, rather than spending the remaining attempts on an answer we
      // already know.
      const askedMs = Number(e.retryAfterMs) || 0;
      if(askedMs > SYNC_RETRY_AFTER_MAX_MS){
        throw new HttpError("Dropbox is rate limiting this app — try again in "
                            + Math.ceil(askedMs / 1000) + "s", e.status, askedMs);
      }
      const waitMs = Math.max(SYNC_TRANSIENT_RETRY_DELAYS_MS[transientRetryCount], askedMs);
      await new Promise(r => setTimeout(r, waitMs));
      return _syncNowAttempt(transientRetryCount + 1);
    }
    throw e;
  }
}

async function _pushWithConflictRetry(mergedJson, knownRev, attempt, seq){
  try{
    // mergedJson is a FROZEN string (fix 2026-07-11). The upload body wraps a
    // detached parse of it, and the base snapshot stores the string verbatim —
    // nothing the user does mid-upload can make the two diverge.
    const up = await dbxUpload(STATE_PATH, wrap(JSON.parse(mergedJson)), knownRev);
    const baseOk = await syncBasePut(mergedJson, up.rev || null, seq);
    syncCfgSave({ lastRev: up.rev || null, lastSyncAt: Date.now(),
                  lastError: baseOk ? null : "base snapshot write failed — sync degraded" });
  }catch(e){
    if(e instanceof ConflictError && attempt < SYNC_CONFLICT_RETRY_LIMIT){
      const fresh = await dbxDownload(STATE_PATH);
      // 2026-09-18 (round 2): ratchet BEFORE applying, exactly as _syncNowAttempt and
      // _syncForcePullAttempt do. This is the third site that imports a peer's rows
      // and their updatedAt stamps, and it was the only one not ratcheting: the next
      // local edit was then stamped BELOW the value just imported and lost the
      // following both-changed merge tiebreak -- the edit is discarded, silently.
      if(fresh && fresh.state && typeof ratchetHlc === 'function'){ try{ ratchetHlc(_maxOrderingTs(fresh.state)); }catch(e){} }
      const m = await _syncMergeIn(fresh, await syncBaseGet());
      if(!m || _syncNothingToPush(m)) return;
      return _pushWithConflictRetry(m.json, m.rev, attempt + 1, m.seq);
    }
    if(e instanceof ConflictError){
      syncCfgSave({ lastError: "sync conflict — retry later" });
      // Schedule a delayed retry so applied-but-unpushed state is bounded
      // in time instead of silent until next user action / visibility event.
      setTimeout(function(){ syncNow(); }, SYNC_CONFLICT_BACKOFF_MS);
      return;
    }
    throw e;
  }
}

// ---- 3.55 syncForcePush() — overwrite remote with THIS device's data ------
// Bypasses merge entirely: local state becomes the new remote baseline, full
// stop. Used to recover from "remote has stale/test data, a fresh real
// device should replace it" situations (see SYNC-USER-GUIDE.md). Destructive
// to whatever anyone else has on the remote that this device doesn't have —
// the Settings UI gates this behind a confirmation dialog and this function
// does NOT re-confirm, so any caller must have already confirmed with the
// user (see confirmForcePush() below, which is the only intended caller).
function syncForcePush(){ return _syncForceWithGame("force push", () => _syncForcePushAttempt(0), "gameForcePush"); }

async function _syncForcePushAttempt(attempt){
  let remote = null, damaged = false;
  try{ remote = await dbxDownload(STATE_PATH); }
  catch(e){ if(!e || e.message !== "remote corrupt") throw e; damaged = true; }   // F6: this is the way out of a damaged file
  const was = remote && remote.state;
  if(was && typeof ratchetHlc === "function") ratchetHlc(_maxOrderingTs(was));
  const sent = syncSubset(), local = _syncForcedState(was || {});
  let seq = S.__seq || null;
  await syncUploadPendingAttachments(local); // CR-KT-015: blobs before the state that names them
  let up;
  try{
    up = damaged ? await dbxUploadText(STATE_PATH, JSON.stringify(wrap(local))) : await dbxUpload(STATE_PATH, wrap(local), remote ? remote.rev : null);
  }catch(e){
    // Changed again since the download: the overwrite is still what was asked for.
    if(e instanceof ConflictError && attempt < SYNC_CONFLICT_RETRY_LIMIT) return _syncForcePushAttempt(attempt + 1);
    throw e;
  }
  const untouched = (S.__seq || null) === seq;
  _syncKeepForced(sent, local);
  save();
  if(untouched) seq = S.__seq || null;   // else S has more than the base, see F63 in _syncMergeIn
  // syncBasePut returns false when the write fails. The old base would bring back, at the next
  // merge, what was just pushed away, so it is told.
  const baseOk = await syncBasePut(local, up.rev || null, seq);
  syncCfgSave({ lastRev: up.rev || null, lastSyncAt: Date.now(),
                lastError: baseOk ? null : "base snapshot write failed — sync degraded" });
  return true;
}
// F73: a forced state has to hold. Other devices have newer stamps for what was pushed away, and their next
// ordinary sync brought it back. So what differs from Dropbox (`was`) counts as edited now, and what only
// Dropbox has as deleted now. An edit another device makes after this still wins.
// Returns the state to upload. S gets the stamps from _syncKeepForced once Dropbox has it: a push that
// failed must not take effect with a later sync. (Known limit: when only the answer of the upload got
// lost, the push counts as failed and may hold in part, until it is repeated.)
function _syncForcedState(was){
  const out = syncSubset(), wasAn = was.an || {}, gone = new Map(out.deletions.map(d => [d && d.id, d]));
  const mark = (id, min) => { const at = Math.max(now(), min || 0), d = gone.get(id); if(d) d.at = Math.max(at, Number(d.at) || 0); else { const n = { id, at }; gone.set(id, n); out.deletions.push(n); } };
  const list = (rows, old) => {
    const there = new Map((_rows(old) || []).map(x => [x.id, x])), here = new Set();
    rows.forEach(x => { here.add(x.id); if(!deepEqual(x, there.get(x.id))) x.updatedAt = now(); });
    there.forEach((x, id) => { if(id != null && !here.has(id)) mark(id); });
  };
  ["tasks", "rewards", "tags"].forEach(k => list(out[k], was[k]));
  ["views", "metrics"].forEach(k => list(out.an[k], wasAn[k]));
  const fresh = _charUntouched(out.char), changed = !deepEqual(out.char, was.char);
  // A fresh character yields to a real one in merge(), unless the real one is marked as deleted.
  // Its stamp can be ahead of the clock here (_charStamp in app.js), the mark must not be older.
  if(changed && was.char && fresh && !_charUntouched(was.char)) mark(CHAR_MARK, Number(was.char.updatedAt));
  // The other way round: a real character that is pushed must be newer than the mark of an earlier fresh start,
  // also when Dropbox has the same one already (from an older app version). now() can be behind the mark.
  const goneAt = Math.max(0, ...out.deletions.concat(_rows(was.deletions) || []).map(d => d && d.id === CHAR_MARK && Number(d.at) || 0));
  if(changed || (!fresh && goneAt && goneAt >= (Number(out.char.updatedAt) || 0))) out.char.updatedAt = Math.max(now(), goneAt + 1);
  // One from before the last rebirth counts as a newer one, or the other devices would keep that class.
  const born = _charReborn(was.char);
  if(changed && !fresh && born > _charReborn(out.char)) out.char.reborn = Math.max(Date.now(), born + 1);
  const p = was.pause || {};
  if(out.pause.paused !== !!p.paused || !deepEqual(out.pause.pausedDays, p.pausedDays || [])) out.pause.at = now();
  return out;
}
// Gives S the stamps of the uploaded state. `sent` is that state without them: what the user changed
// during the upload is not equal to it any more and keeps its own, newer stamp.
function _syncKeepForced(sent, forced){
  const mine = syncSubset(), an = (S.prefs && S.prefs.an) || {};
  const list = (live, rows, was, is) => {
    const a = new Map(was.map((x, i) => [x.id, i]));
    rows.forEach((x, i) => { const k = a.get(x.id); if(k !== undefined && deepEqual(x, was[k])) live[i].updatedAt = is[k].updatedAt; });
  };
  ["tasks", "rewards", "tags"].forEach(k => list(S[k] || [], mine[k], sent[k], forced[k]));
  ["views", "metrics"].forEach(k => list(an[k] || [], mine.an[k], sent.an[k], forced.an[k]));
  if(deepEqual(mine.char, sent.char)){
    S.char.updatedAt = forced.char.updatedAt;
    if(_charReborn(forced.char)) S.char.reborn = forced.char.reborn;
  }
  if(deepEqual(mine.pause, sent.pause) && forced.pause.at !== sent.pause.at) S.prefs.pausedAt = forced.pause.at;
  const marks = new Map(mine.deletions.map((d, i) => [d && d.id, i]));
  forced.deletions.forEach(d => {
    const i = marks.get(d && d.id);
    if(i === undefined) (S.deletions || (S.deletions = [])).push({ id: d.id, at: d.at });
    else if(d && d.at > (Number(S.deletions[i].at) || 0)) S.deletions[i].at = d.at;
  });
}

// ---- 3.56 syncForcePull() — overwrite THIS device with remote's data ------
// Mirror of syncForcePush(): bypasses merge entirely, remote becomes this
// device's new local state, full stop. Used for the opposite recovery case —
// this device is the one with stale/test/empty data, and a known-good copy
// already sits in Dropbox (e.g. pushed there by force push from another
// device). Same rule as force push: this function does NOT confirm with the
// user itself — see confirmForcePull() below, the only intended caller.
function syncForcePull(){ return _syncForceWithGame("force pull", () => _syncForcePullAttempt(), "gameForcePull"); }

async function _syncForcePullAttempt(){
  const remote = await dbxDownload(STATE_PATH);
  if(!remote){
    syncCfgSave({ lastError: "nothing in Dropbox yet to pull" });
    return;
  }
  if(!remote.state || !Array.isArray(remote.state.tasks)){
    syncCfgSave({ lastError: "remote corrupt — force pull aborted, local data untouched" });
    return;
  }
  // A copy of this device first (Settings, Restore Snapshot). Without one nothing is replaced.
  if(typeof writeSnapshot === 'function' && !(await writeSnapshot("full", "safety"))){
    syncCfgSave({ lastError: "the safety copy could not be saved — force pull aborted, local data untouched" });
    return;
  }
  // 2026-09-18: ratchet the HLC before applying, exactly as _syncNowAttempt does on
  // its pull. Force pull is the path most likely to import a peer's higher stamps
  // wholesale; without the ratchet the next local edit was stamped BELOW the value
  // it just imported and lost the following both-changed merge tiebreak.
  if(typeof ratchetHlc === 'function'){ try{ ratchetHlc(_maxOrderingTs(remote.state)); }catch(e){} }
  const state = _soundState(remote.state);   // a damaged row would stop the next start
  if(!syncApply(state)){             // local becomes remote's content, unconditionally
    syncCfgSave({ lastError: "another tab saved at the same moment — nothing was replaced, force pull again" });
    return;
  }
  // 2026-09-18: same discarded-boolean bug as force push above — a failed base write
  // left the OLD base in place, which then resurrects the data the force pull
  // deliberately discarded on the next ordinary merge.
  const baseOk = await syncBasePut(state, remote.rev, (typeof S !== "undefined" && S && S.__seq) || null);
  syncCfgSave({ lastRev: remote.rev || null, lastSyncAt: Date.now(),
                lastError: baseOk ? null : "base snapshot write failed — sync degraded" });
  // W6.15: a force pull only reconciled state, silently leaving the event
  // store behind -- same bug class as the clearAllEvents() gap just fixed on
  // the restore/import paths. Pull events too, bypassing both the rev cache
  // and the 60s throttle ({force:true}, added in W6.13) so this reconciles in
  // one shot. State reconciliation has already succeeded above, so a failure
  // here must not fail/roll back the force pull -- catch and diagnose only.
  if(typeof syncEventsPull === "function"){
    try{ await syncEventsPull({force:true}); }
    catch(e){
      if(typeof _qDiagPush === "function") _qDiagPush('forcePullEventsFailed', { error: (e && e.message) || String(e) });
    }
  }
  return true;
}

// ---- 3.8 Automatic Dropbox export backup -----------------------------------
// A SEPARATE feature from the state.json sync above: uploads a full backup
// (the same format Settings -> Export produces) to /questa-backups/ using a
// four-tier cycling system (4-hourly, daily, weekly, monthly). Each tier keeps
// its own slot cycle, filename prefix, and cadence, scoped per device.
//
// Backups ride the existing syncNow() opportunistic hook -- no new timers.
// On every successful sync, every due tier fires exactly once (own in-flight
// lock), writes its next slot to Dropbox, and rolls the oldest file off.
//
// Tier bookkeeping (lastTs, idx) lives in localStorage off the merge path.
// Tier selections live in S.prefs.autoBackupEnabled (sync-excluded prefs).
//
// Manual "Save to Dropbox" (exportSaveDropbox below) still writes to the
// legacy /export-backup.json path. lastExportTs is updated on any tier fire
// or manual export, so Settings' "Last export" reflects the most recent activity.
const EXPORT_BACKUP_PATH = "/export-backup.json";

async function dbxUploadText(path, text, _retriedAuth, _freshTok){
  const tok = _freshTok || await syncToken(); // item 11: see dbxDownload
  const res = await _dbxFetch("https://content.dropboxapi.com/2/files/upload", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + tok,
      "Content-Type": "application/octet-stream",
      "Dropbox-API-Arg": dbxArgHeader({
        path: path,
        mode: { ".tag": "overwrite" }, // fixed single file, always overwrite — no rev/conflict handling needed
        autorename: false,
        mute: true
      })
    },
    body: text
  });
  if(res.status === 401 && !_retriedAuth){
    return dbxUploadText(path, text, true, await syncToken(true));
  }
  if(!res.ok){
    let detail = "";
    try{ detail = (await res.text()).slice(0, 200); }catch(e){}
    throw new HttpError("Dropbox backup upload failed: " + res.status + (detail ? " " + detail : ""), res.status, _retryAfterMs(res));
  }
  return await res.json();
}

// ---- CR-KT-015: task image attachments (blobs live outside state.json) ----
// Full image /attachments/<sha>.jpg, thumbnail /attachments/<sha>_t.jpg. Content
// addressed, so a file never changes: upload with mode "add", and a path conflict
// means the file is already there = success. Deleting blobs is out of scope (D9).
const ATT_DIR = "/attachments";
function attBlobPaths(sha){ return [ATT_DIR + "/" + sha + ".jpg", ATT_DIR + "/" + sha + "_t.jpg"]; }

async function dbxUploadBlob(path, blob, _retriedAuth, _freshTok){
  const tok = _freshTok || await syncToken();
  const res = await _dbxFetch("https://content.dropboxapi.com/2/files/upload", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + tok,
      "Content-Type": "application/octet-stream",
      "Dropbox-API-Arg": dbxArgHeader({ path: path, mode: { ".tag": "add" }, autorename: false, mute: true })
    },
    body: blob
  });
  if(res.status === 401 && !_retriedAuth){
    return dbxUploadBlob(path, blob, true, await syncToken(true));
  }
  if(res.status === 409){
    let summary = "";
    try{ summary = String((((await res.json()) || {}).error_summary) || ""); }catch(e){}
    if(summary.indexOf("path/conflict") !== -1 || summary.indexOf("conflict") !== -1) return "exists";
    throw new HttpError("attachment upload failed: 409 " + summary.slice(0, 200), 409);
  }
  if(!res.ok){
    let detail = ""; try{ detail = (await res.text()).slice(0, 200); }catch(e){}
    throw new HttpError("attachment upload failed: " + res.status + (detail ? " " + detail : ""), res.status, _retryAfterMs(res));
  }
  return "ok";
}

// Binary download for one blob. null when the file is absent (not_found).
async function dbxDownloadBlob(path, _retriedAuth, _freshTok){
  const tok = _freshTok || await syncToken();
  const res = await _dbxFetch("https://content.dropboxapi.com/2/files/download", {
    method: "POST",
    headers: { "Authorization": "Bearer " + tok, "Dropbox-API-Arg": dbxArgHeader({ path: path }) }
  });
  if(res.status === 401 && !_retriedAuth){ return dbxDownloadBlob(path, true, await syncToken(true)); }
  if(res.status === 409){
    let summary = "";
    try{ summary = String((((await res.json()) || {}).error_summary) || ""); }catch(e){}
    if(!summary || summary.indexOf("not_found") !== -1) return null;
    throw new HttpError("attachment download failed: 409 " + summary.slice(0, 200), 409);
  }
  if(!res.ok){
    throw new HttpError("attachment download failed: " + res.status, res.status, _retryAfterMs(res));
  }
  return await res.blob();
}

// Upload every not-yet-uploaded blob that `state` names, BEFORE the state.json push
// (contract item 4: readers tolerate a missing blob, but the writer must not publish a
// sha before its bytes). Full image first, then thumbnail, per sha. Any failure other
// than "already there" throws, which aborts the round before the state upload.
// The blob store lives in app.js: attPendingForShas(shas) -> [{sha, kind, blob}] and
// attMarkUploaded(sha, kind).
// `done`: pictures already handled in this round; returns how many new ones the state named.
async function syncUploadPendingAttachments(state, done){
  if(typeof attPendingForShas !== "function") return 0;
  const shas = [];
  ((state && state.tasks) || []).forEach(function(t){
    (t && Array.isArray(t.attachments) ? t.attachments : []).forEach(function(a){
      if(a && typeof a.sha === "string" && /^[0-9a-f]{64}$/.test(a.sha) && shas.indexOf(a.sha) === -1 && !(done && done.has(a.sha))) shas.push(a.sha);
    });
  });
  if(!shas.length) return 0;
  // Another account is an empty folder. As on Android (queueForNewLink).
  const link = syncCfg();
  if(link.picturesDue && typeof attRequeueAll === "function"){
    try{ await attRequeueAll(); syncCfgSave({ picturesDue: false, picturesLink: link.accountId }); }catch(e){ /* stays due */ }
  }
  const items = await attPendingForShas(shas);
  for(const sha of shas){
    for(const kind of ["full", "thumb"]){
      const it = (items || []).find(function(x){ return x && x.sha === sha && x.kind === kind; });
      if(!it) continue;
      await dbxUploadBlob(attBlobPaths(sha)[kind === "thumb" ? 1 : 0], it.blob);
      if(typeof attMarkUploaded === "function") await attMarkUploaded(sha, kind);
    }
  }
  if(done) shas.forEach(function(x){ done.add(x); });
  return shas.length;
}

async function syncUploadBackupBlob(blob){
  const text = await blob.text();
  await dbxUploadText(EXPORT_BACKUP_PATH, text);
  if(typeof S !== "undefined"){
    S.prefs = S.prefs || {};
    S.prefs.lastExportTs = Date.now();
    if(typeof save === "function") save();
  }
}

// Manual "Save to Dropbox" button in the Export dialog (app.js's
// showExportChooser). Mirrors exportShare()/exportSaveDevice() there, but
// lives here since it needs the Dropbox upload machinery above.
function exportSaveDropbox(blob, filename, eventCount){
  if(typeof toast === "function") toast(tr("Uploading backup to Dropbox\u2026"));
  const still = typeof sheetStep === "function" ? sheetStep() : () => true;   // another sheet may be open by the end
  syncUploadBackupBlob(blob).then(() => {
    if(typeof checkExportStaleness === "function") checkExportStaleness();
    if(typeof toast === "function") toast(eventCount ? trn("Backup saved to Dropbox ({n} events)", "Backup saved to Dropbox ({n} events)", eventCount) : tr("Backup saved to Dropbox"));
    if(typeof logEvent === "function") logEvent({ kind: "export", taskTitle: "Export Data", notes: "Saved backup to Dropbox" });
    if(typeof closeSheet === "function" && still()) closeSheet();
  }).catch(e => {
    if(typeof toast === "function") toast(tr("Dropbox backup failed: {error}", {error: syncShownError(_syncErrText(e))}));
  });
}


// ---- 3.8a Cycling backup tier infrastructure ---------------------------------
// Tier bookkeeping lives in localStorage (off the sync/merge path).
const _BK_LOCAL_KEY = 'questa.autobackup.local';
// bkVersion 0 means "slot bookkeeping unknown" and is what makes _bkFire's lazy
// self-heal reachable (2026-09-18 round 2); _bkFire stamps 1 once it has listed
// Dropbox and recovered the real slot index.
const _BK_DEFAULT = {fourHour:{bkVersion:0,lastTs:0,idx:0}, daily:{bkVersion:0,lastTs:0,idx:0}, weekly:{bkVersion:0,lastTs:0,idx:0}, monthly:{bkVersion:0,lastTs:0,idx:0}};

let _bkUnsaved = null;   // what the storage refused, kept for this session: or every round uploads again

function bkLocalLoad(){
  try{
    const raw = _bkUnsaved || localStorage.getItem(_BK_LOCAL_KEY);
    if(!raw) return JSON.parse(JSON.stringify(_BK_DEFAULT));
    const obj = JSON.parse(raw);
    if(!obj || typeof obj !== 'object') return JSON.parse(JSON.stringify(_BK_DEFAULT));
    const out = JSON.parse(JSON.stringify(_BK_DEFAULT));
    for(const k of ['fourHour','daily','weekly','monthly']){
      if(obj[k] && typeof obj[k] === 'object'){
        // 2026-09-18 (round 2): default to 0, not 1. Normalising an absent field to 1
        // -- and seeding _BK_DEFAULT with 1 -- made `typeof !== 'number' || < 1` at
        // the self-heal below impossible to satisfy, so the branch was dead. A device
        // whose site data was evicted restarted the rotation at slot 0 and the dedup
        // step then deleted the NEWEST backups first, keeping the oldest.
        out[k].bkVersion = typeof obj[k].bkVersion === 'number' ? obj[k].bkVersion : 0;
        out[k].lastTs = typeof obj[k].lastTs === 'number' ? obj[k].lastTs : 0;
        out[k].idx = typeof obj[k].idx === 'number' ? obj[k].idx : 0;
      }
    }
    return out;
  }catch(e){ return JSON.parse(JSON.stringify(_BK_DEFAULT)); }
}
function bkLocalSave(data){
  const text = JSON.stringify(data);
  try{ localStorage.setItem(_BK_LOCAL_KEY, text); _bkUnsaved = null; }catch(e){ _bkUnsaved = text; }
  return !_bkUnsaved;
}

// ---- 3.8b Tier definitions ---------------------------------------------------
const BK_TIERS = {
  fourHour: {prefix:'4hour', count:10, cadenceMs:4*3600e3},
  daily:    {prefix:'daily', count:7},
  weekly:   {prefix:'weekly', count:4},
  monthly:  {prefix:'monthly', count:4}
};

// ---- 3.8c Filename / path helpers --------------------------------------------
function _bkDeviceShort(){ return syncDeviceId().slice(-6); }
function _bkStamp(ts){
  const d = new Date(ts);
  const p = n => String(n).padStart(2,'0');
  return '' + d.getFullYear() + p(d.getMonth()+1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
function _bkPath(tierKey, slot, ts){
  const tier = BK_TIERS[tierKey];
  return '/questa-backups/' + tier.prefix + '-' + _bkDeviceShort() + '-' + String(slot).padStart(2,'0') + '-' + _bkStamp(ts) + '.json';
}

// ---- 3.8d Dropbox listing + boundary calculation ----------------------------
async function _bkListTier(deviceShort, tierPrefix){
  try{
    const entries = await dbxListFolder('/questa-backups/');
    const re = new RegExp('^' + tierPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-' + deviceShort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-\\d+-');
    return entries.filter(e => e && e.name && re.test(e.name));
  }catch(e){ return []; }
}
function _bkNextBoundary(tierKey, lastTs){
  // 2026-07-29 FIX (plan: .kilo/plans/1785344033093-dropbox-cycling-backups-review.md P1).
  // The boundary MUST be derived from lastTs. The old body opened with
  // `const now = new Date();` and built every calendar boundary from it, so the
  // returned boundary was future-by-construction relative to the very instant the
  // caller compares it against (syncMaybeAutoExport, below) -- meaning
  // daily/weekly/monthly could NEVER fire, under any lastTs. Only fourHour worked.
  // lastTs === 0 (never fired) => 0, i.e. due immediately, seeding slot 0. The
  // alternative `lastTs || Date.now()` was considered and REJECTED: lastTs is
  // persisted in _bkFire the moment a tier fires, so lastTs===0 costs exactly one
  // seed upload, whereas that guard would withhold all backups from a freshly
  // enabled monthly tier for up to 31 days. Unit-tested in
  // tests/auto-backup-boundary.test.js (B1-B8).
  if(!BK_TIERS[tierKey]) return Infinity;
  if(!lastTs) return 0;
  const base = new Date(lastTs);
  if(tierKey === 'fourHour'){
    return lastTs + BK_TIERS.fourHour.cadenceMs;
  }
  if(tierKey === 'daily'){
    const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 0, 0, 0, 0);
    return next.getTime();
  }
  if(tierKey === 'weekly'){
    const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 0, 0, 0, 0);
    while(next.getDay() !== 1){ next.setDate(next.getDate() + 1); }
    return next.getTime();
  }
  if(tierKey === 'monthly'){
    return new Date(base.getFullYear(), base.getMonth() + 1, 1, 0, 0, 0, 0).getTime();
  }
  return Infinity;
}

// ---- 3.8e Per-tier in-flight guard ------------------------------------------
const _bkInFlight = new Set();

// ---- 3.8f _bkFire(tierKey, blob) -- upload + slot rotation -------------------
async function _bkFire(tierKey, blob){
  if(_bkInFlight.has(tierKey)) return;
  _bkInFlight.add(tierKey);
  try{
    const tier = BK_TIERS[tierKey];
    const deviceShort = _bkDeviceShort();
    const now = Date.now();
    const bk = bkLocalLoad();
    const tierState = bk[tierKey];

    // Lazy self-heal: if bkVersion missing or < 1, list Dropbox to discover existing slots
    if(typeof tierState.bkVersion !== 'number' || tierState.bkVersion < 1){
      try{
        const existing = await _bkListTier(deviceShort, tier.prefix);
        let maxSlot = -1;
        for(const ent of existing){
          const parts = ent.name.split('-');
          if(parts.length >= 3){
            const s = parseInt(parts[2], 10);
            if(!isNaN(s) && s > maxSlot) maxSlot = s;
          }
        }
        tierState.idx = (maxSlot + 1) % tier.count;
        // lastTs stays untouched: only a successful upload may mark the tier done
        tierState.bkVersion = 1;
        bkLocalSave(bk);
      }catch(e){
        tierState.bkVersion = 1;
      }
    }

    const slot = tierState.idx;
    const path = _bkPath(tierKey, slot, now);
    const text = await blob.text();
    await dbxUploadText(path, text);

    // Slot rotation
    const existing = await _bkListTier(deviceShort, tier.prefix);
    const slotMap = {};
    for(const ent of existing){
      const parts = ent.name.split('-');
      if(parts.length < 4) continue;
      const s = parseInt(parts[2], 10);
      if(isNaN(s)) continue;
      const stampStr = parts.slice(3).join('-').replace(/\.json$/, '');
      if(!slotMap[s]) slotMap[s] = [];
      slotMap[s].push({name: ent.name, stamp: stampStr, path: '/questa-backups/' + ent.name});
    }

    // Deduplicate: keep newest per slot
    // 2026-09-18 (round 2): "newest" was decided purely by string order on the
    // filename stamp, with nothing anchoring the survivor to the file this call just
    // wrote. After a clock correction backwards -- a rewind this repo already guards
    // for elsewhere (tests/cron-day-rewind.test.js) -- the hour-old file sorted
    // higher and the FRESH backup was deleted, while lastTs/idx still advanced and
    // the log said the upload succeeded. Pin the just-written path to the front.
    for(const s in slotMap){
      if(slotMap[s].length > 1){
        slotMap[s].sort((a, b) => b.stamp.localeCompare(a.stamp));
        const _justWritten = slotMap[s].findIndex(f => f.path === path);
        if(_justWritten > 0) slotMap[s].unshift(slotMap[s].splice(_justWritten, 1)[0]);
        for(let i = 1; i < slotMap[s].length; i++){
          try{ await dbxDelete(slotMap[s][i].path); }catch(e){ /* best-effort */ }
        }
        slotMap[s] = [slotMap[s][0]];
      }
    }

    // If distinct slots occupied > count, delete oldest-per-slot
    const occupiedSlots = Object.keys(slotMap).map(Number).sort((a,b) => a - b);
    if(occupiedSlots.length > tier.count){
      const slotOldest = occupiedSlots.map(s => ({
        slot: s,
        newestStamp: slotMap[s][0].stamp
      })).sort((a, b) => a.newestStamp.localeCompare(b.newestStamp));

      let toDelete = occupiedSlots.length - tier.count;
      for(const entry of slotOldest){
        if(toDelete <= 0) break;
        if(entry.slot === slot) continue;
        for(const file of slotMap[entry.slot]){
          try{ await dbxDelete(file.path); }catch(e){ /* best-effort */ }
        }
        delete slotMap[entry.slot];
        toDelete--;
      }
    }

    // Advance index and persist
    tierState.idx = (slot + 1) % tier.count;
    tierState.lastTs = now;
    const kept = bkLocalSave(bk);

    if(typeof S !== 'undefined'){
      S.prefs = S.prefs || {};
      S.prefs.lastExportTs = Date.now();
      if(typeof save === 'function') save();
    }

    if(typeof logEvent === 'function'){
      logEvent({kind:'export', taskTitle:'Auto Backup (' + tier.prefix + ')', notes:'Uploaded ' + path + ' to Dropbox'});
    }
    if(!kept){   // no failure, but the message has to stay
      syncCfgSave({lastBackupError: tierKey + ' backup was saved, but its time was not: the storage of this browser is full'});
      return null;
    }
    return true;
  }catch(e){
    // 2026-09-18 (round 2): own key. syncMaybeAutoExport is fired unawaited AFTER
    // _syncNowAttempt has already written lastError:null, so a backup failure used to
    // land on top of a fully successful sync and Settings reported a Dropbox error
    // against a lastSyncAt of seconds ago. The guard at the call site only blocked
    // the other direction. lastError belongs to the state-sync path alone.
    syncCfgSave({lastBackupError: tierKey + ' backup failed: ' + _syncErrText(e)});
    return false;
  }finally{
    _bkInFlight.delete(tierKey);
  }
}

// Opportunistic scheduler -- rides on syncNow()'s success path. Best-effort:
// any failure here must never break ordinary sync, hence the try/catch wrapping.
// A failure pauses the next attempt, or every edit would build the whole file again.
const _BK_RETRY_MS = 15 * 60000;
let _bkFailedAt = 0;
// A lastTs further ahead than this was written by a wrong clock and is ignored.
const _BK_CLOCK_SLACK_MS = 10 * 60000;

async function syncMaybeAutoExport(){
  // Two tabs writing the same slot delete each other's file, so only one may run.
  const locks = (typeof navigator !== 'undefined') ? navigator.locks : null;
  if(locks && typeof locks.request === 'function'){
    try{
      return await locks.request('questa-backup', {ifAvailable:true}, lock => lock ? _bkRunDue() : undefined);
    }catch(e){ return; }
  }
  return _bkRunDue();
}

async function _bkRunDue(){
  try{
    const login = syncCfg().refreshToken;
    if(typeof S === 'undefined' || !S.prefs) return;
    const enabled = S.prefs.autoBackupEnabled;
    if(!enabled || typeof enabled !== 'object') return;
    if(typeof buildBackupFile !== 'function') return;

    const tiers = ['fourHour','daily','weekly','monthly'];
    const due = [];
    const now = Date.now();
    if(now >= _bkFailedAt && now - _bkFailedAt < _BK_RETRY_MS) return;
    const bk = bkLocalLoad(); // read under the lock: another tab may just have fired

    for(const tierKey of tiers){
      if(!enabled[tierKey]) continue;
      const lastTs = bk[tierKey].lastTs > now + _BK_CLOCK_SLACK_MS ? 0 : bk[tierKey].lastTs;
      if(now >= _bkNextBoundary(tierKey, lastTs)){
        due.push(tierKey);
      }
    }
    if(due.length === 0) return;

    // strict: a backup without (all of) the history must not push a good one out
    const eventsArr = (typeof getEvents === 'function') ? await getEvents({strict:true}) : [];
    if(eventsArr == null){
      _bkFailedAt = now;
      syncCfgSave({lastBackupError: 'backup skipped: the history could not be read'});
      return;
    }
    const {blob} = await buildBackupFile(eventsArr);
    if(!blob || syncCfg().refreshToken !== login) return;   // disconnected meanwhile: nothing to say

    let allOk = true;
    for(const tierKey of due){
      const ok = await _bkFire(tierKey, blob);
      if(ok !== true) allOk = false;
      if(ok === false) _bkFailedAt = now;
    }
    // only here, so that one tier's success cannot hide another tier's error
    if(allOk && syncCfg().lastBackupError) syncCfgSave({lastBackupError: null});
  }catch(e){
    // never throw into the syncNow() chain, but say why there is no backup
    _bkFailedAt = Date.now();
    syncCfgSave({lastBackupError: 'backup failed: ' + _syncErrText(e)});
  }
}

// ---- 3.9 Event-log sync (plan: .omo/plans/2026-07-10-eventlog-sync.md) ----
const EVENTS_DIR = "/events";
const EVT_PULL_MIN_INTERVAL_MS = 60000; // list_folder at most once/min
// (2026-07-29 W6.13) Self-healing pull knobs -- see plan note above
// syncEventsPull() for the full rationale.
const EVT_FULL_SCAN_INTERVAL_MS = 7 * 24 * 3600000; // periodic rev-cache-ignoring re-scan
const EVT_BAD_REV_RETRY_MS = 15 * 60000;        // corrupt/failed payload retry backoff
const EVT_BAD_REVS_MAX = 200;                   // cap on cfg.evtBadRevs so it can't grow unbounded
const EVT_FILE_COUNTS_MAX = 240;                // cap on cfg.evtFileCounts (20y of months) so it can't grow unbounded

/* BEGIN_EVTSYNC_HELPERS */
// UTC month key for an event timestamp: 1467-style ms -> "YYYYMM".
function evtMonthKey(ts){
  const d = new Date(ts);
  return String(d.getUTCFullYear()).padStart(4,"0") + String(d.getUTCMonth()+1).padStart(2,"0");
}
// "YYYYMM" -> {from,to} ms, both inclusive (getEvents uses inclusive bounds).
function evtMonthRange(key){
  const y = parseInt(key.slice(0,4),10), m = parseInt(key.slice(4,6),10);
  return { from: Date.UTC(y, m-1, 1), to: Date.UTC(y, m, 1) - 1 };
}
// "<deviceId>-<YYYYMM>.json" -> {dev, month} | null. Greedy (.+) means the
// month is always the LAST 6-digit group — safe even if a deviceId contains
// digits or hyphens.
// (2026-07-29 W6.13) Deliberately does NOT match Dropbox's own conflict-copy
// naming, e.g. "mrl770yaq56gl-202607 (1).json" (confirmed present in prod
// Dropbox). A conflict copy is Dropbox's artifact of a write race on a file
// this same device-month OVERWRITES WHOLESALE on every push (see
// evtOwnMonthRecords/syncEventsPush) -- it is not an appended log, so a
// " (1)" copy is a stale full-month snapshot the writer already superseded.
// Ingesting it risks resurrecting events the writing device deliberately
// dropped from its own rebuilt file (e.g. after a local delete/edit). Such
// names already fall through to the 'unparsedName' diag path below rather
// than being silently dropped, which meets the visibility bar without
// resurrecting superseded history. Left unparsed on purpose; do not "fix"
// this without re-reading that reasoning.
function evtParseFileName(name){
  const m = /^(.+)-(\d{6})\.json$/.exec(name || "");
  return m ? { dev: m[1], month: m[2] } : null;
}
// Own not-yet-uploaded events: stamped, mine, real (not synthetic), not an
// unpublished import, newer than the watermark.
// (2026-07-29 W6.14) `imported` records (reparentEventsForImport(), app.js)
// are excluded the same way `synthetic` records always have been: re-
// uploading an imported record would publish ANOTHER device's history under
// THIS device's uid, permanently duplicating it with no uid-based dedup able
// to collapse the copies (the concrete harm this task exists to remove --
// see reparentEventsForImport()'s header comment in app.js). The exclusion
// is lifted ONLY when the record carries an explicit `republish: true`
// opt-in (see republishImportedEvents(), app.js). The `!e.synthetic` check
// below is UNCONDITIONAL and independent of `republish` -- a synthetic
// (reconstructed/backfilled) record can never become uploadable no matter
// what other flags it carries. Do not fold synthetic into the same
// republish-gated clause; it must stay a separate, unconditional term.
function evtUploadable(events, myDev, sinceTs){
  // 'lifecycle' is a local-only diagnostic kind (Phase C, 2026-07-11) and
  // must never be pushed to Dropbox -- it would spam every other device's
  // Activity Feed too (see app.js getEvents() for the read-side filter and
  // the matching fix note).
  return (events || []).filter(e => e && e.uid && e.dev === myDev && !e.synthetic
    && (!e.imported || e.republish)
    && e.kind !== "lifecycle" && typeof e.ts === "number" && e.ts > sinceTs);
}
// Full-month rebuild set for upload: same ownership rule (including the
// imported/republish gate above -- see evtUploadable() comment), no
// watermark, local IDB `id` stripped (meaningless on other devices).
function evtOwnMonthRecords(events, myDev){
  return (events || [])
    .filter(e => e && e.uid && e.dev === myDev && !e.synthetic && (!e.imported || e.republish) && e.kind !== "lifecycle" && typeof e.ts === "number")
    .map(e => { const r = Object.assign({}, e); delete r.id; return r; });
}
// Filter a downloaded file's records down to what should be inserted locally:
// stamped, not synthetic, not ours, inside the prune window, uid not already
// present (in IDB — caller passes the set — or earlier in this same batch).
// LOCKSTEP: this must produce the exact same string as app.js eventMergeSig().
// It is duplicated rather than called because the test sandbox loads sync.js on
// its own, with no app.js globals. tests/uid-collision.test.js extracts both and
// asserts they agree, so drift fails the suite instead of silently splitting the
// two dedup paths.
function evtIncomingSig(r){
  // LOCKSTEP with app.js eventMergeSig() — tests/uid-collision.test.js C9a pins
  // the two to be byte-identical. 2026-09-18 (round 2): widened together to carry
  // detail/subId/done, because the app emits two DISTINCT lifecycle records with
  // the same ts from one visibilitychange (flushState + the Tier-1 handler) and
  // the old five-field signature collapsed them into one.
  return [r.ts, r.kind, r.taskId || '', r.dir || 0, r.reps || 0,
          r.detail || '', r.subId || '', (r.done === undefined ? '' : (r.done ? 1 : 0))].join('|');
}
// LOCKSTEP: must match app.js eventUidDisambiguate(). Same reason as above.
function evtUidDisambiguate(uid, sig){
  let h = 0x811c9dc5;
  const s = String(sig);
  for(let i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return String(uid) + '~' + (h>>>0).toString(16);
}
function evtIncomingFilter(records, existingUidSet, myDev, nowMs, ageLimitMs){
  const out = []; const seen = new Map();
  // `existingUidSet` is a Set of uids (legacy callers) or a Map uid -> signature.
  // Only the Map form can tell a duplicate from a uid collision; without it the
  // old lossy uid-only behaviour is kept rather than guessed at.
  const uidSigs = (existingUidSet && typeof existingUidSet.get === 'function') ? existingUidSet : null;
  const existingSigs = uidSigs ? new Set(uidSigs.values()) : null;
  const seenSigs = new Set();
  (records || []).forEach(r => {
    if(!r || typeof r !== "object") return;
    if(!r.uid || typeof r.ts !== "number") return;
    if(r.synthetic) return;
    if(r.kind === "lifecycle") return; // defense-in-depth: reject even if an old build uploaded one
    if(r.dev === myDev) return;
    if(nowMs - r.ts > ageLimitMs) return;
    // Content-hash uids ('rep-...', minted by app.js eventUidOf() when an import
    // is re-parented) are the ONLY uids that can change for one logical event:
    // the digest was widened from 32 to 64 bits on 2026-09-18, and a re-import
    // on the new build re-mints them. Dedupe those by signature so the same tap
    // does not land twice under two uid schemes. Real taps carry a random
    // syncEventUid() and are deliberately left to uid-only dedup -- a signature
    // net there could drop two genuinely distinct remote taps that happen to
    // share (ts, kind, taskId, dir, reps).
    const isRep = String(r.uid).slice(0, 4) === 'rep-';
    const sig = uidSigs ? evtIncomingSig(r) : null;
    if(isRep && existingSigs && (existingSigs.has(sig) || seenSigs.has(sig))) return;
    let uid = r.uid;
    if(existingUidSet.has(uid) || seen.has(uid)){
      const knownSig = existingUidSet.has(uid)
        ? (uidSigs ? uidSigs.get(uid) : null)
        : seen.get(uid);
      // Equal signature => genuinely the same event, already stored. Unequal =>
      // a uid COLLISION: before 2026-09-18 this line dropped the losing event
      // permanently, with nothing downstream to recover it.
      if(!uidSigs || knownSig === sig) return;
      uid = evtUidDisambiguate(uid, sig);
      if(existingUidSet.has(uid) || seen.has(uid)) return;
    }
    seen.set(uid, sig);
    if(sig !== null) seenSigs.add(sig);
    const rec = Object.assign({}, r); delete rec.id;
    if(uid !== r.uid) rec.uid = uid;
    out.push(rec);
  });
  return out;
}
// Is this whole month older than the prune window? (Compared against month END.)
function evtMonthOlderThan(monthKey, nowMs, ageLimitMs){
  return (nowMs - evtMonthRange(monthKey).to) > ageLimitMs;
}
// T1: uidHash - stable digest of sorted uid list for shrink-guard comparison
async function uidHash(recs){
  const uids = (recs || []).map(e => e.uid).filter(Boolean).sort();
  if(typeof crypto !== "undefined" && crypto.subtle && crypto.subtle.digest){
    try{
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uids.join(",")));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
    }catch(e){ /* fall through */ }
  }
  // Fallback: simple hash when crypto unavailable
  let h = 0;
  for(let i = 0; i < uids.join(",").length; i++){
    h = ((h << 5) - h) + uids.join(",").charCodeAt(i);
    h |= 0;
  }
  return "fallback-" + Math.abs(h).toString(16).padStart(8, "0");
}
// T1: uidsAreSuperset - check if local uids contain all known uids
// `localHash` is the caller's ALREADY-AWAITED uidHash(localRecs) — see the note on
// the hash branch below for why the caller computes it and this stays synchronous.
function uidsAreSuperset(localRecs, knownHash, knownUids, localHash){
  const localUids = new Set((localRecs || []).map(e => e.uid).filter(Boolean));
  // If we have the known uids stored, use them directly.
  // F8 (2026-08-18): uids persist as an ARRAY, not a Set — a Set becomes {} through
  // JSON.stringify, so .size was undefined after every reload and this fast path was
  // silently skipped forever. Arrays are still iterable by the for-of below.
  if(knownUids && knownUids.length){
    for(const u of knownUids){
      if(!localUids.has(u)) return false;
    }
    return true;
  }
  // Otherwise compare hashes (less precise but works for exact match).
  //
  // ROUND-1 FINDING 10 (fixed 2026-09-19). This line used to read
  // `const localHash = uidHash(localRecs);` — with no `await`, against an `async`
  // function. So it compared a PROMISE to a string and was false for every input
  // that has ever existed. The branch erred safe (a false "not a superset" only
  // BLOCKS a push), which is why it survived two review rounds, but the guard it
  // was meant to be simply did not exist: a month whose stored entry predates F8
  // and so carries no `uids` had nothing at all to prove its local set complete.
  //
  // The hash is passed IN rather than awaited here, on purpose:
  //   * making this function `async` would return a Promise, and a caller that
  //     forgot the `await` would get a TRUTHY value — `!isSuperset` false — which
  //     UNBLOCKS a shrinking push. That is the direction that loses remote data.
  //     A caller that forgets this ARGUMENT gets `undefined === knownHash`, i.e.
  //     false, i.e. the old safe answer. The failure modes are not symmetric.
  //   * syncEventsPush already awaits exactly this digest one line above the call,
  //     for the diagnostic record, so computing it here was also duplicated work.
  if(typeof localHash !== "string" || typeof knownHash !== "string") return false;
  // uidHash() degrades to a 32-BIT string hash when crypto.subtle is absent (plain
  // HTTP). Two different uid lists collide in 32 bits far too easily, and the only
  // thing a TRUE here buys is permission to overwrite a fuller remote file. Refuse
  // it: that leaves a crypto-less device exactly where it already was — blocked,
  // safe — instead of betting the event log on 32 bits. Compare BOTH sides, since
  // the two hashes are minted on different devices.
  if(localHash.slice(0, 9) === "fallback-" || knownHash.slice(0, 9) === "fallback-") return false;
  return localHash === knownHash;
}
/* END_EVTSYNC_HELPERS */

// Raw download: like dbxDownload but returns {text, rev} with NO wrapper
// validation (event files are bare arrays, not {schema,state} wrappers).
// null on 409 (file/folder absent).
async function dbxDownloadRaw(path, _retriedAuth, _freshTok){
  const tok = _freshTok || await syncToken(); // item 11: see dbxDownload
  const res = await _dbxFetch("https://content.dropboxapi.com/2/files/download", {
    method: "POST",
    headers: { "Authorization": "Bearer " + tok, "Dropbox-API-Arg": dbxArgHeader({ path: path }) }
  });
  if(res.status === 401 && !_retriedAuth){ return dbxDownloadRaw(path, true, await syncToken(true)); }
  if(res.status === 409){
    let summary = "";
    try{ summary = String((((await res.json()) || {}).error_summary) || ""); }catch(e){}
    if(!summary || summary.indexOf("not_found") !== -1) return null;
    throw new HttpError("download failed: 409 " + summary.slice(0, 200), 409);
  }
  if(!res.ok){
    let detail = ""; try{ detail = (await res.text()).slice(0, 200); }catch(e){}
    throw new HttpError("download failed: " + res.status + (detail ? " " + detail : ""), res.status, _retryAfterMs(res));
  }
  const metaHeader = res.headers.get("dropbox-api-result");
  let meta = {}; try{ meta = metaHeader ? JSON.parse(metaHeader) : {}; }catch(e){}
  return { text: await res.text(), rev: meta.rev || null };
}

// List files in a folder, following pagination. [] if the folder doesn't exist.
async function dbxListFolder(path, _retriedAuth, _freshTok){
  const tok = _freshTok || await syncToken(); // item 11: see dbxDownload
  let entries = [];
  let url = "https://api.dropboxapi.com/2/files/list_folder";
  let body = { path: path, recursive: false, limit: 2000 };
  for(;;){
    const res = await _dbxFetch(url, {
      method: "POST",
      headers: { "Authorization": "Bearer " + tok, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if(res.status === 401 && !_retriedAuth){ return dbxListFolder(path, true, await syncToken(true)); }
    if(res.status === 409){
      let summary = "";
      try{ summary = String((((await res.json()) || {}).error_summary) || ""); }catch(e){}
      if(!summary || summary.indexOf("not_found") !== -1) return []; // no events uploaded yet
      throw new HttpError("list failed: 409 " + summary.slice(0, 200), 409);
    }
    if(!res.ok){
      let detail = ""; try{ detail = (await res.text()).slice(0, 200); }catch(e){}
      throw new HttpError("list failed: " + res.status + (detail ? " " + detail : ""), res.status, _retryAfterMs(res));
    }
    const data = await res.json();
    entries = entries.concat((data.entries || []).filter(e => e[".tag"] === "file"));
    if(!data.has_more) return entries;
    url = "https://api.dropboxapi.com/2/files/list_folder/continue";
    body = { cursor: data.cursor };
  }
}

// 2026-09-18: resolves {added, ok}. It used to resolve the same `added` count from
// oncomplete, onerror AND onabort, and `added` counted store.add() CALLS, not
// committed writes. So a transaction aborted by a quota error was reported to the
// caller as a full success — syncEventsPull logged evtPullOk{inserted:N} and cached
// that file's rev, which pins the file out of every subsequent pull until its writer
// changes it or the weekly full scan comes round. A whole month of another device's
// history could sit invisible for a week behind a diagnostic saying it landed.
// `ok:false` now routes the file into the existing badRevs retry path instead.
function evtInsertNew(records){
  if(!records || !records.length) return Promise.resolve({ added: 0, ok: true });
  if(typeof idbOpen !== "function" || typeof EVENTS_STORE === "undefined") return Promise.resolve({ added: 0, ok: false });
  return idbOpen().then(db => new Promise((resolve) => {
    let added = 0, tx;
    try{ tx = db.transaction(EVENTS_STORE, "readwrite"); }catch(e){ resolve({ added: 0, ok: false }); return; }
    const store = tx.objectStore(EVENTS_STORE), uids = store.index("uid");
    // F57: asked again inside the write: a second tab or a Force pull may have stored them since the check.
    records.forEach(r => { const q = uids.getKey(r.uid); q.onsuccess = () => { if(q.result === undefined){ store.add(r); added++; } }; });
    tx.oncomplete = () => resolve({ added: added, ok: true });
    tx.onerror = () => resolve({ added: 0, ok: false });
    tx.onabort = () => resolve({ added: 0, ok: false });
  })).catch(() => ({ added: 0, ok: false }));
}

// Upload own new events, rebuilding each touched month's file in full and
// overwriting it (single writer — no rev handshake needed; reuses
// dbxUploadText, which uploads mode:overwrite).
async function syncEventsPush(opts){
  if(typeof getEvents !== "function") return;
  const myDev = syncDeviceId();
  const cfg = syncCfg();
  // F84: marks written while the clock was ahead are not believed; else nothing goes up until that date.
  const ahead = t => t > Date.now() + MAX_FUTURE_SKEW_MS;
  const since = ahead(cfg.evtLastUploadTs) ? 0 : (cfg.evtLastUploadTs || 0);
  const fullPushDue = !!cfg.evtFullPushAt && ((Date.now() - cfg.evtFullPushAt) > 86400000 || ahead(cfg.evtFullPushAt));
  const forceFullPush = !!(opts && opts.forceFullPush);
  const forcePush = !!(opts && opts.force); // T1: force-push override for shrink guard
  // 24h full re-push: ignore watermark if due
  let effectiveSince = since;
  if(forceFullPush){
    effectiveSince = 0;
  } else if(fullPushDue){
    effectiveSince = 0;
  }
  // diagnostics sync cross-device for remote debugging; the Activity Feed
  // still filters them at render via getEvents' default (app.js).
  // strict: an unreadable log must end in an error, not in "nothing to send"
  const rows = await getEvents({ from: effectiveSince + 1, includeDiag: true, strict: true });
  if(rows == null) throw new Error("event log could not be read");
  const fresh = evtUploadable(rows, myDev, effectiveSince);
  if(!fresh.length){
    // 2026-09-18 (round 2): still start the full-push clock. evtFullPushAt defaults
    // to 0, which is falsy, so the `cfg.evtFullPushAt && …` gate above can never
    // become true until something writes it — and the only writer is the syncCfgSave
    // at the end of this function, which this early return skips. So the periodic
    // re-push, the one mechanism that recovers own events sitting BELOW the
    // watermark (a restored backup re-inserts them with their original ts), never
    // started on exactly the idle device it was written for. The pull side already
    // bootstraps evtFullScanAt unconditionally; mirror that.
    if(!cfg.evtFullPushAt) syncCfgSave({ evtFullPushAt: Date.now() });
    return;
  }
  const months = [...new Set(fresh.map(e => evtMonthKey(e.ts)))].sort();
  let maxTs = since; // only advance the real watermark, not the full-push scan
  let anyBlocked = false;
  const fileCounts = Object.assign({}, cfg.evtFileCounts || {});
  const pushBlocked = Object.assign({}, cfg.evtPushBlocked || {});
  const ageLimit = (typeof EVENT_AGE_LIMIT_MS !== "undefined") ? EVENT_AGE_LIMIT_MS : 18 * 30 * 86400000;
  for(const mk of months){
    if(evtMonthOlderThan(mk, Date.now(), ageLimit)) continue;   // no device reads that file any more
    const r = evtMonthRange(mk);
    if(r.from > Date.now() + MAX_FUTURE_SKEW_MS) continue;      // from a wrong clock: goes up when its month begins, not in every round
    // diagnostics sync cross-device for remote debugging (see note above).
    // strict: part of a month would overwrite the full file in Dropbox
    const monthRows = await getEvents({ from: r.from, to: r.to, includeDiag: true, strict: true });
    if(monthRows == null) throw new Error("event log could not be read");
    let recs = evtOwnMonthRecords(monthRows, myDev);
    if(!recs.length) continue;
    const fname = myDev + "-" + mk + ".json";
    const known = fileCounts[fname];
    // F68: events this device uploaded once are gone here. An upload would delete them in Dropbox too,
    // so they come back from there first. With force always: the file is the only one who knows.
    let complete = false;
    const other = !!(known && known.other);   // not the file these counts are of, see syncEventsPull
    if(forcePush || other || (_evtLost(known, recs) && r.from >= Date.now() - ageLimit)){
      complete = await _evtRestoreOwn(fname, recs, myDev, ageLimit, forcePush);
      if(other && !complete && !forcePush){   // it could not be read: not overwritten blindly
        anyBlocked = true; pushBlocked[fname] = { at: Date.now(), local: recs.length, known: known.count };
        continue;
      }
      if(complete){
        const all = await getEvents({ from: r.from, to: r.to, includeDiag: true, strict: true });
        if(all == null) throw new Error("event log could not be read");
        recs = evtOwnMonthRecords(all, myDev);
      }
    }
    // T1: Shrink guard - check if local set is smaller than known remote
    if(known != null && !forcePush && !complete){
      const localCount = recs.length;
      const knownCount = known.count;
      const localHash = await uidHash(recs);
      // The 4th argument is round-1 finding 10: uidsAreSuperset() used to compute
      // this digest itself and forget to await it, so its hash branch was dead.
      // It is handed the awaited value instead of being made async — see the
      // comment at the function for why that direction is the safe one.
      const isSuperset = uidsAreSuperset(recs, known.hash, known.uids, localHash);
      // Check if shrink is legitimate (age pruning)
      let isLegitimateShrink = false;
      if(localCount < knownCount){
        // F3 (2026-08-18): ask "could the records that disappeared have legitimately
        // aged out?", not "is the NEWEST remaining record stale?". The old test
        // (now - localMaxTs > ageLimit) blocked a month straddling the cutoff FOREVER.
        // Two conditions, both computable here with zero extra Dropbox calls:
        //   (a) nothing prunable remains locally — exactly what a completed prune leaves;
        //   (b) the cutoff has swept into this month, so it genuinely held prunable records.
        // Deliberately a heuristic: it cannot distinguish "aged out" from "real loss
        // coinciding with an aging month". A precise rule would need a per-month download
        // every round; judged not worth it against a permanent silent stall.
        // recs is non-empty here (the !recs.length continue above), so Math.min is finite.
        const now = Date.now();
        const cutoff = now - ageLimit;
        const localMinTs = Math.min(...recs.map(e => e.ts));
        if(localMinTs >= cutoff && r.from < cutoff){
          isLegitimateShrink = true;
        }
      }
      if(localCount < knownCount && !isSuperset && !isLegitimateShrink){
        // BLOCK the push
        anyBlocked = true;
        if(typeof _qDiagPush === "function"){
          _qDiagPush('evtPushShrinkBlocked', { 
            file: fname, 
            local: localCount, 
            known: knownCount, 
            localHash: localHash, 
            knownHash: known.hash 
          });
        }
        pushBlocked[fname] = { at: Date.now(), local: localCount, known: knownCount };
        continue; // skip this month, don't upload
      }
    }
    // F115: the file in Dropbox has exactly these events. The hash of last resort is too short to trust.
    const newHash = await uidHash(recs);
    recs.forEach(e => { if(e.ts > maxTs) maxTs = e.ts; });
    if(!forcePush && known && !known.other && known.hash === newHash && String(newHash).indexOf("fallback-") !== 0){ delete pushBlocked[fname]; continue; }
    // Upload the month
    const up = await dbxUploadText(EVENTS_DIR + "/" + fname, JSON.stringify(recs));
    // Update the file counts with new count and hash
    // F8 (2026-08-18): a plain ARRAY, never a Set — this is persisted through
    // JSON.stringify by syncCfgSave(), and JSON.stringify(new Set([...])) yields {}.
    const newUids = recs.map(e => e.uid).filter(Boolean);
    fileCounts[fname] = { count: recs.length, hash: newHash, uids: newUids, rev: (up && up.rev) || undefined };
    // Clear any previous block for this file
    delete pushBlocked[fname];
  }
  // Clamp the watermark to prevent future-skew pinning (P1/P2)
  const now = Date.now();
  const clampedMaxTs = Math.min(maxTs, now + MAX_FUTURE_SKEW_MS);
  // Never write a watermark greater than now
  const finalMaxTs = Math.min(clampedMaxTs, now);
  // 2026-09-19 (round 3, item 3): BOUND evtFileCounts. Each entry holds a full
  // uid ARRAY for one device-month and nothing ever removed one -- the
  // `if(!recs.length) continue;` above runs BEFORE the write, so a month whose
  // records have all aged out is skipped, never cleaned. At ~1500 events/month
  // that is ~48 KB/month forever; after a few years `questa.sync.v1` exceeds the
  // localStorage budget, syncCfgSave() swallows the quota error and returns as if
  // it succeeded, and from then on the watermark never advances and every sync
  // re-lists and re-downloads everything -- silently. badRevs next to it is
  // already capped for exactly this reason; mirror that.
  //
  // Rule 1a (primary): drop a month that ended before the age cutoff. Every record
  // it described has been pruned locally (app.js pruneEvents), and the PULL side
  // refuses that same month as 'tooOld' at the byte-identical boundary
  // (evtMonthOlderThan: `(now - range.to) > ageLimit`), so no device will ever read
  // that file again. `known` for it can only produce a false shrink block.
  // Rule 1b: drop a month that has not STARTED yet, beyond the same 120s skew the
  // watermark clamp already allows. There is no such thing as a legitimate record
  // of "the file I uploaded for next year" -- those entries only appear from a
  // badly wrong clock, and left in place they were the one input that could push
  // the object past the cap, which then evicted by month name and threw away the
  // CURRENT month's guard (the only one that matters) before any of them.
  // Rule 2 (backstop): hard-cap the count, oldest month first. With 1a and 1b in
  // front of it this should now be unreachable -- at most ~19 months can survive
  // them -- so treat it firing as a bug signal, not as normal operation. Kept
  // because an unbounded object here is exactly the failure this whole block fixes.
  const fcCutoff = now - ageLimit;
  const fcFutureLimit = now + MAX_FUTURE_SKEW_MS;
  for(const fn of Object.keys(fileCounts)){
    const parsed = evtParseFileName(fn);
    if(!parsed){ delete fileCounts[fn]; continue; }
    const mr = evtMonthRange(parsed.month);
    if(mr.to < fcCutoff){ delete fileCounts[fn]; continue; }        // 1a: aged out
    if(mr.from > fcFutureLimit){ delete fileCounts[fn]; continue; } // 1b: not started
  }
  for(const fn of Object.keys(pushBlocked)){   // the same for blocked months, or they are counted for ever
    const parsed = evtParseFileName(fn), mr = parsed && evtMonthRange(parsed.month);
    if(!mr || mr.to < fcCutoff || mr.from > fcFutureLimit) delete pushBlocked[fn];
  }
  const fcKeys = Object.keys(fileCounts);
  if(fcKeys.length > EVT_FILE_COUNTS_MAX){
    fcKeys.sort((a, b) => {
      const pa = evtParseFileName(a), pb = evtParseFileName(b);
      return ((pa && pa.month) || "").localeCompare((pb && pb.month) || "");
    });
    for(let i = 0; i < fcKeys.length - EVT_FILE_COUNTS_MAX; i++) delete fileCounts[fcKeys[i]];
  }
  // T1: Do not advance watermark past a blocked month
  let newEvtLastUploadTs = anyBlocked ? since : finalMaxTs;
  // F101: a reset or another account since the start: these marks are not for it. A mark lowered meanwhile stays low.
  const cur = syncCfg();
  if(cur.refreshToken !== cfg.refreshToken) return;
  if(cur.evtLastUploadTs !== cfg.evtLastUploadTs) newEvtLastUploadTs = Math.min(newEvtLastUploadTs, cur.evtLastUploadTs || 0);
  syncCfgSave({ 
    evtLastUploadTs: newEvtLastUploadTs, 
    // 2026-09-18: BOOTSTRAP the 24h clock. It defaults to 0, which is falsy, so the
    // `cfg.evtFullPushAt && …` gate above could never become true and the periodic
    // full re-push was dead code — only the manual "Force Push Events" button ever
    // set it. Own-device events that land BELOW the watermark (a restored backup
    // re-inserts them with their original ts) therefore never left the device.
    // Start the cycle on the first successful push, like evtFullScanAt does on pull.
    evtFullPushAt: (forceFullPush || !cfg.evtFullPushAt || fullPushDue) ? Date.now() : cfg.evtFullPushAt,
    evtFileCounts: fileCounts,
    evtPushBlocked: pushBlocked
  });
  // T1: Surface blocked push to user
  if(anyBlocked){
    const msg = 'Sync blocked: ' + Object.keys(pushBlocked).length + ' month file(s) would shrink. Use "Force Push Events" in Settings to override.';
    if(typeof toast === "function") toast(trn("Sync blocked: {n} month file(s) would shrink. Use \"Force Push Events\" in Settings to override.", "Sync blocked: {n} month file(s) would shrink. Use \"Force Push Events\" in Settings to override.", Object.keys(pushBlocked).length));
    return msg;
  }
}
// An event of the last upload (`known`) is not here any more.
function _evtLost(known, recs){
  if(!known || !Array.isArray(known.uids)) return false;
  const here = new Set(recs.map(e => e.uid));
  return known.uids.some(u => !here.has(u));
}
// Stores the own events of the file that are missing here. true = everything in the file is here now.
// With force a failed download fails the push; without it the shrink guard decides as before.
async function _evtRestoreOwn(fname, recs, myDev, ageLimit, force){
  let file = null, rows = null;
  try{ file = await dbxDownloadRaw(EVENTS_DIR + "/" + fname); }catch(e){ if(force) throw e; return false; }
  try{ rows = file && JSON.parse(file.text); }catch(e){}
  if(!Array.isArray(rows)) return false;
  const seen = new Set(recs.map(e => e.uid)), cutoff = Date.now() - ageLimit, missing = [];
  for(const e of rows){
    if(!e || !e.uid || e.dev !== myDev || typeof e.ts !== "number" || e.ts < cutoff || seen.has(e.uid)) continue;
    seen.add(e.uid);
    const rec = Object.assign({}, e); delete rec.id; missing.push(rec);
  }
  if(!missing.length) return true;
  if(typeof _qDiagPush === "function") _qDiagPush('evtPushRestored', { file: fname, count: missing.length });
  const res = await evtInsertNew(missing);
  if(res && res.ok) return true;
  if(force) throw new Error("events of " + fname + " could not be stored");
  return false;
}

// Pull other devices' files whose rev changed; union-insert by uid.
// (2026-07-29 W6.12) Instrumentation only -- every continue/return below now
// pushes a diag entry via _qDiagPush so a silent skip is visible in
// questaFullDiagnostic(). Control flow is unchanged; see archive backup diff.
// Module-scoped so the throttle-diag rate limit survives across calls.
let _evtPullLastThrottleDiag = 0;
async function syncEventsPull(opts){
  // (2026-07-29 W6.13) opts.force bypasses BOTH the rev cache and the 60s
  // throttle for a full reconciliation pull. Every existing call site
  // (syncEventsSync()'s .then(() => syncEventsPull()), the only caller
  // today) passes no argument, so `opts` is undefined and `force` is false --
  // identical to prior behavior.
  const force = !!(opts && opts.force);
  if(typeof getEvents !== "function" || typeof idbOpen !== "function"){
    if(typeof _qDiagPush === "function") _qDiagPush('evtPullSkip', { name: null, reason: 'missingDeps' });
    return;
  }
  const now = Date.now();
  const cfg = syncCfg();
  if(!force && !(cfg.evtLastPullAt > now) && now - (cfg.evtLastPullAt || 0) < EVT_PULL_MIN_INTERVAL_MS){ // F84: a mark in the future is no reason to wait
    // The throttle can fire far more often than an actual pull would run (any
    // scheduleSync/syncNow tick inside the 60s window), so logging every hit
    // would flood the 50-entry ring before the user opens the diag overlay.
    // Rate-limit this one reason to roughly once per pull-cycle window.
    if(typeof _qDiagPush === "function" && (now - _evtPullLastThrottleDiag >= EVT_PULL_MIN_INTERVAL_MS)){
      _evtPullLastThrottleDiag = now;
      _qDiagPush('evtPullSkip', { name: null, reason: 'throttled' });
    }
    return;
  }
  const myDev = syncDeviceId();
  const ageLimit = (typeof EVENT_AGE_LIMIT_MS !== "undefined") ? EVENT_AGE_LIMIT_MS : 18 * 30 * 86400000;
  // Periodic full re-scan: ignore the rev cache entirely once a week so a file
  // that got wedged (stale/corrupt rev pinning, a missed webhook-less list,
  // etc.) self-heals within 7 days instead of staying invisible forever. Insert
  // is already a uid union (evtIncomingFilter + evtInsertNew), so redundantly
  // re-pulling an already-ingested file is idempotent and cheap.
  // A never-before-set watermark (fresh device, or upgrading from a build
  // that predates this feature) bootstraps the clock on THIS pull without
  // forcing an immediate full scan -- the first real full scan then lands
  // ~7 days later, rather than instantly
  // re-scanning every existing install the moment this ships.
  const lastFullScanAt = cfg.evtFullScanAt || 0;
  const isFullScan = lastFullScanAt > now || lastFullScanAt > 0 && (now - lastFullScanAt) > EVT_FULL_SCAN_INTERVAL_MS;
  const ignoreRevCache = force || isFullScan;
  const entries = await dbxListFolder(EVENTS_DIR);
  if(isFullScan && typeof _qDiagPush === "function") _qDiagPush('evtFullScan', { entries: entries.length });
  // F115: an own file that is gone from Dropbox (or another account) goes up again. The next round is a
  // full upload for that, which sends only what is missing.
  const fileCounts = Object.assign({}, cfg.evtFileCounts || {}), listed = new Map(entries.map(e => [e.name, e.rev]));
  let gone = false;
  Object.keys(fileCounts).forEach(n => {
    const k = fileCounts[n], rev = listed.get(n);
    if(!listed.has(n)){ delete fileCounts[n]; gone = true; }
    else if(!k || !rev || k.rev === rev) return;
    else if(!k.rev) fileCounts[n] = Object.assign({}, k, { rev });   // counted by an older version: taken as right, or all goes up again
    // Not the file this device uploaded last (the account was changed and back): the next round compares, once.
    else { fileCounts[n] = Object.assign({}, k, { rev, other: true }); gone = true; }
  });
  const revs = Object.assign({}, cfg.evtFileRevs || {});
  const badRevs = Object.assign({}, cfg.evtBadRevs || {});
  let failed = null;
  for(const ent of entries){
    const parsed = evtParseFileName(ent.name);
    if(!parsed){                             // not an event file (ignore strangers)
      if(typeof _qDiagPush === "function") _qDiagPush('evtPullSkip', { name: ent.name, reason: 'unparsedName' });
      continue;
    }
    if(parsed.dev === myDev){                // never re-import own uploads
      if(typeof _qDiagPush === "function") _qDiagPush('evtPullSkip', { name: ent.name, reason: 'ownDevice' });
      continue;
    }
    if(evtMonthOlderThan(parsed.month, now, ageLimit)){
      delete revs[ent.name];
      delete badRevs[ent.name];
      if(typeof _qDiagPush === "function") _qDiagPush('evtPullSkip', { name: ent.name, reason: 'tooOld' });
      continue;
    }
    const bad = badRevs[ent.name];
    if(!ignoreRevCache && bad && !(bad.at > now) && (now - (bad.at || 0)) < EVT_BAD_REV_RETRY_MS){
      // A corrupt/failed payload backs off at a slower cadence than a normal
      // unchanged-rev skip, instead of being pinned alongside healthy files.
      if(typeof _qDiagPush === "function") _qDiagPush('evtPullSkip', { name: ent.name, reason: 'badRevBackoff' });
      continue;
    }
    if(!ignoreRevCache && ent.rev && revs[ent.name] === ent.rev){
      if(typeof _qDiagPush === "function") _qDiagPush('evtPullSkip', { name: ent.name, reason: 'revUnchanged' });
      continue; // unchanged since last pull
    }
    let dl;
    try{ dl = await dbxDownloadRaw(EVENTS_DIR + "/" + ent.name); }
    catch(e){
      // F99: one file that fails must not keep the others away. Without network or login all would fail.
      failed = failed || e;
      if(!e || !e.status || e.status === 401 || e.status === 429) break;
      badRevs[ent.name] = { rev: ent.rev || null, at: now };
      continue;
    }
    if(!dl){
      if(typeof _qDiagPush === "function") _qDiagPush('evtPullSkip', { name: ent.name, reason: 'downloadFailed' });
      badRevs[ent.name] = { rev: ent.rev || null, at: now };
      continue;
    }
    let records = null;
    let _evtParseFailed = false;
    try{ records = JSON.parse(dl.text); }catch(e){ _evtParseFailed = true; /* corrupt: skip content */ }
    if(Array.isArray(records)){
      const range = evtMonthRange(parsed.month);
      // diagnostics sync cross-device for remote debugging (see note above);
      // the pre-existing kind:'lifecycle' exclusion in evtIncomingFilter stays.
      // uid -> content signature, not a bare uid Set: evtIncomingFilter() needs
      // the stored record's signature to separate a real duplicate from a
      // content-hash uid collision, which used to drop the incoming event for
      // good. Month-scoped, so the Map stays small.
      // 2026-09-19 (round 3, item 4): the duplicate guard must be COMPLETE or the
      // file must be skipped. getEvents() swallows every IDB failure and resolves []
      // -- or, on a mid-cursor error, only the rows read so far. A short `existing`
      // makes evtIncomingFilter treat already-stored records as new, so one transient
      // read error during a full scan inserts every record of the re-downloaded
      // month a SECOND time. Nothing downstream collapses them -- there is no unique
      // index on `uid`. The rev was then cached as processed too, so the file was
      // never re-examined and the duplicates were permanent. Ask for strict mode and
      // route a failed read into the same badRevs retry path a failed INSERT uses.
      const priorRows = await getEvents({ from: range.from, to: range.to, includeDiag: true, strict: true });
      if(priorRows == null){
        if(typeof _qDiagPush === "function") _qDiagPush('evtPullGuardReadFailed', { name: ent.name });
        badRevs[ent.name] = { rev: dl.rev || ent.rev || null, at: now };
        continue;
      }
      const existing = new Map();
      priorRows.forEach(e => { if(e && e.uid) existing.set(e.uid, evtIncomingSig(e)); });
      const _evtRes = await evtInsertNew(evtIncomingFilter(records, existing, myDev, now, ageLimit));
      const _evtInserted = (_evtRes && _evtRes.added) || 0;
      // Successful parse + COMMITTED insert only: record the rev in the normal
      // cache (and clear any earlier bad-payload sentinel) so a future unchanged
      // rev correctly short-circuits again.
      // 2026-09-18: an aborted IDB transaction (quota, eviction mid-write) used to
      // land here too, pinning a file whose records were never actually stored.
      if(_evtRes && _evtRes.ok){
        if(typeof _qDiagPush === "function") _qDiagPush('evtPullOk', { name: ent.name, inserted: _evtInserted });
        revs[ent.name] = dl.rev || ent.rev || null;
        delete badRevs[ent.name];
      } else {
        if(typeof _qDiagPush === "function") _qDiagPush('evtPullInsertFailed', { name: ent.name });
        badRevs[ent.name] = { rev: dl.rev || ent.rev || null, at: now };
      }
    } else {
      if(typeof _qDiagPush === "function") _qDiagPush('evtPullSkip', { name: ent.name, reason: _evtParseFailed ? 'parseError' : 'notArray' });
      // Corrupt/unexpected payload: do NOT record it in `revs` -- that would
      // pin the file out of the pull forever (its writer may never change
      // the rev again). Track it separately with a timestamp instead, so it
      // is retried at a slower cadence (see badRevBackoff above) rather than
      // being silently skipped alongside healthy files.
      badRevs[ent.name] = { rev: dl.rev || ent.rev || null, at: now };
    }
  }
  // Bound badRevs: it must never grow without limit (a Dropbox account could
  // accumulate many stale/foreign files over time). Keep only the most
  // recently-touched EVT_BAD_REVS_MAX entries.
  const badKeys = Object.keys(badRevs);
  if(badKeys.length > EVT_BAD_REVS_MAX){
    badKeys.sort((a, b) => (badRevs[a].at || 0) - (badRevs[b].at || 0));
    for(let i = 0; i < badKeys.length - EVT_BAD_REVS_MAX; i++) delete badRevs[badKeys[i]];
  }
  if(syncCfg().refreshToken !== cfg.refreshToken) return;   // F101, as in syncEventsPush
  syncCfgSave({
    evtFileRevs: revs,
    evtBadRevs: badRevs,
    evtFileCounts: fileCounts,
    ...(gone ? { evtFullPushAt: 1 } : {}),   // long ago: due
    evtLastPullAt: now,
    // A scan that was cut short is done again; the files already read are kept.
    evtFullScanAt: (isFullScan && !failed || !lastFullScanAt) ? now : Math.min(lastFullScanAt, now)
  });
  if(failed) throw failed;
}

// Delete a single device's own /events files from Dropbox. Used by
// resetEverything() so a reset truly erases THIS device's event history from the
// cloud (other devices keep their own copies -- "this device only" scope). The
// Activity Feed's own-device filter means a same-deviceId reconnect already
// skips these, but deleting them also covers the identity-changed case and
// stops stale files from ever being re-pulled. No-op if not connected.
// Tries every file, then throws if one is left.
async function syncEventsDeleteDevice(devId){
  if(!devId || typeof dbxListFolder !== "function" || typeof dbxDelete !== "function") return;
  const entries = await dbxListFolder(EVENTS_DIR);
  let left = null;
  for(const ent of entries){
    const parsed = evtParseFileName(ent.name);
    if(parsed && parsed.dev === devId){
      try{ await dbxDelete(EVENTS_DIR + "/" + ent.name); }catch(e){ left = e; }
    }
  }
  if(left) throw left;
}
// F58: a reset that could not delete the old event files left a note. They go before the first upload:
// a delete that ran beside it took the new file too. While one is left, nothing is uploaded.
async function _evtConsumePurge(){
  const dev = localStorage.getItem("questa.events.pendingPurgeDev");
  if(!dev) return;
  await syncEventsDeleteDevice(dev);
  localStorage.removeItem("questa.events.pendingPurgeDev");
}

// Called after each good round. One at a time: _evtSyncInFlight is the running one, else false.
// The promise never rejects; any failure lands in lastError and never breaks ordinary state sync.
let _evtSyncInFlight = false;
function syncEventsSync(){
  if(_evtSyncInFlight) return _evtSyncInFlight;
  const cfg = syncCfg();
  if(!cfg.enabled || !cfg.refreshToken) return;
  if(typeof navigator !== "undefined" && navigator.onLine === false) return;
  let err = null;
  const login = cfg.refreshToken;
  _evtSyncInFlight = _evtConsumePurge()
    // The one alarm for a lost event log: it stays in the sync status, a toast alone is easily missed.
    .then(() => syncEventsPush()).then(blocked => { if(blocked) syncCfgSave({ lastError: blocked }); })
    .catch(e => { err = e; })
    .then(() => syncEventsPull())   // a blocked upload (Dropbox full, say) is no reason not to load
    .catch(e => { err = err || e; })
    .then(() => { if(err && syncCfg().refreshToken === login) syncCfgSave({ lastError: "event sync failed: " + _syncErrText(err) }); })
    .catch(() => {})
    .then(() => { _evtSyncInFlight = false; });
  return _evtSyncInFlight;
}

// ---- 3.6 scheduleSync() — 5s trailing debounce -----------------------------
let _syncDebounceTimer = null;
function scheduleSync(){
  if(SYNC_APPLYING) return; // this save() call came from syncApply itself — don't loop
  if(_syncDebounceTimer) clearTimeout(_syncDebounceTimer);
  _syncDebounceTimer = setTimeout(() => { _syncDebounceTimer = null; _syncAuto(); }, SYNC_DEBOUNCE_MS);
}

// ---- 4.x Settings UI helpers (used by app.js's openSettings()) ------------
function syncRelativeTime(ms){
  if(!ms) return tr('never');
  const s = Math.max(0, Math.floor((Date.now()-ms)/1000));
  if(s<10) return tr('just now');
  if(s<60) return tr('{n}s ago', {n: s});
  const m = Math.floor(s/60); if(m<60) return tr('{n}m ago', {n: m});
  const h = Math.floor(m/60); if(h<24) return tr('{n}h ago', {n: h});
  const d = Math.floor(h/24); return tr('{n}d ago', {n: d});
}
function syncRefreshSettingsUI(){
  try{
    // Only refresh Settings if it is ACTUALLY on screen. closeSheet() removes
    // the scrim's "show" class but leaves the last sheet's HTML in #sheet, so
    // querying for .appVersion alone was true even after Settings was closed —
    // which made every sync re-call openSettings() and pop Settings open by
    // itself. Gate on the scrim being visible.
    const scrim = document.getElementById('scrim');
    const sheet = document.getElementById('sheet');
    if(scrim && scrim.classList.contains('show') &&
       sheet && sheet.querySelector('.appVersion') &&
       typeof openSettings==="function") openSettings();
  }catch(e){ /* best-effort UI refresh only */ }
}
function confirmSyncDisconnect(){
  const proceed = () => {
    syncDisconnect();
    if(typeof toast==="function") toast(tr('Dropbox disconnected'));
    if(typeof openSettings==="function") openSettings();
  };
  if(typeof confirmDialog==="function"){
    confirmDialog(tr('Disconnect Dropbox'), tr('Stop syncing this device? Local data is kept; other devices keep their own copy.')).then(ok=>{ if(ok) proceed(); });
  } else {
    proceed();
  }
}
// A sync or backup message in the app's language, for the screen. The messages are stored, logged and
// compared in English; one that is not known here (a technical one) is shown as it is.
function syncShownError(message){
  const msg = String(message);
  const known = [
    trKey("Dropbox connection lost — connect again in Settings"),
    trKey("Dropbox did not answer in time — the next sync tries again"),
    trKey("could not save the Dropbox tokens (storage full?) — free some space and connect again"),
    trKey("not connected"),
    trKey("not connected to Dropbox"),
    trKey("the Dropbox connection changed"),
    trKey("merge produced invalid state; sync aborted"),
    trKey("base snapshot write failed — sync degraded"),
    trKey("sync conflict — retry later"),
    trKey("upload conflict: rev"),
    trKey("could not read this device's copy of the last sync — the next sync tries again. If this stays, close and reopen the app, twice if needed"),
    trKey("nothing in Dropbox yet to pull"),
    trKey("remote corrupt"),
    trKey("remote corrupt — force pull aborted, local data untouched"),
    trKey("the safety copy could not be saved — force pull aborted, local data untouched"),
    trKey("another tab saved at the same moment — nothing was replaced, force pull again"),
    trKey("Dropbox data was written by a newer Questa. Update this device."),
    trKey("event log could not be read"),
    trKey("backup skipped: the history could not be read"),
    trKey("fourHour backup was saved, but its time was not: the storage of this browser is full"),
    trKey("daily backup was saved, but its time was not: the storage of this browser is full"),
    trKey("weekly backup was saved, but its time was not: the storage of this browser is full"),
    trKey("monthly backup was saved, but its time was not: the storage of this browser is full")
  ];
  if(known.indexOf(msg) >= 0) return tr(msg);
  let m = /^(fourHour|daily|weekly|monthly) backup failed: ([\s\S]*)$/.exec(msg);
  if(m){
    const values = {error: syncShownError(m[2])};
    if(m[1] === "fourHour") return tr("fourHour backup failed: {error}", values);
    if(m[1] === "daily") return tr("daily backup failed: {error}", values);
    if(m[1] === "weekly") return tr("weekly backup failed: {error}", values);
    return tr("monthly backup failed: {error}", values);
  }
  m = /^Sync blocked: (\d+) month file\(s\) would shrink\. Use "Force Push Events" in Settings to override\.$/.exec(msg);
  if(m) return trn("Sync blocked: {n} month file(s) would shrink. Use \"Force Push Events\" in Settings to override.", "Sync blocked: {n} month file(s) would shrink. Use \"Force Push Events\" in Settings to override.", Number(m[1]));
  m = /^Dropbox is rate limiting this app — try again in (\d+)s$/.exec(msg);
  if(m) return tr("Dropbox is rate limiting this app — try again in {n}s", {n: m[1]});
  m = /^events of ([\s\S]*) could not be stored$/.exec(msg);
  if(m) return tr("events of {file} could not be stored", {file: m[1]});
  const after = prefix => msg.indexOf(prefix) === 0 ? msg.slice(prefix.length) : null;
  let rest;
  if((rest = after("connect failed: ")) !== null) return tr("connect failed: {error}", {error: syncShownError(rest)});
  if((rest = after("force push failed: ")) !== null) return tr("force push failed: {error}", {error: syncShownError(rest)});
  if((rest = after("force pull failed: ")) !== null) return tr("force pull failed: {error}", {error: syncShownError(rest)});
  if((rest = after("event force push failed: ")) !== null) return tr("event force push failed: {error}", {error: syncShownError(rest)});
  if((rest = after("event sync failed: ")) !== null) return tr("event sync failed: {error}", {error: syncShownError(rest)});
  if((rest = after("backup failed: ")) !== null) return tr("backup failed: {error}", {error: syncShownError(rest)});
  if((rest = after("Dropbox backup upload failed: ")) !== null) return tr("Dropbox backup upload failed: {error}", {error: rest});
  if((rest = after("download failed: ")) !== null) return tr("download failed: {error}", {error: rest});
  if((rest = after("upload failed: ")) !== null) return tr("upload failed: {error}", {error: rest});
  if((rest = after("delete failed: ")) !== null) return tr("delete failed: {error}", {error: rest});
  if((rest = after("list failed: ")) !== null) return tr("list failed: {error}", {error: rest});
  if((rest = after("refresh failed: ")) !== null) return tr("refresh failed: {status}", {status: rest});
  if((rest = after("token exchange failed: ")) !== null) return tr("token exchange failed: {status}", {status: rest});
  return msg;
}
// The force functions record their outcome in lastError instead of throwing.
function _toastForceResult(what, done){
  if(typeof toast!=="function") return;
  const err = syncCfg().lastError;
  const pull = what === 'Force pull';
  if(!err) toast(tr(done));
  // the data did arrive; only the merge base could not be stored
  else if(err.indexOf("base snapshot") === 0){
    const values = {error: syncShownError(err)};
    toast(pull ? tr("This device now matches Dropbox, but {error}", values) : tr("Dropbox now matches this device, but {error}", values));
  } else {
    const values = {error: syncShownError(err.replace(/^force (push|pull) failed: /, ''))};
    toast(pull ? tr("Force pull failed: {error}", values) : tr("Force push failed: {error}", values));
  }
}
// Force push is destructive (it can permanently discard other devices' not-
// yet-synced changes), so unlike confirmSyncDisconnect above it does NOT
// have a "just proceed" fallback if the confirm dialog is unavailable for
// any reason — refusing is the safe default for a hard-to-undo action.
async function confirmForcePush(){
  if(typeof confirmDialog!=="function"){
    if(typeof toast==="function") toast(tr('Force push unavailable right now (confirmation dialog missing).'));
    return;
  }
  // Surface the local event count so the user has a signal for whether THIS
  // device is the well-synced one before nuking Dropbox's copy of the state.
  // NOTE: force push only overwrites remote STATE (syncSubset() -> dbxUpload
  // (STATE_PATH, ...) in syncForcePush()/_syncForcePushAttempt() above) -- it
  // never touches the event log, so a low count here is a hint about THIS
  // device's history, not a claim that events are at risk on the remote.
  // countEvents() (app.js) resolves 0 on any failure and is optional per this
  // file's typeof-guard convention (see syncDeviceId() above, ~line 60), so a
  // missing/throwing/rejecting global just means we skip the sentence.
  let n = null;
  if(typeof countEvents==="function"){
    try{ const c = await countEvents(); if(typeof c === "number" && !isNaN(c)) n = c; }
    catch(e){ n = null; }
  }
  let text = tr("This replaces the data in Dropbox with what's on THIS device. Your other devices take it over at their next sync: tasks that are missing here are deleted there too. This cannot be undone.");
  if(n !== null){
    text += " " + trn("This device has {n} local event.", "This device has {n} local events.", n);
    // Advisory only, not a hard gate: below this, THIS device's own event
    // history looks thin, which can mean it hasn't been the synced device in
    // a while -- worth a second look before overwriting Dropbox's state.
    if(n < 50){
      text += " " + tr("If that looks low, it may not be the most up-to-date device.");
    }
  }
  confirmDialog(tr('Force push — overwrite Dropbox?'), text).then(ok=>{
    if(!ok) return;
    if(typeof toast==="function") toast(tr("Pushing this device's data to Dropbox\u2026"));
    return syncForcePush().then(()=>_toastForceResult('Force push', trKey('Dropbox now matches this device')));
  });
}
// F4 (2026-08-18): the shrink-block toast tells the user to press "Force Push Events"
// in Settings. That button did not exist, so the instruction was unfollowable.
// This is FAR safer than a state force push: event files are an additive union with no
// tombstones, so re-pushing them cannot delete anything on the other device. The copy
// below stays calm for that reason -- do not reuse confirmForcePush's warning text.
async function confirmEventsForcePush(){
  if(typeof confirmDialog!=="function"){
    if(typeof toast==="function") toast(tr('Force push unavailable right now (confirmation dialog missing).'));
    return;
  }
  let text = tr("This re-uploads this device's event history to Dropbox, overriding a blocked push. Event files only ever get added together, so nothing on your other device can be deleted by this.");
  try{
    const _blocked = Object.keys((syncCfg().evtPushBlocked) || {}).length;
    if(_blocked > 0){
      text += " " + trn("{n} month file is blocked right now.", "{n} month files are blocked right now.", _blocked);
    }
  }catch(e){ /* advisory only, never block the dialog */ }
  // 2026-09-19: the call was bare \u2014 the returned promise was dropped, so a
  // rejection was an unhandled rejection and the user was left on
  // "Re-uploading events to Dropbox\u2026" forever whether it worked or not. This is
  // the button the shrink-block toast tells people to press, so "nothing further
  // happened" reads as success. Report both outcomes, and record a failure the
  // same way syncEventsSync does so Settings can show it.
  return confirmDialog(tr('Force Push Events?'), text).then(ok=>{
    if(!ok) return;
    if(typeof toast==="function") toast(tr('Re-uploading events to Dropbox\u2026'));
    return syncEventsForcePush().then(()=>{
      if(typeof toast==="function") toast(tr('Event history re-uploaded to Dropbox.'));
    }).catch(e=>{
      const msg = (e && e.message) || String(e);
      try{ syncCfgSave({ lastError: "event force push failed: " + msg }); }catch(_){}
      if(typeof toast==="function") toast(tr('Force push failed: {error}', {error: syncShownError(msg)}));
    });
  });
}
// Connect + force push in a single action, for the "fresh device, make Dropbox hold
// THIS device's data (don't merge the remote in)" case. The OAuth round-trip returns
// via syncHandleRedirect(), which normally auto-runs syncNow() (a merge) — so we
// can't connect-then-force-push from here, the merge would already have happened.
// Instead we stash an intent flag BEFORE redirecting; syncHandleRedirect() reads it
// and force-pushes instead of merging. Same hard-confirm gate as confirmForcePush()
// since it is equally destructive to whatever is already in Dropbox.
function confirmConnectForForcePush(){
  if(typeof confirmDialog!=="function"){
    if(typeof toast==="function") toast(tr('Connect & Force Push unavailable right now (confirmation dialog missing).'));
    return;
  }
  confirmDialog(
    tr('Connect and overwrite Dropbox?'),
    tr("This connects to Dropbox and IMMEDIATELY overwrites the remote backup with THIS device's data, skipping the normal merge. Anything already saved in Dropbox will be permanently lost. This cannot be undone.")
  ).then(ok=>{
    if(!ok) return;
    try{
      localStorage.setItem("questa.sync.pendingForcePush", "true");
    }catch(e){
      if(typeof toast==="function") toast(tr('Could not start connect (storage unavailable).'));
      return;
    }
    if(typeof toast==="function") toast(tr('Connecting to Dropbox\u2026'));
    syncConnect(true);
  });
}
// Same "refuse rather than silently proceed" rule as confirmForcePush — force
// pull discards whatever unsynced local changes this device has, so it needs
// the same hard confirmation gate.
function confirmForcePull(){
  if(typeof confirmDialog!=="function"){
    if(typeof toast==="function") toast(tr('Force pull unavailable right now (confirmation dialog missing).'));
    return;
  }
  confirmDialog(
    tr('Force pull — overwrite this device?'),
    tr("This replaces what's on THIS device with whatever is in Dropbox. Anything on this device that hasn't synced yet will be lost. A copy of this device is saved first; to go back, use Restore Snapshot in Settings.\n\nNote: a Force Push from another device reaches this one at its next normal sync, so you rarely need this. Only what was changed here after that push stays.")
  ).then(async ok=>{
    if(!ok) return;
    if(_syncInFlight){   // F10: this can take a while, and what the user does meanwhile would be lost
      if(typeof toast==="function") toast(tr('Waiting for the running sync\u2026'));
      while(_syncInFlight) await _syncInFlight.catch(() => {});
      if(!(await confirmDialog(tr('Force pull now?'), tr("The running sync is finished. Anything you changed on this device in the meantime will be replaced too.")))) return;
    }
    if(typeof toast==="function") toast(tr("Pulling Dropbox's data onto this device\u2026"));
    return syncForcePull().then(()=>_toastForceResult('Force pull', trKey('This device now matches Dropbox')));
  });
}

// ---- 3.7 syncInit() ---------------------------------------------------------
let _syncInitDone = false;
function syncInit(){
  if(_syncInitDone) return;
  _syncInitDone = true;
  // Drop any stale force-push intent left behind by an abandoned "Connect & Force
  // Push" (user bailed out mid-OAuth). BUT NOT on the redirect coming back: when a
  // ?code= is present, syncHandleRedirect() below must still see the flag to force
  // push instead of merging. On the redirect load, syncHandleRedirect() itself
  // consumes/clears the flag on every path.
  try{
    if(String((typeof location!=="undefined" && location.search) || "").indexOf("code=") === -1){
      localStorage.removeItem("questa.sync.pendingForcePush");
    }
  }catch(e){ /* best-effort */ }
  syncHandleRedirect();
  // One-time base purge (2026-07-11 recency-guard rollout): clear any base
  // snapshot written by a pre-fix build so a stale poisoned base cannot fire.
  // Next sync rebuilds base cleanly from fetch+guarded-merge. Runs exactly once.
  try{
    if(localStorage.getItem("questa.baseReset.v1") !== "done"){
      if(typeof idbOpen === "function"){
        idbOpen().then(function(db){
          try{
            var tx = db.transaction("syncmeta","readwrite");
            tx.objectStore("syncmeta").delete("base");
          }catch(e){}
        }).catch(function(){});
      }
      localStorage.setItem("questa.baseReset.v1", "done");
    }
  }catch(e){ /* best-effort */ }
  // T0: Boot self-heal for poisoned upload watermark (P1/P2)
  // Check if evtLastUploadTs is in the future (any future value, not just >120s)
  // If so, reset it to the max local event ts and warn the user.
  (function(){
    try{
      const cfg = syncCfg();
      const watermark = cfg.evtLastUploadTs || 0;
      const now = Date.now();
      if(watermark > now){
        // Watermark is in the future - this device has stopped uploading
        // Find the max ts in the local event store
        if(typeof idbOpen === "function" && typeof getEvents === "function"){
          idbOpen().then(function(db){
            try{
              const tx = db.transaction("events","readonly");
              const store = tx.objectStore("events");
              const idx = store.index("ts");
              const req = idx.openCursor(null, "prev"); // descending, first = max
              // 2026-09-18 (round 2): an ASYNC request error or a transaction abort
              // is not caught by the surrounding try/catch, which only sees
              // synchronous throws. Without these handlers a read failure meant the
              // repair simply never happened: the future watermark stayed in place,
              // evtUploadable's `e.ts > sinceTs` rejected every real event, the
              // device uploaded nothing until wall-clock time overtook the poison,
              // and the diagnostic showed no repair had even been attempted. Fall
              // back to exactly what the two IDB-failure arms below already do.
              let _repairDone = false;
              const _repairFallback = function(err){
                if(_repairDone) return; _repairDone = true;
                syncCfgSave({ evtLastUploadTs: 0 });
                if(typeof _qDiagPush === "function"){
                  _qDiagPush('evtWatermarkRepaired', { was: watermark, now: now, resetTo: 0, maxLocalTs: 0, eventCount: 0, error: String(err) });
                }
              };
              req.onerror = function(){ _repairFallback(req.error || 'cursor failed'); };
              try{ tx.onabort = function(){ _repairFallback(tx.error || 'transaction aborted'); }; }catch(e){}
              req.onsuccess = function(){
                _repairDone = true;
                const cursor = req.result;
                const maxLocalTs = cursor ? cursor.value.ts : 0;
                const eventCount = cursor ? 1 : 0; // we only need max, but count for diag
                // Count all events for diag
                const countReq = store.count();
                countReq.onerror = function(){ _repairDone = false; _repairFallback(countReq.error || 'count failed'); };
                countReq.onsuccess = function(){
                  const totalCount = countReq.result;
                  // 2026-09-18: reset to 0, not to the max local ts. maxLocalTs is the
                  // NEWEST event in the store, so `from: maxLocalTs + 1` excluded every
                  // event by construction — the repair re-uploaded nothing while the
                  // toast promised "Events will upload on next sync". Worse, when the
                  // poison came from clock skew the skewed event IS maxLocalTs, so
                  // nothing uploaded until wall-clock time overtook it. A full re-scan
                  // is cheap: the month rebuild is idempotent, and the IDB-failure
                  // fallbacks a few lines below already use 0.
                  const resetTo = 0;
                  syncCfgSave({ evtLastUploadTs: resetTo });
                  if(typeof _qDiagPush === "function"){
                    _qDiagPush('evtWatermarkRepaired', { 
                      was: watermark, 
                      now: now, 
                      resetTo: resetTo, 
                      maxLocalTs: maxLocalTs, 
                      eventCount: totalCount 
                    });
                  }
                  // Surface to user: toast + persistent Settings note
                  if(typeof toast === "function"){
                    toast(tr('Sync repaired: upload watermark was in the future ({was}). Reset to {now}. Events will upload on next sync.', {was: new Date(watermark).toISOString(), now: new Date(resetTo).toISOString()}));
                  }
                  // Persistent Settings note - store in localStorage for Settings to read
                  try{
                    const notes = JSON.parse(localStorage.getItem('questa.sync.watermarkNotes') || '[]');
                    notes.unshift({ at: now, was: watermark, resetTo: resetTo, maxLocalTs: maxLocalTs, eventCount: totalCount });
                    if(notes.length > 10) notes.length = 10;
                    localStorage.setItem('questa.sync.watermarkNotes', JSON.stringify(notes));
                  }catch(e){}
                };
              };
            }catch(e){
              // Fallback: reset to 0 if IDB fails
              syncCfgSave({ evtLastUploadTs: 0 });
              if(typeof _qDiagPush === "function"){
                _qDiagPush('evtWatermarkRepaired', { was: watermark, now: now, resetTo: 0, maxLocalTs: 0, eventCount: 0, error: String(e) });
              }
            }
          }).catch(function(e){
            // Fallback: reset to 0 if IDB fails
            syncCfgSave({ evtLastUploadTs: 0 });
            if(typeof _qDiagPush === "function"){
              _qDiagPush('evtWatermarkRepaired', { was: watermark, now: now, resetTo: 0, maxLocalTs: 0, eventCount: 0, error: String(e) });
            }
          });
        } else {
          // No IDB access - reset to 0
          syncCfgSave({ evtLastUploadTs: 0 });
          if(typeof _qDiagPush === "function"){
            _qDiagPush('evtWatermarkRepaired', { was: watermark, now: now, resetTo: 0, maxLocalTs: 0, eventCount: 0, error: 'noIDB' });
          }
        }
      }
    }catch(e){ /* best-effort */ }
  })();
  window.addEventListener("online", () => _syncAuto());
  // 2026-09-18 (round 2): both arms of the old `if` called syncNow() identically,
  // so the branch was provably dead and its comment described behaviour the code
  // did not have. Collapsed to the one call that was actually happening.
  document.addEventListener("visibilitychange", () => { _syncAuto(); });
  setTimeout(() => {
    // F2 / D3 todo 14: tell app.js the first sync round settled, so its boot
    // day-rollover decision runs on POST-sync state instead of pre-sync state
    // (app.js onQuestaFirstSyncRound -> _runDayRollover -> startDay).
    // syncNow() ALWAYS fulfils and never rejects, so the rollover proceeds after a
    // FAILED round too -- that is required, not incidental. Idempotence is app.js's
    // _dayRolloverDone flag, not ours: firing twice is safe.
    // Defensive on both sides. `fire` is typeof-guarded per AGENTS.md §1 so a
    // missing or broken app.js cannot break syncInit(); the return value is only
    // treated as a promise if it is actually thenable, because a naive .then() on an
    // `undefined` return would throw inside this timer and the day would NEVER roll
    // over -- the worst failure mode in the boot-gate plan.
    var fire = function(){
      try{ if(typeof onQuestaFirstSyncRound === "function") onQuestaFirstSyncRound(); }catch(e){}
    };
    var p;
    try{ p = syncNow(); }catch(e){ fire(); return; }
    if(p && typeof p.then === "function") p.then(fire, fire); // both handlers
    else fire();
  }, 2000); // let the app finish booting first
}

// Exposed for the Settings screen (Phase 4) and for manual console testing.
if(typeof window !== "undefined"){
  window.QuestaSync = {
    connect: syncConnect,
    connectForForcePush: confirmConnectForForcePush,
    disconnect: syncDisconnect,
    now: syncNow,
    forcePush: syncForcePush,
    confirmForcePush: confirmForcePush, // test-only-motivated export (W3.6): exercise the event-count copy directly
    forcePull: syncForcePull,
    cfg: syncCfg,
    merge: merge, // exposed so it can be unit-tested from the browser console too
    // 2026-09-18: test-only-motivated export, same rationale as confirmForcePush.
    // syncApply's missing-key policy is a data-loss surface on the force-pull path
    // (it applies the RAW remote), so it needs a direct unit test — see
    // tests/sync-apply-absent-keys.test.js.
    apply: syncApply,
    mergeCollection: mergeCollection,
    resolveDailyConflict: resolveDailyConflict, // F3 (2026-07-11): daily-aware both-changed tiebreak, exposed for unit tests
    normalizeDailyResets: normalizeDailyResets, // F3 (2026-07-11): reset overlay, exposed for unit tests
    mergeChecklist: mergeChecklist, // F4 (2026-07-11): per-subtask merge, exposed for unit tests
    mergeAttachments: mergeAttachments, // CR-KT-015: image-list union merge, exposed for unit tests
    dbxUploadBlob: dbxUploadBlob,
    uploadPendingAttachments: syncUploadPendingAttachments, // CR-KT-015: blobs-before-state upload step
    attBlobPaths: attBlobPaths,
    downloadBlob: dbxDownloadBlob,
    dailyEventDay: dailyEventDay,
    mergeDevices: mergeDevices,
    cleanDevices: cleanDevices,
    mergeDayArray: mergeDayArray,
    // K3 (2026-09-11): earnings accumulate internals, exposed for unit tests only.
    // tests/earnings-accumulate.test.js asserts the level curve here matches app.js's.
    k3Helpers: { charTotalXp: _charTotalXp, charFromTotalXp: _charFromTotalXp, charCanonical: _charCanonical,
                 charAccumulate: _charAccumulate, accumCounter: _accumCounter, xpNeed: _xpNeed },
    exportBackup: exportSaveDropbox,
    maybeAutoExport: syncMaybeAutoExport,
    eventsPush: syncEventsPush,
    eventsPull: syncEventsPull,
    eventsDeleteDevice: syncEventsDeleteDevice,
    eventsSync: syncEventsSync,
    eventsForcePush: syncEventsForcePush, // T1: force-push override for shrink guard
    eventsRepublishPush: syncEventsRepublishPush, // round-1 finding 8: full re-scan so opted-in imported records actually go out
    evtHelpers: { evtMonthKey, evtMonthRange, evtParseFileName, evtUploadable, evtOwnMonthRecords, evtIncomingFilter, evtIncomingSig, evtUidDisambiguate, evtMonthOlderThan, uidHash, uidsAreSuperset },
    _testOnly: { _conflictLogThrottleReset: function(){ _conflictLogThrottle.clear(); } }
  };
}

// ---- boot -------------------------------------------------------------
// BUG FIX (2026-07-10): app.js's own init code calls
// `if(typeof syncInit==="function") syncInit();` — but that line runs as
// PART of app.js's synchronous top-to-bottom execution, which happens
// entirely BEFORE the browser even starts loading this file (two sequential
// classic <script> tags: app.js fully runs, THEN sync.js loads). So that
// call in app.js always sees `syncInit` as undefined and silently no-ops on
// EVERY page load — including the one that matters, the redirect back from
// Dropbox with ?code=... in the URL. syncHandleRedirect() never ran, so the
// token exchange never happened: PKCE_KEY sat untouched forever and
// questa.sync.v1 was never written. The fix is to call it from here instead
// — by the time this file's own top-level code executes, app.js has already
// finished running (same reason the app.js-side call was too early), so
// everything either side needs is guaranteed to exist.
//
// T1: Force-push override for event shrink guard
// Allows user to explicitly override the shrink guard and push a smaller month file
// 2026-09-19: this used to call syncEventsPush directly, with no Web Lock. Round-2
// item 2 established the rule — "route every remote-mutating round through
// _withSyncLock" — and closed syncForcePush/syncForcePull, but this sibling was
// missed: a force push of the event log from tab A could run fully concurrently
// with tab B's ordinary sync. The only callers are confirmEventsForcePush's dialog
// and QuestaSync.eventsForcePush, neither of which runs inside a held lock, so
// taking it here rather than at the call site covers both without nesting.
async function syncEventsForcePush(){
  return _withSyncLock(() => _evtConsumePurge().then(() => syncEventsPush({ force: true, forceFullPush: true })));
}
// ROUND-1 FINDING 8 (2026-09-19). app.js's republishImportedEvents() flagged the
// records and stopped there: it set `republish: true`, toasted "Republished N
// imported events", and triggered nothing. The records are historical, so they sit
// BELOW `evtLastUploadTs` and an ordinary push — which selects `ts > since` — can
// never see them. Before finding 20 that meant never; with finding 20 fixed the 24h
// full re-push eventually carries them, so the user's opt-in took up to a day to do
// anything, with a toast that read as if it had already happened.
//
// `forceFullPush` (effectiveSince = 0) is the whole fix: it re-scans from zero, and
// the newly flagged records pass evtUploadable's `(!e.imported || e.republish)` arm.
//
// NOT `force: true`. That is syncEventsForcePush's shrink-guard override, and this
// action only ever ADDS uploadable records, so the guard cannot legitimately fire.
// Keeping it armed means a republish can still never overwrite a fuller remote file.
//
// The Web Lock is round-2 item 2's rule — "route every remote-mutating round through
// this helper" — applied to a round that reaches Dropbox from a button press, so it
// cannot run concurrently with another tab's ordinary sync. (syncEventsForcePush
// was the same gap and now takes the lock too — see its own note.)
async function syncEventsRepublishPush(){
  return _withSyncLock(() => syncEventsPush({ forceFullPush: true }));
}

/* BEGIN_BOOT_GATE */
// Phase A ordering constraint (2026-07-11 persistence-loss fix): reconcile the
// durable IndexedDB mirror of S against the possibly-stale localStorage boot
// copy BEFORE syncInit()'s first sync round ever calls syncSubset() -- see
// .omo/plans/2026-07-11-persistence-loss-fix-plan.md §2 step 4. If
// reconcileDurableState (app.js) isn't available for any reason, fall back to
// the old behavior rather than never booting sync at all.
if(typeof reconcileDurableState === "function"){
  reconcileDurableState().then(syncInit).catch(syncInit);
} else {
  syncInit();
}
/* END_BOOT_GATE */
