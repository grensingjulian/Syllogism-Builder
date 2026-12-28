import assert from 'node:assert/strict';
import test from 'node:test';
import type { Branch } from '../src/core/chain.ts';
import { arrange, diagram, items } from '../src/core/diagram.ts';
import type { SyllogismNode } from '../src/core/graph.ts';

/** Only the shape matters here: a list of proofs, each a list of premises */
type Shape = Shape[][];
const branch = (s: Shape): Branch => ({ premise: null, ref: null, stop: null, proofs: s.map((premises, i) => ({ syllogism: {} as SyllogismNode, number: i + 1, premises: premises.map(branch) })) });
const draw = (s: Shape, limit = 1000) => {
  const root = diagram(branch(s), limit), all = items(root);
  all.forEach((x, i) => { x.width = x.kind === 'proof' ? 44 : 170; x.height = 60 + (i * 37) % 90; });
  return { root, all, size: arrange(root, 14, 22) };
};
const chain = (n: number): Shape => (n ? [[[], chain(n - 1)]] : []);

test('nothing overlaps, everything lies inside, and each proof stands in the middle below its conclusion', () => {
  for (const shape of [[], chain(1), chain(6), [[chain(3), chain(2)], [[], [], chain(4)]], [[[], [[[], [[[], []]]]]], [[]]]] as Shape[]) {
    const { all, size } = draw(shape);
    for (const [i, a] of all.entries()) {
      assert.ok(a.x - a.width / 2 >= -0.01 && a.x + a.width / 2 <= size.width + 0.01 && a.y >= 0 && a.y + a.height <= size.height + 0.01);
      for (const b of all.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 + 13.9 || a.y + a.height < b.y || b.y + b.height < a.y);
      if (a.children.length) assert.ok(Math.abs((a.children[0]!.x + a.children.at(-1)!.x) / 2 - a.x) < 0.01);
    }
  }
});
test('two premises fit next to each other on a narrow phone', () => assert.ok(draw(chain(1)).size.width <= 358));
test('a very long proof is cut off visibly instead of growing without end', () => {
  const { all } = draw(chain(900), 100);
  assert.ok(all.length < 170);
  assert.equal(all.filter((x) => x.kind === 'premise' && x.more).length, 1);
});
