/* Wholesome Girlies: her account on this phone (window.WGAccess).
 * Used by /signin/, the "Payment received" page, the app home, the First 1,000 pages and the program homes. It talks to the
 * payment server (wg-pay) and keeps three things on her phone, all under keys that start with wg_ so the consent guard covers them:
 *
 *   wg_session_v1  the signed session token the server gave her at sign-in (90 days). Never in a URL, a backup or an event.
 *   wg_account_v1  {"v":1,"at":<ms>,"account":{email,name,programs,member?},"saved":[tool keys]}, a copy of her account so
 *                  the app can show "Signed in as ..." and her steps before the network answers.
 *   wg_<stage>_home  the program home flags, written from her account at sign-in (never from a typed code or a link).
 *
 * Everyone signs in the same way: her email, then a 6-digit code. There are no program codes. A buyer, a First 1,000 member
 * and a woman with a plain account (no program) are the same kind of account. The signed pass the server returns goes to this
 * site (POST /api/pass), which keeps it in the wg_pass cookie the program-page gate reads.
 *
 * What goes to her account: her name, the reading place per program, the KEYS of the tools she saved and the games she
 * finished. Never what she typed into a tool, never a date (period, due date, delivery, the baby's birth).
 * Growth Build Contract (vault: Wholesome Girlies/Growth Experiments/Build) fixes the routes.
 */
(function (w, d) {
  'use strict';
  var PAY_API = 'https://wg-pay.realjaymes.workers.dev';
  // On localhost only, a wrangler dev server can stand in for the payment server: localStorage.wg_pay_api = 'http://localhost:8787'.
  try {
    if (/^(localhost|127\.0\.0\.1)$/.test(w.location.hostname)) { var o = w.localStorage.getItem('wg_pay_api'); if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o || '')) PAY_API = o; }
  } catch (e) {}
  var SESSION = 'wg_session_v1', ACCOUNT = 'wg_account_v1', NAME = 'wg_name_v1';
  // The tags on the link she landed with (utm_source and the rest), sent with a First 1,000 claim so her member record says
  // where she came from. Read from this page's address, which keeps the tags through the sales-page redirect, or else from the
  // wg_utm copy a sales page kept for the tab. Read once at load, never written here, never put in an event.
  var LANDING_UTM = (function () {
    var out = {}, n = 0, keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
    function take(q) { keys.forEach(function (k) { var v = q.get(k); if (v && !out[k]) { out[k] = v; n++; } }); }
    try { take(new URLSearchParams(w.location.search)); } catch (e) {}
    if (!n) { try { var kept = w.sessionStorage.getItem('wg_utm'); if (kept) take(new URLSearchParams(kept)); } catch (e) {} }
    return n ? out : null;
  })();
  var HOME_KEYS = []; // filled from the program table (assets/data/program-flags.json): the flag key of each stage
  var data = null;

  // ── storage, always wrapped: a blocked localStorage just means nothing is kept ──
  function get(k) { try { return w.localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { w.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function del(k) { try { w.localStorage.removeItem(k); } catch (e) {} }
  function jget(k) { try { return JSON.parse(get(k) || 'null'); } catch (e) { return null; } }
  // Code-era keys from before the sign-in switch: no program code or device id is kept any more.
  del('wg_codes_v1'); del('wg_device_v1');

  function push(ev, extra) {
    w.dataLayer = w.dataLayer || [];
    var o = { event: ev }; for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) o[k] = extra[k];
    w.dataLayer.push(o);
  }

  // ── network ──
  function request(method, path, body, tok) {
    var h = {}; if (body !== undefined) h['content-type'] = 'application/json';
    if (tok) h.authorization = 'Bearer ' + tok;
    return fetch(PAY_API + path, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
        j.status = r.status;
        // The account routes answer {ok:false, error}, the older sign-in routes {ok:false, reason}. Callers may read either.
        if (j.ok === false) { if (j.error == null && j.reason != null) j.error = j.reason; if (j.reason == null && j.error != null) j.reason = j.error; }
        return j;
      }); });
  }
  function authed(method, path, body) {
    var tok = token();
    if (!tok) return Promise.resolve({ ok: false, status: 401, error: 'signed_out' });
    return request(method, path, body, tok).then(function (j) {
      if (j.status === 401) forget(); // the session ended or was signed out elsewhere; her entries stay on the phone
      return j;
    });
  }

  // ── session and account copy ──
  function token() { return get(SESSION) || ''; }
  function cached() { var c = jget(ACCOUNT); return c && c.v === 1 && c.account ? c : null; }
  function account() { var c = cached(); return token() && c ? c.account : null; }
  function signedIn() { return !!token(); }
  function remember(acct, extra) {
    var c = cached() || { v: 1, saved: [] };
    c.v = 1; c.at = Date.now(); if (acct) c.account = acct;
    if (extra) for (var k in extra) c[k] = extra[k];
    set(ACCOUNT, JSON.stringify(c));
    d.dispatchEvent(new CustomEvent('wg:account', { detail: { signedIn: signedIn() } }));
  }
  function forget() { del(SESSION); del(ACCOUNT); d.dispatchEvent(new CustomEvent('wg:account', { detail: { signedIn: false } })); }

  // ── program flags, from her account ──
  function homes() {
    if (data) return Promise.resolve(data);
    return fetch('/assets/data/program-flags.json?v=20261110a').then(function (r) { return r.json(); }).then(function (x) { data = x; HOME_KEYS = Object.keys(x.stages).map(function (k) { return x.stages[k].flag; }); return x; });
  }
  function slugOf(url) { var m = /\/programs\/([a-z0-9-]+)\/(?:thank-you|read)/.exec(url || ''); return m ? m[1] : ''; }
  function isBundle(u) { return /^\/programs\/complete-motherhood-journey/.test(u || ''); }
  // The Complete Motherhood Journey outranks a single program for a stage (the same rule as every program home).
  // A program with an end date is a campaign member's: its flag carries gift:true and the end date, so nothing treats her as a buyer.
  function addHome(slug, ends) {
    return homes().then(function (x) {
      var h = x.homes[slug]; if (!h) return null;
      var u = '/programs/' + slug + '/thank-you', f = { u: u, l: h.label };
      if (ends) { f.gift = true; f.ends = ends; }
      var v = JSON.stringify(f);
      h.flags.forEach(function (k) {
        var cur = jget(k);
        if (cur && isBundle(cur.u) && !isBundle(u)) return;
        if (cur && cur.u && !cur.gift && ends && !isBundle(u) === !isBundle(cur.u)) return; // a bought program is never replaced by a gifted one
        set(k, v);
      });
      return { slug: slug, url: u, name: h.name, program: h.program };
    }, function () { return null; });
  }
  // A flag only says "show this program in my app". From her account, flags are added for what she owns and dropped for what she
  // no longer owns (a refund, months that ended), so a typed link can never put a program in her app.
  // keep = the programs this phone's pass cookie still opens (an old access code opens programs the account may not list).
  // A tile stays while its program opens here, and nothing is dropped when the cookie could not be read (keep is null).
  function reconcile(programs, keep) {
    if (!keep) return;
    var own = {}; programs.forEach(function (p) { own[p.slug] = 1; }); keep.forEach(function (s) { own[s] = 1; });
    HOME_KEYS.forEach(function (k) { var cur = jget(k), s = cur && slugOf(cur.u); if (s && !own[s]) del(k); });
  }
  function accountPrograms(acct) {
    return ((acct && acct.programs) || []).map(function (p) { return { slug: slugOf(p.home) || p.slug, ends: p.ends || '' }; }).filter(function (p) { return p.slug; });
  }
  function applyPrograms(acct, keep) {
    var list = accountPrograms(acct);
    return homes().then(function () { reconcile(list, keep); }, function () {}).then(function () { return Promise.all(list.map(function (p) { return addHome(p.slug, p.ends); })).then(function (added) {
      var got = added.filter(Boolean);
      // A Selar buyer's "Finish getting ..." card stops once sign-in lists what she bought.
      if (got.length) { var lead = jget('wg_lead'); if (lead && lead.product) { lead.product = ''; set('wg_lead', JSON.stringify(lead)); } }
      return got;
    }); });
  }

  // ── pass cookie ──
  // Adds a pass to the cookie (or, with no pass, only reads it) and answers with the programs the cookie opens, or null.
  function sendPass(pass) {
    var init = pass ? { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pass: pass }) } : { method: 'GET', credentials: 'same-origin' };
    return fetch('/api/pass', init).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return j && j.ok && Array.isArray(j.programs) ? j.programs : null; }, function () { return null; });
  }

  // ── her name: the account is the source, the phone keeps a copy so every page can greet her ──
  function cleanName(v) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30).trim(); }
  function writeName(n) { n = cleanName(n); if (n) set(NAME, JSON.stringify({ v: 1, name: n, asked: true })); return n; }

  // ── state that follows her to a new phone ──
  // The server accepts only these shapes (POST /account/state): reading = {program: lessons finished (a whole number)},
  // saved = tool keys, played = "stage.slug" keys. Anything else is refused as a whole, so each list is cleaned here.
  var STATE_KEY = /^[a-z0-9][a-z0-9_.-]{0,59}$/;
  function localState() {
    var reading = {}, saved = [], played = [], i, k, v;
    try {
      for (i = 0; i < w.localStorage.length; i++) {
        k = w.localStorage.key(i);
        var m = /^wg_read_([a-z0-9-]+)$/.exec(k);
        if (m) {
          v = jget(k);
          if (v && v.done && typeof v.done === 'object' && STATE_KEY.test(m[1])) {
            var n = Math.max(+v.n || 0, Object.keys(v.done).filter(function (id) { return v.done[id]; }).length);
            if (n > 0 && Object.keys(reading).length < 30) reading[m[1]] = Math.min(n, 100000);
          }
        } else if (w.WGApp && w.WGApp.toolKey && w.WGApp.toolKey.test(k) && STATE_KEY.test(k) && saved.length < 200) saved.push(k);
      }
    } catch (e) {}
    var pl = jget('wg_played_v1');
    if (pl && typeof pl === 'object') Object.keys(pl).forEach(function (p) {
      var x = /^\/(relationships|fertility|pregnancy|postpartum|parenting)\/tools\/([a-z0-9-]+)$/.exec(p);
      if (x && played.length < 200 && STATE_KEY.test(x[1] + '.' + x[2])) played.push(x[1] + '.' + x[2]);
    });
    return { reading: reading, saved: saved, played: played };
  }
  function applyState(st) {
    if (!st) return;
    var rd = st.reading || {};
    Object.keys(rd).forEach(function (slug) {
      if (!/^[a-z0-9-]+$/.test(slug) || rd[slug] == null) return;
      var theirs = rd[slug], mine = jget('wg_read_' + slug) || { done: {} };
      // The server keeps how many lessons she finished. A larger number than this phone's lifts the count; the lessons she ticked stay as they are.
      var count = typeof theirs === 'object' ? (+theirs.n || 0) : (+theirs || 0);
      if (count > (mine.n || 0)) {
        mine.done = mine.done || {}; mine.n = count;
        mine.at = mine.at || Date.now();
        set('wg_read_' + slug, JSON.stringify(mine));
      }
    });
    var pl = jget('wg_played_v1') || {}, grew = false;
    var theirsPlayed = Array.isArray(st.played) ? st.played : Object.keys(st.played || {});
    theirsPlayed.forEach(function (p) {
      var x = /^(relationships|fertility|pregnancy|postpartum|parenting)\.([a-z0-9-]+)$/.exec(p);
      var path = x ? '/' + x[1] + '/tools/' + x[2] : p;
      if (/^\/(relationships|fertility|pregnancy|postpartum|parenting)\/tools\/[a-z0-9-]+$/.test(path) && !pl[path]) { pl[path] = Date.now(); grew = true; }
    });
    if (grew) set('wg_played_v1', JSON.stringify(pl));
    if (Array.isArray(st.saved)) remember(null, { saved: st.saved.filter(function (k) { return typeof k === 'string' && /^wg_[a-z0-9_]+$/.test(k); }) });
  }
  var syncing = null;
  // Reads her account, sends what the phone has that the account lacks, and brings back what the phone lacks.
  function sync(force) {
    if (!signedIn()) return Promise.resolve(null);
    var last = 0; try { last = +w.sessionStorage.getItem('wg_sync_at') || 0; } catch (e) {}
    if (!force && Date.now() - last < 120000) return Promise.resolve(cached());
    if (syncing) return syncing;
    try { w.sessionStorage.setItem('wg_sync_at', String(Date.now())); } catch (e) {}
    syncing = authed('GET', '/account').then(function (j) {
      if (!j.ok) return null;
      remember(j.account);
      if (j.account && j.account.name) writeName(j.account.name);
      return applyPrograms(j.account).then(function () {
        applyState(j.state);
        return authed('POST', '/account/state', localState());
      }).then(function (r) { if (r && r.ok) applyState(r.state); return cached(); });
    }).catch(function () { return null; }).then(function (x) { syncing = null; return x; });
    return syncing;
  }

  // ── sign in ──
  // A right code or link: the session, the pass, her programs, her name, and her state all land on this phone.
  function adopt(j) {
    if (!j || !j.ok) return Promise.resolve(j);
    var acct = j.account || null;
    if (j.token) { set(SESSION, j.token); remember(acct || { email: '', name: '', programs: [] }); }
    if (acct && acct.name) writeName(acct.name);
    return sendPass(j.pass)
      .then(function (keep) {
        if (acct) return applyPrograms(acct, keep);
        // The earlier server answered with codes and no account; keep that working until the new server is live.
        return Promise.all((j.codes || []).map(function (c) { return addHome(slugOf(c.program_home)); })).then(function (a) { return a.filter(Boolean); });
      })
      .then(function (programs) {
        return (j.token ? sync(true) : Promise.resolve()).then(function () { return { ok: true, account: acct, programs: programs, token: !!j.token }; });
      });
  }

  w.WGAccess = {
    PAY_API: PAY_API,
    signedIn: signedIn,
    adopt: adopt,
    account: account,
    email: function () { var a = account(); return a ? a.email || '' : ''; },
    name: function () { var a = account(); return a ? a.name || '' : ''; },
    member: function () { var a = account(); return a && a.member ? a.member : null; },
    savedKeys: function () { var c = cached(); return c && c.saved ? c.saved : []; },
    program: function (slug) { return homes().then(function (x) { return x.homes[slug] || null; }, function () { return null; }); },
    addHome: addHome,
    push: push,
    // The server answers the same for every email, so no one can learn whether an address bought a program.
    // create:true makes a plain account first when the email has none (the "Make the app yours" screen).
    signin: function (email, opts) {
      var b = { email: email }; if (opts && opts.name) b.name = opts.name; if (opts && opts.create) b.create = true;
      return request('POST', '/access/signin', b);
    },
    check: function (email, code) { return request('POST', '/access/signin/check', { email: email, code: code }).then(adopt); },
    // The one-tap link in the buyer email. It signs her in as a right code does, once.
    link: function (tok) { return request('POST', '/access/signin/link', { token: tok }).then(adopt); },
    signout: function () {
      var tok = token();
      var done = function () {
        forget(); homes().then(function () { HOME_KEYS.forEach(del); }, function () {});
        return fetch('/api/pass', { method: 'DELETE', credentials: 'same-origin' }).catch(function () {});
      };
      return (tok ? request('POST', '/account/signout', {}, tok).catch(function () {}) : Promise.resolve()).then(done);
    },
    setName: function (n) {
      n = writeName(n); if (!n) return Promise.resolve(false);
      var c = cached(); if (c && c.account) { c.account.name = n; remember(c.account); }
      return signedIn() ? authed('POST', '/account/name', { name: n }).then(function (j) { return !!j.ok; }) : Promise.resolve(true);
    },
    sync: sync,
    refresh: function () { return sync(true); },
    // ── the First 1,000 ──
    first1000: {
      // { ok, taken, cap, left, open }. cap is the public number ("the first N women"), left is cap minus taken, and open is true only
      // when a claim would succeed now. On localhost, ?f1kcap=C&f1ktaken=T (or ?f1kleft=N) stands in for the server, with no request: see previewStatus.
      // The rule book (wg-next.js, a deferred script) owns the one status call and the localhost preview, so a call made before it exists waits for DOMContentLoaded.
      status: function () {
        var go = function () { return w.WGNext ? w.WGNext.status(true) : request('GET', '/first1000/status').then(function (j) { return j.ok ? j : null; }, function () { return null; }); };
        if (w.WGNext || w.document.readyState === "complete") return go();
        return new Promise(function (res) { w.document.addEventListener("DOMContentLoaded", function () { res(go()); }); });
      },
      claim: function (body) {
        if (LANDING_UTM && body && !body.utm) body.utm = LANDING_UTM;
        // Signed in, her session goes with the claim: the server asks a buyer or a proved account to claim as herself.
        return request('POST', '/first1000/claim', body, token() || undefined).then(function (j) {
          if (!j.ok) return j;
          push('first1000_claim');
          return adopt(j).then(function (a) { a.ok = true; return a; });
        });
      },
      // The day 7 feedback form. The server keeps her first answers only and adds the feedback step (2 months) once, while her access
      // is active. On success her account is read again, so the new end date and the step show at once. The event carries no answers.
      feedback: function (answers) {
        return authed('POST', '/member/feedback', { answers: answers }).then(function (j) {
          if (!j.ok) return j;
          push('member_feedback');
          return sync(true).then(function () { return j; });
        });
      },
      // Each step counts once on the server; the answer carries the new end date and the steps she has finished.
      step: function (step) {
        return authed('POST', '/member/step', { step: step }).then(function (j) {
          if (j.ok) { var c = cached(); if (c && c.account && c.account.member) { c.account.member.ends = j.ends || c.account.member.ends; c.account.member.steps = j.steps || c.account.member.steps; remember(c.account); } }
          return j;
        });
      }
    }
  };

  // A signed-in phone keeps its account fresh when a page opens, and sends her place when she leaves a lesson.
  if (signedIn()) {
    d.addEventListener('DOMContentLoaded', function () { sync(false); });
    d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'hidden') { try { w.sessionStorage.removeItem('wg_sync_at'); } catch (e) {} } });
  }
})(window, document);
