// Starts the real Obsidian app with a throwaway copy of the demo vault.
// OBSIDIAN=/path/to/obsidian node e2e/run.mjs   (needs Playwright, and Xvfb on a machine without a screen)
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(import.meta.dirname, '..');

export async function start({ phone = false, language = 'en', dark = false, port, width = phone ? 390 : 1280, height = phone ? 844 : 860, prepare } = {}) {
  const dir = mkdtempSync(join(process.env.E2E_TMP ?? tmpdir(), 'syl-')), vault = join(dir, 'vault'), profile = join(dir, 'profile'), plugin = join(vault, '.obsidian/plugins/syllogism-builder');
  cpSync(join(root, 'demo-vault'), vault, { recursive: true });
  mkdirSync(plugin, { recursive: true }); mkdirSync(profile);
  for (const f of ['main.js', 'manifest.json', 'styles.css']) copyFileSync(join(root, f), join(plugin, f));
  writeFileSync(join(vault, '.obsidian/appearance.json'), JSON.stringify({ theme: dark ? 'obsidian' : 'moonstone' }));
  prepare?.(vault);
  writeFileSync(join(profile, 'obsidian.json'), JSON.stringify({ vaults: { demo: { path: vault, ts: 1, open: true } }, updateDisabled: true }));
  const app = spawn('xvfb-run', ['-a', '-s', '-screen 0 1400x1000x24', process.env.OBSIDIAN, '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { stdio: 'ignore', detached: true });
  let browser;
  for (let i = 0; !browser; i++) { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 300)); } }
  const page = browser.contexts()[0].pages()[0] ?? await browser.contexts()[0].waitForEvent('page');
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.getByRole('button', { name: /trust/i }).first().click({ timeout: 20000 });
  await page.waitForFunction(() => window.app?.plugins?.plugins['syllogism-builder']?.store?.ready, null, { timeout: 20000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: phone });
  if (phone) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await page.evaluate(([phone, language]) => { localStorage.setItem('language', language); if (phone) localStorage.setItem('EmulateMobile', '1'); }, [phone, language]);
  await page.waitForTimeout(400);
  await page.reload();
  const loaded = () => page.waitForFunction(() => window.app?.plugins?.plugins['syllogism-builder']?.store?.ready, null, { timeout: 20000 });
  await loaded();
  await page.waitForTimeout(500);
  const go = async (place) => { await page.evaluate((p) => window.app.plugins.plugins['syllogism-builder'].open(p), place); await page.waitForTimeout(350); };
  const swipe = async (x0, x1, y0, y1 = y0) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 12, y: y0 + (y1 - y0) * i / 12 }] }); await page.waitForTimeout(12); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(700);
  };
  /** Two fingers around the middle of the page, from one distance to another */
  const pinch = async (from, to, y) => {
    const at = (d) => [{ x: width / 2 - d, y, id: 0 }, { x: width / 2 + d, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from + (to - from) * i / 10) }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
  };
  const stop = async () => {
    await browser.close().catch(() => {});
    try { process.kill(-app.pid); } catch { /* already gone */ }
    await new Promise((r) => setTimeout(r, 500));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  };
  return { page, vault, errors, go, swipe, pinch, loaded, stop };
}
