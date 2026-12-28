// Words for the fixed values in the notes.
import { t } from './i18n.ts';
import type { Certainty, InferenceStatus, ObjectionStatus, ProofKind } from './core/types.ts';

export const certaintyName = (c: Certainty) => t({ unrated: 'unrated', doubtful: 'doubtful', possible: 'possible', probable: 'probable', strong: 'strong', certain: 'certain' }[c]);
export const proofName = (p: ProofKind) => t({ scripture: 'explicit Scripture', inference: 'necessary inference', 'language-history': 'language and history', principle: 'first principle', opinion: 'opinion' }[p]);
export const inferenceName = (i: InferenceStatus) => t({ unchecked: 'unchecked', valid: 'valid', disputed: 'disputed' }[i]);
export const statusName = (s: ObjectionStatus) => t({ open: 'open', answered: 'answered', conceded: 'conceded' }[s]);
export const roleName = (r: string) => t({ major: 'Major', minor: 'Minor', premise: 'Premise', conclusion: 'Conclusion', contradicts: 'Contradicts' }[r] ?? 'Premise');
