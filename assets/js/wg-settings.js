/* Wholesome Girlies: My settings (assets/js/wg-settings.js).
 *
 * One sheet where she manages everything her phone and account keep for her: reminders and notifications, the emails she
 * is on, her calendar file, her saved entries and her account. wg-remind.js loads this file only when she opens it
 * (WGRemind.settings(section)), so it costs nothing on a page where she never does. Entry points: the app home row,
 * "Manage my dates and reminders" on each tool, the reminder card's Change link and the line in Privacy choices.
 *
 * WGSettings.open(section) with section 'tool:<id>' (that tool first), 'remind', 'emails', 'calendar', 'saved', 'account'.
 * With no section it opens a menu, and each row opens its own page with a link back. Opened from a tool, it starts on
 * that tool's page. Nothing here sends a date, a stage or an entry anywhere.
 */
(function (w, d) {
  if (w.WGSettings) return;
  var R = w.WGRemind, C = w.WGRemindCore;
  function mk(tag, cls, text) { var e = d.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ls(k) { try { return w.localStorage.getItem(k); } catch (e) { return null; } }
  function ldel(k) { try { w.localStorage.removeItem(k); } catch (e) {} }
  function jr(k) { try { var o = JSON.parse(ls(k) || 'null'); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }
  function track(o) { try { (w.dataLayer = w.dataLayer || []).push(o); } catch (e) {} }
  function btn(cls, text, fn) { var b = mk('button', 'btn ' + cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function link(text, fn) { var b = mk('button', 'wgset-link', text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function wrap1(b) { var x = mk('div', 'cta-wrap'); x.appendChild(b); return x; }
  function signedEmail() { var a = jr('wg_account_v1'), e = a && a.account && a.account.email; return typeof e === 'string' && ls('wg_session_v1') ? e : ''; }

  var CSS =
    '.wgset-sheet{position:fixed;left:0;right:0;bottom:var(--wg-nav-h,0px);top:auto;z-index:890;max-width:560px;margin:0 auto;background:#FBF8EF;border:2px solid var(--ink,#33322A);border-bottom:0;border-radius:22px 22px 0 0;box-shadow:0 -4px 0 rgba(51,50,42,.12);padding:16px 16px 22px;max-height:86vh;overflow:auto;transform:translateY(112%);transition:transform .3s ease;visibility:hidden;text-align:left}' +
    '.wgset-sheet.on{transform:none;visibility:visible}.wgset-sheet h3{margin:0 0 4px;font-size:1.2rem;padding-right:36px}.wgset-sheet p{margin:0}.wgset-sheet .muted{font-size:.9rem;color:var(--plum-soft,#66645A)}' +
    '.wgset-x{position:absolute;right:8px;top:8px;width:36px;height:36px;border:0;background:none;font-size:1.4rem;color:var(--plum-soft,#66645A);cursor:pointer}' +
    '.wgset-sec{margin:14px 0 0;padding:14px;border:2px solid var(--ink,#33322A);border-radius:16px;background:#fff}.wgset-sec h4{margin:0 0 4px;font-size:1.02rem}' +
    '.wgset-sec.tool{background:var(--olive-t,#E3E6CC)}' +
    '.wgset-row{display:flex;align-items:center;gap:10px;justify-content:space-between;padding:10px 0;border-top:1px solid #e6e2d4}.wgset-row:first-of-type{border-top:0}.wgset-row b{display:block;line-height:1.25}.wgset-row small{display:block;font-size:.82rem;color:var(--plum-soft,#66645A);line-height:1.3}.wgset-row>button,.wgset-row>a{flex:none}' +
    '.wgset-link{background:none;border:0;padding:0;font:inherit;font-weight:700;color:var(--plum,#33322A);text-decoration:underline;cursor:pointer}.wgset-link.warn{color:var(--sage,#B4553A)}' +
    '.wgset-menu{display:grid;gap:8px;margin:14px 0 0}.wgset-menu button{display:flex;align-items:center;gap:12px;width:100%;text-align:left;font:inherit;padding:12px 14px;border:2px solid var(--ink,#33322A);border-radius:14px;background:#fff;cursor:pointer}.wgset-menu button b{display:block}.wgset-menu button small{display:block;color:var(--plum-soft,#66645A);font-size:.84rem}.wgset-menu button::after{content:"\\203A";margin-left:auto;font-size:1.4rem}' +
    '.wgset-back{margin:10px 0 0}' +
    '.wgset-sheet .wgset-sec .wgr-priv{border:0;padding:0;margin:0;background:none;box-shadow:none}.wgset-sheet .wgset-sec .wgr-priv>h4{display:none}.wgset-sheet.sub .wgset-sec>h4{display:none}.wgset-sheet.sub .wgset-sec{margin-top:10px}' +
    '.wgset-msg{font-weight:800;margin:8px 0 0}.wgset-name{padding:0 0 12px;margin:0 0 6px;border-bottom:1px solid #e6e2d4}.wgset-name b,.wgset-name small{display:block}.wgset-name small{font-size:.82rem;color:var(--plum-soft,#66645A)}' +
    '.wgset-nameform{display:flex;gap:8px;margin:8px 0}.wgset-nameform input{flex:1;min-width:0;font:inherit;padding:10px 12px;border:2px solid var(--ink,#33322A);border-radius:12px;background:#fff}.wgset-nameform .btn{padding:10px 16px}';
  function style() { if (d.getElementById('wgset-css')) return; var s = mk('style'); s.id = 'wgset-css'; s.textContent = CSS; d.head.appendChild(s); if (R && R.style) R.style(); }

  // ── data ────────────────────────────────────────────────────────────────
  var toolsData = null;
  function tools() { if (!toolsData) toolsData = w.fetch('/assets/data/app-tools.json').then(function (r) { return r.json(); }).catch(function () { return { keys: [], names: {} }; }); return toolsData; }
  function present(key) { if (/_$/.test(key)) { try { for (var i = 0; i < w.localStorage.length; i++) if (w.localStorage.key(i).indexOf(key) === 0) return true; } catch (e) {} return false; } return ls(key) != null; }
  function forgetKey(key) {
    if (/_$/.test(key)) { var ks = []; try { for (var i = 0; i < w.localStorage.length; i++) { var k = w.localStorage.key(i); if (k.indexOf(key) === 0) ks.push(k); } } catch (e) {} ks.forEach(ldel); }
    else ldel(key);
    try { d.dispatchEvent(new CustomEvent('wg:saved')); } catch (e) {}
  }
  var LISTS = { cycle_weekly: 'Weekly email about my cycle', 'stage_weekly:relationships': 'Weekly email: relationships', 'stage_weekly:fertility': 'Weekly email while I try for a baby', 'stage_weekly:pregnancy': 'Weekly email: pregnancy', 'stage_weekly:postpartum': 'Weekly email: after the birth', 'stage_weekly:parenting': 'Weekly email: parenting', games: 'New games first', streak_reminder: 'Streak reminder' };
  function myLists() { var c = jr('wg_capture_v1'); return c && Array.isArray(c.lists) ? c.lists.filter(function (l) { return LISTS[l]; }) : []; }
  function hasCycle() { var f = jr('wg_stage_fertility_v1'); return !!(f && (f.lmp || (f.starts && f.starts.length))); }

  // ── sections ────────────────────────────────────────────────────────────
  function secRemind(box) {
    var host = mk('div'); box.appendChild(host);
    function draw() { host.innerHTML = ''; if (R && R.panel) host.appendChild(R.panel()); }
    draw();
  }
  function secEmails(box) {
    var p = R && R.prefs ? R.prefs() : {}, lists = myLists(), any = false, known = signedEmail();
    if (known) box.appendChild(mk('p', 'muted', 'Emails go to ' + known + '.'));
    if (p.yes && p.email) {
      any = true; var r = mk('div', 'wgset-row'), t = mk('span'); t.appendChild(mk('b', '', 'Reminder emails')); t.appendChild(mk('small', '', 'On the days you have a reminder.'));
      r.appendChild(t); r.appendChild(link('Stop', function () { if (R.emailOff) R.emailOff(); track({ event: 'remind_change', remind_channel: 'email', remind_surface: 'settings' }); rerender(); })); box.appendChild(r);
    }
    // Signed in, the list comes from her account, so it covers every phone; signed out, from what this phone joined.
    if (known && acctLists === null) { box.appendChild(mk('p', 'muted', 'Loading your emails.')); loadLists(); return; }
    var shown = known && acctLists ? acctLists.map(function (x) { return x.list + (x.stage ? ':' + x.stage : ''); }) : lists;
    shown.filter(function (l) { return LISTS[l]; }).forEach(function (l) {
      any = true; var r = mk('div', 'wgset-row'), t = mk('span'); t.appendChild(mk('b', '', LISTS[l])); r.appendChild(t);
      if (known && acctLists) { t.appendChild(mk('small', '', 'On.')); r.appendChild(link('Stop', function () { stopList(l); })); }
      else t.appendChild(mk('small', '', 'Stop any time with the link at the bottom of each email.'));
      box.appendChild(r);
    });
    if (!any) box.appendChild(mk('p', 'muted', known ? 'You are not on any of our emails.' : 'You are not on any of our emails from this phone.'));
    else if (!known) box.appendChild(mk('p', 'muted', 'This shows the emails you joined on this phone. Sign in to see and stop every email on your account here.'));
  }
  // Her lists on the server: GET /account/lists and POST /account/lists/stop (wg-pay src/subscribe.ts).
  var acctLists = null, PAY = 'https://wg-pay.realjaymes.workers.dev';
  try { if (/^(localhost|127\.0\.0\.1)$/.test(w.location.hostname)) { var po = ls('wg_pay_api'); if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(po || '')) PAY = po; } } catch (e) {}
  function authH() { return { 'content-type': 'application/json', Authorization: 'Bearer ' + ls('wg_session_v1') }; }
  function loadLists() {
    w.fetch(PAY + '/account/lists', { headers: authH() }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { acctLists = j && j.ok && Array.isArray(j.lists) ? j.lists : false; rerender(); }, function () { acctLists = false; rerender(); });
  }
  function stopList(tok) {
    var parts = tok.split(':');
    w.fetch(PAY + '/account/lists/stop', { method: 'POST', headers: authH(), body: JSON.stringify({ list: parts[0], stage: parts[1] || '' }) }).catch(function () {});
    if (acctLists) acctLists = acctLists.filter(function (x) { return x.list + (x.stage ? ':' + x.stage : '') !== tok; });
    var c = jr('wg_capture_v1'); if (c && Array.isArray(c.lists)) { c.lists = c.lists.filter(function (x) { return x !== tok; }); try { w.localStorage.setItem('wg_capture_v1', JSON.stringify(c)); } catch (e) {} }
    track({ event: 'email_stop', email_list: parts[0], settings_surface: 'settings' }); rerender();
  }
  function secCalendar(box) {
    if (!hasCycle()) { box.appendChild(mk('p', 'muted', 'Add your last period in the Period Tracker first, then add the dates to your calendar here.')); var a = mk('a', 'wgset-link', 'Open the Period Tracker'); a.href = '/fertility/tools/period-tracker'; box.appendChild(a); return; }
    box.appendChild(mk('p', 'muted', 'Your next three periods, each with an alert 2 days before. Your phone makes the file.'));
    var m = mk('p', 'muted cta-note'); m.hidden = true;
    box.appendChild(wrap1(btn('btn-ghost', 'Add to my calendar', function () { var r = w.WGCapture && w.WGCapture.addCal ? w.WGCapture.addCal(true) : ''; if (r) { m.hidden = false; m.textContent = r; } })));
    box.appendChild(m);
  }
  function secSaved(box, only) {
    var host = mk('div'); box.appendChild(host); host.appendChild(mk('p', 'muted', 'Loading.'));
    tools().then(function (data) {
      host.innerHTML = '';
      var byKey = {}; (data.keys || []).forEach(function (kp) { (byKey[kp[0]] = byKey[kp[0]] || []).push(data.names[kp[1]] || kp[1]); });
      // the Vaccination Tracker keeps the same date of birth but is not a saved-tools row, so name it where that date is listed
      if (byKey.wg_vax_dob && byKey.wg_vax_dob.indexOf('Vaccination Tracker') < 0) byKey.wg_vax_dob.push('Vaccination Tracker');
      var keys = Object.keys(byKey).filter(present);
      if (only) keys = keys.filter(function (k) { return only.indexOf(k) > -1; });
      if (!keys.length) { host.appendChild(mk('p', 'muted', only ? 'Nothing from this tool is saved on this phone.' : 'Nothing is saved on this phone yet.')); return; }
      host.appendChild(mk('p', 'muted', signedEmail() && w.WGSync && w.WGSync.consented && w.WGSync.consented() ? 'Saved on this phone and in your account. Forget removes it from both.' : 'Saved on this phone. Forget removes it from this phone.'));
      keys.forEach(function (k) {
        var r = mk('div', 'wgset-row'), t = mk('span'); t.appendChild(mk('b', '', byKey[k][0])); if (byKey[k].length > 1) t.appendChild(mk('small', '', 'Also used by ' + byKey[k].slice(1).join(', ') + '.'));
        r.appendChild(t);
        var b = link('Forget', function () { if (b.getAttribute('data-sure')) { forgetKey(k); track({ event: 'settings_forget' }); rerender(); return; } b.setAttribute('data-sure', '1'); b.textContent = 'Tap again to forget'; b.classList.add('warn'); });
        r.appendChild(b); host.appendChild(r);
      });
      if (!only && keys.length > 1) {
        var all = link('Forget everything on this phone', function () { if (all.getAttribute('data-sure')) { keys.forEach(forgetKey); track({ event: 'settings_forget' }); rerender(); return; } all.setAttribute('data-sure', '1'); all.textContent = 'Tap again. This cannot be undone.'; all.classList.add('warn'); });
        var p = mk('p', 'wgset-back'); p.appendChild(all); host.appendChild(p);
      }
    });
  }
  function secAccount(box) {
    var e = signedEmail(), S = w.WGSync, syncing = !!(e && S && S.consented && S.consented());
    nameRow(box);
    if (e) {
      box.appendChild(mk('p', '', 'Signed in as ' + e + '.'));
      if (S && S.consent) {
        var r = mk('div', 'wgset-row'), t = mk('span'); t.appendChild(mk('b', '', 'Keep my entries in my account')); t.appendChild(mk('small', '', 'They follow you to any phone you sign in on.')); r.appendChild(t);
        r.appendChild(link(syncing ? 'Turn off' : 'Turn on', function () { S.consent(!syncing); rerender(); })); box.appendChild(r);
        if (syncing && S.privateOn) { var r2 = mk('div', 'wgset-row'), t2 = mk('span'), pv = S.privateOn(); t2.appendChild(mk('b', '', 'Include my private check-ins')); t2.appendChild(mk('small', '', 'The Mind Check-in, The Wait Check-in and the loss pages. Off unless you turn it on.')); r2.appendChild(t2); r2.appendChild(link(pv ? 'Turn off' : 'Turn on', function () { S.privateOn(!pv); rerender(); })); box.appendChild(r2); }
        if (S.wipe) { var wb = link('Delete my entries from my account', function () { if (wb.getAttribute('data-sure')) { S.wipe(); rerender(); return; } wb.setAttribute('data-sure', '1'); wb.textContent = 'Tap again. Your entries stay on this phone.'; wb.classList.add('warn'); }); var wp = mk('p', 'wgset-back'); wp.appendChild(wb); box.appendChild(wp); }
      }
    } else {
      box.appendChild(mk('p', 'muted', 'Your entries are only on this phone. Sign in with your email to keep them in your account, so they come back on any phone.'));
      var a = mk('a', 'btn btn-primary', 'Sign in with my email'); a.href = '/signin/?next=' + encodeURIComponent(w.location.pathname); box.appendChild(wrap1(a));
    }
    if (!syncing && w.WGApp && w.WGApp.downloadBackup) {
      var bk = mk('div', 'wgset-row'), bt = mk('span'); bt.appendChild(mk('b', '', 'Back up or restore')); bt.appendChild(mk('small', '', 'A file with your entries, for when you are not signed in.')); bk.appendChild(bt);
      var acts = mk('span'); acts.appendChild(link('Save', function () { w.WGApp.downloadBackup(); }));
      acts.appendChild(d.createTextNode(' · '));
      var lab = mk('label', 'wgset-link', 'Restore'), inp = mk('input'); inp.type = 'file'; inp.accept = 'application/json,.json'; inp.hidden = true; lab.appendChild(inp);
      inp.addEventListener('change', function () { if (inp.files && inp.files[0]) w.WGApp.restoreBackup(inp.files[0]).then(function () { rerender(); }); });
      acts.appendChild(lab); bk.appendChild(acts); box.appendChild(bk);
    }
  }
  // Her first name, used in greetings (wg_name_v1 through WGApp; up to 30 characters).
  function nameRow(box) {
    var A = w.WGApp; if (!A || !A.nameState) return;
    var st = A.nameState(), wrap = mk('div', 'wgset-name');
    wrap.appendChild(mk('b', '', 'Your first name')); wrap.appendChild(mk('small', '', 'We use it to greet you in the app.'));
    var f = mk('form', 'wgset-nameform'), inp = mk('input'); inp.type = 'text'; inp.maxLength = 30; inp.placeholder = 'e.g. Ada'; inp.value = st.name; inp.setAttribute('aria-label', 'Your first name'); inp.setAttribute('autocapitalize', 'words'); inp.id = 'wgsetName';
    var sv = mk('button', 'btn btn-primary', 'Save'); sv.type = 'submit'; f.appendChild(inp); f.appendChild(sv); wrap.appendChild(f);
    var msg = mk('p', 'wgset-msg'); msg.setAttribute('role', 'status');
    f.addEventListener('submit', function (ev) { ev.preventDefault(); if (!inp.value.trim()) { msg.textContent = 'Type your first name first.'; return; } msg.textContent = A.setName(inp.value) ? 'Saved.' : 'We could not save it on this phone.'; try { d.dispatchEvent(new CustomEvent('wg:name')); } catch (x) {} });
    if (st.name) wrap.appendChild(link('Remove my name', function () { A.removeName(); try { d.dispatchEvent(new CustomEvent('wg:name')); } catch (x) {} rerender(); }));
    wrap.appendChild(msg); box.appendChild(wrap);
  }
  // The tool's own section: its dates, its reminder, its weekly email and its calendar, together.
  function secTool(box, id) {
    var t = C && C.BY_ID[id], p = R && R.prefs ? R.prefs() : null;
    if (t && p) {
      var on = p.yes && ((p.push && p.tools[id].p) || (p.email && p.tools[id].e));
      var r = mk('div', 'wgset-row'), s = mk('span'); s.appendChild(mk('b', '', 'Reminders from this tool')); s.appendChild(mk('small', '', on ? 'On, at ' + (p.hour % 12 || 12) + (p.hour < 12 ? 'am' : 'pm') : 'Off')); r.appendChild(s);
      r.appendChild(link(on ? 'Turn off' : 'Turn on', function () { if (R.setTool) R.setTool(id, !on); rerender(); })); box.appendChild(r);
    }
    if (id === 'period' || id === 'ovulation') {
      var lr = mk('div', 'wgset-row'), lt = mk('span'), tok = id === 'period' ? 'cycle_weekly' : 'stage_weekly:fertility', joined = myLists().indexOf(tok) > -1;
      lt.appendChild(mk('b', '', LISTS[tok])); lt.appendChild(mk('small', '', joined ? 'On. Stop any time from the email.' : 'Off')); lr.appendChild(lt); box.appendChild(lr);
      if (hasCycle()) { var cr = mk('div', 'wgset-row'), ct = mk('span'), m = mk('small'); ct.appendChild(mk('b', '', 'My calendar')); ct.appendChild(m); m.textContent = 'Your next three periods'; cr.appendChild(ct); cr.appendChild(link('Add', function () { var x = w.WGCapture && w.WGCapture.addCal ? w.WGCapture.addCal(id === 'period') : ''; if (x) m.textContent = x; })); box.appendChild(cr); }
    }
    var keys = { period: ['wg_stage_fertility_v1'], ovulation: ['wg_stage_fertility_v1'], due: ['wg_stage_pregnancy_v1'], weeks: ['wg_stage_pregnancy_v1'], recovery: ['wg_stage_postpartum_v1'], vaccine: ['wg_vax_v2', 'wg_vax_dob'], milestone: ['wg_vax_dob'], routine: ['wg_vax_dob'] }[id];
    if (keys) { var sv = mk('div'); box.appendChild(sv); secSaved(sv, keys); }
  }

  var SECS = [
    ['remind', 'Reminders and notifications', 'Which tools remind you, and when', secRemind],
    ['emails', 'Emails', 'The emails you get from us', secEmails],
    ['calendar', 'Calendar', 'Add your dates to your phone’s calendar', secCalendar],
    ['saved', 'Saved entries', 'What your tools keep, and forget', secSaved],
    ['account', 'Account and backup', 'Keep your entries on any phone', secAccount]
  ];
  function secById(id) { return SECS.filter(function (s) { return s[0] === id; })[0]; }

  // ── the sheet ───────────────────────────────────────────────────────────
  var sheet = null, cur = '';
  function close() { if (!sheet) return; var s = sheet; sheet = null; s.classList.remove('on'); setTimeout(function () { s.remove(); }, 350); }
  function rerender() { if (sheet) draw(cur, true); }
  function head(s, title, sub) { s.appendChild(mk('h3', '', title)); if (sub) s.appendChild(mk('p', 'muted', sub)); }
  function section(s, def) {
    var box = mk('section', 'wgset-sec'); box.appendChild(mk('h4', '', def[1]));
    box.setAttribute('data-wgs', def[0]); def[3](box); s.appendChild(box); return box;
  }
  function toolSection(s, id) {
    var t = C && C.BY_ID[id], box = mk('section', 'wgset-sec tool'); box.setAttribute('data-wgs', 'tool');
    box.appendChild(mk('h4', '', t ? t.name : 'This tool')); secTool(box, id); s.appendChild(box);
  }
  function draw(section0, keep) {
    var y = sheet ? sheet.scrollTop : 0, s = sheet || mk('div', 'wgset-sheet');
    s.innerHTML = ''; s.classList.remove('sub'); s.setAttribute('role', 'dialog'); s.setAttribute('aria-label', 'My settings');
    var x = mk('button', 'wgset-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.addEventListener('click', close); s.appendChild(x);
    var tool = /^tool:/.test(section0) ? section0.slice(5) : '', one = secById(section0);
    if (!tool && !one) {
      head(s, 'My settings', 'Reminders, emails, your saved entries and your account, in one place.');
      var menu = mk('div', 'wgset-menu');
      SECS.forEach(function (def) { var b = mk('button'); b.type = 'button'; b.setAttribute('data-wgset-go', def[0]); var sp = mk('span'); sp.appendChild(mk('b', '', def[1])); sp.appendChild(mk('small', '', def[2])); b.appendChild(sp); b.addEventListener('click', function () { cur = def[0]; draw(def[0]); }); menu.appendChild(b); });
      s.appendChild(menu);
    } else {
      s.classList.add('sub'); var bk = mk('p', 'wgset-back'); bk.appendChild(link('← My settings', function () { cur = ''; draw(''); })); s.appendChild(bk);
      if (tool) { head(s, (C && C.BY_ID[tool] ? C.BY_ID[tool].name : 'This tool'), 'Your dates, reminders and emails for this tool.'); toolSection(s, tool); }
      else { head(s, one[1], one[2]); section(s, one); }
    }
    if (!sheet) { d.body.appendChild(s); sheet = s; w.requestAnimationFrame(function () { w.requestAnimationFrame(function () { s.classList.add('on'); }); }); }
    if (keep) s.scrollTop = y; else s.scrollTop = 0;
  }
  function open(section0) { style(); acctLists = null; cur = section0 || ''; draw(cur); track({ event: 'settings_open', settings_section: (cur || 'home').replace(/^tool:.*/, 'tool') }); }

  d.addEventListener('wgr:changed', rerender);
  w.WGSettings = { open: open, close: close };
})(window, document);
