// Pictures of every page: node e2e/shots.mjs phone de dark
import { mkdirSync } from 'node:fs';
import { start } from './app.mjs';
const [device = 'phone', language = 'en', theme = 'light', port = '9401'] = process.argv.slice(2), phone = device === 'phone';
const a = await start({ phone, language, dark: theme === 'dark', port }), out = `e2e/out/${device}-${language}-${theme}`;
mkdirSync(out, { recursive: true });
const shot = (name) => a.page.screenshot({ path: `${out}/${name}.png` });
const works = 'p-7f3k2a', thesis = 'p-8c3q6z';
try {
  for (const [name, place] of Object.entries({
    '1-syllogisms': { page: 'syllogisms' }, '2-premises': { page: 'premises' }, '3-premise': { page: 'premise', id: works }, '4-syllogism': { page: 'syllogism', id: 's-3m8q1z' },
    '5-chain': { page: 'chain', id: thesis, filter: 'proof', mode: 'strip' }, '11-diagram': { page: 'chain', id: thesis, filter: 'proof' }, '12-circle': { page: 'chain', id: 'p-test01', filter: 'proof' }, '6-outline': { page: 'chain', id: thesis, filter: 'proof', mode: 'outline' }, '7-loose': { page: 'loose' }, '8-edit': { page: 'edit', id: 's-3m8q1z' },
  })) { await a.go(place); await shot(name); }
  await a.go({ page: 'syllogism', id: 's-test03' });
  await a.page.locator('.syl-main').first().click(); await a.page.waitForTimeout(500); await shot('9-review');
  await a.page.keyboard.press('Escape');
  await a.page.evaluate(() => window.app.workspace.openLinkText('Start here', '', true)); await a.page.waitForTimeout(900); await shot('10-note');
} finally { if (a.errors.length) console.log('ERRORS', a.errors); await a.stop(); }
