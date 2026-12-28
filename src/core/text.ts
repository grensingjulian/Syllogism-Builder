// Reads the outline of a note without ever changing it. Every position is an offset into the original text.
import type { Range } from './types.ts';

export interface Line { text: string; start: number; end: number; next: number }

export function splitLines(src: string): Line[] {
  const out: Line[] = [];
  let start = 0;
  while (start < src.length) {
    const nl = src.indexOf('\n', start), next = nl < 0 ? src.length : nl + 1;
    let end = nl < 0 ? src.length : nl;
    if (end > start && src[end - 1] === '\r') end--;
    out.push({ text: src.slice(start, end), start, end, next });
    start = next;
  }
  return out;
}
export const eolOf = (src: string) => (src.includes('\r\n') ? '\r\n' : '\n');

/** Line index after the properties block, 0 when there is none. */
export function frontmatterEnd(lines: Line[]): number {
  if (lines[0]?.text.replace(/^\uFEFF/, '').trimEnd() !== '---') return 0;
  for (let i = 1; i < lines.length; i++) if (/^(---|\.\.\.)\s*$/.test(lines[i]!.text)) return i + 1;
  return 0;
}

const unquote = (v: string) => {
  const s = v.trim();
  const q = /^"((?:[^"\\]|\\.)*)"/.exec(s);
  if (q) return q[1]!.replace(/\\(.)/g, '$1');
  const a = /^'((?:[^']|'')*)'/.exec(s);
  if (a) return a[1]!.replace(/''/g, "'");
  return s.replace(/(^|\s)#.*$/, '').trim();
};

/** The small part of YAML that Obsidian's property editor writes. Anything else is ignored here and stays untouched in the note. */
export function readProperties(src: string): Record<string, string | string[]> {
  const lines = splitLines(src), end = frontmatterEnd(lines), out: Record<string, string | string[]> = {};
  let key = '';
  for (let i = 1; i < end - 1; i++) {
    const text = lines[i]!.text;
    const item = /^\s*-\s+(.*)$/.exec(text);
    if (item && key) {
      const list = out[key];
      const value = unquote(item[1]!);
      out[key] = [...(Array.isArray(list) ? list : []), ...(value ? [value] : [])];
      continue;
    }
    const pair = /^([\w-]+)\s*:(?:\s+(.*))?$/.exec(text);
    if (!pair) continue;
    key = pair[1]!.toLowerCase();
    const raw = (pair[2] ?? '').trim();
    out[key] = raw.startsWith('[') ? raw.replace(/^\[|\]\s*(#.*)?$/g, '').split(',').map(unquote).filter(Boolean) : unquote(raw);
  }
  return out;
}

export interface Heading { line: number; level: number; title: string }
export function headings(lines: Line[], from = frontmatterEnd(lines)): Heading[] {
  const out: Heading[] = [];
  let fence = '';
  for (let i = from; i < lines.length; i++) {
    const text = lines[i]!.text;
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
    if (f) {
      if (!fence) fence = f[1]!;
      else if (f[1]![0] === fence[0] && f[1]!.length >= fence.length && !f[2]!.trim()) fence = '';
      continue;
    }
    if (fence) continue;
    const h = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/.exec(text);
    if (h) out.push({ line: i, level: h[1]!.length, title: (h[2] ?? '').trim() });
  }
  return out;
}

export interface Section { name: string; level: number; heading: number; /** Lines of the content, end exclusive */ lines: Range; /** Offsets of the content */ range: Range }

const objectionField = /^\s*[-*+]\s+(type|status|source|objection|reply)\s*:/i;
/** A heading directly followed by objection fields names an objection, whatever it is called. */
export function startsObjection(lines: Line[], heading: number): boolean {
  for (let i = heading + 1; i < lines.length; i++) if (lines[i]!.text.trim()) return objectionField.test(lines[i]!.text);
  return false;
}

/**
 * Finds the known sections. If a name appears twice, the higher heading wins, then the first one: a „### Terms“ inside the notes is just a heading.
 * A section reaches to the next known section or to the next heading of its own level or above.
 */
export function sections(src: string, names: readonly string[], lines = splitLines(src)): Map<string, Section> {
  const all = headings(lines), best = new Map<string, Heading>();
  for (const h of all) {
    const name = h.title.toLowerCase().replace(/:$/, '').trim();
    if (!names.includes(name) || (name !== 'objections' && startsObjection(lines, h.line))) continue;
    const had = best.get(name);
    if (!had || h.level < had.level) best.set(name, h);
  }
  const known = new Set([...best.values()].map((h) => h.line)), out = new Map<string, Section>();
  for (const [name, h] of best) {
    const inside = (x: Heading) => x.level > h.level || (name === 'objections' && startsObjection(lines, x.line));
    const stop = all.find((x) => x.line > h.line && (known.has(x.line) || !inside(x)))?.line ?? lines.length;
    const from = lines[h.line]!.next, to = stop < lines.length ? lines[stop]!.start : src.length;
    out.set(name, { name, level: h.level, heading: h.line, lines: [h.line + 1, stop], range: [from, to] });
  }
  return out;
}
export const contentOf = (src: string, s: Section | undefined) => (s ? src.slice(...s.range).trim().replace(/\r\n/g, '\n') : '');
/** All white space counts as one space: used for comparing and for showing a statement in one line. */
export const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
