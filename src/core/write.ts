// Changes one section and leaves every other character of the note alone.
import { parseNote, PREMISE_SECTIONS, SYLLOGISM_SECTIONS } from './parse.ts';
import { eolOf, sections, splitLines } from './text.ts';
import type { Certainty, InferenceStatus, Link, ProofKind, Range, Role } from './types.ts';

type SectionName = (typeof PREMISE_SECTIONS)[number] | (typeof SYLLOGISM_SECTIONS)[number];
const title = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function replaceSection(src: string, name: SectionName, body: string): string {
  const note = parseNote(src);
  if (!note) return src;
  const names: readonly string[] = note.kind === 'premise' ? PREMISE_SECTIONS : SYLLOGISM_SECTIONS;
  const eol = eolOf(src), all = sections(src, names), here = all.get(name), text = body.trim().replace(/\r?\n/g, eol);
  if (here) {
    const old = src.slice(...here.range), core = old.trim();
    if (core.replace(/\r\n/g, '\n') === text.replace(/\r\n/g, '\n')) return src;
    if (core) {
      const at = here.range[0] + old.indexOf(core);
      return src.slice(0, at) + text + src.slice(at + core.length);
    }
    // The heading may be the last line and lack its line break.
    const before = src.slice(0, here.range[0]);
    return `${before}${/\n$/.test(before) ? '' : eol}${text}${eol}${here.range[1] < src.length ? eol : ''}${src.slice(here.range[1])}`;
  }
  if (!text) return src;
  // A missing section goes before the next known one that exists, otherwise to the end.
  const next = names.slice(names.indexOf(name) + 1).flatMap((n) => all.get(n) ?? []).sort((a, b) => a.heading - b.heading)[0];
  const at = next ? splitLines(src)[next.heading]!.start : src.length, level = '#'.repeat(next?.level ?? [...all.values()][0]?.level ?? 2);
  const before = src.slice(0, at), gap = !before || /\n\r?\n$/.test(before) ? '' : /\n$/.test(before) ? eol : eol + eol;
  return `${before}${gap}${level} ${title(name)}${eol}${text}${eol}${next ? eol : ''}${src.slice(at)}`;
}

const splice = (src: string, edits: { range: Range; text: string }[]) =>
  edits.sort((a, b) => b.range[0] - a.range[0]).reduce((s, e) => s.slice(0, e.range[0]) + e.text + s.slice(e.range[1]), src);

/** `next` gets every premise link and the conclusion and says what should stand there instead. null leaves it as it is. */
export function updateLinks(src: string, next: (link: Link, role: Role | 'conclusion') => { target?: string; version?: number } | null): string {
  const note = parseNote(src);
  if (note?.kind !== 'syllogism') return src;
  const all: [Link, Role | 'conclusion'][] = note.premises.map((r) => [r, r.role]);
  if (note.conclusion) all.push([note.conclusion, 'conclusion']);
  return splice(src, all.flatMap(([link, role]) => {
    const n = next(link, role), out: { range: Range; text: string }[] = [];
    if (n?.version !== undefined && n.version !== link.version) out.push({ range: link.versionRange, text: ` (v${n.version})` });
    if (n?.target !== undefined) out.push({ range: link.range, text: `[[${n.target}]]` });
    return out;
  }));
}

export interface NewRef { role: Role; target: string; version: number }
const refLine = (r: NewRef) => `- ${title(r.role)}: [[${r.target}]] (v${r.version})`;

export const conclusionLine = (c: { target: string; version: number }) => `- [[${c.target}]] (v${c.version})`;

/** Remarks between the premises stay. A premise that is still there keeps its line as it was written. */
export function replacePremises(src: string, refs: NewRef[], sameTarget: (written: string, target: string) => boolean): string {
  const note = parseNote(src);
  if (note?.kind !== 'syllogism') return src;
  const s = sections(src, SYLLOGISM_SECTIONS).get('premises');
  if (!s || !note.premises.length) return replaceSection(src, 'premises', [refs.map(refLine).join('\n'), s ? src.slice(...s.range).trim() : ''].filter(Boolean).join('\n'));
  const lines = splitLines(src), lineOf = (r: Link) => lines.findIndex((l) => r.range[0] >= l.start && r.range[0] <= l.end);
  const old = note.premises.map((r) => ({ r, line: lineOf(r) })), drop = new Set(old.map((o) => o.line));
  const written = refs.map((n) => {
    const o = old.find((x) => x.r.role === n.role && x.r.version === n.version && x.r.target && sameTarget(x.r.target, n.target));
    return o ? lines[o.line]!.text : refLine(n);
  });
  const out: string[] = [];
  for (let i = s.lines[0]; i < s.lines[1]; i++) {
    if (i === old[0]!.line) out.push(...written);
    if (!drop.has(i)) out.push(lines[i]!.text);
  }
  return replaceSection(src, 'premises', out.join('\n'));
}

// ---------- New notes ----------

const yaml = (s: string) => (/^[\p{L}\p{N}][\p{L}\p{N} _/-]*$/u.test(s) && !/^(true|false|null|yes|no|on|off|~|[\d.]+)$/i.test(s) ? s : JSON.stringify(s));
const list = (name: string, items: string[]) => (items.length ? `${name}:\n${items.map((x) => `  - ${yaml(x)}\n`).join('')}` : `${name}: []\n`);
const section = (name: string, body: string) => `## ${name}\n${body.trim() ? `${body.trim()}\n` : ''}`;

export interface NewPremise { id: string; statement: string; terms?: string; sources?: string; certainty?: Certainty; proof?: ProofKind | null; topics?: string[] }
export const newPremise = (p: NewPremise) => `---
type: premise
id: ${p.id}
version: 1
certainty: ${p.certainty ?? 'unrated'}
${p.proof ? `proof: ${p.proof}` : 'proof:'}
${list('topics', p.topics ?? [])}---

${[section('Statement', p.statement), section('Terms', p.terms ?? ''), section('Sources', p.sources ?? ''), section('Contradicts', ''), section('Objections', ''), section('Notes', '')].join('\n')}`;

export interface NewSyllogism { id: string; premises: NewRef[]; conclusion: { target: string; version: number } | null; inference?: InferenceStatus; reasoning?: string; topics?: string[] }
export const newSyllogism = (s: NewSyllogism) => `---
type: syllogism
id: ${s.id}
version: 1
inference: ${s.inference ?? 'unchecked'}
${list('topics', s.topics ?? [])}---

\`\`\`syllogism
this
\`\`\`

${[section('Premises', s.premises.map(refLine).join('\n')), section('Conclusion', s.conclusion ? conclusionLine(s.conclusion) : ''), section('Inference', s.reasoning ?? ''), section('Objections', ''), section('Notes', '')].join('\n')}`;
