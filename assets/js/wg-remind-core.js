/* Wholesome Girlies: the reminders rule book (CLAUDE.md section 10, "Reminders").
 *
 * One file, three readers:
 *   the page (wg-remind.js)      turns her saved dates into the next 45 days of reminders
 *   the service worker (sw.js)   picks today's notification from that list (importScripts)
 *   the payment server (wg-pay)  copies TEXT into src/remind-texts.ts with scripts/sync-remind-texts.mjs,
 *                                so an email reminder says exactly what the phone says
 * Nothing here reads storage or the network. build() takes plain values and returns plain values, so it runs the same
 * in a browser, a service worker and Node.
 *
 * A reminder is { day: "YYYY-MM-DD", key, tool, pri }. The key names the message ("period_2d", "week:23"); the tool
 * names the switch in My settings that turns it on or off. One notification a day: the lowest pri wins.
 * The notification itself is discreet: the title is always "Girlies reminder" and the body is the key's hint, which
 * never names a period, a pregnancy, a baby or a feeling. The full text shows on the tool page and in the email.
 */
(function (root) {
  'use strict';
  var DAY = 864e5;

  // ── the reminder tools: id, name, what it reminds her of, page, group ──
  var GROUPS = [
    { id: 'date', title: 'Date tools', note: 'Reminders from the dates you saved' },
    { id: 'appt', title: 'Appointments', note: 'The day before a visit you add' },
    { id: 'list', title: 'Checklists', note: 'Timed from your due date or your baby’s age' },
    { id: 'routine', title: 'Routines you set', note: 'Once a week, on the same day' },
    { id: 'mind', title: 'Mind Check-in', note: 'Once a week' }
  ];
  var TOOLS = [
    { id: 'period', g: 'date', name: 'Period Tracker', sub: 'Two days before your next period, and on the day', path: '/fertility/tools/period-tracker' },
    { id: 'ovulation', g: 'date', name: 'Ovulation Calculator', sub: 'Your fertile window and likely ovulation day', path: '/fertility/tools/ovulation-calculator' },
    { id: 'due', g: 'date', name: 'Due Date Calculator', sub: 'One week before your due date', path: '/pregnancy/tools/due-date-calculator' },
    { id: 'weeks', g: 'date', name: 'Week by Week Tracker', sub: 'When a new week of your pregnancy starts', path: '/pregnancy/tools/week-by-week-tracker' },
    { id: 'recovery', g: 'date', name: 'Recovery Timeline Calculator', sub: 'At 1, 2 and 4 weeks after the birth', path: '/postpartum/tools/recovery-timeline-calculator' },
    { id: 'vaccine', g: 'date', name: 'Vaccination Tracker', sub: 'The day before your baby’s next vaccines', path: '/parenting/tools/vaccination-tracker' },
    { id: 'milestone', g: 'date', name: 'Milestone Tracker', sub: 'Each month your baby turns, up to one year', path: '/parenting/tools/milestone-tracker' },
    { id: 'wait', g: 'date', name: 'The Wait Check-in', sub: 'The first day a test is likely to be right', path: '/fertility/tools/the-wait-check-in' },
    { id: 'antenatal', g: 'appt', name: 'Antenatal visits', sub: 'The day before the visit you add', path: '/pregnancy/tools/antenatal-appointment-questions' },
    { id: 'fertility', g: 'appt', name: 'Fertility visits', sub: 'The day before the visit you add', path: '/fertility/tools/fertility-appointment-questions' },
    { id: 'postnatal', g: 'appt', name: 'Postnatal check-up', sub: 'The day before, or at 6 weeks from the birth', path: '/postpartum/tools/check-up-questions' },
    { id: 'paeds', g: 'appt', name: 'Baby clinic visits', sub: 'The day before the visit you add', path: '/parenting/tools/paediatric-visit-questions' },
    { id: 'bag', g: 'list', name: 'Hospital Bag', sub: 'At 32 weeks, to start packing', path: '/pregnancy/tools/hospital-bag-checklist' },
    { id: 'plan', g: 'list', name: 'Birth Plan', sub: 'At 34 weeks, to write and share it', path: '/pregnancy/tools/birth-plan-builder' },
    { id: 'essentials', g: 'list', name: 'Baby Essentials', sub: 'At 28 weeks, to start buying', path: '/pregnancy/tools/baby-essentials-checklist' },
    { id: 'proofing', g: 'list', name: 'Babyproofing', sub: 'At 5 months, before she starts to crawl', path: '/parenting/tools/babyproofing-safety-checklist' },
    { id: 'feeding', g: 'routine', name: 'Feeding and Sleep Tracker', sub: 'A weekly nudge to log feeds and sleep', path: '/parenting/tools/feeding-sleep-tracker' },
    { id: 'routine', g: 'routine', name: 'Baby Routine Planner', sub: 'A weekly look at your baby’s day', path: '/parenting/tools/baby-routine-planner' },
    { id: 'foods', g: 'routine', name: 'First Foods Planner', sub: 'Near six months, then a new food each week', path: '/parenting/tools/first-foods-planner' },
    { id: 'night', g: 'routine', name: 'Night Duty Roster', sub: 'Who is on night duty this week', path: '/postpartum/tools/night-duty-roster' },
    { id: 'partner', g: 'routine', name: 'Partner Support Planner', sub: 'The tasks you shared with your partner', path: '/postpartum/tools/partner-support-planner' },
    { id: 'mind', g: 'mind', name: 'Mind Check-in', sub: 'A weekly check on how you are', path: '/postpartum/tools/mind-check-in' }
  ];
  var BY_ID = {}; TOOLS.forEach(function (t) { BY_ID[t.id] = t; });
  var BY_PATH = {}; TOOLS.forEach(function (t) { BY_PATH[t.path] = t; });

  // What each tool's card says before she says yes (option B: the lock-screen preview sits under it).
  var ASK = {
    period: 'Get a reminder before your next period', ovulation: 'Get a reminder when your fertile window starts',
    due: 'Get a reminder as your due date gets close', weeks: 'Get a reminder when each new week starts',
    recovery: 'Get a reminder as your recovery moves on', vaccine: 'Get a reminder the day before each vaccine visit',
    milestone: 'Get a reminder each month your baby turns', wait: 'Get a note on the first day a test is likely to be right',
    antenatal: 'Get a reminder the day before your clinic visit', fertility: 'Get a reminder the day before your appointment',
    postnatal: 'Get a reminder the day before your check-up', paeds: 'Get a reminder the day before your baby’s clinic visit',
    bag: 'Get a reminder when it is time to pack', plan: 'Get a reminder when it is time to write your plan',
    essentials: 'Get a reminder when it is time to start buying', proofing: 'Get a reminder before your baby starts to crawl',
    feeding: 'Get a weekly reminder to log feeds and sleep', routine: 'Get a weekly reminder to check your baby’s day',
    foods: 'Get a reminder when it is time for first foods', night: 'Get a weekly reminder to sort night duty',
    partner: 'Get a weekly reminder to check your shared tasks', mind: 'Get a weekly reminder to check in with yourself'
  };

  // ── the messages: text (tool page and email), hint (the notification body), tool, priority ──
  // {n} is the number in the key ("week:23" gives 23). The vaccine keys name the visit ("vax:10w").
  var TEXT = {
    appt_antenatal: { tool: 'antenatal', pri: 10, hint: 'Your visit is tomorrow.', text: 'Your clinic visit is tomorrow. Take your questions and your clinic card.' },
    appt_fertility: { tool: 'fertility', pri: 10, hint: 'Your visit is tomorrow.', text: 'Your fertility appointment is tomorrow. Take your questions and any test results you have.' },
    appt_postnatal: { tool: 'postnatal', pri: 10, hint: 'Your visit is tomorrow.', text: 'Your check-up after the birth is tomorrow. Take your questions, and say how you are feeling as well as how your body is healing.' },
    appt_paeds: { tool: 'paeds', pri: 10, hint: 'Your visit is tomorrow.', text: 'Your baby’s clinic visit is tomorrow. Take your questions and the clinic card.' },
    vax: { tool: 'vaccine', pri: 12, hint: 'Clinic visit tomorrow.', text: 'Your baby’s {visit} vaccines are due tomorrow. Take the clinic card. Routine vaccines are free at government health centres.' },
    wait_test: { tool: 'wait', pri: 14, hint: 'A note for today.', text: 'If you are waiting to test, today is the first day a home pregnancy test is likely to give a true result.' },
    period_day: { tool: 'period', pri: 15, hint: 'Today is the day on your tracker.', text: 'Your period may start today. When it comes, log the date in the Period Tracker so your next dates stay right.' },
    period_2d: { tool: 'period', pri: 16, hint: 'Two days to go.', text: 'Your period may start in 2 days. Keep a pad in your bag.' },
    ovulation: { tool: 'ovulation', pri: 18, hint: 'Your tracker has an update today.', text: 'Today is your likely ovulation day. It is an estimate from the dates you saved.' },
    window: { tool: 'ovulation', pri: 19, hint: 'Your tracker has an update today.', text: 'Your fertile window may start today. It runs for about six days, up to your likely ovulation day.' },
    due_week: { tool: 'due', pri: 20, hint: 'One week to go.', text: 'Your due date is one week away. Keep your hospital bag by the door and your clinic’s number in your phone.' },
    essentials: { tool: 'essentials', pri: 22, hint: 'A checklist is ready for this week.', text: 'You are 28 weeks. Start buying baby things now, a few each week, so the last month is not a rush.' },
    bag: { tool: 'bag', pri: 22, hint: 'A checklist is ready for this week.', text: 'You are 32 weeks. Start packing your hospital bag this week and aim to finish by 36 weeks.' },
    plan: { tool: 'plan', pri: 22, hint: 'A checklist is ready for this week.', text: 'You are 34 weeks. Write your birth plan this week and take it to your next clinic visit.' },
    proofing: { tool: 'proofing', pri: 22, hint: 'A checklist is ready for this week.', text: 'Your baby will soon roll and crawl. Make the house safe this week: sockets, stairs and anything small enough to swallow.' },
    foods: { tool: 'foods', pri: 22, hint: 'A checklist is ready for this week.', text: 'Your baby turns six months next week. Plan the first foods to try.' },
    week: { tool: 'weeks', pri: 30, hint: 'A new week starts today.', text: 'You are {n} weeks pregnant today. See what changes for you and the baby this week.' },
    recovery: { tool: 'recovery', pri: 30, hint: 'A new week starts today.', text: 'It is {n} weeks since you gave birth. See how your recovery should look now, and the signs that need a doctor.' },
    month: { tool: 'milestone', pri: 30, hint: 'A new month starts today.', text: 'Your baby is {n} months old today. See the milestones to look out for this month.' },
    r_feeding: { tool: 'feeding', pri: 40, hint: 'Your weekly plan check.', text: 'Log today’s feeds and sleep, so you can see the pattern by the weekend.' },
    r_routine: { tool: 'routine', pri: 40, hint: 'Your weekly plan check.', text: 'Check that your baby’s daily plan still fits this week.' },
    r_foods: { tool: 'foods', pri: 40, hint: 'Your weekly plan check.', text: 'Pick one new food to try with your baby this week.' },
    r_night: { tool: 'night', pri: 40, hint: 'Your weekly plan check.', text: 'Agree who is on night duty this week, before the first night.' },
    r_partner: { tool: 'partner', pri: 40, hint: 'Your weekly plan check.', text: 'Look at the tasks you shared with your partner and tick what is done.' },
    mind: { tool: 'mind', pri: 45, hint: 'Your weekly check-in.', text: 'How are you this week? The Mind Check-in takes two minutes, and your answers stay on your phone.' }
  };
  var VAX = [['6w', 42, '6 week'], ['10w', 70, '10 week'], ['14w', 98, '14 week'], ['6m', 0, '6 month', 6], ['9m', 0, '9 month', 9], ['12m', 0, '12 month', 12], ['15m', 0, '15 month', 15]];
  var KEY_RX = /^(appt_(antenatal|fertility|postnatal|paeds)|vax:(6w|10w|14w|6m|9m|12m|15m)|wait_test|period_day|period_2d|ovulation|window|due_week|essentials|bag|plan|proofing|foods|week:([4-9]|[1-3]\d|4[0-2])|recovery:[124]|month:([1-9]|1[0-2])|r_(feeding|routine|foods|night|partner)|mind)$/;

  // ── dates as whole day numbers, so a time zone or clock change never moves a date ──
  function dn(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    var y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10), t = Date.UTC(y, m - 1, d), c = new Date(t);
    if (c.getUTCFullYear() !== y || c.getUTCMonth() !== m - 1 || c.getUTCDate() !== d || y < 2000 || y > 2100) return null;
    return Math.round(t / DAY);
  }
  function iso(n) { var c = new Date(n * DAY), p = function (x) { return (x < 10 ? '0' : '') + x; }; return c.getUTCFullYear() + '-' + p(c.getUTCMonth() + 1) + '-' + p(c.getUTCDate()); }
  function localIso(date) { var p = function (x) { return (x < 10 ? '0' : '') + x; }; return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate()); }
  function weekday(n) { return ((n % 7) + 7 + 4) % 7; } // day 0 (1970-01-01) was a Thursday; 0 = Sunday
  function addMonths(n, k) { var c = new Date(n * DAY), y = c.getUTCFullYear(), m = c.getUTCMonth() + k, d = c.getUTCDate(); var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return Math.round(Date.UTC(y, m, Math.min(d, last)) / DAY); }

  // The same cycle rule as wg-stage-date.js: her own average once she has two usable gaps, else the length she chose.
  // Her cycle, the same rule as WGStage.fertility.effectiveCycle() in wg-stage-date.js: the last 6 usable gaps (18 to 60
  // days), an odd month dropped once there are 3 gaps, the rest averaged with the most recent counting most. One gap is enough.
  function cycleOf(f) {
    var starts = (Array.isArray(f.starts) ? f.starts : []).map(dn).filter(function (x) { return x != null; }).sort(function (a, b) { return a - b; });
    var gaps = [];
    for (var i = starts.length - 1; i > 0 && gaps.length < 6; i--) { var g = starts[i] - starts[i - 1]; if (g >= 18 && g <= 60) gaps.push(g); }
    if (gaps.length >= 3) {
      var m = gaps.slice().sort(function (a, b) { return a - b; }), mid = m.length % 2 ? m[(m.length - 1) / 2] : (m[m.length / 2 - 1] + m[m.length / 2]) / 2;
      var kept = gaps.filter(function (x) { return Math.abs(x - mid) <= 7; });
      if (kept.length >= 2) gaps = kept;
    }
    var c = +f.cycle || 28;
    if (gaps.length) { var n = gaps.length, sum = 0, ws = 0; gaps.forEach(function (x, j) { sum += x * (n - j); ws += n - j; }); c = Math.round(sum / ws); }
    if (c < 18 || c > 60) c = 28;
    var last = starts.length ? starts[starts.length - 1] : null, l = dn(f.lmp);
    if (l != null && (last == null || l > last)) last = l;
    return { last: last, len: c, n: gaps.length, lo: gaps.length ? Math.min.apply(null, gaps) : c, hi: gaps.length ? Math.max.apply(null, gaps) : c };
  }

  /* build(input, today, horizon) -> [{day, key, tool, pri}] sorted by day then pri, one per day.
   *   input = { fertility: {lmp, cycle, starts}, due: "YYYY-MM-DD", delivery, dob, appts: {antenatal, fertility, postnatal, paeds},
   *             used: {wait, feeding, routine, foods, night, partner, mind}, tools: {id: true|false}, anchor: "YYYY-MM-DD" }
   *   tools: which switches are on for this channel (missing means on). anchor: the day she said yes, which sets the
   *   weekday of the weekly reminders. today: "YYYY-MM-DD", her local day. horizon: days ahead (default 45). */
  function build(input, today, horizon) {
    input = input || {};
    var t0 = dn(today), H = horizon || 45, out = [];
    if (t0 == null) return out;
    var on = function (tool) { return !input.tools || input.tools[tool] !== false; };
    var add = function (n, key) {
      if (n == null || n < t0 || n > t0 + H) return;
      var base = TEXT[key.split(':')[0]]; if (!base || !on(base.tool)) return;
      out.push({ day: iso(n), key: key, tool: base.tool, pri: base.pri });
    };
    var due = dn(input.due), del = dn(input.delivery), dob = dn(input.dob), used = input.used || {}, ap = input.appts || {};
    if (del != null && (del > t0 || del < t0 - 366)) del = null;
    if (dob != null && (dob > t0 || dob < t0 - 2 * 366)) dob = null;
    // A due date is live from conception (due minus 266 days) until two weeks after it, and only until a birth is saved.
    var pregnant = due != null && t0 <= due + 14 && t0 >= due - 280 && !(del != null && del >= due - 140);
    var newBaby = (del != null && t0 - del < 56) || (dob != null && t0 - dob < 56);

    // fertility: periods for everyone who tracks them; the fertile window and ovulation only once she has opened the
    // Ovulation Calculator, because many women track their period without trying for a baby. Never while pregnant or in
    // the first 8 weeks after a birth.
    if (input.fertility && !pregnant && !newBaby) {
      var c = cycleOf(input.fertility);
      if (c.last != null && t0 - c.last < 120) {
        for (var k = 1; k <= 6; k++) {
          var p = c.last + k * c.len;
          if (p - 19 > t0 + H) break;
          add(p - 2, 'period_2d');
          add(p, used.wait ? 'wait_test' : 'period_day');
          if (used.ovulation) { add(p - 19, 'window'); add(p - 14, 'ovulation'); } // only for a woman who uses the Ovulation Calculator
        }
      }
    }
    // pregnancy: each new week, the three checklists, one week before the due date
    if (pregnant) {
      var start = due - 280;
      for (var wk = 4; wk <= 42; wk++) add(start + wk * 7, 'week:' + wk);
      add(start + 28 * 7 + 2, 'essentials'); add(start + 32 * 7 + 2, 'bag'); add(start + 34 * 7 + 2, 'plan');
      add(due - 7, 'due_week');
    }
    // after the birth: recovery weeks and the 6 week check
    if (del != null) {
      [1, 2, 4].forEach(function (n) { add(del + n * 7, 'recovery:' + n); });
      if (!dn(ap.postnatal)) add(del + 41, 'appt_postnatal');
    }
    // the baby: vaccines (the day before), each month to one year, first foods, babyproofing
    if (dob != null) {
      VAX.forEach(function (v) { add((v[3] ? addMonths(dob, v[3]) : dob + v[1]) - 1, 'vax:' + v[0]); });
      for (var m = 1; m <= 12; m++) add(addMonths(dob, m), 'month:' + m);
      add(addMonths(dob, 6) - 7, 'foods'); add(addMonths(dob, 5), 'proofing');
    }
    // appointments she added: the day before
    ['antenatal', 'fertility', 'postnatal', 'paeds'].forEach(function (id) { var a = dn(ap[id]); if (a != null) add(a - 1, 'appt_' + id); });
    // weekly: routines and the Mind Check-in, only for tools she has used, each on its own weekday from the day she said yes
    var anchor = dn(input.anchor); if (anchor == null) anchor = t0;
    var weekly = [['feeding', 'r_feeding', 0], ['routine', 'r_routine', 1], ['foods', 'r_foods', 2], ['night', 'r_night', 3], ['partner', 'r_partner', 4], ['mind', 'mind', 5]];
    weekly.forEach(function (r) {
      if (!used[r[0]]) return;
      if (r[0] === 'foods' && !(dob != null && t0 >= addMonths(dob, 6) - 7)) return;
      if ((r[0] === 'night' || r[0] === 'partner') && !(del != null || (dob != null && t0 - dob < 366))) return;
      var first = t0 + ((weekday(anchor) + r[2] - weekday(t0)) % 7 + 7) % 7;
      for (var n = first; n <= t0 + H; n += 7) add(n, r[1]);
    });
    // one a day: the most important one
    out.sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : a.pri - b.pri; });
    return out.filter(function (e, i) { return i === 0 || out[i - 1].day !== e.day; });
  }

  // The words for one key: { text, hint, tool, path }. Unknown keys return null.
  function words(key) {
    if (!KEY_RX.test(String(key))) return null;
    var parts = String(key).split(':'), base = TEXT[parts[0]], text = base.text;
    if (parts[0] === 'vax') { var v = VAX.filter(function (x) { return x[0] === parts[1]; })[0]; text = text.replace('{visit}', v[2]); }
    else if (parts[1]) text = text.replace('{n}', parts[1]);
    return { text: text, hint: base.hint, tool: base.tool, path: BY_ID[base.tool].path };
  }

  /* The weekly alert for new games, tools and reports. items: news.json's items. stage: the stage saved on her phone
   * (or ''). Shown on her news weekday only, at most once a week, with items added in the last 7 days that match her
   * stage or every stage. Returns { title, body, url, ids } or null. */
  function news(items, stage, today, weekdayOn, lastShown) {
    var t0 = dn(today); if (t0 == null || !Array.isArray(items)) return null;
    if (weekday(t0) !== (weekdayOn == null ? 6 : weekdayOn)) return null;
    var ls = dn(lastShown); if (ls != null && t0 - ls < 7) return null;
    var fresh = items.filter(function (it) { var a = dn(it.added); return a != null && a <= t0 && t0 - a < 7 && (!it.stage || it.stage === 'all' || it.stage === stage); });
    if (!fresh.length) return null;
    var body = fresh.length === 1 ? 'New this week: ' + fresh[0].title + '.' : 'New this week: ' + fresh[0].title + ' and ' + (fresh.length - 1) + ' more.';
    return { title: 'Girlies', body: body, url: fresh.length === 1 ? fresh[0].url : '/tools/', ids: fresh.map(function (it) { return it.url; }) };
  }

  /* pick(state, today) -> the notification for today: { title, body, url, kind }.
   * state (written by wg-remind.js into IndexedDB): { events: [{day,key}], news: {items, stage, on, weekday, shown}, seen }.
   * Order: her reminder for today, then the weekly news, then the daily nudge (today's card, or a game once she has
   * already opened the app today). */
  function pick(state, today) {
    state = state || {};
    var ev = (state.events || []).filter(function (e) { return e.day === today && words(e.key); }).sort(function (a, b) { return (TEXT[a.key.split(':')[0]].pri) - (TEXT[b.key.split(':')[0]].pri); })[0];
    if (ev) { var w = words(ev.key); return { title: 'Girlies reminder', body: w.hint + ' Tap to see.', url: w.path, kind: 'remind', key: ev.key }; }
    var n = state.news && state.news.on ? news(state.news.items, state.news.stage, today, state.news.weekday, state.news.shown) : null;
    if (n) return { title: n.title, body: n.body, url: n.url, kind: 'news' };
    if (state.seen === today) return { title: 'Girlies', body: 'Spin for a game when you have a minute.', url: '/app/', kind: 'nudge' };
    return { title: 'Girlies', body: 'Today’s card is ready.', url: '/app/', kind: 'nudge' };
  }

  var api = { GROUPS: GROUPS, TOOLS: TOOLS, BY_ID: BY_ID, BY_PATH: BY_PATH, ASK: ASK, TEXT: TEXT, KEY_RX: KEY_RX,
    build: build, words: words, news: news, pick: pick, cycleOf: cycleOf, dn: dn, iso: iso, localIso: localIso, weekday: weekday };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.WGRemindCore = api;
})(typeof self !== 'undefined' ? self : this);
