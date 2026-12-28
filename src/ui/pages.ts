// One premise, one syllogism.
import { INFERENCES, CERTAINTIES, PROOFS, type ProofKind } from '../core/types.ts';
import type { PremiseNode, SyllogismNode } from '../core/graph.ts';
import { t } from '../i18n.ts';
import { certaintyName, inferenceName, proofName } from '../labels.ts';
import { against, cardDetails, objectionList, supportLine, syllogismCard } from './card.ts';
import { HistoryDialog, PremiseEditor, ReviewDialog } from './dialogs.ts';
import { premiseRow, syllogismRow } from './lists.ts';
import { bar, button, prose, quiet, section, select } from './parts.ts';
import { keyOf, type SyllogismView } from './view.ts';

const gone = (el: HTMLElement, view: SyllogismView) => { view.backLine(el); quiet(el, t('This note no longer exists.')); };
const set = (view: SyllogismView, path: string, name: string, value: string) => view.plugin.run(view.plugin.store.properties(path, (p) => { p[name] = value; }));

export function inferenceSelect(el: HTMLElement, view: SyllogismView, s: SyllogismNode): void {
  select(el, t('Inference'), INFERENCES.map((i) => [i, inferenceName(i)] as const), s.note.inference, (v) => set(view, s.path, 'inference', v));
}

export function premisePage(el: HTMLElement, view: SyllogismView, id: string): void {
  const p = view.premise(id), { app, plugin } = view, g = plugin.store.index.graph;
  if (!p) return gone(el, view);
  view.backLine(el);
  el.createEl('h2', { cls: 'syl-thesis', text: p.statement });
  const now = el.createDiv({ cls: 'syl-meta' });
  bar(now, p.note.certainty);
  if (p.note.proof) now.createSpan({ text: proofName(p.note.proof) });
  now.createSpan({ text: t('Version {0}', p.note.version) });
  supportLine(el, g, p);

  const act = el.createDiv({ cls: 'syl-actions' });
  if (g.provenBy.has(p.path) || g.usedIn.has(p.path)) button(act, t('Show chain'), () => view.go({ page: 'chain', id: keyOf(p), filter: g.provenBy.has(p.path) ? 'proof' : 'all' }), 'main');
  button(act, t('Open note'), () => plugin.run(plugin.openNote(p.path, view.leaf)));
  button(act, t('Edit'), () => new PremiseEditor(view, p).open());
  if (p.note.id) button(act, t('History'), () => new HistoryDialog(view, p).open());

  const rate = el.createDiv({ cls: 'syl-pair' });
  select(rate, t('Certainty'), CERTAINTIES.map((c) => [c, certaintyName(c)] as const), p.note.certainty, (v) => set(view, p.path, 'certainty', v));
  select(rate, t('Proof type'), [...(p.note.proof ? [] : [['', t('not set')] as const]), ...PROOFS.map((x) => [x, proofName(x)] as const)], (p.note.proof ?? '') as ProofKind | '', (v) => { if (v) set(view, p.path, 'proof', v); });

  if (p.note.terms.length) { const s = section(el, t('Terms')); for (const x of p.note.terms) prose(s.createDiv({ cls: 'syl-row' }), app, `*${x.name}:* ${x.definition}`, p.path, view.parts); }
  const sources = section(el, t('Sources'));
  for (const x of p.note.sources) prose(sources.createDiv({ cls: 'syl-row' }), app, x, p.path, view.parts);
  if (!p.note.sources.length) quiet(sources, p.note.proof === 'principle' ? t('First principle, not proven further.') : t('No source given.'));
  if (p.note.contradicts.length) {
    const s = section(el, t('Contradicts'));
    for (const l of p.note.contradicts) { const o = g.premises.get(plugin.store.index.follow(l.target, p.path) ?? ''); if (o) premiseRow(s, o, () => view.go({ page: 'premise', id: keyOf(o) })); else quiet(s, l.text); }
  }
  if (p.note.objections.length) objectionList(section(el, t('Objections'), p.note.objections.length), app, view.parts, p.note.objections.map((o) => ({ o, path: p.path, against: against(o, 'premise') })));
  const list = (title: string, all: SyllogismNode[]) => { if (all.length) { const s = section(el, title, all.length); for (const x of all) syllogismRow(s, x, () => view.go({ page: 'syllogism', id: keyOf(x) })); } };
  const proofs = g.provenBy.get(p.path) ?? [];
  list(t('Proven by'), proofs);
  if (!proofs.length) quiet(section(el, t('Proven by')), t('No proof yet.'));
  button(el, proofs.length ? t('Add another proof') : t('Add a proof'), () => view.go({ page: 'edit', id: '', conclusion: keyOf(p) }));
  list(t('Used in'), g.usedIn.get(p.path) ?? []);
  if (p.note.notes) prose(section(el, t('Notes')), app, p.note.notes, p.path, view.parts);
}

export function cardActions(el: HTMLElement, view: SyllogismView, s: SyllogismNode, chain: PremiseNode | null): void {
  const { plugin } = view, act = el.createDiv({ cls: 'syl-actions' });
  if (s.needsReview) button(act, t('Review'), () => new ReviewDialog(view, s).open(), 'main');
  if (chain) button(act, t('Show chain'), () => view.go({ page: 'chain', id: keyOf(chain), filter: 'proof' }), s.needsReview ? 'text' : 'main');
  button(act, t('Open note'), () => plugin.run(plugin.openNote(s.path, view.leaf)));
  button(act, t('Edit'), () => view.go({ page: 'edit', id: keyOf(s) }));
  if (s.note.id) button(act, t('History'), () => new HistoryDialog(view, s).open());
}
export function syllogismPage(el: HTMLElement, view: SyllogismView, id: string): void {
  const s = view.syllogism(id);
  if (!s) return gone(el, view);
  view.backLine(el);
  const { graph } = view.plugin.store.index;
  syllogismCard(el, s, { graph, open: (p) => view.go(p) });
  cardActions(el, view, s, s.conclusion?.premise ?? null);
  inferenceSelect(el.createDiv({ cls: 'syl-pair' }), view, s);
  cardDetails(el, view.app, view.parts, s);
}

