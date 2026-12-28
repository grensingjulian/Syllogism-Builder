// Where everything stands in the drawing of a proof: the thesis on top, each proof below what it proves.
import type { Branch } from './chain.ts';
import type { SyllogismNode } from './graph.ts';

interface Placed { width: number; height: number; /** Centre */ x: number; /** Upper edge */ y: number; children: Item[] }
export interface PremiseItem extends Placed { kind: 'premise'; branch: Branch; /** Its proof is left out because the drawing would get too large */ more: boolean }
export interface ProofItem extends Placed { kind: 'proof'; syllogism: SyllogismNode; number: number; of: number }
export type Item = PremiseItem | ProofItem;

/** From the top, level by level, until about `limit` premises are in it. */
export function diagram(root: Branch, limit: number): PremiseItem {
  const premise = (branch: Branch): PremiseItem => ({ kind: 'premise', branch, more: false, width: 0, height: 0, x: 0, y: 0, children: [] });
  const top = premise(root), todo = [top];
  let count = 1;
  for (let i = 0; i < todo.length; i++) {
    const at = todo[i]!, proofs = at.branch.proofs;
    if (proofs.length && count >= limit) { at.more = true; continue; }
    proofs.forEach((p, n) => {
      const children = p.premises.map(premise);
      at.children.push({ kind: 'proof', syllogism: p.syllogism, number: n + 1, of: proofs.length, width: 0, height: 0, x: 0, y: 0, children });
      todo.push(...children);
      count += children.length;
    });
  }
  return top;
}
/** In reading order: a statement, its proof, the premises of that proof. */
export function items(root: Item): Item[] {
  const out: Item[] = [], todo = [root];
  for (let x = todo.pop(); x; x = todo.pop()) { out.push(x); todo.push(...[...x.children].reverse()); }
  return out;
}

/** Sets x and y of every item from its width and height. Branches move together as closely as they can without touching. */
export function arrange(root: Item, gapX: number, gapY: number): { width: number; height: number } {
  const all = items(root), rows: number[] = [];
  /** Per item: how far its branch reaches to the left and right on each level, seen from its own centre */
  const reach = new Map<Item, { left: number[]; right: number[] }>(), shift = new Map<Item, number>();
  for (const x of [...all].reverse()) {
    const left = [-x.width / 2], right = [x.width / 2], at: number[] = [], edge: number[] = [];
    for (const c of x.children) {
      const r = reach.get(c)!;
      const pos = Math.max(at.length ? -Infinity : 0, ...r.left.slice(0, edge.length).map((l, d) => edge[d]! + gapX - l));
      at.push(pos);
      r.right.forEach((e, d) => { edge[d] = pos + e; });
    }
    const middle = at.length ? (at[0]! + at[at.length - 1]!) / 2 : 0;
    x.children.forEach((c, i) => {
      const r = reach.get(c)!, by = at[i]! - middle;
      shift.set(c, by);
      r.left.forEach((l, d) => { left[d + 1] = Math.min(left[d + 1] ?? Infinity, by + l); });
      r.right.forEach((e, d) => { right[d + 1] = Math.max(right[d + 1] ?? -Infinity, by + e); });
      reach.delete(c);
    });
    reach.set(x, { left, right });
  }
  const { left, right } = reach.get(root)!, start = Math.min(...left), level = new Map<Item, number>([[root, 0]]);
  root.x = -start;
  for (const x of all) {
    const d = level.get(x)!;
    rows[d] = Math.max(rows[d] ?? 0, x.height);
    for (const c of x.children) { level.set(c, d + 1); c.x = x.x + shift.get(c)!; }
  }
  const tops: number[] = [];
  rows.reduce((y, h, d) => ((tops[d] = y), y + h + gapY), 0);
  for (const x of all) x.y = tops[level.get(x)!]!;
  return { width: Math.max(...right) - start, height: tops[tops.length - 1]! + rows[rows.length - 1]! };
}
