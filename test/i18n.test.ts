import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { DE } from '../src/de.ts';
import { setLanguage, t } from '../src/i18n.ts';

const src = join(import.meta.dirname, '../src');
/** Literals inside t(…) that are compared with or joined, not shown */
const INTERNAL = new Set(['', ', ', 'language-history', 'major', 'minor']);
const used = new Set<string>();
for (const f of readdirSync(src, { recursive: true }) as string[]) if (f.endsWith('.ts') && !/(^|[\\/])(i18n|de)\.ts$/.test(f)) {
  for (const call of readFileSync(join(src, f), 'utf8').matchAll(/\bt\(((?:[^()']|'(?:[^'\\]|\\.)*'|\([^()]*\))*)\)/g)) for (const s of call[1]!.matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (!INTERNAL.has(s[1]!)) used.add(s[1]!);
}

test('every text of the interface has a German version', () => {
  assert.ok(used.size > 150, `only ${used.size} texts found`);
  assert.deepEqual([...used].filter((s) => !(s in DE)), []);
});
test('no translation is left over, and all keep their placeholders', () => {
  assert.deepEqual(Object.keys(DE).filter((s) => !used.has(s)), []);
  const holes = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
  assert.deepEqual(Object.entries(DE).filter(([en, de]) => holes(en) !== holes(de)).map(([en]) => en), []);
});
test('the language follows Obsidian', () => {
  setLanguage('de'); assert.equal(t('Step {0} of {1}', 2, 5), 'Schritt 2 von 5');
  setLanguage('fr'); assert.equal(t('Inference {0}¦foot', 'valid'), 'Inference valid');
});
