import { NoteIndex } from '../src/core/graph.ts';
import { baseName } from '../src/core/parse.ts';
import { newPremise, newSyllogism, type NewPremise } from '../src/core/write.ts';
import type { InferenceStatus } from '../src/core/types.ts';

export const PREMISE = `---
type: premise
id: p-7f3k2a
version: 2
certainty: probable
proof: language-history
topics:
  - justification
---

## Statement
"Works of the law" in Romans 3:28 means all works, not only ceremonies.

## Terms
- works of the law: everything the law of Moses commands

## Sources
- Rom 4:4-5
- Rom 7:7

## Contradicts
- [[Works of the law are only boundary markers]]

## Objections
### New Perspective on Paul
- Type: denies
- Status: open
- Source:
- Objection: The phrase mainly targets markers such as circumcision and food laws.
- Reply:

## Notes
`;
export const SYLLOGISM = `---
type: syllogism
id: s-3m8q1z
version: 1
inference: valid
topics:
  - justification
---

\`\`\`syllogism
this
\`\`\`

## Premises
- Major: [[What faith receives apart from works is received by faith alone]] (v1)
- Minor: [[Justification is received through faith apart from works]] (v1)

## Conclusion
- [[Justification is received by faith alone]] (v1)

## Inference
Why the conclusion follows from the premises.

## Objections

## Notes
`;

/** A vault in memory. Links resolve by name, like in Obsidian. */
export function vault() {
  const files = new Map<string, string>();
  const index = new NoteIndex((target) => [...files.keys()].find((p) => baseName(p) === baseName(target)) ?? null);
  const set = (path: string, text: string) => { files.set(path, text); index.set(path, text); };
  return {
    files, index, set,
    premise: (name: string, p: Partial<NewPremise> = {}) => { set(`P/${name}.md`, newPremise({ id: `p-${name}`, statement: `${name}.`, certainty: 'probable', ...p })); return `P/${name}.md`; },
    syllogism: (name: string, premises: string[], conclusion: string, inference: InferenceStatus = 'valid') => {
      set(`S/${name}.md`, newSyllogism({ id: `s-${name}`, premises: premises.map((target, i) => ({ role: i === 0 ? 'major' : i === 1 ? 'minor' : 'premise', target, version: 1 })), conclusion: { target: conclusion, version: 1 }, inference }));
      return `S/${name}.md`;
    },
  };
}
