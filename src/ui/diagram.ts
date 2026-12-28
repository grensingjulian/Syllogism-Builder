// The proof as a drawing that can be moved and enlarged.
import { isProven, tree } from '../core/chain.ts';
import { arrange, diagram, items, type Item } from '../core/diagram.ts';
import type { PremiseNode } from '../core/graph.ts';
import { t } from '../i18n.ts';
import { inferenceName, proofName, roleName } from '../labels.ts';
import { bar, button, iconButton } from './parts.ts';
import { keyOf, type SyllogismView } from './view.ts';

/** What the reader last looked at. Kept over redraws and for the way back. */
export interface Look { thesis: string; zoom: number; left: number; top: number }

/** More premises than this and the drawing goes on from one of them instead. */
const LIMIT = 100;
const EDGE = 16, SMALLEST = 0.2, LARGEST = 2;

export function drawing(el: HTMLElement, view: SyllogismView, thesis: PremiseNode): void {
  const g = view.plugin.store.index.graph, root = diagram(tree(g, thesis.path)!, LIMIT), all = items(root), key = keyOf(thesis);
  const stage = el.createDiv({ cls: 'syl-diagram', attr: { tabindex: '0', role: 'group', 'aria-label': t('Full proof'), 'data-ignore-swipe': 'true' } });
  const space = stage.createDiv({ cls: 'syl-space' }), canvas = space.createDiv({ cls: 'syl-canvas' });
  const lines = canvas.createSvg('svg', { cls: 'syl-lines', attr: { 'aria-hidden': 'true' } });

  const boxes = new Map<Item, HTMLElement>();
  for (const x of all) boxes.set(x, x.kind === 'proof' ? joint(x) : premise(x));
  function joint(x: Extract<Item, { kind: 'proof' }>): HTMLElement {
    const s = x.syllogism, b = button(canvas, '', () => view.go({ page: 'syllogism', id: keyOf(s) }), 'text');
    b.addClass('syl-joint');
    b.createSpan({ cls: 'syl-sign', text: '∴', attr: { 'aria-hidden': 'true' } });
    if (x.of > 1) b.createSpan({ text: t('Proof {0} of {1}', x.number, x.of) });
    if (s.needsReview) b.createSpan({ cls: 'syl-flag', text: t('needs review') });
    if (s.note.inference !== 'valid') b.createSpan({ cls: 'syl-flag', text: t('inference {0}', inferenceName(s.note.inference)) });
    b.setAttribute('aria-label', [x.of > 1 ? t('Proof {0} of {1}', x.number, x.of) : t('Proof'), t('inference {0}', inferenceName(s.note.inference)), ...(s.needsReview ? [t('needs review')] : []), t('Open card')].join(', '));
    return b;
  }
  function premise(x: Extract<Item, { kind: 'premise' }>): HTMLElement {
    const { premise: p, ref, stop } = x.branch;
    const b = button(canvas, '', () => {
      const same = stop && all.find((y) => y.kind === 'premise' && y.branch.premise === p && !y.branch.stop);
      if (same) return reveal(same);
      if (p) view.go(x.more || stop ? { page: 'chain', id: keyOf(p), filter: 'proof' } : { page: 'premise', id: keyOf(p) });
    }, 'row');
    b.addClass('syl-box');
    if (!ref) b.addClass('is-thesis');
    if (stop) b.addClass('is-stop');
    if (ref) b.createDiv({ cls: 'syl-label', text: roleName(ref.role) });
    b.createDiv({ cls: 'syl-row-title', text: p?.statement ?? ref?.link.text ?? '' });
    const meta = b.createDiv({ cls: 'syl-meta' });
    if (!p) { meta.createSpan({ cls: 'syl-flag', text: t('note not found') }); b.disabled = true; return b; }
    bar(meta, p.note.certainty);
    // Where the proof ends, it matters what the statement stands on.
    if (!isProven(g, { premise: p } as Parameters<typeof isProven>[1])) meta.createSpan({ text: p.note.proof ? proofName(p.note.proof) : t('proof type not set') });
    if (ref?.outdated) meta.createSpan({ cls: 'syl-flag', text: t('changed since') });
    if (stop === 'circle') meta.createSpan({ cls: 'syl-flag', text: t('Circle: already used above') });
    if (stop === 'repeat') meta.createSpan({ cls: 'syl-red', text: t('Proof shown elsewhere in this diagram') });
    if (x.more) meta.createSpan({ cls: 'syl-red', text: t('Go on from here') });
    return b;
  }

  let size = { width: 0, height: 0 }, zoom = 1, width = 0;
  const foot = el.createDiv({ cls: 'syl-position' });
  const middle = () => [stage.clientWidth / 2, stage.clientHeight / 2] as const;
  const smaller = iconButton(foot, 'minus', t('Zoom out'), () => scale(zoom / 1.25, ...middle())), label = foot.createSpan({ cls: 'syl-zoom', attr: { role: 'status' } }), larger = iconButton(foot, 'plus', t('Zoom in'), () => scale(zoom * 1.25, ...middle()));
  iconButton(foot, 'maximize', t('Show everything'), () => { scale(Math.min(1, whole()), 0, 0); stage.scrollTo(0, 0); });
  const whole = () => Math.min((stage.clientWidth - 2 * EDGE) / size.width, (stage.clientHeight - 2 * EDGE) / size.height);
  /** Left edge of the drawing: in the middle as long as it is narrower than the page */
  const inset = () => Math.max(EDGE, (stage.clientWidth - size.width * zoom) / 2);
  const remember = () => { view.look = { thesis: key, zoom, left: stage.scrollLeft, top: stage.scrollTop }; };

  /** The point of the drawing at (x, y) of the page stays where it is. */
  function scale(to: number, x: number, y: number): void {
    const px = (stage.scrollLeft + x - inset()) / zoom, py = (stage.scrollTop + y - EDGE) / zoom;
    zoom = Math.min(LARGEST, Math.max(SMALLEST, to));
    space.setCssStyles({ width: `${Math.max(stage.clientWidth, size.width * zoom + 2 * EDGE)}px`, height: `${size.height * zoom + 2 * EDGE}px` });
    canvas.setCssStyles({ transform: `translate(${inset()}px, ${EDGE}px) scale(${zoom})` });
    stage.scrollTo({ left: px * zoom + inset() - x, top: py * zoom + EDGE - y, behavior: 'instant' });
    label.setText(`${Math.round(zoom * 100)} %`);
    smaller.disabled = zoom <= SMALLEST;
    larger.disabled = zoom >= LARGEST;
    remember();
  }
  function reveal(x: Item): void {
    stage.scrollTo({ left: x.x * zoom + inset() - stage.clientWidth / 2, top: x.y * zoom + EDGE - stage.clientHeight / 4, behavior: stage.win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    boxes.get(x)!.focus({ preventScroll: true });
  }

  function layout(): void {
    canvas.toggleClass('is-narrow', stage.clientWidth < 560);
    for (const [x, b] of boxes) { x.width = b.offsetWidth; x.height = b.offsetHeight; }
    size = arrange(root, 14, 22);
    canvas.setCssStyles({ width: `${size.width}px`, height: `${size.height}px` });
    lines.setAttribute('width', String(size.width));
    lines.setAttribute('height', String(size.height));
    lines.empty();
    for (const [x, b] of boxes) {
      b.setCssStyles({ left: `${x.x - x.width / 2}px`, top: `${x.y}px` });
      for (const c of x.children) {
        // The button around the sign is larger than the sign, so the lines reach into it.
        const from = x.y + x.height - (x.kind === 'premise' ? 0 : x.height > 44 ? 2 : 11), to = c.y + (c.kind === 'proof' ? 10 : 0);
        const path = `M${x.x} ${from}V${c.y - 11}H${c.x}V${to}`, review = (x.kind === 'proof' ? x : c.kind === 'proof' ? c : null)?.syllogism.needsReview;
        lines.createSvg('path', { cls: review ? 'is-review' : '', attr: { d: path } });
      }
    }
  }
  // Also when the tab was hidden while it was drawn, and when the phone is turned.
  const sized = new ResizeObserver(() => {
    if (!stage.clientWidth || stage.clientWidth === width) return;
    const first = !width, last = view.look?.thesis === key ? view.look : null;
    width = stage.clientWidth;
    layout();
    // Turning the phone, or only a scrollbar that appeared: the reader's own enlargement stays.
    if (!first) return scale(zoom, 0, 0);
    if (last) { scale(last.zoom, 0, 0); stage.scrollTo({ left: last.left, top: last.top, behavior: 'instant' }); return; }
    // Everything at once if it stays easy to read, otherwise the thesis and the premises directly below it.
    const next = root.children.flatMap((x) => x.children), reach = Math.max(root.width / 2, ...next.map((x) => Math.abs(x.x - root.x) + x.width / 2)), fit = whole();
    scale(fit >= 0.8 ? Math.min(1, fit) : Math.min(1, Math.max(0.6, (width - EDGE) / 2 / reach)), 0, 0);
    stage.scrollTo({ left: root.x * zoom + inset() - stage.clientWidth / 2, top: 0, behavior: 'instant' });
  });
  sized.observe(stage);
  view.parts.register(() => sized.disconnect());
  stage.addEventListener('scroll', remember, { passive: true });

  // Two fingers. One finger scrolls as usual, and Obsidian must not take that for a swipe to its side panels.
  let pinch: { apart: number; zoom: number } | null = null;
  const fingers = (e: TouchEvent) => {
    const [a, b] = [e.touches[0]!, e.touches[1]!], r = stage.getBoundingClientRect();
    return { apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top };
  };
  stage.addEventListener('touchstart', (e) => { e.stopPropagation(); pinch = e.touches.length === 2 ? { apart: fingers(e).apart, zoom } : null; }, { passive: true });
  stage.addEventListener('touchmove', (e) => {
    e.stopPropagation();
    if (!pinch || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const f = fingers(e);
    scale(pinch.zoom * f.apart / pinch.apart, f.x, f.y);
  }, { passive: false });
  stage.addEventListener('touchend', (e) => { e.stopPropagation(); pinch = null; }, { passive: true });

  stage.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    scale(zoom * Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  // Dragging with the mouse. Only after a few pixels, so that a click stays a click.
  let drag: { x: number; y: number; left: number; top: number } | null = null;
  stage.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) drag = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop }; });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!(e.buttons & 1)) { drag = null; return; }
    if (!stage.hasPointerCapture(e.pointerId)) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; stage.setPointerCapture(e.pointerId); }
    stage.scrollTo({ left: drag.left - e.clientX + drag.x, top: drag.top - e.clientY + drag.y, behavior: 'instant' });
  });
  stage.addEventListener('pointerup', () => { drag = null; });
}
