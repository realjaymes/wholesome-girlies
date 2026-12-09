// Tests reminders on the page (assets/js/wg-remind.js) at 390x844: the card on a reminder tool, the sheet and its once
// rules, the yes on Android (push, with the phone's permission box and the push service stubbed) and on iPhone Safari
// (email), what each request carries (never a date for push; only day and key for email), the copy kept for the service
// worker, the appointment date, Privacy choices, and the quiet pages.
//   WG_PORT=8001 NODE_PATH=/tmp/wgog/node_modules node scripts/test-remind.js
const T = require('./lib-wgtest.js');
const { ok, wait, plus, open, ls, reqs, text, has } = T;
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
const DATE_LIKE = /\d{4}-\d{2}-\d{2}/;
const PUSH_KEY = { VAPID_PUBLIC_KEY: 'BOAfztwOLkVNy5Y217oeqoItvrnPBmLm7srSK5gN2gLmf7Omt3Xw0WRWUKYgcX_liGOAfCenWGfhxflmlt50DjQ' };
// The phone's permission box says Allow, and the push service hands back a subscription. Nothing leaves the machine.
const FAKE_PUSH = (answer, subscribed) => `(() => {
  Object.defineProperty(navigator, 'webdriver', { get: () => false }); // the cookie library hides Privacy choices from automated browsers
  const ans = ${JSON.stringify(answer)};
  let perm = 'default';
  const N = function () {}; N.requestPermission = () => { perm = ans; window.__asked = (window.__asked || 0) + 1; return Promise.resolve(ans); };
  Object.defineProperty(N, 'permission', { get: () => perm });
  window.Notification = N;
  if (!('PushManager' in window)) window.PushManager = function () {};
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/test', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: 'x', auth: 'y' } }), unsubscribe: () => Promise.resolve(true) };
  let has = ${subscribed ? 'sub' : 'null'};
  const reg = { pushManager: { getSubscription: () => Promise.resolve(has), subscribe: () => { has = sub; return Promise.resolve(sub); } } };
  Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(reg), register: () => Promise.resolve(reg), addEventListener: () => {}, controller: null, getRegistration: () => Promise.resolve(reg) } });
})();`;
const idbState = (page) => page.evaluate(() => new Promise((res) => { const r = indexedDB.open('wg-remind', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('state'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }; r.onerror = () => res(null); }));
const bodies = async (page, path) => (await reqs(page)).filter((r) => r.path === path).map((r) => JSON.parse(r.body || '{}'));

(async () => {
  try {
    await T.launch();
    const lmp = plus(-10), seedF = { wg_stage_fertility_v1: { v: 1, lmp, cycle: 28, starts: [] } };
    let t;

    // 1. the Period Tracker on Android: the card under the result, then the popup with both boxes ticked, then the calendar
    t = await open(seedF, '/fertility/tools/period-tracker', { wait: 1400, ua: ANDROID, pre: FAKE_PUSH('granted'), route: { '/assets/data/push.json': PUSH_KEY } });
    let c = await text(t.page, '[data-wgc="remind"]');
    ok('period card: her three choices as rows', /Your reminders/.test(c) && /2 days before my next period/.test(c) && /My calendar/.test(c) && /Weekly email about my cycle/.test(c), c.slice(0, 200));
    ok('period card: Turn on, Add and Get it', await has(t.page, '[data-wgc="remind"] [data-wgr-remind]') && await has(t.page, '[data-wgc="remind"] [data-wgr-cal]') && await has(t.page, '[data-wgc="remind"] [data-wgr-get]'));
    ok('period: nothing on the page says trying for a baby', !/trying for a baby/i.test(c));
    ok('period: one card only', (await t.page.$$('[data-wgc="remind"]')).length === 1 && !(await has(t.page, '.wgr-card:not([data-wgc])')));
    await wait(3200);
    let s = await text(t.page, '.wgr-sheet');
    ok('the popup asks once the result has been seen', await has(t.page, '.wgr-sheet.on [data-wgr-yes]') && /Want a heads-up before your next period\?/.test(s));
    ok('popup: the lock screen preview and both boxes ticked', /Two days to go\. Tap to see\./.test(s) && (await t.page.$$eval('.wgr-sheet .wgr-tile input', (a) => a.map((x) => x.checked).join())) === 'true,true');
    ok('popup: the weekly email is about her cycle, not a baby', /one email a week about my cycle/.test(s) && !/baby/i.test(s));
    ok('popup: the consent line names what we keep, with the health data link', /keeps your email and the fact that you track your period/.test(s) && await has(t.page, '.wgr-sheet a[href="/legal/consumer-health-data"]'));
    ok('popup: no calendar link yet (it comes next)', !(await has(t.page, '.wgr-sheet [data-wgr-cal]')));
    await t.page.click('[data-wgr-yes]'); await wait(400);
    ok('no request without her email', (await bodies(t.page, '/subscribe')).length === 0 && /Please type your email/.test(await text(t.page, '.wgr-sheet')));
    await t.page.$eval('.wgr-sheet input[type=email]', (e) => { e.value = 'ada@example.com'; });
    await t.page.click('[data-wgr-yes]'); await wait(900);
    ok('yes: the phone asks its permission box once', await t.page.evaluate(() => window.__asked) === 1);
    let sb = await bodies(t.page, '/push/subscribe');
    ok('yes: POST /push/subscribe with mode remind and 8am, and no date', sb.length === 1 && sb[0].mode === 'remind' && sb[0].hour === 8 && !DATE_LIKE.test(JSON.stringify(sb)), JSON.stringify(sb));
    const wb = await bodies(t.page, '/subscribe');
    ok('yes: the cycle weekly email, with no stage and no date', wb.length === 1 && wb[0].list === 'cycle_weekly' && wb[0].source === 'period_result' && wb[0].consent === true && !wb[0].stage && !DATE_LIKE.test(JSON.stringify(wb)), JSON.stringify(wb));
    s = await text(t.page, '.wgr-sheet');
    ok('done: reminders on, the weekly email confirmed, then the calendar', /Reminders are on/.test(s) && /Your weekly email starts this week/.test(s) && /Add the dates to your calendar too\?/.test(s) && await has(t.page, '.wgr-sheet [data-wgr-cal]'), s.slice(0, 240));
    ok('done: no "Also send them by email"', !/Also send them by email/.test(s));
    await t.page.click('.wgr-sheet [data-wgr-cal]'); await wait(500);
    ok('calendar: the file is made on the phone and the sheet says where it went', /downloads/.test(await text(t.page, '.wgr-sheet')) && await t.page.evaluate(() => (window.dataLayer || []).some((e) => e.event === 'calendar_add')));
    const p = await ls(t.page, 'wg_remind_v1');
    ok('wg_remind_v1: yes, push on, every tool on', p.yes > 0 && p.push === true && Object.values(p.tools).every((x) => x.p && x.e));
    await wait(500);
    let st = await idbState(t.page);
    ok('IndexedDB holds her next reminders for the worker', st && st.v === 1 && st.events.length > 0 && st.events.every((e) => Object.keys(e).sort().join() === 'day,key') && st.events.some((e) => e.key === 'period_2d'), JSON.stringify(st && st.events.slice(0, 2)));
    ok('remind_opt_in names the channel and surface, never a date', await t.page.evaluate(() => (window.dataLayer || []).some((e) => e.event === 'remind_opt_in' && e.remind_channel === 'push' && e.remind_surface === 'sheet' && !/\d{4}-/.test(JSON.stringify(e)))));
    ok('no request anywhere carries her period date', (await reqs(t.page)).every((r) => (r.body + r.url).indexOf(lmp) < 0));
    await t.page.click('.wgr-sheet .btn-primary'); await wait(600);
    c = await text(t.page, '[data-wgc="remind"]');
    ok('the card now says the reminder is on at 8am and the weekly email is on', /On, at 8am/.test(c) && /Weekly email about my cycle\s*On/.test(c), c.slice(0, 220));
    await t.close();

    // 2. Not now: the calendar is offered instead; the popup comes back after 3 days, never after the fifth
    t = await open(seedF, '/fertility/tools/period-tracker', { wait: 4300, ua: ANDROID, pre: FAKE_PUSH('granted'), route: { '/assets/data/push.json': PUSH_KEY } });
    await t.page.click('[data-wgr-no]'); await wait(500);
    ok('Not now records the day and offers the calendar instead', (await ls(t.page, 'wg_remind_v1')).no.length === 1 && /Add the dates to your calendar instead\?/.test(await text(t.page, '.wgr-sheet.on')));
    ok('Not now sends nothing', (await bodies(t.page, '/subscribe')).length === 0 && (await bodies(t.page, '/push/subscribe')).length === 0);
    await t.page.click('[data-wgr-nocal]'); await wait(500);
    ok('No thanks closes it', !(await has(t.page, '.wgr-sheet.on')));
    await t.page.reload({ waitUntil: 'load' }); await wait(4300);
    ok('not again within 3 days', !(await has(t.page, '.wgr-sheet')));
    await t.page.evaluate(() => { const p = JSON.parse(localStorage.getItem('wg_remind_v1')); p.no = [1, 2, 3, 4, Date.now() - 4 * 864e5]; localStorage.setItem('wg_remind_v1', JSON.stringify(p)); });
    await t.page.reload({ waitUntil: 'load' }); await wait(4300);
    ok('never after the fifth Not now', !(await has(t.page, '.wgr-sheet')));
    await t.page.evaluate(() => { const p = JSON.parse(localStorage.getItem('wg_remind_v1')); p.no = [Date.now() - 4 * 864e5]; localStorage.setItem('wg_remind_v1', JSON.stringify(p)); });
    await t.page.reload({ waitUntil: 'load' }); await wait(4300);
    ok('back after 3 days', await has(t.page, '.wgr-sheet.on'));
    await t.close();

    // 3. Notifications blocked: the reminder moves to email
    t = await open(seedF, '/fertility/tools/period-tracker', { wait: 1400, ua: ANDROID, pre: FAKE_PUSH('denied'), route: { '/assets/data/push.json': PUSH_KEY } });
    if (!(await has(t.page, '.wgr-sheet.on'))) await t.page.$eval('[data-wgr-remind]', (e) => e.click()); // the timed popup may already be up
    await wait(500);
    await t.page.$eval('.wgr-sheet [data-t-w]', (e) => e.click()); await wait(200);
    await t.page.click('[data-wgr-yes]'); await wait(900);
    s = await text(t.page, '.wgr-sheet');
    ok('blocked: the email step', /No notifications for now/.test(s) && await has(t.page, '.wgr-sheet input[type=email]'), s.slice(0, 200));
    await t.close();

    // 4. iPhone Safari: the reminder comes by email, the tap on Yes is her agreement, and only day and key go to the server
    t = await open(seedF, '/fertility/tools/period-tracker', { wait: 1400, route: { '/remind/register': { ok: true, token: 'tok123', confirmed: false } } });
    if (!(await has(t.page, '.wgr-sheet.on'))) await t.page.$eval('[data-wgr-remind]', (e) => e.click()); // the timed popup may already be up
    await wait(700);
    s = await text(t.page, '.wgr-sheet');
    ok('iPhone: the reminder is an email, with no lock screen preview', /An email on the days you have a reminder/.test(s) && !(await has(t.page, '.wgr-sheet .wgr-lock')), s.slice(0, 200));
    ok('iPhone: the consent line names the dates and the weekly email', /keeps your email, the dates your reminders need and the fact that you track your period/.test(s), s);
    await t.page.$eval('.wgr-sheet [data-t-w]', (e) => e.click()); await wait(200);
    ok('unticking the weekly email drops it from the consent line', /keeps your email and the dates your reminders need,/.test(await text(t.page, '.wgr-sheet')));
    await t.page.$eval('.wgr-sheet input[type=email]', (e) => { e.value = 'ada@example.com'; });
    await t.page.click('[data-wgr-yes]'); await wait(1200);
    const rb = await bodies(t.page, '/remind/register');
    ok('POST /remind/register: email, consent, hour, time zone, news, and no date', rb.length === 1 && rb[0].email === 'ada@example.com' && rb[0].consent === true && rb[0].hour === 8 && !DATE_LIKE.test(JSON.stringify(rb)), JSON.stringify(rb));
    ok('no weekly signup once it is unticked', (await bodies(t.page, '/subscribe')).length === 0);
    const sy = (await reqs(t.page)).filter((r) => r.path === '/remind/sync');
    const syb = sy.length ? JSON.parse(sy[0].body) : null;
    ok('POST /remind/sync with the device token and only day and key per reminder', sy.length >= 1 && sy[0].auth === 'Bearer tok123' && syb.events.length > 0 && syb.events.every((e) => Object.keys(e).sort().join() === 'day,key'), JSON.stringify(syb && syb.events.slice(0, 2)));
    ok('the sync never holds her period start date', JSON.stringify(syb).indexOf(lmp) < 0);
    s = await text(t.page, '.wgr-sheet');
    ok('the done sheet asks her to confirm, then offers the calendar', /Check your email and tap the link to confirm/.test(s) && /Add the dates to your calendar too\?/.test(s));
    ok('the token sits in its own key, out of the backup', (await ls(t.page, 'wg_remind_tok')) === 'tok123' || (await t.page.evaluate(() => localStorage.getItem('wg_remind_tok'))) === 'tok123');
    await t.close();

    // 4b. a signed-in woman never types her email
    t = await open(Object.assign({ wg_session_v1: 'tok', wg_account_v1: { v: 1, at: Date.now(), account: { email: 'ada@example.com', programs: [] } }, wg_pay_api: 'http://localhost:1' }, seedF), '/fertility/tools/period-tracker', { wait: 4300, ua: ANDROID, pre: FAKE_PUSH('granted'), route: { '/assets/data/push.json': PUSH_KEY } });
    s = await text(t.page, '.wgr-sheet');
    ok('signed in: the popup shows her email and has no email field', /Emails go to ada@example\.com/.test(s) && !(await has(t.page, '.wgr-sheet input[type=email]')), s.slice(0, 300));
    await t.page.click('[data-wgr-no]'); await wait(300); await t.page.click('[data-wgr-nocal]'); await wait(300);
    await t.page.click('[data-wgr-get]'); await wait(300);
    ok('signed in: the card\'s weekly email has no email field either', /We will send it to ada@example\.com/.test(await text(t.page, '[data-wgr-weekly]')) && !(await has(t.page, '[data-wgr-weekly] input[type=email]')));
    await t.close();

    // 4c. the Ovulation Calculator's weekly email is about trying for a baby
    t = await open(seedF, '/fertility/tools/ovulation-calculator', { wait: 4300, ua: ANDROID, pre: FAKE_PUSH('granted'), route: { '/assets/data/push.json': PUSH_KEY } });
    s = await text(t.page, '.wgr-sheet');
    ok('ovulation popup: before the fertile window, with the weekly email while she tries for a baby', /fertile window/.test(s) && /one email a week while I try for a baby/.test(s), s.slice(0, 200));
    await t.close();

    // 5. an appointment tool: the date field and its reminder the day before
    const appt = plus(5);
    t = await open({ wg_remind_v1: { v: 1, yes: Date.now(), push: true, hour: 8 } }, '/pregnancy/tools/antenatal-appointment-questions', { wait: 1400, ua: ANDROID, pre: FAKE_PUSH('granted') });
    ok('appointment tool: the card with a visit date field', await has(t.page, '.wgr-card #wgr-appt'));
    await t.page.$eval('#wgr-appt', (e, v) => { e.value = v; e.dispatchEvent(new Event('change')); }, appt); await wait(500);
    ok('the visit date is kept on the phone', (await ls(t.page, 'wg_remind_v1')).appts.antenatal === appt);
    const ev = await t.page.evaluate(() => WGRemind.events('p'));
    ok('a reminder the day before the visit', ev.some((e) => e.key === 'appt_antenatal' && e.day === plus4), JSON.stringify(ev.slice(0, 3)));
    await t.close();

    // 6. today's reminder shows on its tool
    const seedToday = Object.assign({ wg_remind_v1: { v: 1, yes: Date.now(), push: true, hour: 8 } }, { wg_stage_fertility_v1: { v: 1, lmp: plus(-26), cycle: 28, starts: [] } });
    t = await open(seedToday, '/fertility/tools/period-tracker', { wait: 1400, ua: ANDROID, pre: FAKE_PUSH('granted') });
    ok('today\'s reminder above the tool', /Your reminder for today/i.test(await text(t.page, '.wgr-today')) && /Your period may start in 2 days/.test(await text(t.page, '.wgr-today')));
    await t.close();

    // 7. Privacy choices points to My settings, which holds the Reminders switches
    t = await open({ wg_remind_v1: { v: 1, yes: Date.now(), push: true, hour: 8 } }, '/app/?open=privacy', { wait: 2600, ua: ANDROID, pre: FAKE_PUSH('granted', true) });
    ok('Privacy choices has one line and an Open My settings button', await has(t.page, '#cc-main .wgr-priv [data-wgr-settings]') && !(await has(t.page, '#cc-main .wgr-priv details')));
    await t.page.$eval('#cc-main [data-wgr-settings]', (b) => b.click()); await wait(1200);
    ok('the button opens My settings at Reminders', await has(t.page, '.wgset-sheet.on [data-wgs="remind"] .wgr-priv'));
    await t.close();
    t = await open({ wg_remind_v1: { v: 1, yes: Date.now(), push: true, hour: 8 } }, '/app/?open=settings:remind', { wait: 2600, ua: ANDROID, pre: FAKE_PUSH('granted', true) });
    const P = '.wgset-sheet [data-wgs="remind"] ';
    ok('22 tools in 5 groups, a phone and an email switch each', (await t.page.$$(P + '.wgr-priv details .wgr-r')).length === 22 && (await t.page.$$(P + '.wgr-priv details')).length === 5);
    ok('the news row and the time of day', await has(t.page, P + '.wgr-news') && await has(t.page, P + '#wgr-hour'));
    await t.page.$eval(P + 'details[data-group="date"] .wgr-r input', (i) => i.click()); await wait(300);
    ok('a tool switch saves on the phone', (await ls(t.page, 'wg_remind_v1')).tools.period.p === false);
    await t.page.select(P + '#wgr-hour', '20'); await wait(500);
    ok('the hour saves and re-subscribes', (await ls(t.page, 'wg_remind_v1')).hour === 20 && (await bodies(t.page, '/push/subscribe')).some((b) => b.hour === 20 && b.mode === 'remind'));
    await t.page.$eval(P + '.wgr-r.top input', (i) => i.click()); await wait(500);
    ok('All reminders phone off: unsubscribes and clears the worker copy', (await ls(t.page, 'wg_remind_v1')).push === false && (await bodies(t.page, '/push/off')).length === 1);
    await wait(300);
    ok('the worker copy is gone', (await idbState(t.page)) === null);
    await t.close();

    // 8. quiet pages: the card stays, the sheet never asks
    t = await open({}, '/postpartum/tools/mind-check-in', { wait: 1200, ua: ANDROID, pre: FAKE_PUSH('granted') });
    await t.page.evaluate(() => document.dispatchEvent(new CustomEvent('wg:saved'))); await wait(3600);
    ok('Mind Check-in: no sheet', !(await has(t.page, '.wgr-sheet')));
    await t.close();

    // 9. the day 3 streak sheet stays away once reminders are on
    t = await open({ wg_remind_v1: { v: 1, yes: Date.now(), push: true, hour: 8 } }, '/app/', { wait: 1200, ua: ANDROID, pre: FAKE_PUSH('granted') });
    ok('WGRemind.on() is true for the capture script', await t.page.evaluate(() => WGRemind.on()));
    await t.close();
  } catch (e) {
    ok('the run finished', false, e.message);
  }
  await T.getBrowser().close();
  console.log(T.out.join('\n'));
  if (T.errs.length) console.log('page errors:\n' + T.errs.join('\n'));
  const f = T.out.filter((l) => l.startsWith('FAIL')).length;
  console.log(f ? f + ' FAILED' : 'ALL PASSED (' + T.out.length + ')');
  process.exit(f ? 1 : 0);
})();
const plus4 = plus(4);
