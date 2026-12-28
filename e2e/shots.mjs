// Pictures of every screen: node e2e/shots.mjs phone de dark
import { mkdirSync } from 'node:fs';
import { start } from './app.mjs';
const [device = 'phone', language = 'en', theme = 'light', port = '9401'] = process.argv.slice(2), phone = device === 'phone';
const a = await start({ phone, language, dark: theme === 'dark', port }), out = `e2e/out/${device}-${language}-${theme}`;
mkdirSync(out, { recursive: true });
const shot = async (name) => { await a.page.waitForTimeout(250); await a.page.screenshot({ path: `${out}/${name}.png` }); };
const root = 'p-8c3q6z', works = 'p-7f3k2a', at = (id, show) => ({ screen: 'argument', root, at: id, ...(show && { show }) });
const scroll = (y) => a.page.evaluate((y) => { document.querySelector('.syl-panel-body').scrollTop = y; }, y);
try {
  for (const tab of ['arguments', 'statements', 'todo']) { await a.go({ screen: 'home', tab }); await shot(`1-${tab}`); }
  await a.go(at(root)); await shot('2-thesis');
  await a.go(at(works)); await shot('3-statement');
  await scroll(500); await shot('3b-statement');
  await a.go(at('s-3m8q1z')); await shot('4-step');
  await a.go(at('s-3m8q1z', { kind: 'edit' })); await shot('5-edit-step');
  await a.go(at(works, { kind: 'edit' })); await shot('5b-edit-statement');
  await a.go(at(works, { kind: 'objection', n: 0 })); await shot('5c-objection');
  await a.go(at(works, { kind: 'history' })); await shot('6-history');
  await a.go({ screen: 'argument', root: '', at: '', show: { kind: 'prove' } }); await shot('7-new');
  await a.page.keyboard.type('Faith saves'); await a.page.waitForTimeout(300); await shot('7b-new');
  await a.go({ screen: 'argument', root: 's-test03', at: 's-test03' });
  await a.go(await a.page.evaluate(() => { const g = window.app.plugins.plugins['syllogism-builder'].store.index.graph, s = g.byId.get('s-test03')[0]; return { screen: 'argument', root: s.conclusion.premise.note.id, at: 's-test03' }; })); await shot('8-review');
  await a.go({ screen: 'argument', root: 'p-test01', at: 'p-test01' }); await shot('9-circle');
  await a.page.evaluate(() => window.app.workspace.openLinkText('Start here', '', true)); await a.page.waitForTimeout(900); await shot('10-note');
} finally { if (a.errors.length) console.log('ERRORS', a.errors); await a.stop(); }
