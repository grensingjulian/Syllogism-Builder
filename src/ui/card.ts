// The syllogism as a page in a book. It stands in notes.
import { supportOf, type PremiseNode, type RefNode, type SyllogismNode } from '../core/graph.ts';
import { t } from '../i18n.ts';
import { inferenceName, proofName, roleName } from '../labels.ts';
import { bar, button, quiet } from './parts.ts';

export function syllogismCard(el: HTMLElement, s: SyllogismNode, open: (n: PremiseNode | SyllogismNode) => void): void {
  const card = el.createDiv({ cls: 'syl-card' }), body = card.createDiv({ cls: 'syl-premises' });
  const statement = (at: HTMLElement, r: RefNode) => {
    const p = r.premise;
    if (p) at.createEl('button', { cls: 'syl-statement', text: p.statement, attr: { type: 'button' } }).addEventListener('click', () => open(p));
    else at.createEl('p', { cls: 'syl-statement', text: r.link.text });
  };
  for (const r of s.premises) {
    const box = body.createDiv({ cls: 'syl-line' });
    box.createDiv({ cls: 'syl-label', text: roleName(r.role) });
    statement(box, r);
    const meta = box.createDiv({ cls: 'syl-meta' });
    if (!r.premise) { meta.createSpan({ cls: 'syl-flag', text: t('note not found') }); continue; }
    bar(meta, r.premise.note.certainty);
    if (r.premise.note.proof) meta.createSpan({ text: proofName(r.premise.note.proof) });
    if (r.outdated) meta.createSpan({ cls: 'syl-flag', text: t('changed since') });
  }
  if (!s.premises.length) quiet(body, t('No premises yet'));
  const end = card.createDiv({ cls: 'syl-line syl-conclusion' });
  end.createSpan({ cls: 'syl-therefore', text: '∴', attr: { role: 'img', 'aria-label': t('Therefore') } });
  const right = end.createDiv();
  if (s.conclusion) statement(right, s.conclusion); else quiet(right, t('No conclusion yet'));
  const meta = right.createDiv({ cls: 'syl-meta' });
  meta.createSpan({ text: t('Weakest premise') });
  bar(meta, supportOf(s));
  if (s.note.inference !== 'valid') meta.createSpan({ cls: 'syl-flag', text: t('inference {0}', inferenceName(s.note.inference)) });
  if (s.conclusion && !s.conclusion.premise) meta.createSpan({ cls: 'syl-flag', text: t('note not found') });
  const foot = card.createDiv({ cls: 'syl-foot' });
  foot.createSpan({ text: t('Version {0}', s.note.version) });
  if (s.needsReview) foot.createSpan({ cls: 'syl-flag', text: t('needs review') });
  button(foot, t('Show in the map'), () => open(s));
}
