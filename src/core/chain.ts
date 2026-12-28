// Ways through a proof. A proof may lead back to itself, so every walk remembers where it has been.
import type { Graph, PremiseNode, RefNode, SyllogismNode } from './graph.ts';

/** What was picked at one step. Missing values mean: the first possibility. */
export interface Choice { proof?: number; /** Path of the premise whose proof comes next */ next?: string }
export interface Step {
  conclusion: PremiseNode;
  proofs: SyllogismNode[];
  proof: number;
  syllogism: SyllogismNode;
  /** The premise that the next step proves */
  next: PremiseNode | null;
}
/** Number of the step a premise leads back to, or -1. */
export const leadsBack = (steps: Step[], step: number, r: RefNode) => (r.premise ? steps.slice(0, step + 1).findIndex((s) => s.conclusion.path === r.premise!.path) : -1);
export const isProven = (g: Graph, r: RefNode) => !!r.premise && g.provenBy.has(r.premise.path);

/** One path from the thesis down to a premise without a proof. */
export function walk(g: Graph, thesis: string, choices: readonly Choice[]): Step[] {
  const out: Step[] = [], seen = new Set<string>();
  let here = g.premises.get(thesis) ?? null;
  while (here && !seen.has(here.path)) {
    const proofs = g.provenBy.get(here.path);
    if (!proofs?.length) break;
    seen.add(here.path);
    const c = choices[out.length] ?? {}, proof = Math.min(Math.max(c.proof ?? 0, 0), proofs.length - 1), syllogism = proofs[proof]!;
    const open = syllogism.premises.flatMap((r) => (isProven(g, r) && !seen.has(r.premise!.path) ? [r.premise!] : []));
    const next: PremiseNode | null = open.find((p) => p.path === c.next) ?? open[0] ?? null;
    out.push({ conclusion: here, proofs, proof, syllogism, next });
    here = next;
  }
  return out;
}
/** A different pick at one step. What came after it no longer applies. */
export const choose = (choices: readonly Choice[], step: number, c: Choice): Choice[] => [...Array.from({ length: step }, (_, i) => choices[i] ?? {}), c];

/** Every syllogism that uses the premise or proves it. */
export function neighbours(g: Graph, premise: string): SyllogismNode[] {
  return [...new Set([...(g.provenBy.get(premise) ?? []), ...(g.usedIn.get(premise) ?? [])])];
}

/** Syllogisms at or below this premise that wait for a review. */
export function reviewBelow(g: Graph, premise: string): SyllogismNode[] {
  const seen = new Set([premise]), found = new Set<SyllogismNode>(), todo = [premise];
  for (let p = todo.pop(); p !== undefined; p = todo.pop()) for (const s of g.provenBy.get(p) ?? []) {
    if (s.needsReview) found.add(s);
    for (const r of s.premises) if (r.premise && !seen.has(r.premise.path)) { seen.add(r.premise.path); todo.push(r.premise.path); }
  }
  return [...found];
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
