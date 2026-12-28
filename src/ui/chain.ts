import { choose, isProven, leadsBack, neighbours, reviewBelow, tree, walk, type Branch, type Step } from '../core/chain.ts';
import type { PremiseNode, SyllogismNode } from '../core/graph.ts';
import { t } from '../i18n.ts';
import { roleName } from '../labels.ts';
import { cardDetails, syllogismCard } from './card.ts';
import { drawing } from './diagram.ts';
import { exportNote, PickPremise, ReviewDialog } from './dialogs.ts';
import { bar, button, iconButton, quiet } from './parts.ts';
import { cardActions } from './pages.ts';
import { keyOf, type Place, type SyllogismView } from './view.ts';

type Chain = Place & { page: 'chain' };
export interface Strip { move(by: number): void }

export function chainPage(el: HTMLElement, view: SyllogismView, place: Chain): void {
  const g = view.plugin.store.index.graph, p = view.premise(place.id), pick = () => new PickPremise(view, (x) => view.go({ page: 'chain', id: keyOf(x), filter: g.provenBy.has(x.path) ? 'proof' : 'all', mode: place.mode })).open();
  if (!p) {
    const box = el.createDiv({ cls: 'syl-empty' });
    box.createEl('p', { text: t('Choose a premise to see what proves it and where it is used.') });
    button(box, t('Choose a premise'), pick, 'main');
    return;
  }
  const filter = place.filter ?? 'proof', mode = filter === 'proof' ? place.mode ?? 'diagram' : 'strip';
  const head = el.createDiv({ cls: 'syl-chain-head' }), top = head.createDiv({ cls: 'syl-chain-thesis' }), title = button(top, '', pick, 'row');
  title.setAttribute('aria-label', t('Premise: {0}. Choose another', p.statement));
  title.createDiv({ cls: 'syl-row-title syl-clamp', text: p.statement });
  const tools = head.createDiv({ cls: 'syl-chain-tools' });
  const choice = (name: string, options: [string, boolean, Place][]) => {
    const d = tools.createDiv({ cls: 'syl-switch', attr: { role: 'group', 'aria-label': name } });
    for (const [text, on, to] of options) button(d, text, () => view.go(to)).setAttribute('aria-pressed', String(on));
  };
  const base = { page: 'chain', id: place.id } as const;
  choice(t('Filter'), [[t('Full proof'), filter === 'proof', { ...base, filter: 'proof', mode: place.mode }], [t('All with it'), filter === 'all', { ...base, filter: 'all', mode: place.mode }]]);
  if (filter === 'proof') choice(t('Display'), [[t('Diagram'), mode === 'diagram', { ...place, mode: 'diagram' }], [t('Cards'), mode === 'strip', { ...place, mode: 'strip' }], [t('Outline'), mode === 'outline', { ...place, mode: 'outline' }]]);
  if (filter === 'proof' && g.provenBy.has(p.path)) iconButton(top, 'share', t('Export as note'), () => view.plugin.run(exportNote(view, p)));
  const waiting = filter === 'proof' ? reviewBelow(g, p.path) : neighbours(g, p.path).filter((s) => s.needsReview);
  if (waiting.length) button(head, waiting.length === 1 ? t('1 syllogism needs review') : t('{0} syllogisms need review', waiting.length), () => new ReviewDialog(view, waiting[0]!).open()).addClass('syl-warning');

  if (mode === 'outline') return outline(el.createDiv({ cls: 'syl-outline' }), view, p);
  if (mode === 'diagram' && g.provenBy.has(p.path)) return drawing(el, view, p);
  const steps = filter === 'proof' ? walk(g, p.path, place.choices ?? []) : [], cards = filter === 'proof' ? steps.map((s) => s.syllogism) : neighbours(g, p.path);
  if (!cards.length) {
    const box = el.createDiv({ cls: 'syl-empty' });
    box.createEl('p', { text: filter === 'proof' ? t('This premise has no proof yet.') : t('No syllogism uses this premise yet.') });
    button(box, t('Add a proof'), () => view.go({ page: 'edit', id: '', conclusion: keyOf(p) }), 'main');
    return;
  }
  strip(el, view, place, p, cards, steps);
}

function strip(el: HTMLElement, view: SyllogismView, place: Chain, thesis: PremiseNode, cards: SyllogismNode[], steps: Step[]): void {
  const g = view.plugin.store.index.graph, proof = steps.length > 0;
  const row = el.createDiv({ cls: `syl-strip${proof ? ' is-proof' : ''}`, attr: { tabindex: '0', role: 'group', 'aria-label': proof ? t('Full proof') : t('All with it'), 'data-ignore-swipe': 'true' } });
  // Obsidian listens further up for swipes that open its side panels. They must not learn of those meant for the cards.
  for (const e of ['touchstart', 'touchmove', 'touchend']) row.addEventListener(e, (x) => x.stopPropagation(), { passive: true });
  let at = Math.min(place.step ?? 0, cards.length - 1);

  const slides = cards.map((_, i) => row.createEl('article', { cls: 'syl-slide', attr: { 'aria-label': proof ? t('Step {0} of {1}', i + 1, cards.length) : t('Syllogism {0} of {1}', i + 1, cards.length) } }));
  // Cards are drawn when they come near, so that a chain may have hundreds of steps.
  const empty = new Set(slides.keys());
  const fill = (i: number) => {
    const slide = slides[i], s = cards[i], step = steps[i];
    if (!slide || !s || !empty.delete(i)) return;
    const top = slide.createDiv({ cls: 'syl-slide-top' });
    if (step) {
      const used = steps[i - 1]?.syllogism.premises.find((r) => r.premise === step.conclusion);
      top.createSpan({ text: used ? t(used.role === 'major' ? 'Proves the major premise of step {0}' : used.role === 'minor' ? 'Proves the minor premise of step {0}' : 'Proves a premise of step {0}', i) : t('Proves the thesis') });
      if (step.proofs.length > 1) {
        const n = step.proofs.length, turn = (by: number) => view.adjust({ ...place, step: i, choices: choose(place.choices ?? [], i, { proof: (step.proof + by + n) % n }) });
        const d = top.createDiv({ cls: 'syl-proofs' });
        iconButton(d, 'chevron-left', t('Previous proof'), () => turn(-1));
        d.createSpan({ text: t('Proof {0} of {1}', step.proof + 1, n) });
        iconButton(d, 'chevron-right', t('Next proof'), () => turn(1));
      }
    } else top.createSpan({ text: s.conclusion?.premise === thesis ? t('Proves this premise') : t('Uses this premise') });
    syllogismCard(slide, s, step ? { graph: g, open: (p) => view.go(p), follow: {
      chosen: step.next, back: (r) => leadsBack(steps, i, r),
      act: (r) => {
        const back = leadsBack(steps, i, r);
        if (back >= 0) return show(back);
        if (step.next === r.premise) return show(i + 1);
        view.adjust({ ...place, step: i, choices: choose(place.choices ?? [], i, { proof: step.proof, next: r.premise!.path }) });
        view.strip?.move(1);
      },
    } } : { graph: g, open: (p) => view.go(p) });
    cardActions(slide, view, s, proof || s.conclusion?.premise === thesis ? null : s.conclusion?.premise ?? null);
    cardDetails(slide, view.app, view.parts, s);
  };
  for (let i = at - 1; i < at + 3; i++) fill(i);
  const near = new IntersectionObserver((seen) => { for (const x of seen) if (x.isIntersecting) { near.unobserve(x.target); fill(slides.indexOf(x.target as HTMLElement)); } }, { root: row, rootMargin: '0px 150%' });
  for (const i of empty) near.observe(slides[i]!);
  view.parts.register(() => near.disconnect());

  const foot = el.createDiv({ cls: 'syl-position' }), prev = iconButton(foot, 'chevron-left', t('Previous'), () => show(at - 1)), where = foot.createSpan({ attr: { role: 'status' } }), next = iconButton(foot, 'chevron-right', t('Next'), () => show(at + 1));
  const label = () => {
    where.setText(proof ? t('Step {0} of {1}', at + 1, cards.length) : t('Syllogism {0} of {1}', at + 1, cards.length));
    prev.disabled = at === 0;
    next.disabled = at === cards.length - 1;
  };
  const left = (i: number) => slides[i]!.offsetLeft - slides[0]!.offsetLeft;
  const show = (i: number, jump = false) => {
    if (!slides[i]) return;
    const still = jump || row.win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollTo({ left: left(i), behavior: still ? 'instant' : 'smooth' });
  };
  let frame = 0;
  row.addEventListener('scroll', () => {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      const end = row.scrollLeft + row.clientWidth >= row.scrollWidth - 2;
      // On a wide screen the last cards never reach the left edge, so the end of the strip counts as the last one.
      const now = end && row.scrollLeft > 0 ? slides.length - 1 : slides.reduce((best, _, i) => (Math.abs(left(i) - row.scrollLeft) < Math.abs(left(best) - row.scrollLeft) ? i : best), 0);
      if (now === at) return;
      at = now;
      label();
      if (view.place.page === 'chain') view.adjust({ ...view.place, step: at }, false);
    });
  });
  label();
  view.strip = { move: (by) => show(at + by) };
  show(at, true);
}

/** Beyond this depth, branches are drawn when they are opened: enough for reading, and no limit for long chains. */
const DEEP = 8;
function outline(el: HTMLElement, view: SyllogismView, p: PremiseNode): void {
  const g = view.plugin.store.index.graph, root = tree(g, p.path);
  if (!root) return;
  const premise = (at: HTMLElement, b: Branch) => {
    const d = at.createDiv({ cls: 'syl-node' });
    if (b.ref) d.createDiv({ cls: 'syl-label', text: roleName(b.ref.role) });
    if (!b.premise) { d.createDiv({ cls: 'syl-row-title', text: b.ref?.link.text ?? '' }); d.createSpan({ cls: 'syl-flag', text: t('note not found') }); return; }
    const to = b.premise;
    d.createEl('button', { cls: 'syl-row-title', text: to.statement, attr: { type: 'button' } }).addEventListener('click', () => view.go({ page: 'premise', id: keyOf(to) }));
    const meta = d.createDiv({ cls: 'syl-meta' });
    bar(meta, to.note.certainty);
    if (b.stop === 'circle') meta.createSpan({ cls: 'syl-flag', text: t('Circle: already used above') });
    if (b.stop === 'repeat') meta.createSpan({ text: t('Proof shown elsewhere in this outline') });
    if (b.ref?.outdated) meta.createSpan({ cls: 'syl-flag', text: t('changed since') });
  };
  const branch = (at: HTMLElement, b: Branch, depth: number) => {
    premise(at, b);
    b.proofs.forEach((x, i) => {
      const d = at.createEl('details', { cls: 'syl-branch' }), s = d.createEl('summary');
      s.createSpan({ text: b.proofs.length > 1 ? t('Proof {0} of {1}', i + 1, b.proofs.length) : t('Proof') });
      if (x.syllogism.needsReview) s.createSpan({ cls: 'syl-flag', text: t('needs review') });
      const fill = () => {
        for (const y of x.premises) branch(d, y, depth + 1);
        button(d, t('Open card'), () => view.go({ page: 'syllogism', id: keyOf(x.syllogism) }));
      };
      if (depth < DEEP) { d.open = true; fill(); } else d.addEventListener('toggle', fill, { once: true });
    });
  };
  branch(el, root, 0);
  if (!isProven(g, { premise: p } as Parameters<typeof isProven>[1])) quiet(el, t('This premise has no proof yet.'));
}
