import { tree, type Branch } from './chain.ts';
import { support, supportOf, type Graph, type PremiseNode, type SyllogismNode } from './graph.ts';
import { withoutLinks } from './parse.ts';
import { t } from '../i18n.ts';
import { certaintyName, inferenceName, proofName, roleName, statusName } from '../labels.ts';
import type { Objection } from './types.ts';

const quote = (s: string) => withoutLinks(s).split('\n').map((l) => l.trim()).filter(Boolean).join(' ');
/** A long text under a list item stays part of it. */
const indent = (s: string, by: string) => s.split('\n').join(`\n${by}`);

function objections(all: Objection[], by: string): string[] {
  return all.map((o) => {
    const head = [o.type === 'distinguishes' ? t('Distinguishes') : t('Denies'), statusName(o.status), quote(o.source)].filter(Boolean).join(', ');
    return `${by}- **${t('Objection')}${o.title ? `: ${o.title}` : ''}** (${head})${o.objection ? `. ${quote(o.objection)}` : ''}${o.reply ? `\n${by}  - **${t('Reply')}:** ${quote(o.reply)}` : ''}`;
  });
}

/** The full proof as one note: thesis first, every syllogism once, afterwards only a reference to its number. */
export function exportProof(g: Graph, thesis: string): string {
  const root = tree(g, thesis);
  if (!root?.premise) return '';
  const numbers = new Map<string, number[]>(), detailed = new Set<string>(), order: { number: number; syllogism: SyllogismNode; premises: Branch[] }[] = [];
  const stack = [root];
  for (let b = stack.pop(); b; b = stack.pop()) for (const p of b.proofs) {
    if (b.premise) numbers.set(b.premise.path, [...(numbers.get(b.premise.path) ?? []), p.number]);
    order.push(p);
    stack.push(...p.premises);
  }
  order.sort((a, b) => a.number - b.number);
  const rating = (p: PremiseNode) => [certaintyName(p.note.certainty), p.note.proof ? proofName(p.note.proof) : ''].filter(Boolean).join(', ');
  const details = (p: PremiseNode, by: string): string[] => {
    if (detailed.has(p.path)) return [];
    detailed.add(p.path);
    return [
      ...p.note.terms.map((x) => `${by}- **${t('Term')}:** ${x.name}: ${quote(x.definition)}`),
      ...(p.note.sources.length ? [`${by}- **${t('Sources')}:** ${p.note.sources.map(quote).join('; ')}`] : []),
      ...objections(p.note.objections, by),
    ];
  };
  const see = (b: Branch) => {
    const n = b.premise ? numbers.get(b.premise.path) : undefined;
    if (!n) return '';
    const where = n.join(', ');
    return ` → ${b.stop === 'circle' ? t('Circle: leads back to {0}', where) : b.stop === 'repeat' ? t('proven in {0}, see there', where) : t('proven in {0}', where)}`;
  };
  const best = support(g, thesis), out = [`# ${root.premise.statement}`, ''];
  out.push(`- **${t('Certainty')}:** ${rating(root.premise)}`);
  if (best) out.push(`- **${t('Support')}:** ${best.level ? certaintyName(best.level) : t('unknown')}`);
  out.push(...details(root.premise, ''), '');
  if (!order.length) out.push(t('No proof yet.'), '');
  for (const { number, syllogism: s, premises } of order) {
    out.push(`## ${number}. ${s.conclusion?.premise?.statement ?? s.name}`, '');
    for (const b of premises) {
      const name = roleName(b.ref!.role);
      if (!b.premise) { out.push(`- **${name}:** ${b.ref!.link.text} (${t('note not found')})`); continue; }
      out.push(`- **${name}:** ${b.premise.statement} *(${rating(b.premise)})*${see(b)}`, ...details(b.premise, '  '));
    }
    const level = supportOf(s);
    out.push('', `**∴ ${s.conclusion?.premise?.statement ?? s.conclusion?.link.text ?? t('No conclusion')}**`, '');
    out.push(`- **${t('Inference')}:** ${inferenceName(s.note.inference)}${s.note.reasoning ? `. ${indent(withoutLinks(s.note.reasoning), '  ')}` : ''}`);
    out.push(`- **${t('Support')}:** ${level ? certaintyName(level) : t('unknown')}`, ...objections(s.note.objections, ''), '');
  }
  return `${out.join('\n').trimEnd()}\n`;
}
