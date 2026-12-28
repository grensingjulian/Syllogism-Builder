// How long things take with 2,000 notes and their history: node e2e/speed.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { newPremise, newSyllogism } from '../src/core/write.ts';
import { fingerprint, historyText, snapshot } from '../src/core/version.ts';
import { start } from './app.mjs';

const words = 'faith works law grace promise covenant justice merit gift scripture church nature person will reason sign baptism tradition canon authority'.split(' ');
let seed = 7;
const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n, say = () => Array.from({ length: 11 }, () => words[rnd(words.length)]).join(' ');
const PREMISES = 1200, SYLLOGISMS = 800;
const a = await start({ port: Number(process.env.PORT ?? 9440), phone: process.argv.includes('phone'), prepare: (vault) => {
  const base = join(vault, 'Syllogism Builder'), known = new Map();
  const put = (folder, name, text) => {
    writeFileSync(join(base, folder, `${name}.md`), text);
    const s = snapshot(text, name, (t) => known.get(t) ?? null);
    if (!fingerprint(s)) throw new Error(name);
    mkdirSync(join(base, 'History', s.id)); writeFileSync(join(base, 'History', s.id, 'v1.md'), historyText(s, '2026-01-01'));
  };
  for (let i = 0; i < PREMISES; i++) {
    const name = `Premise ${i}`, id = `p-x${i}`; known.set(name, { id, name, version: 1 });
    put('Premises', name, newPremise({ id, statement: `${i}: ${say()}.`, terms: `- ${words[rnd(20)]}: ${say()}`, sources: '- Rom 3:28', certainty: 'probable', proof: 'inference', topics: ['speed'] }));
  }
  // Each syllogism proves a premise from two later ones: long chains, shared branches, no circles
  for (let i = 0; i < SYLLOGISMS; i++) put('Syllogisms', `Syllogism ${i}`, newSyllogism({ id: `s-x${i}`, inference: 'valid', premises: [{ role: 'major', target: `Premise ${i + 1}`, version: 1 }, { role: 'minor', target: `Premise ${i + 2 + rnd(PREMISES - i - 2)}`, version: 1 }], conclusion: { target: `Premise ${i}`, version: 1 }, reasoning: 'Test.' }));
} });
try {
  const cdp = await a.page.context().newCDPSession(a.page);
  // A phone is several times slower than this computer
  const slow = Number(process.argv.find((x) => /^\d+$/.test(x)) ?? 1);
  await a.page.waitForFunction((n) => window.app.plugins.plugins['syllogism-builder'].store.index.graph.premises.size >= n, PREMISES);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
  console.log(`CPU ${slow}x slower`);
  const r = await a.page.evaluate(async () => {
    const p = window.app.plugins.plugins['syllogism-builder'], out = {}, frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    const time = async (name, f) => { const t = performance.now(); await f(); out[name] = Math.round(performance.now() - t); };
    await p.open({ page: 'syllogisms' }); await frame();
    await time('load all notes', () => p.store.load());
    await time('graph', () => p.store.index.graph);
    await time('loose ends', () => p.store.findings(p.tracker));
    await time('list of premises', async () => { await p.open({ page: 'premises' }); await frame(); });
    const input = document.querySelector('.syl-view input');
    await time('search', async () => { input.value = 'grace covenant'; input.dispatchEvent(new Event('input')); await frame(); });
    await time('loose ends page', async () => { await p.open({ page: 'loose' }); await frame(); });
    await time('chain, 800 steps', async () => { await p.open({ page: 'chain', id: 'p-x0', filter: 'proof', mode: 'strip' }); await frame(); });
    const strip = document.querySelector('.syl-strip'); out['cards drawn'] = strip.querySelectorAll('.syl-card').length;
    const at = strip.getBoundingClientRect(), there = () => document.elementFromPoint(at.x + at.width / 2, at.y + 90)?.closest('.syl-slide')?.querySelector('.syl-card');
    await time('jump to the middle of the chain', async () => {
      strip.scrollTo({ left: strip.scrollWidth / 2, behavior: 'instant' });
      for (let i = 0; !there(); i++) { if (i > 100) throw new Error(`Empty card: ${strip.isConnected} ${strip.scrollLeft} of ${strip.scrollWidth}`); await new Promise((r) => setTimeout(r, 50)); }
    });
    await time('diagram', async () => { await p.open({ page: 'chain', id: 'p-x0', filter: 'proof' }); await frame(); await frame(); });
    await time('outline', async () => { await p.open({ page: 'chain', id: 'p-x0', filter: 'proof', mode: 'outline' }); await frame(); });
    await p.open({ page: 'premise', id: 'p-x5' }); await frame();
    const file = window.app.vault.getFileByPath('Syllogism Builder/Premises/Premise 5.md'), text = await window.app.vault.read(file);
    await time('one changed note: index, graph, findings', () => { p.store.index.set(file.path, text.replace('probable', 'strong')); void p.store.index.graph; p.store.changed(); p.store.findings(p.tracker); });
    await window.app.workspace.getLeaf('tab').openFile(file); await frame();
    const e = window.app.workspace.activeEditor.editor; let worst = 0;
    for (let i = 0; i < 40; i++) { const t = performance.now(); e.replaceRange('x', e.offsetToPos(e.getValue().indexOf('## Notes'))); worst = Math.max(worst, performance.now() - t); await frame(); }
    out['slowest keystroke'] = Math.round(worst);
    return out;
  });
  console.table(r);
  if (a.errors.length) console.log(a.errors);
} finally { await a.stop(); }
