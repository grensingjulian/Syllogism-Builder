// Writes the demo vault: npm run demo. Never point this at a real vault, it replaces the folder it writes to.
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { newPremise, newSyllogism, replaceSection, type NewPremise, type NewRef } from '../src/core/write.ts';
import { fingerprint, historyText, snapshot } from '../src/core/version.ts';

const root = join(import.meta.dirname, '..', 'demo-vault'), base = join(root, 'Syllogism Builder');
const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
rmSync(base, { recursive: true, force: true });

const known = new Map<string, { id: string; name: string; version: number }>();
const history = (text: string, name: string) => {
  const s = snapshot(text, name, (t) => known.get(t) ?? null)!;
  if (!fingerprint(s)) throw new Error(`Broken link in ${name}`);
  put(join(base, 'History', s.id!, `v${s.version}.md`), historyText(s, '2026-12-28'));
};
function premise(name: string, p: NewPremise, more: (text: string) => string = (x) => x): void {
  const text = more(newPremise(p));
  known.set(name, { id: p.id, name, version: Number(/^version: (\d+)/m.exec(text)![1]) });
  put(join(base, 'Premises', `${name}.md`), text);
  history(text, name);
}
function syllogism(name: string, id: string, refs: NewRef[], conclusion: string, reasoning: string, topics: string[], inference: 'valid' | 'unchecked' = 'valid'): void {
  const text = newSyllogism({ id, premises: refs, conclusion: { target: conclusion, version: 1 }, inference, reasoning, topics });
  put(join(base, 'Syllogisms', `${name}.md`), text);
  history(text, name);
}
const major = (target: string, version = 1): NewRef => ({ role: 'major', target, version }), minor = (target: string, version = 1): NewRef => ({ role: 'minor', target, version });

const topics = ['justification'];
premise('Works of the law are only boundary markers', { id: 'p-9b2m4x', statement: '"Works of the law" in Romans 3:28 means only boundary markers such as circumcision and food laws.', certainty: 'doubtful', proof: 'language-history', topics });
premise('Works of the law in Romans 3.28 means all works', { id: 'p-7f3k2a', statement: '"Works of the law" in Romans 3:28 means all works, not only ceremonies.', terms: '- works of the law: everything the law of Moses commands', sources: '- Rom 4:4-5\n- Rom 7:7', certainty: 'probable', proof: 'language-history', topics },
  (t) => replaceSection(replaceSection(t, 'contradicts', '- [[Works of the law are only boundary markers]]'), 'objections', '### New Perspective on Paul\n- Type: denies\n- Status: open\n- Source:\n- Objection: The phrase mainly targets markers such as circumcision and food laws.\n- Reply:'));
premise('If works of the law means all works, justification is apart from all works', { id: 'p-4t8w1c', statement: 'If "works of the law" in Romans 3:28 means all works, then justification is received through faith, apart from all works.', sources: '- Rom 3:28', certainty: 'strong', proof: 'scripture', topics });
premise('What faith receives apart from works is received by faith alone', { id: 'p-2h6n9d', statement: 'What is received through faith, apart from all works, is received by faith alone.', certainty: 'certain', proof: 'principle', topics });
premise('Justification is received through faith apart from works', { id: 'p-5r1j7v', statement: 'Justification is received through faith, apart from all works.', certainty: 'probable', proof: 'inference', topics });
premise('Justification is received by faith alone', { id: 'p-8c3q6z', statement: 'Justification is received by faith alone.', certainty: 'probable', proof: 'inference', topics });
syllogism('Syllogism 1 - Justification is received by faith alone', 's-3m8q1z', [major('What faith receives apart from works is received by faith alone'), minor('Justification is received through faith apart from works')], 'Justification is received by faith alone', 'The minor premise places justification under what the major premise says of everything received in this way.', topics);
syllogism('Syllogism 2 - Justification is received through faith apart from works', 's-6x4d2k', [major('If works of the law means all works, justification is apart from all works'), minor('Works of the law in Romans 3.28 means all works')], 'Justification is received through faith apart from works', 'The minor premise affirms the condition of the major premise.', topics);

const test = ['test'];
premise('TEST circle A', { id: 'p-test01', statement: 'TEST: Statement A, which is proven by B.', certainty: 'possible', proof: 'inference', topics: test });
premise('TEST circle B', { id: 'p-test02', statement: 'TEST: Statement B, which is proven by A.', certainty: 'possible', proof: 'inference', topics: test });
premise('TEST circle helper', { id: 'p-test03', statement: 'TEST: If one of A and B is true, so is the other.', certainty: 'possible', proof: 'principle', topics: test });
syllogism('TEST circle 1', 's-test01', [major('TEST circle helper'), minor('TEST circle B')], 'TEST circle A', 'Test note for a circle.', test);
syllogism('TEST circle 2', 's-test02', [major('TEST circle helper'), minor('TEST circle A')], 'TEST circle B', 'Test note for a circle.', test);

premise('TEST changed premise', { id: 'p-test04', statement: 'TEST: This is the old wording of the premise.', certainty: 'strong', proof: 'principle', topics: test });
premise('TEST changed premise', { id: 'p-test04', statement: 'TEST: This is the new wording of the premise.', certainty: 'strong', proof: 'principle', topics: test }, (t) => t.replace('version: 1', 'version: 2'));
premise('TEST meaning one', { id: 'p-test05', statement: 'TEST: Faith receives what is promised.', terms: '- faith: trust in the promise', certainty: 'strong', proof: 'principle', topics: test });
premise('TEST meaning two', { id: 'p-test06', statement: 'TEST: Whoever knows the creed has faith.', terms: '- faith: the content of what is believed', certainty: 'strong', proof: 'principle', topics: test });
premise('TEST conclusion', { id: 'p-test07', statement: 'TEST: Whoever knows the creed receives what is promised.', certainty: 'unrated', proof: 'inference', topics: test });
syllogism('TEST outdated reference', 's-test03', [major('TEST changed premise', 1), minor('TEST meaning one')], 'TEST circle helper', 'Test note: uses version 1 of a premise that is now at version 2.', test);
syllogism('TEST one term with two meanings', 's-test04', [major('TEST meaning one'), minor('TEST meaning two')], 'TEST conclusion', 'Test note: “faith” is defined in two ways.', test, 'unchecked');

put(join(root, 'Start here.md'), 'This vault is for trying out Syllogism Builder. Open it with the triangle in the ribbon. Notes that begin with TEST are there to fill the list of loose ends.\n\nA card inside an ordinary note:\n\n```syllogism\ns-3m8q1z\n```\n');
const plugin = join(root, '.obsidian', 'plugins', 'syllogism-builder');
put(join(root, '.obsidian', 'community-plugins.json'), '["syllogism-builder"]\n');
if (existsSync('main.js')) { mkdirSync(plugin, { recursive: true }); for (const f of ['main.js', 'manifest.json', 'styles.css']) copyFileSync(f, join(plugin, f)); }
