import { matches, plain } from '../core/search.ts';
import type { PremiseNode, SyllogismNode } from '../core/graph.ts';
import { t } from '../i18n.ts';
import { inferenceName, proofName } from '../labels.ts';
import { PremiseEditor } from './dialogs.ts';
import { bar, button } from './parts.ts';
import { keyOf, type SyllogismView } from './view.ts';

export function premiseRow(el: HTMLElement, p: PremiseNode, act: () => void): HTMLElement {
  const b = button(el, '', act, 'row'), meta = b.createDiv({ cls: 'syl-meta' });
  b.prepend(b.createDiv({ cls: 'syl-row-title', text: p.statement }));
  bar(meta, p.note.certainty);
  if (p.note.proof) meta.createSpan({ text: proofName(p.note.proof) });
  return b;
}
export function syllogismRow(el: HTMLElement, s: SyllogismNode, act: () => void): HTMLElement {
  const b = button(el, '', act, 'row'), title = b.createDiv({ cls: 'syl-row-title' });
  title.createSpan({ cls: 'syl-red', text: '∴ ', attr: { 'aria-hidden': 'true' } });
  title.createSpan({ text: s.conclusion?.premise?.statement ?? s.conclusion?.link.text ?? s.name });
  b.createDiv({ cls: 'syl-quiet syl-clamp', text: s.premises.map((r) => r.premise?.statement ?? r.link.text).join(' · ') || t('No premises yet') });
  const meta = b.createDiv({ cls: 'syl-meta' });
  meta.createSpan({ cls: s.note.inference === 'valid' ? '' : 'syl-flag', text: t('Inference {0}¦foot', inferenceName(s.note.inference)) });
  if (s.needsReview) meta.createSpan({ cls: 'syl-flag', text: t('needs review') });
  return b;
}

function listPage<T extends PremiseNode | SyllogismNode>(el: HTMLElement, view: SyllogismView, which: 'premises' | 'syllogisms', all: T[], text: (x: T) => string, row: (el: HTMLElement, x: T) => void, words: { search: string; none: string; add: string; act: () => void }): void {
  const head = el.createDiv({ cls: 'syl-toolbar' });
  const input = head.createEl('input', { cls: 'syl-search', attr: { type: 'search', placeholder: words.search, 'aria-label': words.search } });
  input.value = view.search[which];
  button(head, words.add, words.act, 'main');
  const status = el.createDiv({ cls: 'syl-quiet', attr: { role: 'status' } }), list = el.createDiv({ cls: 'syl-list' });
  const draw = () => {
    list.empty();
    const query = view.search[which], fits = matches(query), found = query.trim() ? all.filter((x) => fits(text(x))) : all;
    status.setText(!all.length || !query.trim() ? '' : found.length ? t('{0} of {1}', found.length, all.length) : t('Nothing found.'));
    if (!all.length) { list.createDiv({ cls: 'syl-empty', text: words.none }); return; }
    for (const x of found.slice(0, view.shown[which])) row(list, x);
    if (found.length > view.shown[which]) button(list, t('Show more'), () => { view.shown[which] += 100; draw(); });
  };
  input.addEventListener('input', () => { view.search[which] = input.value; view.shown[which] = 60; draw(); });
  draw();
}

const sorted = <T>(all: Iterable<T>, by: (x: T) => string) => [...all].map((x) => [plain(by(x)), x] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((x) => x[1]);

export function premisesPage(el: HTMLElement, view: SyllogismView): void {
  listPage(el, view, 'premises', sorted(view.plugin.store.index.graph.premises.values(), (p) => p.statement), (p) => `${p.statement} ${p.name} ${p.note.topics.join(' ')}`,
    (list, p) => premiseRow(list, p, () => view.go({ page: 'premise', id: keyOf(p) })),
    { search: t('Search premises'), none: t('Every statement you argue with is a premise. Conclusions belong here too, because they carry the next argument.'), add: t('New premise'), act: () => new PremiseEditor(view, null).open() });
}
export function syllogismsPage(el: HTMLElement, view: SyllogismView): void {
  const title = (s: SyllogismNode) => s.conclusion?.premise?.statement ?? s.name;
  listPage(el, view, 'syllogisms', sorted(view.plugin.store.index.graph.syllogisms.values(), title), (s) => [title(s), s.name, ...s.premises.map((r) => r.premise?.statement ?? r.link.text), ...s.note.topics].join(' '),
    (list, s) => syllogismRow(list, s, () => view.go({ page: 'syllogism', id: keyOf(s) })),
    { search: t('Search syllogisms'), none: t('Start with one argument: two premises and what follows from them.'), add: t('New syllogism'), act: () => view.go({ page: 'edit', id: '' }) });
}
