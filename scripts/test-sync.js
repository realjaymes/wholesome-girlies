// Tests entry sync (assets/js/wg-sync.js): what she saves on her phone is also kept in her account when she is signed in, and
// comes back on another phone. The payment server is a small in-memory copy inside this script (same rules as wg-pay
// src/entries.ts: newer "at" wins per key, a removal is a tombstone, a wipe leaves its time), so nothing leaves the machine.
// Needs the site on :8001 (python3 serve.py 8001), or set WG_PORT.
//   WG_PORT=8001 NODE_PATH=/tmp/wgog/node_modules node scripts/test-sync.js
const puppeteer = require('puppeteer-core');
const B = process.env.WG_BASE || 'http://localhost:' + (process.env.WG_PORT || 8001);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const out = [], errs = [];
const ok = (n, p, x = '') => out.push((p ? 'PASS' : 'FAIL') + '  ' + n + (!p && x ? '  (' + x + ')' : ''));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => (n < 10 ? '0' : '') + n;
const daysAgo = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const FERT = 'wg_stage_fertility_v1';

// ── the fake payment server ──
const TOKENS = { tokA: 'ada@example.com', tokA2: 'ada@example.com', tokB: 'bisi@example.com', tokC: 'cleo@example.com' };
const store = {}; // email -> { entries: { key: { v, at, deleted } }, wiped: 0 }
const log = []; // { method, path, auth, body }
const acct = (email) => (store[email] = store[email] || { entries: {}, wiped: 0 });
function serve(method, path, auth, bodyText) {
  const email = TOKENS[(auth || '').replace(/^Bearer /, '')];
  let body = null; try { body = bodyText ? JSON.parse(bodyText) : null; } catch (e) {}
  log.push({ method, path, auth: auth || '', body: bodyText || '' });
  if (!/^\/account\/entries/.test(path)) return { status: 200, json: path === '/account' ? { ok: true, account: { email, name: 'Ada', programs: [] }, state: {} } : { ok: true } };
  if (!email) return { status: 401, json: { ok: false, error: 'unauthorised' } };
  const a = acct(email);
  if (path === '/account/entries' && method === 'GET') return { status: 200, json: { ok: true, entries: JSON.parse(JSON.stringify(a.entries)), wiped_at: a.wiped } };
  if (path === '/account/entries/delete') { a.entries = {}; a.wiped = Date.now(); return { status: 200, json: { ok: true, wiped_at: a.wiped } }; }
  if (path === '/account/entries' && method === 'POST') {
    const applied = [], stale = [];
    for (const [k, e] of Object.entries((body && body.entries) || {})) {
      if (!/^wg_[a-z0-9_]{1,60}$/.test(k)) return { status: 400, json: { ok: false, error: 'invalid_entries' } };
      const cur = a.entries[k];
      if (cur && !(e.at > cur.at)) { stale.push(k); continue; }
      a.entries[k] = e.deleted ? { deleted: true, at: e.at } : { v: e.v, at: e.at }; applied.push(k);
    }
    return { status: 200, json: { ok: true, applied, stale } };
  }
  return { status: 404, json: { ok: false } };
}

let browser;
async function openPhone(tok, url, o = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setUserAgent(IPHONE);
  page.on('pageerror', (e) => errs.push(url + ' ' + e.message));
  if (o.dialogs) page.on('dialog', (d) => d.accept());
  // Ad and analytics hosts are blocked, so a slow outside request never holds up the page's load event.
  await page.setRequestInterception(true);
  page.on('request', (r) => (/googletagmanager|google-analytics|analytics\.google|doubleclick|tiktok|facebook|connect\.facebook/.test(r.url()) ? r.abort() : r.continue()));
  await page.exposeFunction('__srv', async (method, path, auth, body) => serve(method, path, auth, body));
  await page.evaluateOnNewDocument((tok, seed, noConsent) => {
    window.__saved = 0; window.__synced = [];
    document.addEventListener('wg:saved', () => window.__saved++);
    document.addEventListener('wg:synced', (e) => window.__synced.push(e.detail.keys));
    const real = window.fetch.bind(window);
    window.fetch = (u, init) => {
      u = String(u);
      if (/wg-pay\.realjaymes\.workers\.dev/.test(u)) {
        const path = u.replace(/^https:\/\/[^/]+/, '');
        const h = (init && init.headers) || {};
        const ready = window.__srv ? Promise.resolve() : new Promise((res) => { const t = setInterval(() => { if (window.__srv) { clearInterval(t); res(); } }, 20); });
        return ready.then(() => window.__srv((init && init.method) || 'GET', path, h.authorization || '', (init && init.body) || ''))
          .then((r) => new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } }));
      }
      return real(u, init);
    };
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      if (tok) {
        if (!noConsent) localStorage.setItem('wg_sync_consent_v1', JSON.stringify({ v: 1, on: true, at: Date.now() }));
        localStorage.setItem('wg_session_v1', tok);
        localStorage.setItem('wg_account_v1', JSON.stringify({ v: 1, at: Date.now(), account: { email: 'x', name: 'Ada', programs: [] }, saved: [] }));
      }
      Object.keys(seed || {}).forEach((k) => localStorage.setItem(k, seed[k]));
    }
  }, tok, o.seed || null, !!o.noConsent);
  await page.goto(B + url, { waitUntil: 'load' });
  await wait(o.wait || 900);
  return { page, close: () => ctx.close() };
}
const ls = (page, k) => page.evaluate((k) => localStorage.getItem(k), k);
const setVal = (page, sel, v) => page.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const clickText = (page, label) => page.evaluate((label) => { const b = [...document.querySelectorAll('button, a.btn')].find((x) => x.textContent.trim() === label && (x.offsetWidth || x.offsetHeight)); if (!b) return false; b.click(); return true; }, label);
const entryReqs = () => log.filter((r) => /^\/account\/entries/.test(r.path));

(async () => {
  browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-first-run'] });
  const TOOL = '/fertility/tools/period-tracker';
  // Keys that must never be sent, set up on every phone below.
  const EXCLUDED = { wg_remind_tok: 'device-token-secret', wg_home_hint: 'x', wg_journey_v1: '{"a":1}', wg_acct_skip_v1: '1', wg_streak_v1: '{"v":1,"count":4}', wg_name_v1: '{"v":1,"name":"Ada","asked":true}', wg_fertility_home: '{"u":"/x"}', wg_lead: '{"e":"a@b.co"}' };

  // 1. signed out sends nothing
  {
    const { page, close } = await openPhone('', TOOL, { seed: EXCLUDED });
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, lmp: '2026-10-01', cycle: 28, starts: [] })), FERT);
    await page.evaluate(() => localStorage.setItem('wg_ttc_checklist_v1', '{"done":[1]}'));
    await wait(2600);
    ok('signed out: nothing is sent to the account', entryReqs().length === 0, JSON.stringify(entryReqs().map((r) => r.path)));
    ok('signed out: WGSync says it is off', await page.evaluate(() => { const s = WGSync.status(); return !s.signedIn && !s.enabled; }));
    await close();
  }

  // 2. signed in: she saves a period date in the tool, and it reaches her account
  const lmp = daysAgo(31);
  {
    log.length = 0;
    const { page, close } = await openPhone('tokA', TOOL, { seed: EXCLUDED });
    ok('signed in: the pull on page load asks for her entries', entryReqs().some((r) => r.method === 'GET'));
    await setVal(page, '#lmp', lmp);
    await clickText(page, 'Predict my next periods');
    await wait(2800);
    const mine = store['ada@example.com'] && store['ada@example.com'].entries[FERT];
    ok('signed in: the saved stage date is in her account', !!mine && JSON.parse(mine.v).lmp === lmp, JSON.stringify(mine));
    ok('signed in: the entry carries a time stamp', !!mine && mine.at > 1e12);
    const sent = entryReqs().filter((r) => r.method === 'POST').map((r) => r.body).join('');
    const names = Object.keys(EXCLUDED).concat(['wg_session_v1', 'wg_account_v1', 'wg_sync_meta_v1']);
    ok('excluded keys never appear in a request', names.every((k) => !sent.includes('"' + k + '"')), names.filter((k) => sent.includes('"' + k + '"')).join(','));
    ok('excluded values never appear in a request', !/device-token-secret|a@b\.co|tokA/.test(sent));
    ok('excluded keys are not in her account', names.every((k) => !(k in store['ada@example.com'].entries)));
    ok('every request carries her session token', entryReqs().every((r) => r.auth === 'Bearer tokA'));
    // a second save of the same value changes nothing on the wire
    const n = entryReqs().filter((r) => r.method === 'POST').length;
    await page.evaluate((k) => localStorage.setItem(k, localStorage.getItem(k)), FERT);
    await wait(2200);
    ok('saving the same value again sends nothing more', entryReqs().filter((r) => r.method === 'POST').length === n);
    await close();
  }

  // 3. a second, fresh phone signed in as her pulls it, and the Period Tracker opens filled in
  {
    log.length = 0;
    const { page, close } = await openPhone('tokA2', TOOL, { wait: 1800 });
    const got = await ls(page, FERT);
    ok('second phone: the stage date comes back from her account', !!got && JSON.parse(got).lmp === lmp, got);
    ok('second phone: a pull that changed a stage date fires wg:saved', (await page.evaluate(() => window.__saved)) >= 1);
    ok('second phone: wg:synced names the key', (await page.evaluate(() => window.__synced)).some((ks) => ks.includes(FERT)));
    ok('second phone: the pull did not push the pulled value back', !entryReqs().some((r) => r.method === 'POST' && r.body.includes('"' + FERT + '"')));
    await page.reload({ waitUntil: 'load' }); await wait(900);
    ok('second phone: the Period Tracker opens filled in', (await page.$eval('#lmp', (e) => e.value)) === lmp);
    ok('second phone: the install bar was not offered for a pulled value', !(await page.$('.wgapp-bar, #wgapp-bar, .wg-install-bar')));
    // a change here travels back
    await page.evaluate(() => localStorage.setItem('wg_ttc_checklist_v1', '{"done":[2]}'));
    await wait(2600);
    ok('second phone: her next change reaches the account', !!store['ada@example.com'].entries.wg_ttc_checklist_v1);
    // removing an entry travels as a tombstone
    await page.evaluate(() => localStorage.removeItem('wg_ttc_checklist_v1'));
    await wait(2600);
    ok('second phone: a removal is kept as a tombstone', store['ada@example.com'].entries.wg_ttc_checklist_v1 && store['ada@example.com'].entries.wg_ttc_checklist_v1.deleted === true);
    await close();
  }

  // 4. another woman's account is separate
  ok('another account holds none of her entries', !store['bisi@example.com'] || Object.keys(store['bisi@example.com'].entries).length === 0);

  // 5. delete from account (through the account sheet on /app/), signing out never deletes
  {
    log.length = 0;
    const { page, close } = await openPhone('tokA', '/app/', { dialogs: true, wait: 1500 });
    ok('app: her entries are in her account before deleting', Object.keys(store['ada@example.com'].entries).length > 0);
    await page.evaluate(() => document.getElementById('appAdd').click()); await wait(400);
    const sheetText = await page.evaluate(() => (document.querySelector('.wg-acct-sheet') || { innerText: '' }).innerText);
    ok('account sheet: says her entries are kept in her account', /kept in your account/.test(sheetText), sheetText.slice(0, 200));
    ok('account sheet: signing out never deletes them', /Signing out never deletes/.test(sheetText));
    const clicked = await clickText(page, 'Delete my entries from my account'); await wait(900);
    ok('account sheet: the delete action is there', clicked);
    ok('delete: her account holds no entries', Object.keys(store['ada@example.com'].entries).length === 0);
    ok('delete: it asked the server once', log.filter((r) => r.path === '/account/entries/delete').length === 1);
    const stillHere = await ls(page, FERT);
    ok('delete: her phone keeps its own copy', !!stillHere && JSON.parse(stillHere).lmp === lmp);
    await close();
  }
  // the first phone, still holding stamped entries, does not send them again after a wipe elsewhere
  {
    log.length = 0;
    const { page, close } = await openPhone('tokA', TOOL, { seed: { [FERT]: JSON.stringify({ v: 1, lmp, cycle: 28, starts: [] }) }, wait: 1800 });
    ok('after a wipe a phone with its own copy does not upload it again', Object.keys(store['ada@example.com'].entries).length === 0, JSON.stringify(Object.keys(store['ada@example.com'].entries)));
    await page.evaluate(() => localStorage.setItem('wg_ttc_checklist_v1', '{"done":[9]}'));
    await wait(2600);
    ok('after a wipe a new change is kept again', Object.keys(store['ada@example.com'].entries).join() === 'wg_ttc_checklist_v1');
    await close();
  }

  // 7. one consent button: until she says yes nothing is sent
  {
    log.length = 0;
    const { page, close } = await openPhone('tokB', TOOL, { noConsent: true, seed: { [FERT]: JSON.stringify({ v: 1, lmp, cycle: 28, starts: [] }) }, wait: 1800 });
    ok('consent: signed in with no answer, nothing is sent', entryReqs().filter((r) => r.method === 'POST').length === 0);
    const note = await page.evaluate(() => (document.querySelector('.wgsync-note') || { innerText: '' }).innerText);
    ok('consent: one plain yes button is shown', /Keep my entries in my account so they follow me to any phone/.test(note), note);
    ok('consent: it links to the health data page', await page.evaluate(() => !!document.querySelector('.wgsync-note a[href="/legal/consumer-health-data"]')));
    ok('consent: status says not consented', await page.evaluate(() => { const s = WGSync.status(); return !s.consented && !s.enabled; }));
    await page.evaluate(() => [...document.querySelectorAll('.wgsync-note button')].find((b) => /Keep my entries/.test(b.textContent))?.click());
    await wait(1800);
    ok('consent: after yes her entries reach her account', !!store['bisi@example.com'] && !!store['bisi@example.com'].entries[FERT]);
    ok('consent: the answer is kept in a key that does not sync', !!(await ls(page, 'wg_sync_consent_v1')) && !('wg_sync_consent_v1' in store['bisi@example.com'].entries));
    // private check-ins stay off until she includes them
    await page.evaluate(() => { localStorage.setItem('wg_wait_checkin_v1', '{"a":"private words"}'); localStorage.setItem('wg_mind_checkin_v1', '{"a":"more"}'); });
    await wait(2600);
    const keys1 = Object.keys(store['bisi@example.com'].entries);
    ok('private: Wait and Mind check-in entries are not sent by default', !keys1.includes('wg_wait_checkin_v1') && !keys1.includes('wg_mind_checkin_v1') && !log.some((r) => /private words/.test(r.body)), keys1.join());
    ok('private: privateOn() reads false by default', (await page.evaluate(() => WGSync.privateOn())) === false);
    await page.evaluate(() => WGSync.privateOn(true)); await wait(1800);
    const keys2 = Object.keys(store['bisi@example.com'].entries);
    ok('private: switched on, they sync', keys2.includes('wg_wait_checkin_v1') && keys2.includes('wg_mind_checkin_v1'), keys2.join());
    await close();
  }
  {
    // a new phone signed in to an account that already holds entries joins in without asking again
    log.length = 0;
    const { page, close } = await openPhone('tokB', TOOL, { noConsent: true, wait: 2000 });
    ok('consent: a new phone joins an account that already said yes', await page.evaluate(() => WGSync.consented()));
    ok('consent: it pulled her stage date', !!(await ls(page, FERT)));
    ok('private: the new phone did not take private check-ins while they are off for it', (await ls(page, 'wg_wait_checkin_v1')) === null);
    await close();
  }
  {
    // declining keeps everything on the phone
    log.length = 0;
    const { page, close } = await openPhone('tokC', TOOL, { noConsent: true, seed: { wg_ttc_checklist_v1: '{"done":[1]}' }, wait: 1800 });
    ok('consent: a woman with an empty account is asked', await page.evaluate(() => !!document.querySelector('.wgsync-note')));
    await page.evaluate(() => [...document.querySelectorAll('.wgsync-note button')].find((b) => /No thanks/.test(b.textContent))?.click());
    await page.evaluate(() => localStorage.setItem('wg_ttc_checklist_v1', '{"done":[4]}'));
    await wait(2400);
    ok('consent: after no thanks nothing is sent', entryReqs().filter((r) => r.method === 'POST').length === 0 && (await page.evaluate(() => WGSync.asked() && !WGSync.consented())));
    await close();
  }

  // 8. signed out: one line after a first save, once a visit, never on a quiet page
  {
    const { page, close } = await openPhone('', TOOL, { wait: 600 });
    await page.evaluate(() => localStorage.setItem('wg_ttc_checklist_v1', '{"done":[1]}'));
    await wait(4200);
    const t = await page.evaluate(() => (document.querySelector('.wgsync-note') || { innerText: '' }).innerText);
    ok('signed out: the one line shows after a first save', /Your entries are only on this phone\. Add your email to keep them if you change or lose it\./.test(t), t);
    await page.evaluate(() => { document.querySelector('.wgsync-note').remove(); localStorage.setItem('wg_ttc_checklist_v1', '{"done":[2]}'); });
    await wait(4200);
    ok('signed out: not shown again in the same visit', !(await page.$('.wgsync-note')));
    await close();
    const q = await openPhone('', '/fertility/tools/the-wait-check-in', { wait: 600 });
    await q.page.evaluate(() => localStorage.setItem('wg_wait_checkin_v1', '{"a":"x"}'));
    await wait(4200);
    ok('signed out: never on a quiet page', !(await q.page.$('.wgsync-note')));
    await q.close();
  }

  // 9. the backup file row in My settings goes only for a woman whose entries sync
  {
    const row = (page) => page.evaluate(async () => { WGRemind.settings('account'); await new Promise((r) => setTimeout(r, 700)); return [...document.querySelectorAll('.wgset-sheet .wgset-row b')].some((b) => /Back up or restore/.test(b.textContent)); });
    const a = await openPhone('tokA', '/app/', { wait: 1500 });
    const shown1 = await row(a.page);
    await a.page.evaluate(() => WGSync.consent(false)); await wait(300);
    const shown2 = await row(a.page);
    ok('backup row: hidden when signed in and consented', shown1 === false, String(shown1));
    ok('backup row: back when she says no', shown2 === true, String(shown2));
    ok('app home: the old backup box is gone, My settings is the row', await a.page.evaluate(() => !document.getElementById('appBackupBox') && !!document.getElementById('appSettings')));
    await a.close();
    const v = await openPhone('', '/app/', { wait: 1200 });
    ok('backup row: shown when signed out', (await row(v.page)) === true);
    await v.close();
  }

  // 6. signed-out after sign-in: no session means no more requests
  {
    log.length = 0;
    const { page, close } = await openPhone('tokA', TOOL, { wait: 1200 });
    await page.evaluate(() => localStorage.removeItem('wg_session_v1'));
    log.length = 0;
    await page.evaluate(() => localStorage.setItem('wg_ttc_checklist_v1', '{"done":[3]}'));
    await wait(2400);
    ok('after signing out nothing more is sent', entryReqs().length === 0);
    await close();
  }

  await browser.close();
  console.log(out.join('\n'));
  if (errs.length) console.log('PAGE ERRORS:\n' + errs.join('\n'));
  const fails = out.filter((l) => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fails}/${out.length} passed`);
  process.exit(fails || errs.length ? 1 : 0);
})();
