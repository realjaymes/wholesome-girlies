/* Wholesome Girlies: entry sync (window.WGSync). Loaded on every page by scripts/add-app-tags.py.
 *
 * When she is signed in, "Remember on this device" is on and she has said yes to the one consent button, what she saves on this
 * phone (tool entries, stage dates, logged periods, reminder choices, saved tools, finished games, reading ticks) is also kept
 * in her account on the payment server, so it comes back on any phone she signs in on. Signed out, with remembering off, or
 * before she says yes, this file sends nothing.
 *
 * Public API (window.WGSync), small on purpose; a settings sheet only needs these:
 *   consented()      true once she said yes to keeping her entries in her account, false otherwise
 *   asked()          true once she answered the consent question either way
 *   consent(on)      records her answer (true or false); true starts syncing at once. Fires "wg:sync-consent".
 *   privateOn()      true when she included her private check-ins (Mind Check-in, The Wait Check-in, loss, grief and
 *                    warning-signs tools); privateOn(true|false) changes it. Off by default: private entries never sync.
 *                    Switching it off stops syncing them; a copy already in her account goes with wipe().
 *   status()         { signedIn, remember, consented, private, enabled, lastSync, lastError, pending, pushed, pulled, skipped, keys }
 *   syncNow()        pull, merge and push now; resolves { ok, pulled, pushed } or { ok:false, reason }
 *   wipe()           deletes every entry from her account (her phones keep their copies); resolves { ok }
 *   applying()       true while a pulled value is being written (other scripts skip "she just saved" work)
 * Events on document: "wg:synced" ({detail:{keys}}), "wg:saved" after a pulled stage date, "wg:sync-consent".
 * Her answer is kept in wg_sync_consent_v1 ({v:1,on,private,at}), which never syncs.
 *
 * Signed out, a first save shows one line once a visit ("Your entries are only on this phone. Add your email to keep them if you
 * change or lose it.") that opens the account flow. Signed in with no answer yet, a tool page or the app home shows the one
 * consent button. Neither shows on the quiet pages.
 *
 *   GET  /account/entries         -> { entries: { key: { v, at } | { deleted: true, at } }, wiped_at }
 *   POST /account/entries         { entries: { key: { v, at } | { deleted: true, at } } }   newer "at" wins, per key
 *   POST /account/entries/delete  wipes every entry from her account (her phones keep their own copies)
 *
 * What syncs is every wg_ key except the ones in SKIP below: her sign-in and account copy, device tokens (wg_remind_tok),
 * program flags (*_home), ad and consent records, install and capture markers, and the streak and name, which the account
 * already keeps through /account/state and /account/name. wg_remind_v1 (her reminder choices) does sync.
 *
 * wg_sync_meta_v1 is this file's own bookkeeping and never syncs: { v, email, at:{key:ms}, tomb:{key:ms}, h:{key:hash},
 * lo:{key:1}, wiped, pending }. Each key's "at" is when this phone last changed it (or the server's time after a pull).
 * Pulled values are written with `applying` set, so they are not stamped again and cause no loop. After a pull that changed a
 * stage date, document gets "wg:saved"; after any pull that changed a key, document gets "wg:synced" ({detail:{keys}}).
 *
 * Hooks other scripts can use: WGSync.syncNow(), WGSync.status(), WGSync.wipe(), WGSync.applying() and the "wg:synced" event.
 * A script that writes wg_ keys through localStorage.setItem / removeItem needs nothing: the writes are seen here.
 */
(function (w, d) {
  'use strict';
  if (w.WGSync) return;
  var META = 'wg_sync_meta_v1', CONSENT = 'wg_sync_consent_v1', SESSION = 'wg_session_v1', ACCOUNT = 'wg_account_v1';
  var PAY_API = 'https://wg-pay.realjaymes.workers.dev';
  // On localhost only, a wrangler dev server can stand in for the payment server, as in wg-access.js.
  try {
    if (/^(localhost|127\.0\.0\.1)$/.test(w.location.hostname)) { var o = w.localStorage.getItem('wg_pay_api'); if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o || '')) PAY_API = o; }
  } catch (e) {}

  var KEY_OK = /^wg_[a-z0-9_]{1,60}$/;
  var MAX_VALUE = 64 * 1024, CHUNK_BYTES = 300 * 1024, CHUNK_KEYS = 100, DEBOUNCE = 1500, PULL_EVERY = 45000;
  // Keys that never sync. The first group matches the backup's NOT_IN_BACKUP (wg-app.js); the rest are this phone's own markers.
  var SKIP = /^wg_(session_v1|account_v1|codes_v1|device_v1|pay_api|acct_.*|f1k_.*|remind_tok|remind_(?!v1$).*|home_hint|journey_v1|sync_.*|app_.*|lead|utm|ad_click_v2|consent.*|geo|region|random_last|pill_off|variant|capture_.*|push_.*|install_test_v1|stage_check_v1|first_.*|streak_.*|name_v1|card_open_v1|bar|petals_.*|purchase_.*|pair_.*)$|_home$/;
  // Entries of the private check-ins, which sync only when she switches "Include my private check-ins" on.
  var PRIVATE = /checkin|(^wg_|_)(loss|grief|miscarriage|stillbirth|warning)/;
  var STAGE_KEY = /^wg_(stage_[a-z]+_v1|vax_dob)$/;

  var applying = false, timer = null, running = null, rerun = false;
  var state = { lastSync: 0, lastError: '', skipped: 0, pushed: 0, pulled: 0 };

  // ── storage, always wrapped ──
  function ls() { try { return w.localStorage; } catch (e) { return null; } }
  function get(k) { try { return w.localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { w.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function del(k) { try { w.localStorage.removeItem(k); } catch (e) {} }
  function eligible(k) { return typeof k === 'string' && KEY_OK.test(k) && !SKIP.test(k) && (!PRIVATE.test(k) || privateFlag()); }
  function localKeys() {
    var out = [], s = ls(); if (!s) return out;
    try { for (var i = 0; i < s.length; i++) { var k = s.key(i); if (eligible(k)) out.push(k); } } catch (e) {}
    return out;
  }
  function hash(s) { var h = 5381, i; s = String(s); for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return s.length + ':' + h; }

  // ── meta ──
  var meta = null;
  function loadMeta() {
    if (meta) return meta;
    var m = null; try { m = JSON.parse(get(META) || 'null'); } catch (e) {}
    if (!m || m.v !== 1 || typeof m.at !== 'object') m = { v: 1, email: '', at: {}, tomb: {}, h: {}, lo: {}, wiped: 0, pending: 0 };
    m.tomb = m.tomb || {}; m.h = m.h || {}; m.lo = m.lo || {}; m.wiped = m.wiped || 0; m.pending = m.pending || 0;
    meta = m; return m;
  }
  function saveMeta() { if (meta) put(META, JSON.stringify(meta)); }
  function resetStamps(email) { meta = { v: 1, email: email || '', at: {}, tomb: {}, h: {}, lo: {}, wiped: meta ? meta.wiped : 0, pending: 0 }; }

  // ── her answers ──
  function answers() { var c = null; try { c = JSON.parse(get(CONSENT) || 'null'); } catch (e) {} return c && c.v === 1 ? c : { v: 1 }; }
  function saveAnswers(c) { c.v = 1; c.at = Date.now(); put(CONSENT, JSON.stringify(c)); }
  function privateFlag() { return answers().private === true; }
  function consented() { return answers().on === true; }
  function asked() { var o = answers().on; return o === true || o === false; }

  // ── who she is and whether syncing is on ──
  function token() { return get(SESSION) || ''; }
  function email() { try { var c = JSON.parse(get(ACCOUNT) || 'null'); return c && c.account && c.account.email ? String(c.account.email).toLowerCase() : ''; } catch (e) { return ''; } }
  function remembering() { return !w.WGConsent || !w.WGConsent.state || !!w.WGConsent.state.remember; }
  function enabled() { return !!token() && remembering() && consented(); }

  // ── network ──
  function api(method, path, body, keepalive) {
    var tok = token(); if (!tok) return Promise.resolve({ ok: false, status: 401, error: 'signed_out' });
    var h = { authorization: 'Bearer ' + tok }; if (body !== undefined) h['content-type'] = 'application/json';
    return fetch(PAY_API + path, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), keepalive: !!keepalive })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; }); });
  }

  // ── writes on this phone: stamp the key, then push soon ──
  function noteWrite(k, removed) {
    if (applying || !eligible(k) || !remembering()) return;
    var m = loadMeta();
    if (removed) {
      if (!(k in m.at) && !(k in m.h)) { delete m.lo[k]; return; } // she never had it synced, so there is nothing to remove
      m.tomb[k] = Date.now(); delete m.at[k]; delete m.h[k]; delete m.lo[k];
    } else {
      var v = get(k); if (v == null) return;
      if (m.h[k] === hash(v)) return; // saved again unchanged
      m.at[k] = Date.now(); delete m.tomb[k]; delete m.lo[k]; delete m.h[k];
    }
    m.pending = 1; saveMeta();
    if (enabled()) schedule();
    else if (!removed) askLater();
  }
  function schedule() { if (timer) clearTimeout(timer); timer = setTimeout(function () { timer = null; flush(false); }, DEBOUNCE); }
  function entryFor(m, k) {
    if (k in m.tomb && !(k in m.at)) return { deleted: true, at: m.tomb[k] };
    var v = get(k); if (v == null || !(k in m.at)) return null;
    if (v.length > MAX_VALUE) { state.skipped++; return null; }
    return { v: v, at: m.at[k] };
  }

  // Sends what changed here. Used after a write; syncNow does the full two-way merge.
  function flush(keepalive) {
    if (!enabled()) return Promise.resolve({ ok: false, reason: 'off' });
    var m = loadMeta(), batch = {}, n = 0;
    Object.keys(m.at).concat(Object.keys(m.tomb)).forEach(function (k) {
      if (m.h[k] !== undefined && k in m.at && m.h[k] === hash(get(k))) return; // already in the account as it is now
      if (k in m.tomb && !(k in m.at) && m.h[k] === 'tomb') return;
      var e = entryFor(m, k); if (e && n < CHUNK_KEYS) { batch[k] = e; n++; }
    });
    if (!n) { m.pending = 0; saveMeta(); return Promise.resolve({ ok: true }); }
    return send(batch, keepalive).then(function (r) { if (r && r.stale && r.stale.length) return syncNow(); return r; });
  }
  function send(batch, keepalive) {
    return api('POST', '/account/entries', { entries: batch }, keepalive).then(function (j) {
      var m = loadMeta();
      if (j.ok) {
        Object.keys(batch).forEach(function (k) { if ((j.stale || []).indexOf(k) < 0) { if (batch[k].deleted) m.h[k] = 'tomb'; else m.h[k] = hash(batch[k].v); } });
        state.pushed += (j.applied || []).length; state.lastError = '';
        var left = Object.keys(m.at).some(function (k) { return m.h[k] !== hash(get(k) || ''); });
        m.pending = left ? 1 : 0; saveMeta();
      } else { state.lastError = j.error || ('http_' + j.status); if (j.status === 413) { Object.keys(batch).forEach(function (k) { m.lo[k] = 1; }); saveMeta(); } }
      return j;
    }, function () { state.lastError = 'network'; return { ok: false, error: 'network' }; });
  }

  // ── the two-way merge ──
  function applyPulled(k, e, m, changed) {
    applying = true;
    try {
      if (e.deleted) { if (get(k) != null) { del(k); changed.push(k); } m.tomb[k] = e.at; delete m.at[k]; m.h[k] = 'tomb'; }
      else { if (get(k) !== e.v) { put(k, e.v); changed.push(k); } m.at[k] = e.at; delete m.tomb[k]; m.h[k] = hash(e.v); }
      delete m.lo[k];
    } finally { applying = false; }
  }
  function merge(server, wipedAt) {
    var m = loadMeta(), em = email(), changed = [], push = {}, noFresh = false;
    if (m.email && em && m.email !== em) { resetStamps(em); m = meta; noFresh = true; } // another woman's entries are on this phone
    if (!m.email) m.email = em;
    if (wipedAt && wipedAt > (m.wiped || 0)) { // she deleted her entries from her account on another phone: keep what is here, here
      var had = m.wiped > 0 || Object.keys(m.at).length > 0 || Object.keys(m.h).length > 0;
      m.wiped = wipedAt; m.at = {}; m.tomb = {}; m.h = {}; m.lo = {};
      if (had || true) noFresh = true;
    }
    var local = localKeys(), seen = {};
    Object.keys(server).forEach(function (k) {
      var e = server[k]; if (!eligible(k) || !e) return; seen[k] = 1;
      var L = Math.max(m.at[k] || 0, m.tomb[k] || 0);
      if (e.at > L) { applyPulled(k, e, m, changed); }
      else if (e.at < L) { var x = entryFor(m, k); if (x) push[k] = x; }
      else if (!e.deleted && get(k) === e.v) m.h[k] = hash(e.v);
    });
    local.forEach(function (k) {
      if (seen[k] || m.lo[k]) return;
      var v = get(k); if (v == null) return;
      if (!(k in m.at)) { // nothing stamped it: it was saved before syncing existed, or on another account
        if (noFresh) { m.lo[k] = 1; return; }
        if (v.length > MAX_VALUE) { state.skipped++; m.lo[k] = 1; return; }
        m.at[k] = Date.now();
      }
      var x = entryFor(m, k); if (x) push[k] = x;
    });
    Object.keys(m.tomb).forEach(function (k) { if (!seen[k] && !(k in m.at) && m.h[k] !== 'tomb') { var x = entryFor(m, k); if (x) push[k] = x; } });
    saveMeta();
    return { changed: changed, push: push };
  }

  function sendAll(push) {
    var keys = Object.keys(push), chain = Promise.resolve({ ok: true }), i = 0;
    while (i < keys.length) {
      var batch = {}, bytes = 0, n = 0;
      while (i < keys.length && n < CHUNK_KEYS && bytes < CHUNK_BYTES) { var e = push[keys[i]]; batch[keys[i]] = e; bytes += (e.v || '').length; n++; i++; }
      chain = chain.then((function (b) { return function (prev) { return prev && prev.ok === false ? prev : send(b, false); }; })(batch));
    }
    return chain;
  }

  function syncNow() {
    if (!enabled()) return Promise.resolve({ ok: false, reason: token() ? 'remember_off' : 'signed_out' });
    if (running) { rerun = true; return running; }
    running = api('GET', '/account/entries').then(function (j) {
      if (!j.ok) { state.lastError = j.error || ('http_' + j.status); return { ok: false, error: state.lastError }; }
      var r = merge(j.entries || {}, +j.wiped_at || 0);
      if (r.changed.length) {
        state.pulled += r.changed.length;
        if (r.changed.some(function (k) { return STAGE_KEY.test(k); })) d.dispatchEvent(new CustomEvent('wg:saved'));
        d.dispatchEvent(new CustomEvent('wg:synced', { detail: { keys: r.changed } }));
      }
      return sendAll(r.push).then(function (x) { state.lastSync = Date.now(); if (x && x.ok !== false) state.lastError = ''; try { w.sessionStorage.setItem('wg_sync_pull_at', String(Date.now())); } catch (e) {} return { ok: !x || x.ok !== false, pulled: r.changed.length, pushed: Object.keys(r.push).length }; });
    }, function () { state.lastError = 'network'; return { ok: false, error: 'network' }; }).then(function (x) {
      running = null; if (rerun) { rerun = false; syncNow(); } return x;
    });
    return running;
  }

  // Deletes every entry from her account. This phone, and her other phones, keep their own copies.
  function wipe() {
    if (!token()) return Promise.resolve({ ok: false, reason: 'signed_out' });
    return api('POST', '/account/entries/delete', {}).then(function (j) {
      if (!j.ok) return { ok: false, error: j.error || ('http_' + j.status) };
      var m = loadMeta(); m.wiped = +j.wiped_at || Date.now(); m.at = {}; m.tomb = {}; m.h = {}; m.lo = {}; m.pending = 0;
      localKeys().forEach(function (k) { m.lo[k] = 1; }); // what is here stays here, and is sent again only when she changes it
      saveMeta();
      return { ok: true };
    }, function () { return { ok: false, error: 'network' }; });
  }

  // ── hook the writes once ──
  var proto = w.Storage && w.Storage.prototype;
  if (proto && !proto.__wgSync) {
    var setI = proto.setItem, remI = proto.removeItem;
    proto.setItem = function (k) { var r = setI.apply(this, arguments); try { if (this === w.localStorage) noteWrite(String(k), false); } catch (e) {} return r; };
    proto.removeItem = function (k) { var r = remI.apply(this, arguments); try { if (this === w.localStorage) noteWrite(String(k), true); } catch (e) {} return r; };
    proto.__wgSync = true;
  }

  // ── what she sees: the consent button, and the signed-out line ──
  var path = w.location.pathname.replace(/\.html$/, '').replace(/\/index$/, '/');
  function quiet() { try { if (w.WGApp && w.WGApp.quiet) return !!w.WGApp.quiet(); } catch (e) {} return /mind-check-in|the-wait-check-in|warning-signs|loss|miscarriage|stillbirth|when-to-take-your-baby-to-hospital/.test(path); }
  function showsHere() { return !quiet() && (/\/tools\//.test(path) || /^\/app\/?$/.test(path)); }
  function sess(k, v) { try { if (v === undefined) return w.sessionStorage.getItem(k); w.sessionStorage.setItem(k, v); } catch (e) {} return null; }
  function el(tag, cls, text) { var e = d.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function css() {
    if (d.getElementById('wgsync-css')) return;
    var st = el('style'); st.id = 'wgsync-css';
    st.textContent = '.wgsync-note{position:fixed;left:12px;right:12px;bottom:calc(var(--wg-nav-h,0px) + 12px);z-index:60;max-width:520px;margin:0 auto;box-sizing:border-box;padding:14px 16px;background:#fff;color:var(--ink,#33322A);border:2px solid var(--ink,#33322A);border-radius:16px;box-shadow:var(--sticker-sm,4px 4px 0 var(--ink,#33322A));font:inherit;font-size:.95rem;line-height:1.4}.wgsync-note p{margin:0}.wgsync-note .cta-wrap{margin-bottom:0}.wgsync-note .btn{width:100%;justify-content:center;box-sizing:border-box}.wgsync-note a{font-weight:800}.wgsync-row{display:flex;gap:16px;flex-wrap:wrap;align-items:center}.wgsync-link{background:none;border:0;padding:6px 0;font:inherit;font-weight:800;text-decoration:underline;cursor:pointer;color:inherit}';
    d.head.appendChild(st);
  }
  function drop() { var n = d.querySelector('.wgsync-note'); if (n) n.remove(); }
  function showConsent() {
    if (d.querySelector('.wgsync-note') || !showsHere() || !token() || !remembering() || asked() || sess('wg_sync_asked')) return;
    if (!localKeys().length && !/^\/app\/?$/.test(path)) return;
    sess('wg_sync_asked', '1'); css();
    var n = el('div', 'wgsync-note'); n.setAttribute('role', 'region'); n.setAttribute('aria-label', 'Keep your entries in your account');
    n.appendChild(el('p', '', 'Your entries are saved on this phone. You can also keep them in your account, so they come back on any phone you sign in on.'));
    var wrap = el('div', 'cta-wrap');
    var yes = el('button', 'btn btn-primary', 'Keep my entries in my account so they follow me to any phone'); yes.type = 'button';
    yes.addEventListener('click', function () { api_consent(true); drop(); });
    wrap.appendChild(yes); n.appendChild(wrap);
    var row = el('div', 'wgsync-row');
    var more = el('a', '', 'How this works'); more.href = '/legal/consumer-health-data';
    var no = el('button', 'wgsync-link', 'No thanks'); no.type = 'button'; no.addEventListener('click', function () { api_consent(false); drop(); });
    row.appendChild(more); row.appendChild(no); n.appendChild(row);
    d.body.appendChild(n);
  }
  function showNudge() {
    if (token() || !remembering() || !showsHere() || sess('wg_sync_nudge') || d.querySelector('.wgsync-note')) return;
    sess('wg_sync_nudge', '1'); css();
    var n = el('div', 'wgsync-note'); n.setAttribute('role', 'region');
    n.appendChild(el('p', '', 'Your entries are only on this phone. Add your email to keep them if you change or lose it.'));
    var row = el('div', 'wgsync-row');
    var a = el('a', '', 'Add your email'); a.href = '/app/?keep=1';
    a.addEventListener('click', function (e) { if (w.WGAccountUI && w.WGAccountUI.makeItYours) { e.preventDefault(); drop(); w.WGAccountUI.makeItYours(); } });
    var x = el('button', 'wgsync-link', 'Not now'); x.type = 'button'; x.addEventListener('click', drop);
    row.appendChild(a); row.appendChild(x); n.appendChild(row);
    var bar = d.querySelector('.wg-app-bar'); // the add-to-home-screen bar may be showing: stand above it
    if (bar) n.style.bottom = 'calc(var(--wg-nav-h,0px) + ' + (bar.offsetHeight + 24) + 'px)';
    d.body.appendChild(n);
  }
  var askTimer = null;
  function askLater() { // after a save: the consent button when signed in, the signed-out line when not
    if (askTimer) return;
    askTimer = setTimeout(function () { askTimer = null; if (token()) showConsent(); else showNudge(); }, token() ? 700 : 3500);
  }

  function api_consent(on) {
    var c = answers(); c.on = !!on; saveAnswers(c);
    d.dispatchEvent(new CustomEvent('wg:sync-consent', { detail: { on: !!on } }));
    if (on) { loadMeta().pending = 1; saveMeta(); return syncNow(); }
    return Promise.resolve({ ok: true });
  }
  function api_private(on) {
    if (on === undefined) return privateFlag();
    var c = answers(); c.private = !!on; saveAnswers(c);
    d.dispatchEvent(new CustomEvent('wg:sync-consent', { detail: { private: !!on } }));
    return enabled() ? syncNow() : Promise.resolve({ ok: true });
  }

  w.WGSync = {
    syncNow: syncNow,
    wipe: wipe,
    consent: api_consent,
    consented: consented,
    asked: asked,
    privateOn: api_private,
    applying: function () { return applying; },
    eligible: eligible,
    status: function () {
      var m = loadMeta();
      return { signedIn: !!token(), remember: remembering(), consented: consented(), private: privateFlag(), enabled: enabled(), lastSync: state.lastSync, lastError: state.lastError, pending: !!m.pending, pushed: state.pushed, pulled: state.pulled, skipped: state.skipped, keys: Object.keys(m.h).filter(function (k) { return m.h[k] !== 'tomb'; }).length };
    }
  };

  // ── when it runs ──
  function onLoad() {
    // No answer on this phone yet. If her account already holds entries she said yes on another phone, so this one joins in.
    // The first look only reads; nothing leaves this phone until she has said yes.
    if (token() && remembering() && !asked()) {
      api('GET', '/account/entries').then(function (j) {
        if (j && j.ok && Object.keys(j.entries || {}).length) api_consent(true); else setTimeout(showConsent, 900);
      }, function () {});
      return;
    }
    if (!enabled()) return;
    var last = 0; try { last = +w.sessionStorage.getItem('wg_sync_pull_at') || 0; } catch (e) {}
    if (loadMeta().pending || Date.now() - last > PULL_EVERY) syncNow();
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', onLoad); else onLoad();
  d.addEventListener('wg:account', function () { if (enabled()) syncNow(); else if (token() && !asked()) onLoad(); });
  d.addEventListener('visibilitychange', function () {
    if (d.visibilityState === 'hidden') { if (timer) { clearTimeout(timer); timer = null; flush(true); } }
    else if (enabled() && Date.now() - state.lastSync > PULL_EVERY) syncNow();
  });
})(window, document);
