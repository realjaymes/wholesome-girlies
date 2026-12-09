// Tests the app offline for real: starts a second copy of the site on a free port of its own (WG_OFFLINE_PORT to
// choose one), lets the service worker save the tools, stops that server, then opens tools, the app home, an unsaved
// guide and a sales page. It never uses WG_PORT, because it must be able to stop the server it tests against.
//   scripts/qa.sh runs it; by hand: NODE_PATH="$HOME/Library/Application Support/wg-qa/node_modules" node scripts/test-app-offline.js
const puppeteer = require('puppeteer-core'); const { spawn } = require('child_process'); const net = require('net');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
(async () => {
  const PORT = process.env.WG_OFFLINE_PORT || await freePort(); const B = 'http://localhost:' + PORT;
  const srv = spawn('python3', ['serve.py', String(PORT)], { cwd: require('path').join(__dirname, '..'), stdio: 'ignore' });
  await wait(1200);
  const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
  const page = await browser.newPage();
  await page.goto(B + '/app/', { waitUntil: 'load' });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  for (let i = 0; i < 60; i++) { const n = await page.evaluate(async () => { const k = await caches.keys(); return k.length ? (await (await caches.open(k[0])).keys()).length : 0; }); if (n >= 58) break; await wait(500); }
  await page.goto(B + '/relationships/guides/' , { waitUntil: 'load' }).catch(() => {});
  srv.kill(); await wait(800);
  const h1 = async (u) => { await page.goto(B + u, { waitUntil: 'load' }).catch(e => {}); return page.$eval('h1', h => h.textContent).catch(e => 'ERR ' + e.message.slice(0, 60)); };
  // What she must see with no connection (rules/10-app.md): every tool linked from /tools/, the app home and /tools/
  // itself open from the cache with their own heading; a guide or sales page she never opened shows the offline page,
  // which keeps the site font.
  let failed = 0;
  const ok = (label, pass, detail) => { if (!pass) failed++; console.log((pass ? 'PASS ' : 'FAIL ') + label.padEnd(58) + ' ' + detail); };
  const OFFLINE = /^\s*You are offline/;
  for (const u of ['/pregnancy/tools/hospital-bag-checklist', '/parenting/tools/vaccination-tracker', '/app/', '/tools/']) {
    const h = await h1(u); ok(u + ' opens from the cache', !!h.trim() && !OFFLINE.test(h) && !/^ERR/.test(h), '→ ' + h.trim());
  }
  for (const u of ['/fertility/guides/ovulation-calculator-guide', '/programs/wife-material-blueprint']) {
    const h = await h1(u); ok(u + ' shows the offline page', OFFLINE.test(h), '→ ' + h.trim());
  }
  const styled = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  ok('the offline page keeps the site font', /Nunito Sans/.test(styled), styled);
  await browser.close();
  console.log(failed ? failed + ' failed' : 'ALL PASSED');
  process.exit(failed ? 1 : 0);
})();
