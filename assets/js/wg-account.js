/* Her account on the app home (/app/): the row at the end of the app, the account sheet (name, email, sign out), the
 * "Make the app yours" sheet that makes a plain account on the first open of the installed app, and the card that asks an
 * iPhone to sign in once inside the app. It uses window.WGAccess (wg-access.js). Everything goes in with textContent or .value.
 *
 *   wg_acct_skip_v1  "1" once she skips "Make the app yours", so it never asks again
 *   wg:notify-optin  dispatched on document when she taps "Allow notifications instead". This file renders nothing for it; the
 *                    notification build listens for it.
 * capture(host) draws the same flow inline as "Keep your progress on any phone", the app's only ask for her name, always with her email.
 * Events: account_created (a plain account was made from the first-open sheet or the capture card), with the surface only.
 */
(function (w, d) {
  'use strict';
  if (!w.WGAccess) return;
  var SKIP = 'wg_acct_skip_v1';
  function $(id) { return d.getElementById(id); }
  function el(tag, cls, text) { var e = d.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function get(k) { try { return w.localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { w.localStorage.setItem(k, v); } catch (e) {} }

  // ── the row ──
  // Signed out it is "Sign in to your programs", a link to /signin/. Signed in it is her account row; a tap opens her account.
  function row() {
    var host = $('appAdd'); if (!host) return;
    var t = host.querySelector('.ab-title'), s = host.querySelector('.ab-sub');
    if (WGAccess.signedIn()) {
      t.textContent = 'Signed in as ' + (WGAccess.email() || 'your account');
      s.textContent = 'Change your name, or sign out of this phone';
      host.setAttribute('href', '#account');
    } else {
      t.textContent = 'Sign in to your programs';
      s.textContent = 'Use the email you paid or signed up with';
      host.setAttribute('href', '/signin/');
    }
    var back = $('appBackupSub'); if (back) back.textContent = WGAccess.signedIn() ? 'Your tool entries' : 'Your name and your entries';
    var nameBox = $('appNameBlock'); if (nameBox) nameBox.hidden = WGAccess.signedIn();
    // A woman whose entries sync (signed in and said yes) has no use for the backup file, so the box goes. Everyone else keeps it.
    var box = $('appBackupBox'); if (box) box.hidden = !!(WGAccess.signedIn() && w.WGSync && w.WGSync.consented());
    var a = $('appBackupAcct'), v = $('appBackupVisitor'); if (a) a.hidden = !WGAccess.signedIn(); if (v) v.hidden = WGAccess.signedIn();
    var card = $('appSigninCard'); if (card && WGAccess.signedIn()) card.hidden = true;
  }

  // ── sheets ──
  var open = null;
  function sheet(build) {
    close();
    var o = el('div', 'wg-acct-sheet'), inn = el('div', 'in'); inn.setAttribute('role', 'dialog'); inn.setAttribute('aria-modal', 'true');
    o.appendChild(inn); build(inn, function () { close(); });
    o.addEventListener('click', function (e) { if (e.target === o && o._dismiss) o._dismiss(); else if (e.target === o) close(); });
    d.body.appendChild(o); open = o; return o;
  }
  function close() { if (open) { open.remove(); open = null; } }

  // The account sheet: change her name, see her email, sign out of this phone. Signing out never deletes her tool entries.
  function accountSheet() {
    sheet(function (inn) {
      inn.appendChild(el('h3', '', 'Your account'));
      inn.appendChild(el('p', 'who', WGAccess.email()));
      var l = el('label', '', 'Your first name'); l.setAttribute('for', 'wgAcctName'); inn.appendChild(l);
      var input = el('input'); input.type = 'text'; input.id = 'wgAcctName'; input.maxLength = 30; input.autocomplete = 'given-name'; input.value = WGAccess.name(); inn.appendChild(input);
      var msg = el('p', 'small', ''); msg.setAttribute('role', 'status');
      var save = el('button', 'btn btn-primary', 'Save my name'); save.type = 'button';
      save.addEventListener('click', function () {
        if (!input.value.trim()) { msg.textContent = 'Type your first name.'; return; }
        WGAccess.setName(input.value).then(function (ok) { msg.textContent = ok ? 'Your name is saved to your account.' : 'We could not save that. Try again.'; if (ok) d.dispatchEvent(new CustomEvent('wg:name')); });
      });
      inn.appendChild(save); inn.appendChild(msg);
      var out = el('button', 'btn btn-ghost', 'Sign out of this phone'); out.type = 'button';
      out.addEventListener('click', function () { out.disabled = true; WGAccess.signout().then(function () { location.reload(); }); });
      inn.appendChild(out);
      if (w.WGSync && !w.WGSync.consented()) {
        inn.appendChild(el('p', 'small', 'Your tool entries are saved on this phone. Keep them in your account too, and they come back on any phone you sign in on.'));
        var keep = el('button', 'btn btn-ghost', 'Keep my entries in my account'); keep.type = 'button';
        keep.addEventListener('click', function () { w.WGSync.consent(true); keep.disabled = true; keep.textContent = 'Kept in your account'; });
        inn.appendChild(keep);
      } else inn.appendChild(el('p', 'small', 'Your tool entries are kept in your account, so they come back on any phone you sign in on. Signing out never deletes them.'));
      var dl = el('button', 'btn btn-ghost', 'Delete my entries from my account'); dl.type = 'button';
      var dm = el('p', 'small', ''); dm.setAttribute('role', 'status');
      dl.addEventListener('click', function () {
        if (!w.WGSync) return;
        if (!w.confirm('Delete your tool entries from your account? They stay on the phones that already have them, and they are no longer kept for any new phone.')) return;
        dl.disabled = true;
        w.WGSync.wipe().then(function (r) { dl.disabled = false; dm.textContent = r && r.ok ? 'Your entries are deleted from your account.' : 'We could not delete them. Check your connection and try again.'; });
      });
      inn.appendChild(dl); inn.appendChild(dm);
      var cl = el('button', 'link', 'Close'); cl.type = 'button'; cl.addEventListener('click', close); var c = el('p', 'center'); c.appendChild(cl); inn.appendChild(c);
    });
  }

  // The account flow, used twice: the "Make the app yours" sheet on the first open of the installed app, and the inline
  // "Keep your progress on any phone" card on the app home. A plain account with no program: first name and email, then the 6-digit
  // code. cfg = { title, lead, btn, extras (sheet only), onSkip, surface, doneTitle, doneBody, onDone }.
  function flow(inn, cfg) {
    var email = '';
    function s1() {
      inn.textContent = '';
      inn.appendChild(el('h3', '', cfg.title));
      inn.appendChild(el('p', '', cfg.lead));
      var f = el('form'); f.noValidate = true;
      var l1 = el('label', '', 'Your first name'); l1.setAttribute('for', 'wgMyName');
      var n = el('input'); n.type = 'text'; n.id = 'wgMyName'; n.maxLength = 30; n.autocomplete = 'given-name'; n.placeholder = 'e.g. Ada';
      var l2 = el('label', '', 'Your email'); l2.setAttribute('for', 'wgMyEmail');
      var e = el('input'); e.type = 'email'; e.id = 'wgMyEmail'; e.autocomplete = 'email'; e.inputMode = 'email'; e.placeholder = 'you@example.com';
      var er = el('p', 'err'); er.hidden = true;
      var go = el('button', 'btn btn-primary', cfg.btn); go.type = 'submit';
      var parts = [l1, n, l2, e, er, go];
      if (cfg.extras) {
        var notify = el('button', 'btn btn-ghost', 'Allow notifications instead'); notify.type = 'button';
        var skip = el('p', 'center'); var sk = el('button', 'link', 'Skip for now'); sk.type = 'button'; skip.appendChild(sk);
        sk.addEventListener('click', function () { cfg.onSkip(); });
        notify.addEventListener('click', function () { cfg.onSkip(); d.dispatchEvent(new CustomEvent('wg:notify-optin', { detail: { surface: 'make_it_yours' } })); });
        parts.push(notify, skip);
      }
      var fine = el('p', 'small center'); fine.appendChild(d.createTextNode('We use your email to sign you in. What you save in tools is kept on your phone, and in your account once you sign in. '));
      var pl = el('a', '', 'Privacy'); pl.href = '/legal/privacy'; fine.appendChild(pl); parts.push(fine);
      parts.forEach(function (x) { f.appendChild(x); }); inn.appendChild(f);
      f.addEventListener('submit', function (ev) {
        ev.preventDefault(); email = e.value.trim();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { er.textContent = 'Please enter your full email address and try again.'; er.hidden = false; return; }
        er.hidden = true; go.disabled = true; go.textContent = 'Sending...';
        WGAccess.signin(email, { name: n.value.trim(), create: true }).then(function (j) {
          go.disabled = false; go.textContent = cfg.btn;
          if (j.status === 429) { er.textContent = 'We need to wait 15 minutes before sending another code. Please try again then.'; er.hidden = false; return; }
          if (!j.ok) { er.textContent = 'We could not send that. Check your email address and try again.'; er.hidden = false; return; }
          s2(n.value.trim());
        }).catch(function () { go.disabled = false; go.textContent = cfg.btn; er.textContent = 'We could not check that. Check your internet connection and try again.'; er.hidden = false; });
      });
      setTimeout(function () { if (cfg.focus !== false) n.focus(); }, 30);
    }
    function s2() {
      inn.textContent = '';
      inn.appendChild(el('h3', '', 'Check your email'));
      var p = el('p'); p.appendChild(d.createTextNode('We sent a 6-digit code to ')); p.appendChild(el('b', 'who', email)); p.appendChild(d.createTextNode('. It works for 10 minutes.')); inn.appendChild(p);
      var f = el('form'); f.noValidate = true;
      var l = el('label', '', 'Your code'); l.setAttribute('for', 'wgMyCode');
      var c = el('input', 'otp'); c.type = 'text'; c.id = 'wgMyCode'; c.inputMode = 'numeric'; c.autocomplete = 'one-time-code'; c.maxLength = 6; c.placeholder = '000000';
      var er = el('p', 'err'); er.hidden = true;
      var go = el('button', 'btn btn-primary', 'Open my account'); go.type = 'submit';
      var back = el('p', 'center small'); var b = el('button', 'link', 'Use a different email'); b.type = 'button'; back.appendChild(b);
      [l, c, er, go, back].forEach(function (x) { f.appendChild(x); }); inn.appendChild(f);
      b.addEventListener('click', s1);
      f.addEventListener('submit', function (ev) {
        ev.preventDefault(); var v = c.value.replace(/\D/g, '');
        if (v.length !== 6) { er.textContent = 'The code should have 6 numbers. Check it and try again.'; er.hidden = false; return; }
        go.disabled = true; go.textContent = 'Checking...';
        WGAccess.check(email, v).then(function (j) {
          go.disabled = false; go.textContent = 'Open my account';
          if (!j.ok) { er.textContent = 'We could not match that code. Check the newest email from us and try again.'; er.hidden = false; return; }
          set(SKIP, '1'); WGAccess.push('account_created', { account_surface: cfg.surface });
          s3();
        }).catch(function () { go.disabled = false; go.textContent = 'Open my account'; er.textContent = 'We could not check that. Check your internet connection and try again.'; er.hidden = false; });
      });
      setTimeout(function () { c.focus(); }, 30);
    }
    function s3() {
      inn.textContent = '';
      inn.appendChild(el('h3', '', cfg.doneTitle));
      inn.appendChild(el('p', '', cfg.doneBody));
      var done = el('button', 'btn btn-primary', 'Back to the app'); done.type = 'button'; done.addEventListener('click', function () { location.reload(); }); inn.appendChild(done);
    }
    s1();
  }
  // "Make the app yours": the first open of the installed app, in a sheet.
  function makeItYours() {
    var o = sheet(function (inn) {
      flow(inn, { title: 'Make the app yours', lead: 'Save your name, streak and reading place to your account. They come back when you sign in on a new phone.', btn: 'Save my progress', extras: true,
        onSkip: function () { set(SKIP, '1'); close(); }, surface: 'app_first_open', doneTitle: 'You are in', doneBody: 'Your account now keeps your name, streak and reading place, and they come back on any phone you sign in on. What you save in tools is kept on this phone, and in your account so it comes back on any phone you sign in on.' });
    });
    o._dismiss = function () { set(SKIP, '1'); close(); };
  }
  // "Keep your progress on any phone": the one place the app asks for her name, always together with her email. Drawn inline on the app home.
  function capture(host) {
    if (!host.querySelector('.wga-inline')) {
      var st = d.getElementById('wga-css');
      if (!st) { st = el('style'); st.id = 'wga-css'; st.textContent = '.wga-inline{text-align:left}.wga-inline label{display:block;margin:10px 0 4px;font-weight:800}.wga-inline input{width:100%;box-sizing:border-box;padding:12px 14px;font:inherit;border:2px solid var(--ink,#33322A);border-radius:12px;background:#fff}.wga-inline .btn{display:flex;width:100%;justify-content:center;box-sizing:border-box;margin:14px 0 0}.wga-inline h3{margin:0 0 6px}.wga-inline .err{color:#9b2c1d;font-weight:800;margin:8px 0 0}.wga-inline .small,.wga-inline .center{font-size:.86rem}.wga-inline .link{background:none;border:0;padding:6px 0;font:inherit;font-weight:800;text-decoration:underline;cursor:pointer}'; d.head.appendChild(st); }
      var card = el('section', 'card f1k-app wga-inline'); card.setAttribute('data-wga', 'capture');
      card.appendChild(el('p', 'eyebrow', 'Keep your progress'));
      var inn = el('div'); card.appendChild(inn);
      flow(inn, { title: 'Keep your progress on any phone', lead: 'Add your name and email. Your streak and reading place come back on any phone you sign in on.', btn: 'Save my progress', focus: false, surface: 'app_home_capture',
        doneTitle: 'You are in', doneBody: 'Your streak and reading place now come back on any phone you sign in on. What you save in tools is kept on this phone, and in your account so it comes back on any phone you sign in on.' });
      host.appendChild(card);
    }
  }

  d.addEventListener('DOMContentLoaded', function () {
    var host = $('appAdd');
    if (host) host.addEventListener('click', function (e) { if (WGAccess.signedIn()) { e.preventDefault(); accountSheet(); } });
    row();
    d.addEventListener('wg:account', row);
    d.addEventListener('wg:sync-consent', row);
    // "Add your email" under a first save (wg-sync.js) lands here and opens the account sheet.
    if (/[?&]keep=1\b/.test(w.location.search) && !WGAccess.signedIn()) setTimeout(makeItYours, 600);
    var standalone = w.WGApp && WGApp.standalone;
    var hint = ''; try { hint = w.sessionStorage.getItem('wg_home_hint') || ''; } catch (e) {}
    // The installed iPhone app keeps its own storage, so a program signed in to in Safari is not open inside it yet.
    var card = $('appSigninCard');
    if (card && !WGAccess.signedIn() && standalone && WGApp.ios && hint) card.hidden = false;
    // First open of the installed app, signed out, not skipped: the plain account.
    else if (standalone && !WGAccess.signedIn() && !get(SKIP) && w.APP_FIRST_OPEN) setTimeout(makeItYours, 900);
  });
  w.WGAccountUI = { accountSheet: accountSheet, makeItYours: makeItYours, capture: capture };
})(window, document);
