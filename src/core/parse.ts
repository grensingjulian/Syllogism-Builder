import { CERTAINTIES, INFERENCES, PROOFS, type Certainty, type InferenceStatus, type Link, type Note, type Objection, type ProofKind, type Ref, type Role, type Term } from './types.ts';
import { contentOf, headings, readProperties, sections, splitLines, startsObjection, type Line, type Section } from './text.ts';

export const PREMISE_SECTIONS = ['statement', 'terms', 'sources', 'contradicts', 'objections', 'notes'] as const;
export const SYLLOGISM_SECTIONS = ['premises', 'conclusion', 'inference', 'objections', 'notes'] as const;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? '';
const pick = <T extends string>(all: readonly T[], v: string): T | null => all.find((x) => x === v.toLowerCase()) ?? null;

const LINK = /!?\[\[([^\[\]]+?)\]\]|\[([^\[\]]*)\]\((<[^<>]+>|[^()\s]+)\)/;
export const baseName = (path: string) => path.replace(/\.md$/i, '').split('/').pop() ?? '';

function decode(s: string) { try { return decodeURIComponent(s); } catch { return s; } }

/** First link in a piece of text. `offset` is where the text starts in the note. */
export function readLink(text: string, offset: number): Link | null {
  const m = LINK.exec(text);
  if (!m) return null;
  let target: string, shown: string;
  if (m[1] !== undefined) {
    const [t, ...alias] = m[1].split('|');
    target = t!; shown = alias.join('|').trim();
  } else {
    if (/^<?[a-z][a-z0-9+.-]*:/i.test(m[3]!)) return null; // a web address
    target = decode(m[3]!.replace(/^<|>$/g, '')); shown = m[2]!.trim();
  }
  target = target.split('#')[0]!.replace(/\\$/, '').trim();
  const end = m.index + m[0].length, v = /^\s*\(v(\d+)\)/i.exec(text.slice(end));
  return { target, text: shown || baseName(target), version: v ? Number(v[1]) : null, range: [offset + m.index, offset + end], versionRange: [offset + end, offset + end + (v?.[0].length ?? 0)] };
}

const ITEM = /^(\s*(?:[-*+]|\d+[.)])\s+)(.*)$/;
/** Reads „[[Note]] (v1)“, or plain text where a link should be. */
function linkOrText(text: string, offset: number): Link | null {
  const link = readLink(text, offset);
  if (link) return link;
  const plain = text.trim();
  if (!plain) return null;
  const at = offset + text.indexOf(plain), end = at + plain.length;
  return { target: '', text: plain, version: null, range: [at, end], versionRange: [end, end] };
}

function readRefs(lines: Line[], s: Section | undefined): Ref[] {
  if (!s) return [];
  const out: Ref[] = [];
  for (const line of lines.slice(...s.lines)) {
    const item = ITEM.exec(line.text), head = item?.[1]!.length ?? 0, body = item ? item[2]! : line.text;
    const role = /^\s*[*_]*(major|minor|premise)[*_]*\s*:[*_]*/i.exec(body);
    // Without a role, only a line with a link is a premise. Other text is a remark and stays one.
    if (!role && !readLink(body, 0)) continue;
    const skip = role?.[0].length ?? 0;
    const link = linkOrText(body.slice(skip), line.start + head + skip);
    if (link) out.push({ ...link, role: (role?.[1]!.toLowerCase() ?? 'premise') as Role });
  }
  return out;
}
function readConclusion(lines: Line[], s: Section | undefined): Link | null {
  if (!s) return null;
  let text: Link | null = null;
  for (const line of lines.slice(...s.lines)) {
    const head = ITEM.exec(line.text)?.[1]!.length ?? 0, found = linkOrText(line.text.slice(head), line.start + head);
    if (found?.target) return found;
    text ??= found;
  }
  return text;
}
function readLinks(lines: Line[], s: Section | undefined): Link[] {
  if (!s) return [];
  return lines.slice(...s.lines).flatMap((line) => {
    const out: Link[] = [];
    let at = 0;
    for (let l = readLink(line.text, line.start); l; l = readLink(line.text.slice(at), line.start + at)) { out.push(l); at = l.range[1] - line.start; }
    return out;
  });
}

/** List items or plain lines. An indented line continues the one before. */
function readItems(lines: Line[], s: Section | undefined): string[] {
  if (!s) return [];
  const out: string[] = [];
  for (const { text } of lines.slice(...s.lines)) {
    if (!text.trim()) continue;
    const item = ITEM.exec(text);
    if (item && !item[2]!.trim()) continue;
    if (!item && /^\s/.test(text) && out.length) out[out.length - 1] += ` ${text.trim()}`;
    else out.push((item ? item[2]! : text).trim());
  }
  return out;
}
const readTerms = (items: string[]): Term[] => items.flatMap((x) => {
  const at = x.indexOf(':');
  if (at < 0) return [];
  const name = x.slice(0, at).replace(/[*_]/g, '').trim();
  return name ? [{ name, definition: x.slice(at + 1).replace(/^[*_]+/, '').trim() }] : [];
});

export const OBJECTION_FIELD = /^\s*[-*+]\s+[*_]*(type|status|source|objection|reply)[*_]*\s*:[*_]*\s*(.*)$/i;
function readObjection(title: string, lines: Line[]): Objection {
  const f: Record<string, string[]> = {};
  let key = 'objection';
  for (const { text } of lines) {
    const m = OBJECTION_FIELD.exec(text);
    if (m) { key = m[1]!.toLowerCase(); (f[key] ??= []).push(m[2]!); } else (f[key] ??= []).push(text.trim());
  }
  const get = (k: string) => (f[k] ?? []).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, type: pick(['denies', 'distinguishes'], get('type')) ?? 'denies', status: pick(['open', 'answered', 'conceded'], get('status')) ?? 'open', source: get('source'), objection: get('objection'), reply: get('reply') };
}
/** Which lines belong to which objection. heading null: written straight below „Objections“ without a title */
export function objectionLines(lines: Line[], s: Section): { heading: { line: number; level: number; title: string } | null; from: number; to: number }[] {
  const [from, to] = s.lines, inside = headings(lines, 0).filter((h) => h.line >= from && h.line < to);
  const starts = inside.filter((h) => h.level <= inside[0]!.level || startsObjection(lines, h.line)), first = starts[0]?.line ?? to;
  const out = starts.map((h, i) => ({ heading: h as { line: number; level: number; title: string } | null, from: h.line + 1, to: starts[i + 1]?.line ?? to }));
  if (lines.slice(from, first).some((l) => /^\s*[-*+]\s+[*_]*(objection|type|status)[*_]*\s*:/i.test(l.text))) out.unshift({ heading: null, from, to: first });
  return out;
}
const readObjections = (lines: Line[], s: Section | undefined): Objection[] => (s ? objectionLines(lines, s).map((o) => readObjection(o.heading?.title ?? '', lines.slice(o.from, o.to))) : []);

/** Reads a note. Returns null for anything that is neither a premise nor a syllogism. */
export function parseNote(src: string): Note | null {
  const p = readProperties(src), type = one(p['type']).toLowerCase();
  if (type !== 'premise' && type !== 'syllogism') return null;
  const version = Number.parseInt(one(p['version']), 10), topics = p['topics'];
  const lines = splitLines(src), s = sections(src, type === 'premise' ? PREMISE_SECTIONS : SYLLOGISM_SECTIONS, lines);
  const common = {
    id: one(p['id']) || null, version: version > 0 ? version : 1, topics: Array.isArray(topics) ? topics : topics ? [topics] : [],
    objections: readObjections(lines, s.get('objections')), notes: contentOf(src, s.get('notes')),
  };
  if (type === 'syllogism') return {
    ...common, kind: 'syllogism', inference: pick<InferenceStatus>(INFERENCES, one(p['inference'])) ?? 'unchecked',
    premises: readRefs(lines, s.get('premises')), conclusion: readConclusion(lines, s.get('conclusion')), reasoning: contentOf(src, s.get('inference')),
  };
  return {
    ...common, kind: 'premise', certainty: pick<Certainty>(CERTAINTIES, one(p['certainty'])) ?? 'unrated', proof: pick<ProofKind>(PROOFS, one(p['proof'])),
    statement: contentOf(src, s.get('statement')), termsText: contentOf(src, s.get('terms')), terms: readTerms(readItems(lines, s.get('terms'))),
    sources: readItems(lines, s.get('sources')), contradicts: readLinks(lines, s.get('contradicts')),
  };
}

/** Links become the text a reader sees. */
export const withoutLinks = (s: string) => {
  let out = '', rest = s;
  for (let l = readLink(rest, 0); l; l = readLink(rest, 0)) { out += rest.slice(0, l.range[0]) + l.text; rest = rest.slice(l.range[1]); }
  return out + rest;
};
