import { circles, differsFromHistory, overrated, rank, type Circle, type Graph, type NoteIndex, type PremiseNode, type SyllogismNode } from './graph.ts';
import { baseName } from './parse.ts';
import { oneLine } from './text.ts';
import { plain } from './search.ts';
import type { Certainty, Link, Objection } from './types.ts';

/** In the order in which they are listed. */
export const FINDINGS = ['needsReview', 'openObjection', 'circle', 'contradiction', 'overrated', 'inference', 'termConflict', 'noSource', 'scriptureNoSource', 'unrated', 'incomplete', 'brokenLink', 'duplicateId', 'missingId', 'versionConflict', 'changedElsewhere'] as const;
export type Kind = (typeof FINDINGS)[number];
export type Finding =
  | { kind: 'noSource' | 'scriptureNoSource' | 'unrated' | 'missingId'; at: PremiseNode | SyllogismNode }
  | { kind: 'openObjection'; at: PremiseNode | SyllogismNode; objection: Objection }
  | { kind: 'needsReview' | 'inference'; at: SyllogismNode }
  | { kind: 'incomplete'; at: SyllogismNode; premises: boolean; conclusion: boolean }
  | { kind: 'overrated'; at: PremiseNode; level: Certainty }
  | { kind: 'circle'; at: PremiseNode; circle: Circle }
  | { kind: 'termConflict'; at: SyllogismNode; term: string; uses: { premise: PremiseNode; definition: string }[] }
  | { kind: 'contradiction'; at: PremiseNode; other: PremiseNode }
  | { kind: 'brokenLink'; at: PremiseNode | SyllogismNode; link: Link; role: string }
  | { kind: 'duplicateId'; at: PremiseNode | SyllogismNode; all: (PremiseNode | SyllogismNode)[] }
  /** copy: path of a second file for the same version, made by a sync service */
  | { kind: 'versionConflict'; at: PremiseNode | SyllogismNode; copy: string | null }
  | { kind: 'changedElsewhere'; at: PremiseNode | SyllogismNode };

export interface DeviceState {
  /** Being edited right now: the note is ahead of its history, and that is fine. */
  editing(path: string): boolean;
  /** A new version met a different saved text under its number. */
  conflict(id: string, version: number): boolean;
}

export function termConflicts(s: SyllogismNode): { term: string; uses: { premise: PremiseNode; definition: string }[] }[] {
  const all = new Map<string, { term: string; uses: { premise: PremiseNode; definition: string }[] }>();
  for (const p of new Set([...s.premises, s.conclusion].flatMap((r) => r?.premise ?? []))) for (const t of p.note.terms) {
    if (!t.definition) continue;
    const k = plain(t.name) || t.name, e = all.get(k) ?? { term: t.name, uses: [] };
    e.uses.push({ premise: p, definition: t.definition });
    all.set(k, e);
  }
  const same = (d: string) => oneLine(d).toLowerCase().replace(/[.;,]+$/, '');
  return [...all.values()].filter((e) => new Set(e.uses.map((u) => same(u.definition))).size > 1);
}

export function check(index: NoteIndex, resolves: (link: Link, from: string) => boolean, device: DeviceState): Finding[] {
  const g: Graph = index.graph, out: Finding[] = [];
  const premises = [...g.premises.values()].sort((a, b) => a.statement.localeCompare(b.statement)), syllogisms = [...g.syllogisms.values()];
  const pairs = new Set<string>();
  for (const at of premises) {
    const n = at.note;
    if (!n.sources.length && !g.provenBy.has(at.path) && n.proof !== 'principle') out.push({ kind: 'noSource', at });
    if (n.proof === 'scripture' && !n.sources.length) out.push({ kind: 'scriptureNoSource', at });
    if (n.certainty === 'unrated') out.push({ kind: 'unrated', at });
    const s = overrated(g, at);
    if (s) out.push({ kind: 'overrated', at, level: s.level! });
    for (const link of n.contradicts) {
      if (!resolves(link, at.path)) out.push({ kind: 'brokenLink', at, link, role: 'contradicts' });
      const other = g.premises.get(index.follow(link.target, at.path) ?? '');
      if (!other || other === at || rank(n.certainty) < rank('probable') || rank(other.note.certainty) < rank('probable')) continue;
      const key = [at.path, other.path].sort().join('\n');
      if (!pairs.has(key)) { pairs.add(key); out.push({ kind: 'contradiction', at, other }); }
    }
  }
  for (const at of syllogisms) {
    if (at.needsReview) out.push({ kind: 'needsReview', at });
    if (at.note.inference !== 'valid') out.push({ kind: 'inference', at });
    const few = at.premises.length < 2, none = !at.conclusion;
    if (few || none) out.push({ kind: 'incomplete', at, premises: few, conclusion: none });
    for (const t of termConflicts(at)) out.push({ kind: 'termConflict', at, ...t });
    for (const r of [...at.premises, ...(at.conclusion ? [at.conclusion] : [])]) if (!r.premise) out.push({ kind: 'brokenLink', at, link: r.link, role: r.role });
  }
  for (const at of [...premises, ...syllogisms]) {
    for (const objection of at.note.objections) if (objection.status === 'open') out.push({ kind: 'openObjection', at, objection });
    const { id, version } = at.note;
    if (!id) { out.push({ kind: 'missingId', at }); continue; }
    const twins = g.byId.get(id)!;
    if (twins.length > 1) { if (twins[0] === at) out.push({ kind: 'duplicateId', at, all: twins }); continue; }
    for (const h of index.historyOf(id)) if (h.copy) out.push({ kind: 'versionConflict', at, copy: h.path });
    if (device.editing(at.path) || !differsFromHistory(at, index.savedVersion(id, version))) continue;
    out.push(device.conflict(id, version) ? { kind: 'versionConflict', at, copy: null } : { kind: 'changedElsewhere', at });
  }
  for (const circle of circles(g)) out.push({ kind: 'circle', at: circle.premises[0]!, circle });
  return out.map((f, i) => ({ f, i })).sort((a, b) => FINDINGS.indexOf(a.f.kind) - FINDINGS.indexOf(b.f.kind) || a.i - b.i).map((x) => x.f);
}

/** From the last saved version: which ID did a link with this name have? */
export function lostId(refs: { role: string; id: string | null; name: string }[], role: string, link: Link): string | null {
  const names = refs.filter((r) => r.id && (r.name === link.text || r.name === baseName(link.target)));
  return (names.find((r) => r.role === role) ?? names[0])?.id ?? null;
}
