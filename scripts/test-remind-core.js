// Tests the reminders rule book (assets/js/wg-remind-core.js) in Node: which reminders her dates make, one a day,
// the switches, the quiet rules (no period reminders while pregnant), the words, the weekly news and today's pick.
//   node scripts/test-remind-core.js
const C = require('../assets/js/wg-remind-core.js');
const out = [];
const ok = (n, p, x = '') => out.push((p ? 'PASS' : 'FAIL') + '  ' + n + (!p && x ? '  (' + x + ')' : ''));
const T = '2026-12-07'; // a Monday
const add = (s, n) => C.iso(C.dn(s) + n);
const keys = (ev) => ev.map((e) => e.day + ' ' + e.key);

// fertility
let ev = C.build({ fertility: { lmp: '2026-11-20', cycle: 28, starts: [] } }, T);
ok('next period: 2 days before and on the day', keys(ev).includes('2026-12-16 period_2d') && keys(ev).includes('2026-12-18 period_day'), keys(ev).join('|'));
ok('the Period Tracker alone never sends fertile window or ovulation reminders', ev.every((e) => e.key !== 'window' && e.key !== 'ovulation'));
ev = C.build({ fertility: { lmp: '2026-11-20', cycle: 28, starts: [] }, used: { ovulation: 1 } }, T);
ok('with the Ovulation Calculator: fertile window 19 days before the next period, ovulation 14', keys(ev).includes('2026-12-27 window') && keys(ev).includes('2027-01-01 ovulation'));
ok('nothing in the past, nothing past 45 days', ev.every((e) => e.day >= T && e.day <= add(T, 45)));
ok('one reminder a day', new Set(ev.map((e) => e.day)).size === ev.length);
ev = C.build({ fertility: { lmp: '2026-10-01', cycle: 28, starts: ['2026-09-01', '2026-09-26', '2026-10-21'] } }, T);
ok('her own average replaces the length she chose after two gaps (25 days)', keys(ev).includes(add('2026-10-21', 50 - 2) + ' period_2d'), keys(ev).slice(0, 3).join('|'));
// her cycle from her logged dates: one gap is enough, the newest counts most, an odd month is dropped, and the page agrees
ok('two logged dates set the cycle (one gap of 31)', C.cycleOf({ cycle: 28, starts: ['2026-10-01', '2026-11-01'] }).len === 31);
ok('the most recent cycles count most (27, 27, 33 newest)', C.cycleOf({ starts: ['2026-07-01', '2026-07-28', '2026-08-24', '2026-09-26'] }).len === 30, C.cycleOf({ starts: ['2026-07-01', '2026-07-28', '2026-08-24', '2026-09-26'] }).len);
ok('one odd month (a 45 day gap among 28s) is dropped', C.cycleOf({ starts: ['2026-05-01', '2026-05-29', '2026-06-26', '2026-08-10', '2026-09-07'] }).len === 28, C.cycleOf({ starts: ['2026-05-01', '2026-05-29', '2026-06-26', '2026-08-10', '2026-09-07'] }).len);
ok('the latest logged date is the last period', C.iso(C.cycleOf({ lmp: '2026-10-01', starts: ['2026-10-01', '2026-11-01'] }).last) === '2026-11-01');
(function () {
  const vm = require('vm'), fs = require('fs'), store = {};
  const box = { window: {}, document: { addEventListener() {}, querySelectorAll() { return []; } } };
  box.window.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  box.window.document = box.document; vm.createContext(box);
  vm.runInContext('(function(window,document){' + fs.readFileSync(__dirname + '/../assets/js/wg-stage-date.js', 'utf8') + '}).call(window, window, document);', box);
  const ST = box.window.WGStage, cases = [['2026-10-01', '2026-11-01'], ['2026-07-01', '2026-07-28', '2026-08-24', '2026-09-26'], ['2026-05-01', '2026-05-29', '2026-06-26', '2026-08-10', '2026-09-07'], ['2026-06-01', '2026-06-25', '2026-07-24', '2026-08-20', '2026-09-22', '2026-10-17', '2026-11-18']];
  const today = new Date(), back = (s) => { const d = new Date(s + 'T00:00:00'); return d <= today; };
  let same = true, why = '';
  cases.forEach((starts) => { if (!starts.every(back)) return; store.wg_stage_fertility_v1 = JSON.stringify({ v: 1, lmp: starts[starts.length - 1], cycle: 28, starts }); const a = ST.fertility.effectiveCycle().days, b = C.cycleOf({ cycle: 28, starts }).len; if (a !== b) { same = false; why += starts.join(',') + ' page ' + a + ' reminders ' + b + '; '; } });
  ok('the calculators and the reminders work out the same cycle', same, why);
  store.wg_stage_fertility_v1 = JSON.stringify({ v: 1, lmp: '2026-11-18', cycle: 28, starts: cases[3] });
  const e = ST.fertility.effectiveCycle();
  ok('her shortest and longest cycle make the likely range', e.lo === 24 && e.hi === 33 && e.n === 6, JSON.stringify(e));
})();
ev = C.build({ fertility: { lmp: '2026-11-20', cycle: 28 }, used: { wait: 1 } }, T);
ok('The Wait Check-in turns the period day into the test day note', keys(ev).includes('2026-12-18 wait_test') && !keys(ev).includes('2026-12-18 period_day'));
ok('no fertility reminders while pregnant', C.build({ fertility: { lmp: '2026-11-20' }, due: '2027-06-01' }, T).every((e) => !/period|window|ovulation|wait/.test(e.key)));
ok('no fertility reminders in the first 8 weeks after a birth', C.build({ fertility: { lmp: '2026-11-20' }, delivery: '2026-11-01' }, T).every((e) => !/period|window|ovulation/.test(e.key)));
ok('an old last period (over 120 days) makes nothing', C.build({ fertility: { lmp: '2026-06-01' } }, T).length === 0);

// pregnancy
ev = C.build({ due: '2027-03-01', appts: { antenatal: '2026-12-15' } }, T);
ok('each new week of pregnancy', keys(ev).includes('2026-12-07 week:28') && keys(ev).includes('2026-12-21 week:30'), keys(ev).join('|'));
ok('the antenatal visit the day before', keys(ev).includes('2026-12-14 appt_antenatal'));
ok('checklists two days after their week starts', keys(ev).includes('2026-12-09 essentials'));
ok('the due date week outranks the new week', keys(C.build({ due: '2026-12-20' }, T)).includes('2026-12-13 due_week'));
ok('no pregnancy reminders after a birth is saved', C.build({ due: '2027-01-10', delivery: '2026-12-01' }, T).every((e) => !/week:|essentials|bag|plan|due_week/.test(e.key)));

// after the birth and the baby
ev = C.build({ delivery: '2026-11-20' }, T);
ok('recovery at 4 weeks and the 6 week check the day before', keys(ev).includes('2026-12-18 recovery:4') && keys(ev).includes('2026-12-31 appt_postnatal'), keys(ev).join('|'));
ok('a check-up date she adds replaces the 6 week guess', !keys(C.build({ delivery: '2026-11-20', appts: { postnatal: '2027-01-05' } }, T)).includes('2026-12-31 appt_postnatal'));
ev = C.build({ dob: '2026-10-20', used: { feeding: 1 } }, T);
ok('vaccines the day before (10 weeks), each month, weekly routine', keys(ev).includes('2026-12-28 vax:10w') && keys(ev).includes('2026-12-20 month:2') && keys(ev).includes('2026-12-07 r_feeding'), keys(ev).join('|'));
ok('a routine only once she has used it', !C.build({ dob: '2026-10-20' }, T).some((e) => e.key === 'r_feeding'));
ok('weekly reminders keep the weekday she said yes on', C.build({ dob: '2026-10-20', used: { feeding: 1 }, anchor: '2026-12-03' }, T).filter((e) => e.key === 'r_feeding').every((e) => C.weekday(C.dn(e.day)) === 4));
ok('first foods only from near six months', !C.build({ dob: '2026-10-20', used: { foods: 1 } }, T).some((e) => e.key === 'r_foods') && C.build({ dob: '2026-06-10', used: { foods: 1 } }, T).some((e) => e.key === 'r_foods'));
ok('the Mind Check-in weekly once used', C.build({ used: { mind: 1 } }, T).filter((e) => e.key === 'mind').length >= 6);

// switches
ok('a tool switched off makes nothing', C.build({ fertility: { lmp: '2026-11-20' }, tools: { period: false } }, T).every((e) => e.tool !== 'period'));
ok('another tool still works when one is off', C.build({ fertility: { lmp: '2026-11-20' }, used: { ovulation: 1 }, tools: { period: false } }, T).some((e) => e.tool === 'ovulation'));

// words
const all = Object.keys(C.TEXT);
ok('every message has text, a hint and a tool with a page', all.every((k) => C.TEXT[k].text && C.TEXT[k].hint && C.BY_ID[C.TEXT[k].tool]));
const PRIVATE = /period|pregnan|ovulat|fertil|baby|bab(y|ies)|birth|mind|test|vaccin|feel/i;
ok('no notification hint names a period, a pregnancy, a baby or a feeling', all.every((k) => !PRIVATE.test(C.TEXT[k].hint)), all.filter((k) => PRIVATE.test(C.TEXT[k].hint)).join());
ok('no dashes in any reminder text', all.every((k) => !/[–—]/.test(C.TEXT[k].text + C.TEXT[k].hint)));
ok('every key the builder makes has words', C.build({ fertility: { lmp: '2026-11-20' }, due: '2027-03-01', delivery: '2026-11-20', dob: '2026-06-10', used: { feeding: 1, routine: 1, foods: 1, night: 1, partner: 1, mind: 1, wait: 1 } }, T, 400).every((e) => C.words(e.key)));
ok('numbers fill in', C.words('week:23').text.indexOf('23 weeks') > -1 && C.words('vax:6m').text.indexOf('6 month vaccines') > -1);
ok('unknown keys have no words', C.words('week:99') === null && C.words('hello') === null && C.words('') === null);
ok('every tool has its ask line', C.TOOLS.every((t) => C.ASK[t.id]));

// pick and news
ev = C.build({ fertility: { lmp: '2026-11-20' } }, T);
let n = C.pick({ events: ev }, '2026-12-16');
ok('today: the reminder, discreet', n.kind === 'remind' && n.title === 'Girlies reminder' && n.body === 'Two days to go. Tap to see.' && n.url === '/fertility/tools/period-tracker', JSON.stringify(n));
ok('no reminder: the daily card nudge', C.pick({ events: ev }, T).body === 'Today’s card is ready.');
ok('already opened today: a game instead', C.pick({ events: ev, seen: T }, T).body.indexOf('game') > -1);
const items = [{ added: '2026-12-10', stage: 'pregnancy', kind: 'game', title: 'Baby Name Battle', url: '/pregnancy/tools/baby-name-battle' }, { added: '2026-12-11', stage: 'all', kind: 'report', title: 'A report', url: '/insights/x/' }];
ok('news on Saturday for her stage', (C.news(items, 'pregnancy', '2026-12-12', 6, '') || {}).body === 'New this week: Baby Name Battle and 1 more.');
ok('another stage sees only the all-stage item', (C.news(items, 'fertility', '2026-12-12', 6, '') || {}).body === 'New this week: A report.');
ok('no news on other days', C.news(items, 'pregnancy', '2026-12-11', 6, '') === null);
ok('no news twice in a week', C.news(items, 'pregnancy', '2026-12-12', 6, '2026-12-12') === null);
ok('a reminder outranks the news', C.pick({ events: [{ day: '2026-12-12', key: 'mind' }], news: { on: true, items, stage: 'pregnancy', weekday: 6 } }, '2026-12-12').kind === 'remind');
ok('news when there is no reminder', C.pick({ events: [], news: { on: true, items, stage: 'pregnancy', weekday: 6 } }, '2026-12-12').kind === 'news');

console.log(out.join('\n'));
const f = out.filter((l) => l.startsWith('FAIL')).length;
console.log(f ? f + ' FAILED' : 'ALL PASSED (' + out.length + ')');
process.exit(f ? 1 : 0);
