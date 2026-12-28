export const CERTAINTIES = ['unrated', 'doubtful', 'possible', 'probable', 'strong', 'certain'] as const;
export type Certainty = (typeof CERTAINTIES)[number];
export const PROOFS = ['scripture', 'inference', 'language-history', 'principle', 'opinion'] as const;
export type ProofKind = (typeof PROOFS)[number];
export const INFERENCES = ['unchecked', 'valid', 'disputed'] as const;
export type InferenceStatus = (typeof INFERENCES)[number];
export type Role = 'major' | 'minor' | 'premise';
export type ObjectionType = 'denies' | 'distinguishes';
export type ObjectionStatus = 'open' | 'answered' | 'conceded';

/** Offsets into the note text, end exclusive. */
export type Range = [number, number];

export interface Link {
  /** Target as written, without alias and heading. Empty when the line has text but no link. */
  target: string;
  /** What a reader sees. */
  text: string;
  /** Recorded version, null when none is written. */
  version: number | null;
  range: Range;
  /** The „ (v1)“ after the link, or the empty spot where it belongs. */
  versionRange: Range;
}
export interface Ref extends Link { role: Role }
export interface Term { name: string; definition: string }
export interface Objection { title: string; type: ObjectionType; status: ObjectionStatus; source: string; objection: string; reply: string }

interface Common { id: string | null; version: number; topics: string[]; objections: Objection[]; notes: string }
export interface Premise extends Common {
  kind: 'premise';
  certainty: Certainty;
  /** null when the property is missing or unknown */
  proof: ProofKind | null;
  statement: string;
  /** The section as written; what counts for the version. */
  termsText: string;
  terms: Term[];
  sources: string[];
  contradicts: Link[];
}
export interface Syllogism extends Common {
  kind: 'syllogism';
  inference: InferenceStatus;
  premises: Ref[];
  conclusion: Link | null;
  reasoning: string;
}
export type Note = Premise | Syllogism;
