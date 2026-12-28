import test from 'node:test';
import assert from 'node:assert/strict';
import { circles, overrated, support } from '../src/core/graph.ts';
import { choose, neighbours, reviewBelow, tree, walk } from '../src/core/chain.ts';
import { exportProof } from '../src/core/export.ts';
import { check } from '../src/core/checks.ts';
import { similar } from '../src/core/search.ts';
import { diff } from '../src/core/diff.ts';
import { vault } from './helpers.ts';

const quiet = { editing: () => false, conflict: () => false };

test('a circle is found and nothing hangs on it', () => {
  const v = vault();
  for (const x of ['A', 'B', 'C', 'D', 'E']) v.premise(x);
  v.syllogism('1', ['B', 'D'], 'A'); v.syllogism('2', ['C', 'D'], 'B'); v.syllogism('3', ['A', 'E'], 'C'); v.syllogism('4', ['E', 'D'], 'E');
  const g = v.index.graph, found = circles(g);
  assert.deepEqual(found.map((c) => c.premises.map((p) => p.name)), [['A', 'B', 'C'], ['E']]);
  assert.deepEqual(found[0]!.proofs.map((p) => p.name), ['1', '2', '3']);
  const steps = walk(g, 'P/A.md', []);
  assert.deepEqual(steps.map((s) => s.syllogism.name), ['1', '2', '3', '4']);
  assert.equal(steps.at(-1)!.next, null);
  assert.ok(tree(g, 'P/A.md'));
  assert.equal(reviewBelow(g, 'P/A.md').length, 0);
  assert.match(exportProof(g, 'P/A.md'), /Circle: leads back to 1/);
  assert.equal(check(v.index, () => true, quiet).filter((f) => f.kind === 'circle').length, 2);
});
test('two circles that share a premise are both listed', () => {
  const v = vault();
  for (const x of ['A', 'B', 'C']) v.premise(x);
  v.syllogism('1', ['B', 'B'], 'A'); v.syllogism('2', ['A', 'A'], 'B'); v.syllogism('3', ['C', 'C'], 'A'); v.syllogism('4', ['A', 'A'], 'C');
  assert.deepEqual(circles(v.index.graph).map((c) => c.premises.map((p) => p.name).sort().join('')).sort(), ['AB', 'AC']);
});
test('support: one proof, several proofs, unrated premises', () => {
  const v = vault();
  const t = v.premise('T'); v.premise('a', { certainty: 'certain' }); v.premise('b', { certainty: 'possible' }); v.premise('c', { certainty: 'strong' }); v.premise('u', { certainty: 'unrated' });
  assert.equal(support(v.index.graph, t), null);
  v.syllogism('1', ['a', 'b'], 'T');
  assert.equal(support(v.index.graph, t)!.level, 'possible');
  v.syllogism('2', ['a', 'c'], 'T', 'disputed');
  assert.equal(support(v.index.graph, t)!.level, 'strong');
  assert.equal(support(v.index.graph, t)!.proof.note.inference, 'disputed');
  v.syllogism('3', ['a', 'c'], 'T');
  assert.equal(support(v.index.graph, t)!.proof.name, '3');
  const w = vault(); const x = w.premise('T'); w.premise('a', { certainty: 'certain' }); w.premise('u', { certainty: 'unrated' });
  w.syllogism('1', ['a', 'u'], 'T');
  assert.equal(support(w.index.graph, x)!.level, null);
  w.syllogism('2', ['a', 'missing'], 'T');
  assert.equal(support(w.index.graph, x)!.level, null);
  w.syllogism('3', ['a', 'a'], 'T');
  assert.equal(support(w.index.graph, x)!.level, 'certain');
});
test('a rating above its support is only reported for a necessary inference', () => {
  for (const [proof, expected] of [['inference', true], ['scripture', false], [null, false]] as const) {
    const v = vault(), t = v.premise('T', { certainty: 'certain', proof }); v.premise('a'); v.premise('b', { certainty: 'doubtful' }); v.syllogism('1', ['a', 'b'], 'T');
    assert.equal(!!overrated(v.index.graph, v.index.graph.premises.get(t)!), expected);
  }
});
test('the strip: default path, other premise, other proof', () => {
  const v = vault();
  for (const x of 'TABCDE') v.premise(x);
  v.syllogism('1', ['A', 'B'], 'T'); v.syllogism('1b', ['E', 'E'], 'T'); v.syllogism('2', ['C', 'D'], 'A'); v.syllogism('3', ['E', 'D'], 'B'); v.syllogism('4', ['D', 'D'], 'C');
  const g = v.index.graph, names = (c: Parameters<typeof walk>[2]) => walk(g, 'P/T.md', c).map((s) => s.syllogism.name).join(' ');
  assert.equal(names([]), '1 2 4');
  const other = choose([], 0, { proof: 0, next: 'P/B.md' });
  assert.equal(names(other), '1 3');
  assert.equal(names(choose(other, 0, { proof: 1 })), '1b');
  assert.equal(names([{ proof: 99, next: 'gone' }]), '1b');
  assert.deepEqual(neighbours(g, 'P/A.md').map((s) => s.name), ['2', '1']);
});
test('shared branches do not multiply', () => {
  const v = vault();
  for (let i = 0; i <= 60; i++) v.premise(`n${i}`);
  for (let i = 0; i < 60; i++) v.syllogism(`s${i}`, [`n${i + 1}`, `n${i + 1}`], `n${i}`);
  const text = exportProof(v.index.graph, 'P/n0.md');
  assert.equal(text.match(/^## /gm)!.length, 60);
  assert.match(text, /see there/);
});
test('a very long chain does not overflow', () => {
  const v = vault();
  // Resolved by hand here, because looking every name up would be slow in this small stand-in.
  const n = 3000, resolve = v.index as unknown as { resolve: (t: string) => string };
  resolve.resolve = (t) => `P/${t}.md`;
  for (let i = 0; i <= n; i++) v.premise(`n${i}`);
  for (let i = 0; i < n; i++) v.syllogism(`s${i}`, [`n${i + 1}`, `n${n}`], `n${i}`);
  v.syllogism('back', ['n0', 'n1'], `n${n}`);
  const g = v.index.graph;
  assert.equal(circles(g).length > 0, true);
  assert.equal(walk(g, 'P/n0.md', []).length, n + 1);
  assert.match(exportProof(g, 'P/n0.md'), new RegExp(`## ${n + 1}\\.`));
});
test('export: thesis first, each syllogism once, objections with replies', () => {
  const v = vault();
  v.premise('T'); v.premise('A', { sources: '- Rom 1\n- [[Rom 2]]' }); v.premise('B');
  v.set('P/B.md', v.files.get('P/B.md')!.replace('## Objections\n', '## Objections\n### Smith\n- Type: distinguishes\n- Status: answered\n- Source: Essay\n- Objection: No.\n- Reply: Yes.\n'));
  v.syllogism('1', ['A', 'B'], 'T');
  const text = exportProof(v.index.graph, 'P/T.md');
  assert.match(text, /^# T\.\n/);
  assert.match(text, /- \*\*Major:\*\* A\. \*\(probable\)\*\n  - \*\*Sources:\*\* Rom 1; Rom 2\n/);
  assert.match(text, /  - \*\*Objection: Smith\*\* \(Distinguishes, answered, Essay\)\. No\.\n    - \*\*Reply:\*\* Yes\./);
  assert.match(text, /\*\*∴ T\.\*\*/);
  assert.match(exportProof(v.index.graph, 'P/A.md'), /No proof yet/);
});
test('loose ends', () => {
  const v = vault();
  v.premise('bare'); v.premise('verse', { proof: 'scripture', certainty: 'unrated' }); v.premise('first', { proof: 'principle' });
  v.premise('x', { sources: '- s', terms: '- faith: trust' }); v.premise('y', { sources: '- s', terms: '- Faith: a body of doctrine' }); v.premise('z', { sources: '- s', terms: '- faith:  Trust.' });
  v.set('P/x.md', v.files.get('P/x.md')!.replace('## Contradicts\n', '## Contradicts\n- [[y]]\n- [[nowhere]]\n'));
  v.set('P/y.md', v.files.get('P/y.md')!.replace('## Contradicts\n', '## Contradicts\n- [[x]]\n'));
  v.syllogism('1', ['x', 'y'], 'z', 'unchecked'); v.syllogism('2', ['x'], 'lost'); v.syllogism('3', ['x', 'z'], 'x');
  v.set('S/copy.md', v.files.get('S/1.md')!);
  const all = check(v.index, (l, from) => !!v.index.follow(l.target, from), quiet), of = (k: string) => all.filter((f) => f.kind === k).map((f) => f.at.name);
  assert.deepEqual(of('noSource'), ['bare', 'verse']);
  assert.deepEqual(of('scriptureNoSource'), ['verse']);
  assert.deepEqual(of('unrated'), ['verse']);
  assert.deepEqual(of('contradiction'), ['x']);
  assert.deepEqual(of('termConflict'), ['1', 'copy']);
  assert.deepEqual(of('inference'), ['1', 'copy']);
  assert.deepEqual(of('incomplete'), ['2']);
  assert.deepEqual(of('brokenLink'), ['x', '2']);
  assert.deepEqual(of('duplicateId'), ['1']);
  assert.deepEqual(of('circle'), ['x', 'z']); // x proves itself, and z and x prove each other
});
test('similar premises', () => {
  const all = ['Justification is received by faith alone.', 'Justification is received through faith, apart from all works.', 'The church is visible.'];
  const find = (q: string) => similar(q, all, (x) => x);
  assert.equal(find('justification is received by faith alone')[0]!.same, true);
  assert.deepEqual(find('justification by fai').map((x) => all.indexOf(x.item)).sort(), [0, 1]);
  assert.deepEqual(find('Baptism saves'), []);
});
test('comparing two wordings', () => {
  assert.deepEqual(diff('means all works', 'means most works'), [{ text: 'means ', kind: 'same' }, { text: 'all', kind: 'old' }, { text: 'most', kind: 'new' }, { text: ' works', kind: 'same' }]);
  assert.deepEqual(diff('', 'a'), [{ text: 'a', kind: 'new' }]);
  assert.deepEqual(diff('a', 'a'), [{ text: 'a', kind: 'same' }]);
});
