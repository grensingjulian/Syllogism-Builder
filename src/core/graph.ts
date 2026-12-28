import { baseName, parseNote } from './parse.ts';
import { oneLine } from './text.ts';
import { CERTAINTIES, type Certainty, type Link, type Note, type Premise, type Role, type Syllogism } from './types.ts';
import { withoutLinks } from './parse.ts';
import { fingerprint, type HistoryFile, type Snapshot } from './version.ts';

export interface PremiseNode { path: string; name: string; note: Premise; /** Statement in one line, or the file name when there is none */ statement: string }
export interface RefNode { role: Role | 'conclusion'; link: Link; premise: PremiseNode | null; /** The linked premise has moved on */ outdated: boolean }
export interface SyllogismNode { path: string; name: string; note: Syllogism; premises: RefNode[]; conclusion: RefNode | null; needsReview: boolean }
export interface Graph {
  premises: Map<string, PremiseNode>;
  syllogisms: Map<string, SyllogismNode>;
  /** Several notes for one ID mean that a file was copied. */
  byId: Map<string, (PremiseNode | SyllogismNode)[]>;
  provenBy: Map<string, SyllogismNode[]>;
  usedIn: Map<string, SyllogismNode[]>;
}
/** Path of the note a link leads to. */
export type Resolve = (target: string, from: string) => string | null;

const push = <T>(m: Map<string, T[]>, key: string, value: T) => { const l = m.get(key); if (!l) m.set(key, [value]); else if (!l.includes(value)) l.push(value); };
export const byName = (a: { name: string; path: string }, b: { name: string; path: string }) => a.name.localeCompare(b.name, undefined, { numeric: true }) || a.path.localeCompare(b.path);

export function buildGraph(notes: Map<string, Note>, resolve: Resolve): Graph {
  const g: Graph = { premises: new Map(), syllogisms: new Map(), byId: new Map(), provenBy: new Map(), usedIn: new Map() };
  for (const [path, note] of notes) {
    if (note.kind !== 'premise') continue;
    const name = baseName(path), node = { path, name, note, statement: oneLine(withoutLinks(note.statement)) || name };
    g.premises.set(path, node);
    if (note.id) push(g.byId, note.id, node);
  }
  const all: SyllogismNode[] = [];
  for (const [path, note] of notes) {
    if (note.kind !== 'syllogism') continue;
    const ref = (link: Link, role: RefNode['role']): RefNode => {
      const premise = (link.target && g.premises.get(resolve(link.target, path) ?? '')) || null;
      return { role, link, premise, outdated: !!premise && link.version !== null && premise.note.version > link.version };
    };
    const premises = note.premises.map((r) => ref(r, r.role)), conclusion = note.conclusion && ref(note.conclusion, 'conclusion');
    all.push({ path, name: baseName(path), note, premises, conclusion, needsReview: premises.some((r) => r.outdated) || !!conclusion?.outdated });
  }
  // Sorted once, so that „Proof 1 of 2“ is the same on every device.
  for (const s of all.sort(byName)) {
    g.syllogisms.set(s.path, s);
    if (s.note.id) push(g.byId, s.note.id, s);
    if (s.conclusion?.premise) push(g.provenBy, s.conclusion.premise.path, s);
    for (const r of s.premises) if (r.premise) push(g.usedIn, r.premise.path, s);
  }
  return g;
}

/** Everything read from the notes. It can be thrown away and rebuilt at any time. */
export class NoteIndex {
  readonly notes = new Map<string, Note>();
  private files = new Map<string, HistoryFile>();
  private saved: Map<string, HistoryFile[]> | null = null;
  private cached: Graph | null = null;
  private resolve: Resolve;
  constructor(resolve: Resolve) { this.resolve = resolve; }

  /** True when the note counts, or counted until now. */
  set(path: string, text: string): boolean {
    const note = parseNote(text), had = this.notes.has(path);
    if (note) this.notes.set(path, note); else this.notes.delete(path);
    if (note || had) this.cached = null;
    return !!note || had;
  }
  setHistory(h: HistoryFile): void { this.files.set(h.path, h); this.saved = null; }
  delete(path: string): boolean {
    if (this.files.delete(path)) { this.saved = null; return true; }
    this.cached = null;
    return this.notes.delete(path);
  }
  rename(from: string, to: string): void {
    const note = this.notes.get(from);
    this.notes.delete(from);
    if (note) this.notes.set(to, note);
    this.cached = null;
  }
  /** Links may lead elsewhere, for example because a note was created. */
  forgetLinks(): void { this.cached = null; }
  follow(target: string, from: string): string | null { return target ? this.resolve(target, from) : null; }
  get graph(): Graph { return (this.cached ??= buildGraph(this.notes, this.resolve)); }

  /** All saved versions of a note, oldest first, including copies made by a sync service. */
  historyOf(id: string): HistoryFile[] {
    if (!this.saved) {
      this.saved = new Map();
      for (const h of this.files.values()) push(this.saved, h.id, h);
      for (const l of this.saved.values()) l.sort((a, b) => a.version - b.version || Number(a.copy) - Number(b.copy));
    }
    return this.saved.get(id) ?? [];
  }
  savedVersion(id: string, version: number): HistoryFile | undefined { return this.historyOf(id).find((h) => h.version === version && !h.copy); }
  clear(): void { this.notes.clear(); this.files.clear(); this.saved = this.cached = null; }
}

/** From the index, without reading the file. */
export function snapshotOf(n: PremiseNode | SyllogismNode): Snapshot {
  const common = { id: n.note.id, version: n.note.version, name: n.name };
  if ('statement' in n) return { ...common, kind: 'premise', statement: withoutLinks(n.note.statement), terms: withoutLinks(n.note.termsText) };
  return { ...common, kind: 'syllogism', refs: [...n.premises, ...(n.conclusion ? [n.conclusion] : [])].map((r) => ({ role: r.role, id: r.premise?.note.id ?? null, name: r.premise?.name ?? r.link.text, version: r.link.version })) };
}
/** The note says something else than the saved text of the same version. */
export function differsFromHistory(n: PremiseNode | SyllogismNode, h: HistoryFile | undefined): boolean {
  if (!h?.accepted.length) return false;
  const print = fingerprint(snapshotOf(n));
  return print !== null && !h.accepted.includes(print);
}

// ---------- Support ----------

export const rank = (c: Certainty) => CERTAINTIES.indexOf(c);
/** level null: unknown */
export interface Support { level: Certainty | null; proof: SyllogismNode }

/** As strong as the weakest premise. */
export function supportOf(s: SyllogismNode): Certainty | null {
  if (!s.premises.length || s.premises.some((r) => !r.premise || r.premise.note.certainty === 'unrated')) return null;
  return s.premises.map((r) => r.premise!.note.certainty).reduce((a, b) => (rank(b) < rank(a) ? b : a));
}
/** The best of several proofs. Between equals, the one whose inference is settled. null: there is no proof. */
export function support(g: Graph, premise: string): Support | null {
  const score = (x: Support) => (x.level ? rank(x.level) * 2 : 0) + (x.proof.note.inference === 'valid' ? 1 : 0);
  return (g.provenBy.get(premise) ?? []).map((proof): Support => ({ level: supportOf(proof), proof })).reduce<Support | null>((best, x) => (!best || score(x) > score(best) ? x : best), null);
}
/** Only for „necessary inference“: otherwise the rating may rest on the premise's own source. */
export function overrated(g: Graph, p: PremiseNode): Support | null {
  if (p.note.proof !== 'inference') return null;
  const s = support(g, p.path);
  return s?.level && rank(p.note.certainty) > rank(s.level) ? s : null;
}

// ---------- Circles ----------

/** Premise paths from a premise back to itself: each is proven with the help of the next. */
export interface Circle { premises: PremiseNode[]; proofs: SyllogismNode[] }

function strongGroups(nodes: string[], next: (n: string) => string[]): string[][] {
  // Tarjan's algorithm without recursion, so that long chains cannot overflow the stack.
  const at = new Map<string, number>(), low = new Map<string, number>(), on = new Set<string>(), stack: string[] = [], out: string[][] = [];
  for (const root of nodes) {
    if (at.has(root)) continue;
    const work: { n: string; to: string[]; i: number }[] = [];
    const enter = (n: string) => { at.set(n, at.size); low.set(n, at.get(n)!); stack.push(n); on.add(n); work.push({ n, to: next(n), i: 0 }); };
    enter(root);
    while (work.length) {
      const w = work[work.length - 1]!, m = w.to[w.i++];
      if (m !== undefined) {
        if (!at.has(m)) enter(m);
        else if (on.has(m)) low.set(w.n, Math.min(low.get(w.n)!, at.get(m)!));
        continue;
      }
      work.pop();
      const up = work[work.length - 1];
      if (up) low.set(up.n, Math.min(low.get(up.n)!, low.get(w.n)!));
      if (low.get(w.n) === at.get(w.n)) {
        const group: string[] = [];
        for (let m; (m = stack.pop()!); ) { on.delete(m); group.push(m); if (m === w.n) break; }
        out.push(group);
      }
    }
  }
  return out;
}

/** The shortest circle through every premise that proves itself, each circle once. */
export function circles(g: Graph): Circle[] {
  const steps = (p: string) => (g.provenBy.get(p) ?? []).flatMap((proof) => proof.premises.flatMap((r) => (r.premise ? [{ to: r.premise.path, proof }] : [])));
  const out: Circle[] = [], seen = new Set<string>();
  for (const group of strongGroups([...g.provenBy.keys()], (n) => steps(n).map((s) => s.to))) {
    const inside = new Set(group), covered = new Set<string>();
    for (const start of group.sort()) {
      if (covered.has(start)) continue;
      const from = new Map<string, { back: string; proof: SyllogismNode }>(), queue = [start];
      search: for (let i = 0; i < queue.length; i++) for (const s of steps(queue[i]!)) {
        if (!inside.has(s.to) || from.has(s.to)) continue;
        from.set(s.to, { back: queue[i]!, proof: s.proof });
        if (s.to === start) break search;
        queue.push(s.to);
      }
      if (!from.has(start)) continue; // stands alone
      const premises: PremiseNode[] = [], proofs: SyllogismNode[] = [];
      let p = start;
      do { const f = from.get(p)!; premises.unshift(g.premises.get(f.back)!); proofs.unshift(f.proof); p = f.back; } while (p !== start);
      premises.forEach((x) => covered.add(x.path));
      const key = [...proofs.map((x) => x.path)].sort().join('\n');
      if (!seen.has(key)) { seen.add(key); out.push({ premises, proofs }); }
    }
  }
  return out.sort((a, b) => byName(a.premises[0]!, b.premises[0]!));
}
