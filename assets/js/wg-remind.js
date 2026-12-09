/* Wholesome Girlies: reminders by phone notification and email, and the weekly news alert (CLAUDE.md section 10, "Reminders").
 *
 * Loaded on every page after wg-remind-core.js (the rule book) and before wg-capture.js (scripts/add-app-tags.py).
 *   1. One yes covers every reminder tool. The card under a reminder tool's result offers it, and a sheet asks once the
 *      result has been seen (at most every 3 days, never after the fifth "Not now", never on the quiet pages).
 *   2. Phone notifications: the yes asks the phone's own permission box, subscribes to push with mode "remind" and her
 *      hour (8am unless she changes it). The server sends one plain push a day; sw.js writes the words from the list
 *      this file keeps in IndexedDB ("wg-remind", key "state"). Her dates never leave the phone for a notification.
 *   3. Email: where push cannot work (iPhone Safari, or notifications blocked), or when she adds it, she gives her email
 *      and ticks the consent line. The server then keeps only what the emails need: each reminder's day and key for the
 *      next 45 days (POST /remind/sync), deleted after the email goes and all of it when she switches email off.
 *   4. My settings (wg-settings.js, loaded by settings()) holds the Reminders page: all reminders, the time of day, the news
 *      row, and a phone and an email switch per tool, grouped as dates, appointments, checklists, routines and the Mind
 *      Check-in. Privacy choices keeps one line and a button that opens it.
 * Keys: wg_remind_v1 (her choices, appointment dates, the tools she opened; syncs to her account with her other entries) and
 * wg_remind_tok (the email reminders' device token; not a saved entry and not in the backup code).
 * Events: remind_opt_in and remind_change with remind_channel and remind_surface, remind_not_now with remind_tool.
 * Never a date, a stage or an entry. Text goes in with textContent.
 */
(function (w, d) {
  'use strict';
  var C = w.WGRemindCore; if (!C) return;
  var A = w.WGApp || null;
  var PAY = 'https://wg-pay.realjaymes.workers.dev';
  try {
    if (/^(localhost|127\.0\.0\.1)$/.test(w.location.hostname)) { var po = w.localStorage.getItem('wg_pay_api'); if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(po || '')) PAY = po; }
  } catch (e) {}
  var KEY = 'wg_remind_v1', TOK = 'wg_remind_tok', PUSH_JSON = '/assets/data/push.json?v=20261106a', NEWS_JSON = '/assets/data/news.json?v=20261207a';
  var path = w.location.pathname.replace(/\.html$/, '').replace(/\/index$/, '/');
  var bare = path.replace(/\/$/, '');
  var TOOL = C.BY_PATH[bare] || null;
  var QUIET_RX = /mind-check-in|the-wait-check-in|warning-signs|loss|miscarriage|stillbirth|when-to-take-your-baby-to-hospital/;
  var USED_KEYS = { wait: 'wg_wait_checkin_v1', mind: 'wg_mind_checkin_v1', foods: 'wg_first_foods_v1', night: 'wg_night_rota_v1', partner: 'wg_partner_support_planner_v1' };
  var DAY = 864e5;

  function quiet() { return (A && A.quiet ? A.quiet() : false) || QUIET_RX.test(path); }
  function ls(k) { try { return w.localStorage.getItem(k); } catch (e) { return null; } }
  function lset(k, v) { try { w.localStorage.setItem(k, v); } catch (e) {} }
  function ldel(k) { try { w.localStorage.removeItem(k); } catch (e) {} }
  function jr(k) { try { var o = JSON.parse(ls(k) || 'null'); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch (e) { return null; } }
  function track(o) { try { (w.dataLayer = w.dataLayer || []).push(o); } catch (e) {} }
  function mk(tag, cls, text) { var e = d.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function today() { return C.localIso(new Date()); }
  function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos'; } catch (e) { return 'Africa/Lagos'; } }
  function hourText(h) { return (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? 'am' : 'pm'); }
  function qp(n) { var r = new RegExp('[?&]' + n + '=([^&]*)').exec(w.location.search); return r ? decodeURIComponent(r[1]) : ''; }
  var local = /^(localhost|127\.0\.0\.1)$/.test(w.location.hostname);

  // ── her choices, on this phone ──────────────────────────────────────────
  function prefs() {
    var o = jr(KEY) || {}, p = { v: 1 };
    p.yes = +o.yes || 0;
    p.anchor = C.dn(o.anchor) != null ? o.anchor : '';
    p.no = Array.isArray(o.no) ? o.no.filter(function (x) { return +x > 0; }).slice(-5) : [];
    p.hour = Number.isInteger(o.hour) && o.hour >= 0 && o.hour <= 23 ? o.hour : 8;
    p.push = !!o.push; p.email = !!o.email;
    p.tools = {}; C.TOOLS.forEach(function (t) { var x = o.tools && o.tools[t.id] || {}; p.tools[t.id] = { p: x.p !== false, e: x.e !== false }; });
    var n = o.news || {}; p.news = { p: n.p !== false, e: n.e !== false };
    p.appts = {}; ['antenatal', 'fertility', 'postnatal', 'paeds'].forEach(function (id) { if (o.appts && C.dn(o.appts[id]) != null) p.appts[id] = o.appts[id]; });
    p.opened = {}; if (o.opened) C.TOOLS.forEach(function (t) { if (o.opened[t.id]) p.opened[t.id] = 1; });
    p.sig = typeof o.sig === 'string' ? o.sig.slice(0, 40) : ''; p.synced = typeof o.synced === 'string' ? o.synced.slice(0, 10) : '';
    return p;
  }
  function save(p) { lset(KEY, JSON.stringify(p)); }
  function on(p) { return !!(p.yes && (p.push || p.email)); }

  // What the rule book needs, read from the tools' own keys. For one channel: 'p' (phone) or 'e' (email).
  function input(p, ch) {
    var f = jr('wg_stage_fertility_v1'), pr = jr('wg_stage_pregnancy_v1'), pp = jr('wg_stage_postpartum_v1'), dob = ls('wg_vax_dob');
    var used = {}; Object.keys(USED_KEYS).forEach(function (k) { if (ls(USED_KEYS[k])) used[k] = 1; });
    try { for (var i = 0; i < w.localStorage.length; i++) if (/^wg_feedsleep_/.test(w.localStorage.key(i))) { used.feeding = 1; break; } } catch (e) {}
    Object.keys(p.opened).forEach(function (k) { used[k] = 1; });
    var tools = {}; C.TOOLS.forEach(function (t) { tools[t.id] = !!p.tools[t.id][ch]; });
    return {
      fertility: f && f.v === 1 ? { lmp: f.lmp, cycle: f.cycle, starts: f.starts } : null,
      due: pr && pr.v === 1 ? pr.due : '', delivery: pp && pp.v === 1 ? pp.delivery : '', dob: typeof dob === 'string' ? dob.trim() : '',
      appts: p.appts, used: used, tools: tools, anchor: p.anchor || today()
    };
  }
  function events(p, ch) { return C.build(input(p, ch), today()); }
  function stageWord() { var u = jr('wg_streak_ui_v1') || {}; return u.chose || u.cur || u.stage || ''; }
  function remembering() { var c = w.WGConsent && w.WGConsent.state; return !c || c.remember !== false; }

  // ── the copy the service worker reads (IndexedDB, because a worker cannot read localStorage) ──
  var newsItems = null;
  function loadNews() {
    if (!newsItems) newsItems = w.fetch ? w.fetch(NEWS_JSON).then(function (r) { return r.json(); }).then(function (j) { return Array.isArray(j.items) ? j.items : []; }).catch(function () { return []; }) : Promise.resolve([]);
    return newsItems;
  }
  function idb(fn) {
    try {
      if (!w.indexedDB) return;
      var r = w.indexedDB.open('wg-remind', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onsuccess = function () { var db = r.result; try { var tx = db.transaction('kv', 'readwrite'); fn(tx.objectStore('kv')); tx.oncomplete = tx.onerror = function () { db.close(); }; } catch (e) { db.close(); } };
    } catch (e) {}
  }
  function mirror() {
    var p = prefs();
    if (!p.yes || !p.push || !remembering()) { idb(function (s) { s.delete('state'); }); return Promise.resolve(); }
    var ev = events(p, 'p').map(function (e) { return { day: e.day, key: e.key }; });
    return (p.news.p ? loadNews() : Promise.resolve([])).then(function (items) {
      var st = { v: 1, events: ev, seen: today(), news: { on: p.news.p, items: items, stage: stageWord(), weekday: 6 } };
      idb(function (s) { s.put(st, 'state'); });
    });
  }

  // ── email: the server keeps each reminder's day and key, nothing else ──
  function sig(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return String(h >>> 0); }
  function syncEmail(force) {
    var t = ls(TOK), p = prefs(); if (!t || !p.email || !p.yes) return Promise.resolve();
    var body = { hour: p.hour, tz: tz(), news: p.news.e, events: events(p, 'e').map(function (e) { return { day: e.day, key: e.key }; }) };
    var s = sig(JSON.stringify(body)), day = today();
    if (!force && p.sig === s && p.synced === day) return Promise.resolve();
    return w.fetch(PAY + '/remind/sync', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) }).then(function (r) {
      var q = prefs();
      if (r.status === 401) { ldel(TOK); q.email = false; save(q); return; }
      if (r.ok) { q.sig = s; q.synced = day; save(q); }
    }).catch(function () {});
  }
  function bearer() { return w.WGStreak && w.WGStreak.token ? w.WGStreak.token() : ''; }
    // Localhost only: ?acct=<email> shows the signed-in view without signing in.
  var FAKE_ACCT = /^(localhost|127\.0\.0\.1)$/.test(w.location.hostname) ? qp('acct') : '';
  function accountEmail() { if (FAKE_ACCT) return FAKE_ACCT; var a = jr('wg_account_v1'), e = a && a.account && a.account.email; return typeof e === 'string' && bearer() ? e : ''; }
  function registerEmail(email) {
    var p = prefs(), h = { 'content-type': 'application/json' }, t = bearer(); if (t) h.Authorization = 'Bearer ' + t;
    var body = { consent: true, hour: p.hour, tz: tz(), news: p.news.e }; if (email) body.email = email;
    return w.fetch(PAY + '/remind/register', { method: 'POST', headers: h, body: JSON.stringify(body) }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
      if (!j || !j.ok || typeof j.token !== 'string') return { ok: false, error: j && j.error };
      lset(TOK, j.token); var q = prefs(); q.email = true; if (!q.yes) { q.yes = Date.now(); q.anchor = today(); } save(q);
      syncEmail(true); return { ok: true, confirmed: !!j.confirmed };
    }).catch(function () { return { ok: false }; });
  }
  function emailOff() {
    var t = ls(TOK), p = prefs(); p.email = false; save(p); ldel(TOK);
    if (t) w.fetch(PAY + '/remind/off', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + t }, body: '{}' }).catch(function () {});
  }

  // ── phone notifications ─────────────────────────────────────────────────
  function iosVersion() { var m = /OS (\d+)_(\d+)/.exec(w.navigator.userAgent); return m ? +m[1] + (+m[2] / 100) : 0; }
  function isIos() { return A ? A.ios : /iPhone|iPad|iPod/.test(w.navigator.userAgent); }
  // Android browser tabs and computers can take push; an iPhone only in the installed app (iOS 16.4 or later).
  function pushPossible() {
    if (!('serviceWorker' in w.navigator) || !('PushManager' in w) || !('Notification' in w)) return false;
    if (isIos() && !((A && A.standalone) && iosVersion() >= 16.04)) return false;
    return w.Notification.permission !== 'denied';
  }
  var keyP = null;
  function vapid() {
    if (!keyP) keyP = w.fetch(PUSH_JSON).then(function (r) { return r.json(); }).then(function (c) { return c && c.VAPID_PUBLIC_KEY && c.VAPID_PUBLIC_KEY !== 'REPLACE_AT_DEPLOY' ? c.VAPID_PUBLIC_KEY : ''; }).catch(function () { return ''; });
    return keyP;
  }
  function b64(s) { var p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')), o = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
  function postSub(sub) {
    var p = prefs(), h = { 'content-type': 'application/json' }, t = bearer(); if (t) h.Authorization = 'Bearer ' + t;
    return w.fetch(PAY + '/push/subscribe', { method: 'POST', headers: h, body: JSON.stringify({ subscription: sub.toJSON(), hour: p.hour, tz: tz(), mode: 'remind' }) });
  }
  // Call from inside a tap: the phone's permission box needs it. Resolves true once she is subscribed.
  function pushOn() {
    if (!pushPossible()) return Promise.resolve(false);
    var perm;
    try { perm = w.Notification.requestPermission(); } catch (e) { return Promise.resolve(false); }
    return Promise.resolve(perm).then(function (res) {
      if (res !== 'granted') return false;
      return vapid().then(function (key) {
        if (!key) return false;
        return w.navigator.serviceWorker.ready.then(function (reg) {
          return reg.pushManager.getSubscription().then(function (s) { return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }); });
        }).then(function (sub) { return postSub(sub); }).then(function (r) {
          if (!r || !r.ok) return false;
          var p = prefs(); p.push = true; save(p); lset('wg_push_v1', JSON.stringify({ v: 1, on: 1 })); mirror(); return true;
        });
      });
    }).catch(function () { return false; });
  }
  function pushOff() {
    var p = prefs(); p.push = false; save(p); ldel('wg_push_v1'); mirror();
    if (!('serviceWorker' in w.navigator)) return;
    w.navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
      if (!sub) return;
      w.fetch(PAY + '/push/off', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(function () {});
      sub.unsubscribe().catch(function () {});
    }).catch(function () {});
  }
  function pushResubscribe() { // the hour changed
    if (!prefs().push || !('serviceWorker' in w.navigator)) return;
    w.navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) { if (sub) postSub(sub); }).catch(function () {});
  }

  // ── saying yes ──────────────────────────────────────────────────────────
  function sayYes() {
    var p = prefs();
    if (!p.yes) { p.yes = Date.now(); p.anchor = today(); }
    save(p);
    // Reminders read the dates saved on this phone, so remembering them has to be on.
    try { var c = w.WGConsent && w.WGConsent.state; if (c && !c.remember && w.WGConsent.apply) w.WGConsent.apply({ analytics: c.analytics, advertising: c.advertising, remember: true }); } catch (e) {}
  }

  // ── styles ──────────────────────────────────────────────────────────────
  var css =
    '.wgr-card{margin:18px 0 0;background:var(--olive-t,#E3E6CC);border:2px solid var(--ink,#33322A);border-radius:18px;box-shadow:var(--sticker-md,4px 4px 0 #33322A);padding:16px 16px 14px;text-align:left;clear:both}' +
    '.wgr-card h3{margin:0 0 6px;font-size:1.12rem}.wgr-card p{margin:0}.wgr-card .muted{font-size:.92rem}' +
    '.wgr-link{background:none;border:0;padding:0;font:inherit;font-weight:700;color:var(--plum,#33322A);text-decoration:underline;cursor:pointer}' +
    '.wgr-lock{margin:10px 0 0;border-radius:14px;padding:10px;background:linear-gradient(160deg,#5b6a7d,#2f3947);color:#fff}' +
    '.wgr-lock .t{font-size:.72rem;opacity:.8;text-align:center;margin:0 0 6px}' +
    '.wgr-note{display:flex;gap:9px;align-items:center;background:rgba(255,255,255,.88);color:#1d1d1b;border-radius:12px;padding:8px 10px}' +
    '.wgr-note i{flex:none;width:28px;height:28px;border-radius:7px;background:var(--olive,#6E7A3F);display:block}' +
    '.wgr-note b{display:block;font-size:.84rem;line-height:1.2}.wgr-note span{display:block;font-size:.8rem;line-height:1.25;color:#444}.wgr-note em{margin-left:auto;font-style:normal;font-size:.72rem;color:#555;align-self:flex-start}' +
    '.wgr-today{margin:0 0 14px;padding:12px 14px;border:2px solid var(--ink,#33322A);border-radius:14px;background:var(--mustard-t,#F6E4BC);box-shadow:var(--sticker-sm,3px 3px 0 #33322A)}.wgr-today b{display:block;font-size:.8rem;text-transform:uppercase;letter-spacing:.05em}.wgr-today p{margin:4px 0 0;font-weight:700}' +
    '.wgr-appt{display:grid;gap:6px;margin:12px 0 0}.wgr-appt label{font-weight:800;font-size:.95rem}.wgr-appt input{font:inherit;padding:10px 12px;border:2px solid var(--ink,#33322A);border-radius:12px;background:#fff;max-width:220px}.wgr-appt small{color:var(--plum-soft,#66645A)}' +
    '.wgr-sheet{position:fixed;left:0;right:0;bottom:var(--wg-nav-h,0px);z-index:880;max-width:560px;margin:0 auto;background:#FBF8EF;border:2px solid var(--ink,#33322A);border-bottom:0;border-radius:22px 22px 0 0;box-shadow:0 -4px 0 rgba(51,50,42,.12);padding:18px 18px 20px;max-height:78vh;overflow:auto;transform:translateY(112%);transition:transform .35s ease;visibility:hidden}' +
    '.wgr-sheet.on{transform:none;visibility:visible}.wgr-sheet h3{margin:0 0 6px;font-size:1.15rem;padding-right:34px}.wgr-sheet p{margin:0}.wgr-sheet .muted{font-size:.92rem}' +
    '.wgr-x{position:absolute;right:8px;top:8px;width:36px;height:36px;border:0;background:none;font-size:1.4rem;line-height:1;color:var(--plum-soft,#66645A);cursor:pointer;border-radius:50%}' +
    '.wgr-cover{margin:8px 0 0;font-size:.86rem;color:var(--plum-soft,#66645A);line-height:1.4}' +
    '.wgr-form{display:grid;margin:12px 0 0}.wgr-form input[type=email]{width:100%;box-sizing:border-box;padding:12px 14px;font:inherit;border:2px solid var(--ink,#33322A);border-radius:12px;background:#fff}' +
    '.wgr-consent{display:flex;gap:8px;align-items:flex-start;font-size:.86rem;line-height:1.4;color:var(--plum-soft,#66645A);margin:10px 0 0}.wgr-consent input{margin-top:3px;flex:none}.wgr-msg{font-weight:800;margin:8px 0 0}' +
    '.wgr-install{margin:16px 0 0;padding:12px;border:2px dashed var(--ink,#33322A);border-radius:14px;background:#fff}.wgr-install h4{margin:0 0 4px;font-size:.98rem}.wgr-install p{font-size:.9rem}' +
    '.wgr-done{font-weight:800;margin:0 0 6px}.wgr-calask{margin:16px 0 0;padding:14px 0 0;border-top:2px dashed rgba(51,50,42,.3)}.wgr-calask h4{margin:0 0 4px;font-size:1.05rem}' +
    '.wgr-weekly{margin:6px 0 4px;padding:12px;border:2px dashed var(--ink,#33322A);border-radius:14px;background:#fff}.wgr-weekly h4{margin:0 0 4px;font-size:1.02rem}' +
    '.wgr-tile{display:flex;gap:10px;align-items:flex-start;padding:11px 12px;background:#fff;border:2px solid var(--ink,#33322A);border-radius:14px;cursor:pointer}.wgr-tile input{flex:none;width:20px;height:20px;margin:2px 0 0;accent-color:var(--olive,#6E7A3F)}.wgr-tile b{display:block;line-height:1.25}.wgr-tile small{display:block;font-size:.84rem;color:var(--plum-soft,#66645A);line-height:1.3;margin-top:2px}.wgr-tile:has(input:checked){background:var(--olive-t,#E3E6CC)}' +
    '.wgr-sheet .wgr-tile{margin:12px 0 0}.wgr-mail{display:grid;gap:0;margin:4px 0 0}.wgr-mail input[type=email]{width:100%;box-sizing:border-box;padding:12px 14px;font:inherit;border:2px solid var(--ink,#33322A);border-radius:12px;background:#fff;margin-top:6px}' +
    '.wgr-srow{display:flex;align-items:center;gap:10px;justify-content:space-between;padding:11px 0;border-top:1px solid rgba(51,50,42,.18)}.wgr-srow:first-of-type{border-top:0}.wgr-srow b{display:block;line-height:1.25}.wgr-srow small{display:block;font-size:.84rem;color:var(--plum-soft,#66645A)}.wgr-srow .wgr-link{flex:none}' +
    '/* Privacy choices */' +
    '.wgr-priv{display:block;margin:0 0 14px;padding:14px;border:2px solid var(--ink,#33322A);border-radius:16px;background:#fff;color:var(--ink,#33322A);text-align:left;font-size:.92rem}' +
    '.wgr-priv h4{display:block;margin:0 0 4px;font-size:1.05rem}.wgr-priv p{display:block;margin:0;color:var(--plum-soft,#66645A);line-height:1.4}' +
    '.wgr-h{display:grid;grid-template-columns:1fr 54px 54px;gap:6px;align-items:center;margin:12px 0 4px;font-size:.74rem;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:var(--plum-soft,#66645A);text-align:center}.wgr-h span:first-child{text-align:left}' +
    '.wgr-r{display:grid;grid-template-columns:1fr 54px 54px;gap:6px;align-items:center;padding:9px 0;border-top:1px solid #e6e2d4}.wgr-r b{display:block;font-weight:800;line-height:1.25}.wgr-r small{display:block;color:var(--plum-soft,#66645A);font-size:.8rem;line-height:1.3}.wgr-r .sw{justify-self:center}' +
    '.wgr-r.top{border-top:2px solid var(--ink,#33322A);padding:11px 0}.wgr-r.top b{font-size:1rem}' +
    '.wgr-sw{position:relative;display:inline-block;width:44px;height:26px;flex:none}.wgr-sw input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer;z-index:1}' +
    '.wgr-sw span{position:absolute;inset:0;border-radius:99px;background:#cfcbbb;border:2px solid var(--ink,#33322A);transition:.15s}.wgr-sw span::after{content:"";position:absolute;left:2px;top:2px;width:18px;height:18px;border-radius:50%;background:#fff;border:2px solid var(--ink,#33322A);box-sizing:border-box;transition:.15s}' +
    '.wgr-sw input:checked+span{background:var(--olive,#6E7A3F)}.wgr-sw input:checked+span::after{left:20px}.wgr-sw input:focus-visible+span{outline:3px solid var(--denim,#6F93BF);outline-offset:2px}.wgr-sw input:disabled+span{opacity:.45}' +
    '.wgr-time{display:flex;align-items:center;gap:10px;margin:12px 0 0}.wgr-time label{font-weight:800;flex:1}.wgr-time select{font:inherit;padding:8px 10px;border:2px solid var(--ink,#33322A);border-radius:10px;background:#fff}' +
    '.wgr-news{display:block;margin-top:12px;padding:2px 10px 4px;background:var(--mustard-t,#F6E4BC);border-radius:12px}.wgr-news .wgr-r{border-top:0}' +
    '.wgr-priv details{margin:8px 0 0;border-top:1px solid #e6e2d4}.wgr-priv summary{cursor:pointer;font-weight:800;padding:10px 0;list-style:none;display:flex;justify-content:space-between;gap:8px}.wgr-priv summary::-webkit-details-marker{display:none}.wgr-priv summary::after{content:"+";font-size:1.2rem;line-height:1}.wgr-priv details[open]>summary::after{content:"\\2212"}.wgr-priv summary em{font-style:normal;font-weight:400;color:var(--plum-soft,#66645A);margin-left:auto;font-size:.82rem}' +
    '.wgr-pform{display:block;margin:12px 0 0;padding:12px;border:2px dashed var(--ink,#33322A);border-radius:12px}.wgr-pmsg{display:block;margin:8px 0 0;font-weight:800;color:var(--ink,#33322A)}';
  // The cookie library resets every element inside #cc-main with an id selector, so the Privacy choices rules need the same weight.
  var cut = css.indexOf('/* Privacy choices */'), cssPriv = css.slice(cut).replace('/* Privacy choices */', '').replace(/(^|\})([^{}]+)\{/g, function (m, a, sel) { return a + sel.split(',').map(function (x) { return '#cc-main ' + x.trim(); }).join(',') + '{'; });
  var cssSet = css.slice(cut).replace('/* Privacy choices */', '').replace(/(^|\})([^{}]+)\{/g, function (m, a, sel) { return a + sel.split(',').map(function (x) { return '.wgset-sheet ' + x.trim(); }).join(',') + '{'; });
  css = css.slice(0, cut) + cssPriv + cssSet;
  function style() { if (d.getElementById('wgr-css')) return; var s = mk('style'); s.id = 'wgr-css'; s.textContent = css; d.head.appendChild(s); }

  // ── pieces ──────────────────────────────────────────────────────────────
  var COVER = 'One yes covers every reminder tool, and news about new games, tools and reports.';
  function hintFor(id) { var k = Object.keys(C.TEXT).filter(function (x) { return C.TEXT[x].tool === id; }).sort(function (a, b) { return C.TEXT[b].pri - C.TEXT[a].pri; })[0]; return k ? C.TEXT[k].hint + ' Tap to see.' : 'Tap to see today’s update.'; }
  function lockPreview(hour) {
    var l = mk('div', 'wgr-lock'); l.appendChild(mk('p', 't', 'On your lock screen at ' + hourText(hour)));
    var n = mk('div', 'wgr-note'); n.appendChild(mk('i'));
    var t = mk('div'); t.appendChild(mk('b', '', 'Girlies reminder')); t.appendChild(mk('span', '', hintFor(TOOL ? TOOL.id : 'period'))); n.appendChild(t); n.appendChild(mk('em', '', 'now'));
    l.appendChild(n); return l;
  }
  function ask(id) { var s = C.ASK[id] || 'Get reminders'; return s.replace(/^Get /, 'Want ') + '?'; }
  function privacyOpen() { settings(TOOL ? 'tool:' + TOOL.id : 'remind'); }
  // My settings loads on demand, the first time she opens it.
  var SETTINGS_JS = '/assets/js/wg-settings.js?v=20261207b', setP = null;
  function settings(section) {
    if (w.WGSettings) { w.WGSettings.open(section); return; }
    if (!setP) setP = new Promise(function (res) { var sc = mk('script'); sc.src = SETTINGS_JS; sc.onload = res; sc.onerror = function () { setP = null; res(); }; d.head.appendChild(sc); });
    setP.then(function () { if (w.WGSettings) w.WGSettings.open(section); });
  }
  function setTool(id, v) { var p = prefs(); if (!p.tools[id]) return; p.tools[id].p = v; p.tools[id].e = v; if (v) sayYes(); save(p); changed('tool'); refreshCard(); refreshPrivacy(); }
  function btn(cls, text, fn) { var b = mk('button', 'btn ' + cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function wrap1(b) { var x = mk('div', 'cta-wrap'); x.appendChild(b); return x; }
  function row2(a, b) { var r = mk('div', 'cta-row'); r.appendChild(a); r.appendChild(b); return r; }
  function healthLink() { var a = mk('a', '', 'How we handle health data'); a.href = '/legal/consumer-health-data'; return a; }

  // The email form, used in the sheet, the card and Privacy choices. done(result) runs after the server answers.
  function emailForm(done) {
    var f = mk('form', 'wgr-form'); f.noValidate = true;
    var known = accountEmail(), em = null;
    if (known) f.appendChild(mk('p', 'muted', 'We will send them to ' + known + '.'));
    else { em = mk('input'); em.type = 'email'; em.placeholder = 'you@gmail.com'; em.autocomplete = 'email'; em.setAttribute('aria-label', 'Your email'); f.appendChild(em); }
    var cl = mk('label', 'wgr-consent'), cb = mk('input'); cb.type = 'checkbox'; cb.setAttribute('data-wgr-consent', '1');
    var ct = mk('span', '', 'I agree that Wholesome Girlies keeps the dates my reminders need, to email them to me. They are deleted when I switch email reminders off. ');
    ct.appendChild(healthLink()); cl.appendChild(cb); cl.appendChild(ct); f.appendChild(cl);
    var b = mk('button', 'btn btn-primary', 'Email me my reminders'); b.type = 'submit'; f.appendChild(wrap1(b));
    var msg = mk('p', 'wgr-msg'); msg.hidden = true; f.appendChild(msg);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = em ? em.value.trim() : '';
      if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { msg.hidden = false; msg.textContent = 'Please type your email address.'; return; }
      if (!cb.checked) { msg.hidden = false; msg.textContent = 'Please tick the box so we can keep the dates your emails need.'; return; }
      b.disabled = true; msg.hidden = true;
      registerEmail(em ? v : '').then(function (r) {
        b.disabled = false;
        if (!r.ok) { msg.hidden = false; msg.textContent = r.error === 'slow_down' ? 'Too many tries. Please wait a little and try again.' : 'We could not save that. Check your connection and try again.'; return; }
        track({ event: 'remind_opt_in', remind_channel: 'email', remind_surface: f.getAttribute('data-surface') || 'sheet' });
        done(r);
      });
    });
    return f;
  }

  // ── the sheet ───────────────────────────────────────────────────────────
  var sheet = null;
  function closeSheet() { if (!sheet) return; var s = sheet; sheet = null; s.classList.remove('on'); setTimeout(function () { s.remove(); }, 400); refreshCard(); }
  function openSheet(step, extra) {
    style(); asked = true; // any sheet she opens counts as the ask, so the timed popup never lands on top of it
    if (sheet) { sheet.remove(); sheet = null; }
    var s = mk('div', 'wgr-sheet'); s.setAttribute('role', 'dialog'); s.setAttribute('aria-label', 'Reminders');
    var x = mk('button', 'wgr-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.addEventListener('click', closeSheet); s.appendChild(x);
    ({ ask: wk() ? fillAskCycle : fillAsk, email: fillEmail, done: fillDone, weekly: fillWeeklyDone, cal: fillCalAsk })[step](s, extra || {});
    d.body.appendChild(s); sheet = s;
    w.requestAnimationFrame(function () { w.requestAnimationFrame(function () { s.classList.add('on'); }); });
  }
  function fillAsk(s) {
    var p = prefs(), id = TOOL ? TOOL.id : 'period';
    s.appendChild(mk('h3', '', ask(id)));
    s.appendChild(mk('p', 'muted', 'This is how it looks on your phone. The words on your lock screen keep your dates private.'));
    s.appendChild(lockPreview(p.hour)); s.appendChild(mk('p', 'wgr-cover', COVER));
    var y = btn('btn-primary', 'Yes, remind me', function () { yesFlow('sheet'); }); y.setAttribute('data-wgr-yes', '1');
    var n = btn('btn-ghost', 'Not now', function () { var q = prefs(); q.no.push(Date.now()); q.no = q.no.slice(-5); save(q); track({ event: 'remind_not_now', remind_tool: id }); closeSheet(); }); n.setAttribute('data-wgr-no', '1');
    s.appendChild(row2(y, n));
  }
  function fillEmail(s, o) {
    s.appendChild(mk('h3', '', o.denied ? 'No notifications for now' : 'Where should we send your reminders?'));
    s.appendChild(mk('p', 'muted', o.denied ? 'Your phone is not taking notifications from us. We can email your reminders instead.'
      : o.add ? 'One email on the days you have a reminder, with the same words as the notification.'
      : 'On iPhone, a notification needs the app on your Home Screen. Email works right now.'));
    var f = emailForm(function (r) { openSheet('done', { email: true, confirmed: r.confirmed }); }); f.setAttribute('data-surface', 'sheet'); s.appendChild(f);
    if (isIos() && !(A && A.standalone)) {
      var ins = mk('div', 'wgr-install'); ins.appendChild(mk('h4', '', 'Want notifications too?'));
      ins.appendChild(mk('p', '', 'Add Girlies to your Home Screen. Tap Share, then Add to Home Screen. Then switch on notifications inside the app.'));
      if (A && A.install) { var hb = mk('button', 'wgr-link', 'Show me how'); hb.type = 'button'; hb.addEventListener('click', function () { closeSheet(); try { A.install('remind'); } catch (e) {} }); var hp = mk('p'); hp.appendChild(hb); ins.appendChild(hp); }
      s.appendChild(ins);
    }
  }
  var weeklyNow = false; // she ticked the weekly email in the same yes
  function fillDone(s, o) {
    var p = prefs();
    s.appendChild(mk('p', 'wgr-done', 'Reminders are on'));
    s.appendChild(mk('p', 'muted', o.email
      ? (o.confirmed ? 'You get one email at ' + hourText(p.hour) + ' on the days you have a reminder.' : 'Check your email and tap the link to confirm. Then you get one email at ' + hourText(p.hour) + ' on the days you have a reminder.')
      : 'You get one notification a day at ' + hourText(p.hour) + '. On a reminder day it tells you what is coming.'));
    if (weeklyNow) { s.appendChild(mk('p', 'muted', 'Your weekly email starts this week.')); weeklyNow = false; }
    if (wk()) { calAsk(s, false); return; } // the cycle tools: the calendar comes next
    var c = btn('btn-primary', 'Done', closeSheet);
    var pc = btn('btn-ghost', 'Change in My settings', function () { closeSheet(); privacyOpen(); });
    s.appendChild(row2(c, pc));
    if (!o.email && !p.email) { var ap = mk('p', 'muted cta-note'), ab = mk('button', 'wgr-link', 'Also send them by email'); ab.type = 'button'; ab.addEventListener('click', function () { openSheet('email', { add: true }); }); ap.appendChild(ab); s.appendChild(ap); }
  }
  // On the cycle tools, after her yes or her "Not now": would she like the dates in her own calendar?
  function calWhat() { return TOOL && TOOL.id === 'period' ? 'Your next three periods, each with an alert 2 days before.' : 'Your next three periods, your next fertile window and your likely ovulation day.'; }
  function calAsk(s, alone) {
    var box = alone ? s : mk('div', 'wgr-calask');
    box.appendChild(mk(alone ? 'h3' : 'h4', '', alone ? 'Add the dates to your calendar instead?' : 'Add the dates to your calendar too?'));
    box.appendChild(mk('p', 'muted', calWhat() + ' Your phone makes the file.'));
    var a = btn('btn-primary', 'Add to my calendar', function () {
      calLine(s); track({ event: 'remind_calendar', remind_surface: alone ? 'not_now' : 'done', remind_tool: TOOL.id });
      r.replaceWith(wrap1(btn('btn-primary', 'Done', closeSheet)));
    }); a.setAttribute('data-wgr-cal', '1');
    var n = btn('btn-ghost', 'No thanks', closeSheet); n.setAttribute('data-wgr-nocal', '1');
    var r = row2(a, n); box.appendChild(r); box.appendChild(calNote());
    if (!alone) { var pc = mk('p', 'muted cta-note'), pb = mk('button', 'wgr-link', 'Change in My settings'); pb.type = 'button'; pb.addEventListener('click', function () { closeSheet(); privacyOpen(); }); pc.appendChild(pb); box.appendChild(pc); s.appendChild(box); }
  }
  function fillCalAsk(s) { calAsk(s, true); }
  // Her yes, from the sheet, the card or Privacy choices. Must run inside the tap.
  function yesFlow(surface) {
    sayYes();
    var id = TOOL ? TOOL.id : '';
    if (pushPossible()) {
      pushOn().then(function (ok) {
        if (ok) { track({ event: 'remind_opt_in', remind_channel: 'push', remind_surface: surface, remind_tool: id }); openSheet('done', {}); }
        else openSheet('email', { denied: true });
        refreshCard(); refreshPrivacy();
      });
    } else openSheet('email', {});
    refreshCard();
  }

  // ── when the sheet shows: after she has seen the result ─────────────────
  function consentOpen() { var c = d.documentElement.classList; return c.contains('show--consent') || c.contains('show--preferences'); }
  function canAsk() {
    var p = prefs();
    if (p.yes || quiet() || p.no.length >= 5) return false;
    var last = p.no.length ? p.no[p.no.length - 1] : 0;
    return Date.now() - last >= 3 * DAY;
  }
  var armed = false, asked = false;
  function tryShow() {
    if (asked || !canAsk()) return;
    if (consentOpen() || d.querySelector('.wgc-sheet,.wgs-sheet,.wgn-sheet,.wgr-sheet')) { w.setTimeout(tryShow, 1500); return; }
    asked = true; openSheet('ask');
  }
  function arm(target) {
    if (armed || !canAsk()) return; armed = true;
    var t = w.setTimeout(tryShow, 3000);
    function onScroll() { var r = target.getBoundingClientRect(); if (r.bottom < w.innerHeight * 0.35) { w.removeEventListener('scroll', onScroll); w.clearTimeout(t); tryShow(); } }
    w.addEventListener('scroll', onScroll, { passive: true });
  }

  // ── the card on a reminder tool ─────────────────────────────────────────
  var card = null;
  function buildCard(host) {
    var p = prefs(), id = TOOL.id, c = host || mk('div', 'wgr-card'); c.setAttribute('data-wgr', 'card');
    if (on(p)) {
      c.appendChild(mk('h3', '', 'Reminders are on'));
      var how = [];
      if (p.push) how.push('one notification a day at ' + hourText(p.hour));
      if (p.email) how.push('an email on reminder days');
      var line = 'You get ' + how.join(' and ') + '.';
      if (!p.tools[id].p && !p.tools[id].e) line = 'This tool’s reminders are off. You can switch them on in My settings.';
      c.appendChild(mk('p', 'muted', line));
    } else {
      c.appendChild(mk('h3', '', C.ASK[id]));
      c.appendChild(mk('p', 'muted', 'A short notification at ' + hourText(p.hour) + ', worded so only you know what it means.'));
      c.appendChild(lockPreview(p.hour));
      var r = btn('btn-primary', 'Remind me', function () { yesFlow('card'); }); r.setAttribute('data-wgr-remind', '1');
      c.appendChild(wrap1(r));
    }
    var note = mk('p', 'muted cta-note');
    var ch = mk('button', 'wgr-link', on(p) ? 'Change reminders' : 'Choose which reminders'); ch.type = 'button'; ch.addEventListener('click', privacyOpen); note.appendChild(ch);
    if (TOOL.g === 'appt') c.appendChild(apptField(id));
    c.appendChild(note);
    return c;
  }
  function apptField(id) {
    var box = mk('div', 'wgr-appt'), l = mk('label', '', id === 'postnatal' ? 'Date of your check-up' : 'Date of your next visit'), i = mk('input');
    l.setAttribute('for', 'wgr-appt'); i.type = 'date'; i.id = 'wgr-appt'; i.value = prefs().appts[id] || ''; i.min = today();
    var s = mk('small', '', 'Saved. We remind you the day before.');
    i.addEventListener('change', function () {
      var q = prefs(); if (C.dn(i.value) != null) q.appts[id] = i.value; else delete q.appts[id]; save(q); mirror(); syncEmail();
      s.textContent = i.value ? 'Saved. We remind you the day before.' : 'Removed from this phone.';
    });
    box.appendChild(l); box.appendChild(i); box.appendChild(s); return box;
  }
  var calHost = null; // the Period Tracker card from wg-capture.js, which keeps its calendar button and weekly email link
  function refreshCard() {
    if (calHost && calHost.parentNode) { cycleCard(calHost); return; }
    if (!card || !card.parentNode) return; var n = buildCard(); card.parentNode.replaceChild(n, card); card = n;
  }

  // ── the cycle tools: the popup asks for the reminder and the weekly email together ──
  // The Period Tracker's weekly email is about her cycle (cycle_weekly), for every woman who tracks her period.
  // The Ovulation Calculator's is the Fertility series (stage_weekly, fertility), which is about trying for a baby.
  var WEEK = {
    period: { list: 'cycle_weekly', stage: '', source: 'period_result', token: 'cycle_weekly', fact: 'the fact that you track your period',
      tick: 'Send me one email a week about my cycle', sub: 'What is normal, what to check, and when to see a doctor.',
      title: 'Get one email a week about your cycle', row: 'Weekly email about my cycle' },
    ovulation: { list: 'stage_weekly', stage: 'fertility', source: 'ovulation_result', token: 'stage_weekly:fertility', fact: 'the fact that you are trying for a baby',
      tick: 'Send me one email a week while I try for a baby', sub: 'What to look at each week, which tools help, and when to see a doctor.',
      title: 'Trying for a baby? Get one email a week', row: 'Weekly email while I try' }
  };
  function wk() { return TOOL && WEEK[TOOL.id] ? WEEK[TOOL.id] : null; }
  function weeklyJoined(c) { return !!(w.WGCapture && w.WGCapture.joined && w.WGCapture.joined(c.token)); }
  function weeklyJoin(c) { var o = jr('wg_capture_v1') || {}; o.v = 1; if (!Array.isArray(o.lists)) o.lists = []; if (o.lists.indexOf(c.token) < 0) o.lists.push(c.token); lset('wg_capture_v1', JSON.stringify(o)); }
  function weeklySend(c, email) {
    var body = { email: email, list: c.list, consent: true, source: c.source }; if (c.stage) body.stage = c.stage;
    return w.fetch(PAY + '/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); }).then(function (j) { if (!j || !j.ok) throw 0; weeklyJoin(c); track({ event: 'capture_submit', capture_point: c.source }); return true; }).catch(function () { return false; });
  }
  function consentLine(parts) { var a = ['your email'].concat(parts), last = a.pop(); return 'Tapping Yes means you agree that Wholesome Girlies keeps ' + (a.length ? a.join(', ') + ' and ' : '') + last + ', to send you these emails. Stop any time. '; }
  function calNote() { var m = mk('p', 'muted cta-note'); m.setAttribute('data-wgr-calmsg', '1'); m.hidden = true; return m; }
  function calLine(host) { var r = w.WGCapture && w.WGCapture.addCal ? w.WGCapture.addCal(TOOL && TOOL.id === 'period') : ''; var m = host.querySelector('[data-wgr-calmsg]'); if (m && r) { m.hidden = false; m.textContent = r; } }
  function tile(label, sub, attr) {
    var l = mk('label', 'wgr-tile'), i = mk('input'); i.type = 'checkbox'; i.checked = true; i.setAttribute(attr, '1');
    var t = mk('span'); t.appendChild(mk('b', '', label)); t.appendChild(mk('small', '', sub)); l.appendChild(i); l.appendChild(t); return l;
  }
  function notNow(id) { var q = prefs(); q.no.push(Date.now()); q.no = q.no.slice(-5); save(q); track({ event: 'remind_not_now', remind_tool: id }); openSheet('cal', {}); }
  // The popup on the Period Tracker and the Ovulation Calculator. Both boxes start ticked; the tap on Yes is her agreement.
  function fillAskCycle(s) {
    var p = prefs(), c = wk(), id = TOOL.id, push = pushPossible(), known = accountEmail(), wj = weeklyJoined(c);
    s.appendChild(mk('h3', '', id === 'period' ? 'Want a heads-up before your next period?' : 'Want a heads-up before your fertile window?'));
    s.appendChild(mk('p', 'muted', 'Two days before, at ' + hourText(p.hour) + '. The words keep your dates private.'));
    if (push) s.appendChild(lockPreview(p.hour));
    var tr = tile(id === 'period' ? 'Remind me 2 days before my next period' : 'Remind me before my fertile window', push ? 'A notification on this phone.' : 'An email on the days you have a reminder.', 'data-t-r');
    s.appendChild(tr);
    var tw = wj ? null : tile(c.tick, c.sub, 'data-t-w'); if (tw) s.appendChild(tw);
    var mail = mk('div', 'wgr-mail'), em = null;
    if (known) mail.appendChild(mk('p', 'muted', 'Emails go to ' + known + '.'));
    else { em = mk('input'); em.type = 'email'; em.placeholder = 'you@gmail.com'; em.autocomplete = 'email'; em.setAttribute('aria-label', 'Your email'); mail.appendChild(em); }
    s.appendChild(mail);
    var cons = mk('p', 'wgr-cover'); s.appendChild(cons);
    var y = btn('btn-primary', 'Yes, remind me', function () { go(); }); y.setAttribute('data-wgr-yes', '1');
    var n = btn('btn-ghost', 'Not now', function () { notNow(id); }); n.setAttribute('data-wgr-no', '1');
    s.appendChild(row2(y, n));
    var msg = mk('p', 'wgr-msg'); msg.hidden = true; s.appendChild(msg);
    function ticked(t) { return !!(t && t.querySelector('input').checked); }
    function sync() {
      var r = ticked(tr), wkly = ticked(tw), mailR = r && !push, parts = [];
      if (mailR) parts.push('the dates your reminders need');
      if (wkly) parts.push(c.fact);
      mail.hidden = !(mailR || wkly);
      cons.hidden = mail.hidden; cons.textContent = consentLine(parts); cons.appendChild(healthLink());
      y.textContent = r ? 'Yes, remind me' : wkly ? 'Yes, send the emails' : 'Yes, remind me';
      y.disabled = !r && !wkly;
    }
    [tr, tw].forEach(function (t) { if (t) t.querySelector('input').addEventListener('change', sync); }); sync();
    function go() {
      var r = ticked(tr), wkly = ticked(tw), needMail = (r && !push) || wkly, v = known || (em ? em.value.trim() : '');
      if (needMail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { msg.hidden = false; msg.textContent = 'Please type your email address.'; if (em) em.focus(); return; }
      msg.hidden = true;
      if (wkly) { weeklySend(c, v); weeklyNow = true; }
      if (r && push) { yesFlow('sheet'); return; }
      if (r) {
        sayYes(); y.disabled = true;
        registerEmail(known ? '' : v).then(function (res) {
          y.disabled = false;
          if (!res.ok) { msg.hidden = false; msg.textContent = res.error === 'slow_down' ? 'Too many tries. Please wait a little and try again.' : 'We could not save that. Check your connection and try again.'; return; }
          track({ event: 'remind_opt_in', remind_channel: 'email', remind_surface: 'sheet', remind_tool: id });
          openSheet('done', { email: true, confirmed: res.confirmed }); refreshCard(); refreshPrivacy();
        });
        return;
      }
      openSheet('weekly', {});
    }
  }
  function fillWeeklyDone(s) {
    s.appendChild(mk('p', 'wgr-done', 'You are on the list'));
    s.appendChild(mk('p', 'muted', 'Your first email comes this week. Stop any time from the email.'));
    calAsk(s, false);
  }
  // The weekly email block in the card: one tap when she is signed in, else the email field.
  function weeklyBlock(c) {
    var box = mk('div', 'wgr-weekly'); box.setAttribute('data-wgr-weekly', '1');
    box.appendChild(mk('h4', '', c.title)); box.appendChild(mk('p', 'muted', c.sub));
    var known = accountEmail(), f = mk('form', 'wgr-form'); f.noValidate = true;
    var em = null;
    if (known) f.appendChild(mk('p', 'muted', 'We will send it to ' + known + '.'));
    else { em = mk('input'); em.type = 'email'; em.placeholder = 'you@gmail.com'; em.autocomplete = 'email'; em.setAttribute('aria-label', 'Your email'); f.appendChild(em); }
    var cl = mk('label', 'wgr-consent'), cb = mk('input'); cb.type = 'checkbox';
    var ct = mk('span', '', 'I agree that Wholesome Girlies keeps my email, and ' + c.fact.replace('you track your', 'I track my').replace('you are', 'I am') + ', to send me these emails. Stop any time. ');
    ct.appendChild(healthLink()); cl.appendChild(cb); cl.appendChild(ct); f.appendChild(cl);
    var b = mk('button', 'btn btn-primary', 'Send me the weekly email'); b.type = 'submit'; f.appendChild(wrap1(b));
    var msg = mk('p', 'wgr-msg'); msg.hidden = true; f.appendChild(msg);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = known || (em ? em.value.trim() : '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { msg.hidden = false; msg.textContent = 'Please type your email address.'; return; }
      if (!cb.checked) { msg.hidden = false; msg.textContent = 'Please tick the box to agree.'; return; }
      b.disabled = true; weeklySend(c, v).then(function (ok) {
        b.disabled = false; msg.hidden = false;
        if (ok) { msg.textContent = 'Done. Your first email comes this week.'; f.replaceChildren(msg); refreshCard(); } else msg.textContent = 'We could not send that. Please try again.';
      });
    });
    box.appendChild(f); return box;
  }
  // The Period Tracker card under the result: her three choices as short rows, each with its own link.
  function cycleCard(host) {
    while (host.firstChild) host.removeChild(host.firstChild);
    host.classList.add('wgr-card'); host.setAttribute('data-wgr', 'card');
    var p = prefs(), c = wk(), wj = weeklyJoined(c);
    host.appendChild(mk('h3', '', 'Your reminders'));
    function rowOf(label, state, action, fn, attr) {
      var r = mk('div', 'wgr-srow'), t = mk('span'); t.appendChild(mk('b', '', label)); t.appendChild(mk('small', '', state)); r.appendChild(t);
      if (action) { var b = mk('button', 'wgr-link', action); b.type = 'button'; if (attr) b.setAttribute(attr, '1'); b.addEventListener('click', fn); r.appendChild(b); }
      host.appendChild(r);
    }
    var mine = on(p) && (p.tools.period.p || p.tools.period.e);
    rowOf('2 days before my next period', mine ? 'On, at ' + hourText(p.hour) : 'Off', mine ? 'Change' : 'Turn on', mine ? privacyOpen : function () { openSheet('ask'); }, mine ? '' : 'data-wgr-remind');
    rowOf('My calendar', 'Your next three periods', 'Add', function () { calLine(host); }, 'data-wgr-cal');
    rowOf(c.row, wj ? 'On' : 'Off', wj ? '' : 'Get it', function () {
      var x = host.querySelector('[data-wgr-weekly]'); if (x) return;
      var wb = weeklyBlock(c); host.insertBefore(wb, host.querySelector('[data-wgr-calmsg]')); var e = wb.querySelector('input[type=email]'); if (e) e.focus();
    }, 'data-wgr-get');
    host.appendChild(calNote());
  }

  function todayBanner() {
    var p = prefs(); if (!on(p) || d.querySelector('.wgr-today')) return;
    var ev = events(p, p.push ? 'p' : 'e').filter(function (e) { return e.day === today() && e.tool === TOOL.id; })[0]
      || (p.email && p.push ? events(p, 'e').filter(function (e) { return e.day === today() && e.tool === TOOL.id; })[0] : null);
    if (!ev) return;
    var wd = C.words(ev.key), app = d.querySelector('.tool-app'); if (!wd || !app) return;
    style(); var b = mk('div', 'wgr-today'); b.appendChild(mk('b', '', 'Your reminder for today')); b.appendChild(mk('p', '', wd.text));
    app.parentNode.insertBefore(b, app);
  }
  function toolPage() {
    if (!TOOL) return;
    var p = prefs();
    if (!p.opened[TOOL.id]) { p.opened[TOOL.id] = 1; save(p); }
    todayBanner();
    var res = d.getElementById('res'), app = d.querySelector('.tool-app');
    if (TOOL.id === 'period') { // wg-capture.js builds this card; WGRemind.fill turns it into the reminder card
      d.addEventListener('wg:saved', function () { if (res) arm(res); });
      if (res && w.MutationObserver) new MutationObserver(function () { if (res.classList.contains('show')) arm(res); }).observe(res, { attributes: true, attributeFilter: ['class'] });
      if (res && res.classList.contains('show')) arm(res);
      return;
    }
    style();
    function place() {
      var shown = res ? res.classList.contains('show') : true;
      if (!shown) { if (card) { card.remove(); card = null; } return; }
      if (!card || !card.parentNode) {
        card = buildCard();
        if (res) res.parentNode.insertBefore(card, res.nextSibling); else if (app) app.appendChild(card); else return;
      }
      if (res) w.setTimeout(function () { if (card && card.parentNode && card.previousSibling !== res) res.parentNode.insertBefore(card, res.nextSibling); }, 450); // above the weekly email card
      if (res) arm(res);
    }
    if (res && w.MutationObserver) new MutationObserver(place).observe(res, { attributes: true, attributeFilter: ['class'] });
    d.addEventListener('wg:saved', function () { if (!res) arm(card || app); });
    place();
  }

  // ── Privacy choices: the Reminders section ──────────────────────────────
  var priv = null, openGroup = 'date';
  function sw(checked, label, fn, disabled) {
    var l = mk('label', 'wgr-sw'), i = mk('input'); i.type = 'checkbox'; i.setAttribute('role', 'switch'); i.checked = checked; i.setAttribute('aria-label', label); i.disabled = !!disabled;
    i.addEventListener('change', function () { fn(i.checked, i); }); l.appendChild(i); l.appendChild(mk('span')); return l;
  }
  function prow(title, sub, pv, ev, onP, onE, cls, dis) {
    var r = mk('div', 'wgr-r' + (cls ? ' ' + cls : '')); var t = mk('div'); t.appendChild(mk('b', '', title)); if (sub) t.appendChild(mk('small', '', sub)); r.appendChild(t);
    var a = sw(pv, title + ', phone notifications', onP, dis && dis.p), b = sw(ev, title + ', email', onE, dis && dis.e); a.classList.add('sw'); b.classList.add('sw'); r.appendChild(a); r.appendChild(b); return r;
  }
  function phead() { var h = mk('div', 'wgr-h'); h.appendChild(mk('span', '', '')); h.appendChild(mk('span', '', 'Phone')); h.appendChild(mk('span', '', 'Email')); return h; }
  function changed(what) { mirror(); syncEmail(); track({ event: 'remind_change', remind_channel: what, remind_surface: 'privacy' }); }
  var pform = false;
  function buildPrivacy() {
    var p = prefs(), box = mk('div', 'wgr-priv'); box.setAttribute('data-wgr', 'privacy');
    box.appendChild(mk('h4', '', 'Reminders'));
    box.appendChild(mk('p', '', 'One yes covers every reminder tool. Change all of them here, or one tool at a time. This is separate from your cookie choices.'));
    var canPush = pushPossible() || p.push;
    box.appendChild(phead());
    box.appendChild(prow('All reminders', canPush ? 'Every reminder tool below' : 'Phone notifications need the app on your Home Screen on iPhone', p.yes && p.push, p.yes && p.email,
      function (v, i) {
        if (v) { sayYes(); pushOn().then(function (ok) { if (!ok) i.checked = false; else track({ event: 'remind_opt_in', remind_channel: 'push', remind_surface: 'privacy' }); refreshPrivacy(); refreshCard(); }); }
        else { pushOff(); changed('push'); refreshPrivacy(); refreshCard(); }
      },
      function (v) {
        if (v) { pform = true; refreshPrivacy(); }
        else { emailOff(); pform = false; track({ event: 'remind_change', remind_channel: 'email', remind_surface: 'privacy' }); refreshPrivacy(); refreshCard(); }
      }, 'top', { p: !canPush }));
    if (pform && !p.email) {
      var fb = mk('div', 'wgr-pform');
      var f = emailForm(function (r) { pform = false; refreshPrivacy(); refreshCard(); var m = priv && priv.querySelector('.wgr-pform-done'); if (m) m.textContent = r.confirmed ? 'Email reminders are on.' : 'Check your email and tap the link to confirm.'; });
      f.setAttribute('data-surface', 'privacy'); fb.appendChild(f); box.appendChild(fb);
    }
    var done = mk('span', 'wgr-pmsg wgr-pform-done'); box.appendChild(done);
    var t = mk('div', 'wgr-time'), l = mk('label', '', 'Time of day'); l.setAttribute('for', 'wgr-hour'); t.appendChild(l);
    var s = mk('select'); s.id = 'wgr-hour'; for (var h = 6; h <= 22; h++) { var o = mk('option', '', hourText(h)); o.value = h; if (h === p.hour) o.selected = true; s.appendChild(o); }
    s.addEventListener('change', function () { var q = prefs(); q.hour = +s.value; save(q); pushResubscribe(); syncEmail(true); refreshCard(); }); t.appendChild(s); box.appendChild(t);
    var nb = mk('div', 'wgr-news');
    nb.appendChild(prow('New games, tools and reports', 'At most one a week. Notifications show only those for your stage.', p.news.p, p.news.e,
      function (v) { var q = prefs(); q.news.p = v; save(q); changed('push'); }, function (v) { var q = prefs(); q.news.e = v; save(q); changed('email'); }));
    box.appendChild(nb);
    C.GROUPS.forEach(function (g) {
      var tools = C.TOOLS.filter(function (x) { return x.g === g.id; }), n = tools.filter(function (x) { return p.tools[x.id].p || p.tools[x.id].e; }).length;
      var dt = mk('details'); dt.setAttribute('data-group', g.id); if (openGroup === g.id) dt.open = true;
      dt.addEventListener('toggle', function () { if (dt.open) openGroup = g.id; });
      var sm = mk('summary', '', g.title); sm.appendChild(mk('em', '', n + ' of ' + tools.length + ' on')); dt.appendChild(sm);
      dt.appendChild(mk('p', '', g.note)); dt.appendChild(phead());
      tools.forEach(function (x) {
        dt.appendChild(prow(x.name, x.sub, p.tools[x.id].p, p.tools[x.id].e,
          function (v) { var q = prefs(); q.tools[x.id].p = v; save(q); changed('push'); refreshCount(dt, tools); },
          function (v) { var q = prefs(); q.tools[x.id].e = v; save(q); changed('email'); refreshCount(dt, tools); }));
      });
      box.appendChild(dt);
    });
    return box;
  }
  function refreshCount(dt, tools) { var p = prefs(), n = tools.filter(function (x) { return p.tools[x.id].p || p.tools[x.id].e; }).length, em = dt.querySelector('summary em'); if (em) em.textContent = n + ' of ' + tools.length + ' on'; }
  function refreshPrivacy() { try { d.dispatchEvent(new CustomEvent('wgr:changed')); } catch (e) {} }
  function mountPrivacy() {
    var body = d.querySelector('#cc-main .pm__body'); if (!body) return;
    var old = body.querySelector('.wgr-priv'); if (old) old.remove();
    style(); priv = mk('div', 'wgr-priv'); priv.setAttribute('data-wgr', 'privacy');
    priv.appendChild(mk('h4', '', 'Reminders, emails and saved entries'));
    priv.appendChild(mk('p', '', 'Manage them in My settings: which tools remind you, the emails you get, your calendar and what your tools keep.'));
    var ob = mk('button', 'wgr-link', 'Open My settings'); ob.type = 'button'; ob.setAttribute('data-wgr-settings', '1');
    ob.addEventListener('click', function () { try { w.CookieConsent.hidePreferences(); } catch (e) {} settings('remind'); });
    var op = mk('p'); op.style.marginTop = '8px'; op.appendChild(ob); priv.appendChild(op);
    var secs = body.querySelectorAll('.pm__section'), last = secs[secs.length - 1];
    if (last) body.insertBefore(priv, last); else body.appendChild(priv);
  }
  function privacy() {
    new MutationObserver(function () { if (d.documentElement.classList.contains('show--preferences')) w.setTimeout(mountPrivacy, 30); }).observe(d.documentElement, { attributes: true, attributeFilter: ['class'] });
    if (local && /^settings/.test(qp('open'))) w.setTimeout(function () { settings(qp('open').replace(/^settings:?/, '') || ''); }, 600);
    if (local && qp('open') === 'privacy') {
      var tries = 0, t = w.setInterval(function () {
        tries++;
        if (d.documentElement.classList.contains('show--preferences') || tries > 40) { w.clearInterval(t); return; }
        try { if (w.CookieConsent && w.WGConsent) w.CookieConsent.showPreferences(); } catch (e) {}
      }, 400);
    }
  }

  // ── boot ────────────────────────────────────────────────────────────────
  function boot() {
    privacy();
    toolPage();
    var p = prefs();
    if (p.yes) { mirror(); w.setTimeout(function () { syncEmail(); }, 1500); }
    // She logged a period or changed a date: her reminders and her email schedule follow straight away.
    var t = 0;
    d.addEventListener('wg:saved', function () { w.clearTimeout(t); t = w.setTimeout(function () { if (prefs().yes) { mirror(); syncEmail(); } refreshCard(); }, 400); });
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', boot); else boot();

  w.WGRemind = {
    prefs: prefs, on: function () { return on(prefs()); }, events: function (ch) { return events(prefs(), ch || 'p'); },
    // wg-capture.js hands over the Period Tracker's calendar card so the reminder offer sits in it
    fill: function (host) { if (!TOOL || TOOL.id !== 'period') return false; style(); calHost = host; cycleCard(host); return true; },
    openSheet: openSheet, pushPossible: pushPossible, mirror: mirror, syncEmail: syncEmail,
    // for My settings (wg-settings.js)
    settings: settings, panel: function () { style(); return buildPrivacy(); }, style: style, emailOff: function () { emailOff(); changed('email'); refreshCard(); refreshPrivacy(); }, setTool: setTool
  };
})(window, document);
