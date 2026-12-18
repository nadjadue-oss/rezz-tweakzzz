'use strict';
// Loads the real renderer in Chromium, backed by the real engine on a fake Windows.
// Usage: node test/ui-smoke.js [outDir]

const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const { createFakeWindows } = require('../src/fake-windows');
const { createEngine } = require('../src/engine');
const { createApi } = require('../src/api');
const { demoHardware } = require('../src/hardware');

const out = process.argv[2] || path.join(os.tmpdir(), 'rezz-shots');
fs.mkdirSync(out, { recursive: true });

(async () => {
  const runner = createFakeWindows({ latency: 20 });
  const hw = demoHardware();
  const engine = createEngine({ runner, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rezz-ui-')), isAdmin: true, hw, demo: true });
  const api = createApi({
    engine, runner, hw, demo: true, isAdmin: true, version: '1.0.0', platform: 'linux',
    openDataDir: () => '', relaunchAdmin: async () => ({}),
  });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1220, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));

  await page.exposeFunction('__call', async (name, args) => {
    try {
      const emit = (p) => page.evaluate((x) => window.__progress && window.__progress(x), p).catch(() => {});
      return { ok: true, data: await api[name](emit, ...args) };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  await page.addInitScript(() => {
    const listeners = [];
    window.__progress = (p) => listeners.forEach((f) => f(p));
    const call = (n) => (...a) => window.__call(n, a);
    window.rezz = {
      init: call('init'), listTweaks: call('tweaks:list'), plan: call('tweaks:plan'),
      setTweak: call('tweaks:set'), applyMany: call('tweaks:applyMany'), undoAll: call('tweaks:undoAll'),
      restorePoint: call('system:restorePoint'), activity: call('activity:list'), clearActivity: call('activity:clear'),
      openDataDir: call('system:openDataDir'), restart: call('system:restart'), cancelRestart: call('system:cancelRestart'),
      relaunchAdmin: call('system:relaunchAdmin'),
      onProgress: (cb) => { listeners.push(cb); return () => listeners.splice(listeners.indexOf(cb), 1); },
    };
  });

  const file = 'file://' + path.join(__dirname, '..', 'renderer', 'index.html');
  const shot = (n) => page.screenshot({ path: path.join(out, n + '.png') });
  const step = (m) => console.log('  - ' + m);
  const expect = (c, m) => { if (!c) { errors.push('ASSERT: ' + m); console.log('  ✗ ' + m); } else step('ok: ' + m); };

  await page.goto(file);
  await page.waitForSelector('.tweak');
  await page.waitForTimeout(1100);
  await shot('01-dashboard');
  expect((await page.locator('.hero h1').innerText()).length > 0, 'hero renders');
  expect((await page.locator('.ring .num b').innerText()) !== '', 'score ring shows a percentage: ' + (await page.locator('.ring .num b').innerText()));

  // toggle a single tweak
  const sw = page.locator('.tweak[data-id="mouse-accel"] .switch');
  expect((await sw.getAttribute('aria-checked')) === 'false', 'mouse accel starts off');
  await sw.click();
  await page.waitForFunction(() => document.querySelector('.tweak[data-id="mouse-accel"] .switch')?.getAttribute('aria-checked') === 'true');
  expect(true, 'mouse accel toggles on');
  await shot('02-toggled');

  // expand details
  await page.locator('.tweak[data-id="hags"] .more').click();
  await page.waitForSelector('.tweak[data-id="hags"] .detail');
  await shot('03-details');

  // Apply All
  await page.locator('#applyAll').click();
  await page.waitForSelector('.modal');
  await shot('04-confirm');
  await page.locator('.modal .btn.primary', { hasText: 'Apply all' }).click();
  await page.waitForSelector('.modal .progress');
  await page.waitForTimeout(500);
  await shot('05-progress');
  await page.waitForFunction(() => /applied/i.test(document.querySelector('.modal h2')?.textContent || ''), null, { timeout: 30000 });
  await shot('06-done');
  const title = await page.locator('.modal h2').innerText();
  expect(/applied/i.test(title), 'Apply All finishes: "' + title + '"');
  await page.getByRole('button', { name: /Later|Done/ }).first().click();
  await page.waitForTimeout(1200);
  await shot('07-after');
  expect((await page.locator('.ring .num b').innerText()) === '100%', 'score reaches 100%');
  expect((await page.locator('#applyAll').innerText()).includes('Everything applied'), 'Apply All button shows done state');

  // other tabs
  for (const [id, shotName] of [['pc', '08-mypc'], ['activity', '09-activity'], ['settings', '10-settings']]) {
    await page.locator(`.nav-item[data-page="${id}"]`).click();
    await page.waitForTimeout(350);
    await shot(shotName);
  }

  // undo all from Settings
  await page.locator('.setting .btn.danger').click();
  await page.waitForSelector('.modal');
  await page.getByRole('button', { name: 'Undo everything' }).click();
  await page.waitForFunction(() => /restored/i.test(document.querySelector('.modal h2')?.textContent || ''), null, { timeout: 30000 });
  await page.getByRole('button', { name: /Later|Done/ }).first().click();
  await page.locator('.nav-item[data-page="optimize"]').click();
  await page.waitForTimeout(1200);
  expect((await page.locator('.ring .num b').innerText()) !== '100%', 'undo all drops the score again');
  await shot('11-after-undo');

  // advanced view + high-risk confirmation
  await page.locator('[data-view="advanced"]').click();
  await page.waitForSelector('.tweak[data-id="vbs-off"]');
  await page.locator('.tweak[data-id="vbs-off"] .switch').click();
  await page.waitForSelector('.modal');
  await shot('12-risk-warning');
  expect((await page.locator('.modal').innerText()).includes('security'), 'high-risk tweak shows a security warning');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.waitForTimeout(300);
  expect((await page.locator('.tweak[data-id="vbs-off"] .switch').getAttribute('aria-checked')) === 'false', 'cancelling leaves VBS tweak off');

  await browser.close();
  if (errors.length) { console.log('\nPROBLEMS:\n' + errors.join('\n')); process.exit(1); }
  console.log('\nUI smoke test passed. Screenshots in ' + out);
})().catch((e) => { console.error(e); process.exit(1); });
