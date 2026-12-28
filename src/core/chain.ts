// Ways through a proof. A proof may lead back to itself, so every walk remembers where it has been.
import type { Graph, PremiseNode, RefNode, SyllogismNode } from './graph.ts';

export const isProven = (g: Graph, premise: PremiseNode | null) => !!premise && g.provenBy.has(premise.path);

/** Upwards from a statement to what is finally shown with its help. The statement itself when nothing uses it. */
export function thesisOf(g: Graph, premise: string): string {
  const seen = new Set([premise]);
  for (let at = premise; ; ) {
    const next = (g.usedIn.get(at) ?? []).flatMap((s) => (s.conclusion?.premise && !seen.has(s.conclusion.premise.path) ? [s.conclusion.premise.path] : []))[0];
    if (next === undefined) return at;
    seen.add(next);
    at = next;
  }
}
/** Paths of everything a proof consists of: the statement, every proof below it and their premises. */
export function within(g: Graph, premise: string): Set<string> {
  const seen = new Set([premise]), todo = [premise];
  for (let p = todo.pop(); p !== undefined; p = todo.pop()) for (const s of g.provenBy.get(p) ?? []) {
    seen.add(s.path);
    for (const r of s.premises) if (r.premise && !seen.has(r.premise.path)) { seen.add(r.premise.path); todo.push(r.premise.path); }
  }
  return seen;
}

export interface Branch {
  premise: PremiseNode | null;
  /** The premise as it is used above, null for the thesis */
  ref: RefNode | null;
  proofs: { syllogism: SyllogismNode; number: number; premises: Branch[] }[];
  /** circle: one of the premises above. repeat: its proof is already shown elsewhere. */
  stop: 'circle' | 'repeat' | null;
}
/** The whole proof as a tree. Each premise is opened out once, so shared branches cannot multiply. */
export function tree(g: Graph, thesis: string): Branch | null {
  const root = g.premises.get(thesis);
  if (!root) return null;
  const shown = new Set<string>();
  let count = 0;
  const open = (premise: PremiseNode | null, ref: RefNode | null, above: ReadonlySet<string>): { branch: Branch; fill: () => (() => void)[] } => {
    const branch: Branch = { premise, ref, proofs: [], stop: null };
    return { branch, fill: () => {
      const proofs = premise ? g.provenBy.get(premise.path) ?? [] : [];
      if (!premise || !proofs.length) return [];
      if (above.has(premise.path) || shown.has(premise.path)) { branch.stop = above.has(premise.path) ? 'circle' : 'repeat'; return []; }
      shown.add(premise.path);
      const path = new Set(above).add(premise.path);
      return proofs.map((syllogism) => () => {
        const p: Branch['proofs'][number] = { syllogism, number: ++count, premises: [] };
        branch.proofs.push(p);
        const inner = syllogism.premises.map((r) => open(r.premise, r, path));
        p.premises = inner.map((x) => x.branch);
        run(inner.map((x) => x.fill));
      });
    } };
  };
  // Depth first with a list of its own, because a chain may be longer than the call stack.
  const stack: (() => void)[] = [];
  function run(fills: (() => (() => void)[])[]) {
    for (const fill of [...fills].reverse()) stack.push(() => { for (const f of fill().reverse()) stack.push(f); });
  }
  const top = open(root, null, new Set());
  run([top.fill]);
  for (let f = stack.pop(); f; f = stack.pop()) f();
  return top.branch;
}
