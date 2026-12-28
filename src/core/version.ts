// What counts for a version, and what the history keeps of it.
import { parseNote, withoutLinks } from './parse.ts';
import { oneLine, readProperties, sections, contentOf, splitLines } from './text.ts';
import type { Role } from './types.ts';

export interface SnapshotRef { role: Role | 'conclusion'; id: string | null; name: string; version: number | null }
interface Common { id: string | null; version: number; name: string }
export type Snapshot = Common & ({ kind: 'premise'; statement: string; terms: string } | { kind: 'syllogism'; refs: SnapshotRef[] });

/** Finds the note behind a link. */
export type Lookup = (target: string) => { id: string | null; name: string; version: number } | null;

export function snapshot(src: string, name: string, lookup: Lookup): Snapshot | null {
  const n = parseNote(src);
  if (!n) return null;
  const common = { id: n.id, version: n.version, name };
  if (n.kind === 'premise') return { ...common, kind: 'premise', statement: withoutLinks(n.statement), terms: withoutLinks(n.termsText) };
  const refs = [...n.premises, ...(n.conclusion ? [{ ...n.conclusion, role: 'conclusion' as const }] : [])].map((r): SnapshotRef => {
    const to = r.target ? lookup(r.target) : null;
    return { role: r.role, id: to?.id ?? null, name: to?.name ?? r.text, version: r.version };
  });
  return { ...common, kind: 'syllogism', refs };
}

const termLines = (s: string) => s.split('\n').map((l) => oneLine(l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''))).filter(Boolean).join('\n');
const nfc = (s: string) => s.normalize('NFC');
const wording = (s: Snapshot & { kind: 'premise' }) => nfc(`${oneLine(s.statement)}\n\n${termLines(s.terms)}`);

/** Same reference? A link that broke is recognised by its name, and a version that was never written down says nothing. */
const sameRef = (a: SnapshotRef, b: SnapshotRef) => a.role === b.role && (a.id && b.id ? a.id === b.id : a.name === b.name) && (a.version === null || b.version === null || a.version === b.version);

/** True when nothing changed that would raise the version. */
export function sameContent(a: Snapshot, b: Snapshot): boolean {
  if (a.kind === 'premise') return b.kind === 'premise' && wording(a) === wording(b);
  if (b.kind !== 'syllogism' || a.refs.length !== b.refs.length) return false;
  const left = [...b.refs]; // the order of the premises does not matter
  return a.refs.every((r) => { const i = left.findIndex((x) => sameRef(r, x)); if (i >= 0) left.splice(i, 1); return i >= 0; });
}

/** Short hash (cyrb53), so that a changed note is noticed without opening its history file. Not for security. */
export function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/** null when a link is broken: then nothing certain can be said. */
export function fingerprint(s: Snapshot): string | null {
  if (s.kind === 'premise') return hash(wording(s));
  if (s.refs.some((r) => !r.id)) return null;
  return hash(s.refs.map((r) => `${r.role}:${r.id}@${r.version ?? '?'}`).sort().join('\n'));
}

// ---------- History files ----------

const title = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const refText = (r: SnapshotRef) => `${r.name} (${[r.id ?? 'no ID', r.version ? `v${r.version}` : ''].filter(Boolean).join(', ')})`;

/** Links are plain text here, so that old versions stay out of the graph and the backlinks. */
export function historyText(s: Snapshot, saved: string): string {
  const print = fingerprint(s);
  const body = s.kind === 'premise'
    ? `## Statement\n${s.statement}\n\n## Terms\n${s.terms ? `${s.terms}\n` : ''}`
    : `## Premises\n${s.refs.filter((r) => r.role !== 'conclusion').map((r) => `- ${title(r.role)}: ${refText(r)}\n`).join('')}\n## Conclusion\n${s.refs.filter((r) => r.role === 'conclusion').map((r) => `- ${refText(r)}\n`).join('')}`;
  return `---\ntype: history\nof: ${s.id}\nkind: ${s.kind}\nversion: ${s.version}\nname: ${JSON.stringify(s.name)}\nsaved: ${saved}\n${print ? `fingerprint: "${print}"\n` : ''}---\n\n${body}`;
}
export function readHistory(src: string): (Snapshot & { saved: string }) | null {
  const p = readProperties(src), get = (k: string) => String(p[k] ?? '');
  if (get('type') !== 'history') return null;
  const common = { id: get('of'), version: Number(get('version')) || 1, name: get('name'), saved: get('saved') };
  if (get('kind') === 'premise') {
    const s = sections(src, ['statement', 'terms']);
    return { ...common, kind: 'premise', statement: contentOf(src, s.get('statement')), terms: contentOf(src, s.get('terms')) };
  }
  const s = sections(src, ['premises', 'conclusion']), lines = splitLines(src), refs: SnapshotRef[] = [];
  for (const name of ['premises', 'conclusion']) for (const { text } of lines.slice(...(s.get(name)?.lines ?? [0, 0]))) {
    const m = /^- (?:(Major|Minor|Premise): )?(.*) \((no ID|[^\s(),]+)(?:, v(\d+))?\)\s*$/.exec(text);
    if (m) refs.push({ role: name === 'conclusion' ? 'conclusion' : ((m[1] ?? 'premise').toLowerCase() as Role), name: m[2]!, id: m[3] === 'no ID' ? null : m[3]!, version: m[4] ? Number(m[4]) : null });
  }
  return { ...common, kind: 'syllogism', refs };
}

/** What the index knows of a history file. */
export interface HistoryFile { path: string; id: string; version: number; /** The file name is not the plain one: a copy made by a sync service */ copy: boolean; accepted: string[] }
export function historyFile(path: string, folder: string, properties: { fingerprint?: unknown; accepted?: unknown } | null | undefined): HistoryFile | null {
  if (!path.startsWith(`${folder}/`)) return null;
  const m = /^([^/]+)\/v(\d+)(.*)\.md$/i.exec(path.slice(folder.length + 1));
  if (!m) return null;
  const more = properties?.accepted;
  return { path, id: m[1]!, version: Number(m[2]), copy: m[3] !== '', accepted: [properties?.fingerprint, ...(Array.isArray(more) ? more : [more])].filter((x) => typeof x === 'string' || typeof x === 'number').map(String) };
}

// ---------- Editing on this device ----------

/** An edit of the wording that is still going on. Kept on this device, so it survives the phone closing the app. */
export interface EditSession { baseline: Snapshot; /** Number already written into the note while the app was in the background */ raised: number | null }
export type Outcome =
  | { do: 'nothing' }
  /** Somebody else changed the number in the meantime. */
  | { do: 'leave' }
  | { do: 'raise'; from: Snapshot; version: number }
  | { do: 'revert'; version: number };

/** Decides once an edit is over (or paused). Calling it again never raises a second time. */
export function settle(s: EditSession, now: Snapshot): Outcome {
  if (now.version !== (s.raised ?? s.baseline.version)) return { do: 'leave' };
  if (!sameContent(s.baseline, now)) return { do: 'raise', from: s.baseline, version: s.baseline.version + 1 };
  return s.raised === null ? { do: 'nothing' } : { do: 'revert', version: s.baseline.version };
}
