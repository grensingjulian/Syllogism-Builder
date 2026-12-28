// The argument as a drawing: what is shown stands on top, below it the reasons. A tap selects, it never leads away.
import { Component } from 'obsidian';
import { isProven, type Branch } from '../core/chain.ts';
import { arrange, diagram, items, type Item, type PremiseItem } from '../core/diagram.ts';
import { t } from '../i18n.ts';
import { inferenceName, proofName, roleName } from '../labels.ts';
import { bar, button, iconButton, keepFocus } from './parts.ts';
import type { SyllogismView } from './view.ts';

/** What the reader last looked at. Kept for the way back. */
export interface Look { zoom: number; left: number; top: number }

/** More statements than this and the drawing goes on from one of them instead. */
export const LIMIT = 100;
/** Parts that only exist in a form so far */
export const DRAFT = 'draft:';
const EDGE = 16, SMALLEST = 0.2, LARGEST = 2;

export const pathOf = (x: Item): string => (x.kind === 'proof' ? x.syllogism.path : x.branch.premise?.path ?? '');

export class ArgumentMap extends Component {
  private view: SyllogismView;
  private tap: (path: string) => void;
  private stage: HTMLElement;
  private space: HTMLElement;
  private canvas: HTMLElement;
  private lines: SVGSVGElement;
  private label: HTMLElement;
  private smaller: HTMLButtonElement;
  private larger: HTMLButtonElement;
  private boxes = new Map<Item, HTMLElement>();
  private root: PremiseItem | null = null;
  private key = '';
  private at = '';
  private size = { width: 0, height: 0 };
  private zoom = 1;
  private width = 0;
  /** The next layout starts over instead of keeping the enlargement */
  private fresh = true;

  constructor(el: HTMLElement, top: HTMLElement, view: SyllogismView, tap: (path: string) => void) {
    super();
    this.view = view;
    this.tap = tap;
    const box = el.createDiv({ cls: 'syl-map' });
    this.stage = box.createDiv({ cls: 'syl-stage', attr: { tabindex: '0', role: 'group', 'aria-label': t('Map of the argument'), 'data-ignore-swipe': 'true' } });
    this.space = this.stage.createDiv({ cls: 'syl-space' });
    this.canvas = this.space.createDiv({ cls: 'syl-canvas' });
    this.lines = this.canvas.createSvg('svg', { cls: 'syl-lines', attr: { 'aria-hidden': 'true' } });
    const tools = top.createDiv({ cls: 'syl-zoom' }), middle = () => [this.stage.clientWidth / 2, this.stage.clientHeight / 2] as const;
    this.smaller = iconButton(tools, 'minus', t('Zoom out'), () => this.scale(this.zoom / 1.25, ...middle()));
    this.label = tools.createSpan({ cls: 'syl-percent', attr: { role: 'status' } });
    this.larger = iconButton(tools, 'plus', t('Zoom in'), () => this.scale(this.zoom * 1.25, ...middle()));
    iconButton(tools, 'maximize', t('Show everything'), () => { this.scale(Math.min(1, this.whole()), 0, 0); this.stage.scrollTo({ left: 0, top: 0, behavior: 'instant' }); });
    // Also when the tab was hidden while it was drawn, when the phone is turned and when the panel is pulled up.
    const sized = new ResizeObserver(() => this.resized());
    sized.observe(this.stage);
    this.register(() => sized.disconnect());
    this.gestures();
  }

  draw(key: string, tree: Branch | null, at: string, moved: boolean): void {
    const again = keepFocus(this.canvas);
    if (moved || key !== this.key) this.fresh = true;
    this.key = key;
    this.at = at;
    for (const b of this.boxes.values()) b.remove();
    this.boxes.clear();
    this.root = tree && diagram(tree, LIMIT);
    if (this.root) for (const x of items(this.root)) this.boxes.set(x, x.kind === 'proof' ? this.joint(x) : this.box(x));
    this.mark();
    this.resized(true);
    again();
  }
  select(at: string): void { this.at = at; this.mark(); this.reveal(true); }

  private mark(): void {
    for (const [x, b] of this.boxes) {
      const on = !!this.at && pathOf(x) === this.at;
      b.toggleClass('is-selected', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    }
  }
  private joint(x: Extract<Item, { kind: 'proof' }>): HTMLElement {
    const s = x.syllogism, b = button(this.canvas, '', () => this.tap(s.path), 'text');
    b.addClass('syl-joint');
    b.createSpan({ cls: 'syl-because', text: t('because') });
    if (x.of > 1) b.createSpan({ text: t('Proof {0} of {1}', x.number, x.of) });
    if (s.path.startsWith(DRAFT)) return b;
    if (s.needsReview) b.createSpan({ cls: 'syl-flag', text: t('needs review') });
    if (s.note.inference !== 'valid') b.createSpan({ cls: 'syl-flag', text: inferenceName(s.note.inference) });
    if (s.note.objections.some((o) => o.status === 'open')) b.createSpan({ cls: 'syl-flag', text: t('open objection') });
    return b;
  }
  private box(x: PremiseItem): HTMLElement {
    const { premise: p, ref, stop } = x.branch, b = button(this.canvas, '', () => { if (p) this.tap(p.path); }, 'row');
    b.addClass('syl-box');
    b.toggleClass('is-thesis', !ref);
    b.toggleClass('is-stop', !!stop);
    if (ref) b.createDiv({ cls: 'syl-label', text: roleName(ref.role) });
    const title = b.createDiv({ cls: 'syl-row-title', text: p?.statement ?? ref?.link.text ?? '' });
    if (p?.path.startsWith(DRAFT)) {
      b.addClass('is-draft');
      if (!p.statement) { title.setText(ref ? t('Reason') : t('What do you want to show?')); title.addClass('is-empty'); }
      return b;
    }
    const meta = b.createDiv({ cls: 'syl-meta' });
    if (!p) {
      // A syllogism without a conclusion has nothing on top.
      if (ref) meta.createSpan({ cls: 'syl-flag', text: t('note not found') }); else { title.setText(t('No conclusion yet')); title.addClass('is-empty'); }
      b.disabled = true;
      return b;
    }
    bar(meta, p.note.certainty);
    // Where the proof ends, it matters what the statement stands on.
    if (!isProven(this.view.graph, p)) meta.createSpan({ text: p.note.proof ? proofName(p.note.proof) : t('proof type not set') });
    if (ref?.outdated) meta.createSpan({ cls: 'syl-flag', text: t('changed since') });
    if (p.note.objections.some((o) => o.status === 'open')) meta.createSpan({ cls: 'syl-flag', text: t('open objection') });
    if (stop === 'circle') meta.createSpan({ cls: 'syl-flag', text: t('Circle: already used above') });
    if (stop === 'repeat') meta.createSpan({ cls: 'syl-red', text: t('Its reasons are shown elsewhere in the map') });
    if (x.more) meta.createSpan({ cls: 'syl-red', text: t('Has more reasons') });
    return b;
  }

  // ---------- Size and position ----------

  private whole(): number { return Math.min((this.stage.clientWidth - 2 * EDGE) / this.size.width, (this.stage.clientHeight - 2 * EDGE) / this.size.height); }
  /** Left edge of the drawing: in the middle as long as it is narrower than the page */
  private inset(): number { return Math.max(EDGE, (this.stage.clientWidth - this.size.width * this.zoom) / 2); }
  private remember(): void { if (this.key && !this.fresh) this.view.memory.looks.set(this.key, { zoom: this.zoom, left: this.stage.scrollLeft, top: this.stage.scrollTop }); }

  /** The point of the drawing at (x, y) of the page stays where it is. */
  private scale(to: number, x: number, y: number): void {
    const { stage } = this, px = (stage.scrollLeft + x - this.inset()) / this.zoom, py = (stage.scrollTop + y - EDGE) / this.zoom;
    const zoom = this.zoom = Math.min(LARGEST, Math.max(SMALLEST, to));
    this.space.setCssStyles({ width: `${Math.max(stage.clientWidth, this.size.width * zoom + 2 * EDGE)}px`, height: `${this.size.height * zoom + 2 * EDGE}px` });
    this.canvas.setCssStyles({ transform: `translate(${this.inset()}px, ${EDGE}px) scale(${zoom})` });
    stage.scrollTo({ left: px * zoom + this.inset() - x, top: py * zoom + EDGE - y, behavior: 'instant' });
    this.label.setText(`${Math.round(zoom * 100)} %`);
    this.smaller.disabled = zoom <= SMALLEST;
    this.larger.disabled = zoom >= LARGEST;
    this.remember();
  }
  /** Brings the selected part into sight, and leaves everything where it is when it can be seen already. */
  private reveal(smooth: boolean): void {
    const { stage, zoom } = this, found = [...this.boxes.keys()].filter((x) => this.at && pathOf(x) === this.at);
    if (!found.length || !stage.clientHeight) return;
    const place = (x: Item) => ({ left: (x.x - x.width / 2) * zoom + this.inset(), right: (x.x + x.width / 2) * zoom + this.inset(), top: x.y * zoom + EDGE, bottom: (x.y + x.height) * zoom + EDGE });
    if (found.some((x) => { const r = place(x); return r.left >= stage.scrollLeft && r.right <= stage.scrollLeft + stage.clientWidth && r.top >= stage.scrollTop && r.bottom <= stage.scrollTop + stage.clientHeight; })) return;
    const x = found.find((y) => y.kind === 'proof' || !y.branch.stop) ?? found[0]!, r = place(x);
    const still = !smooth || stage.win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    stage.scrollTo({ left: (r.left + r.right - stage.clientWidth) / 2, top: Math.min(r.top - 8, (r.top + r.bottom - stage.clientHeight) / 2), behavior: still ? 'instant' : 'smooth' });
  }
  private resized(changed = false): void {
    const { stage, root } = this;
    if (!stage.clientWidth || !stage.clientHeight || !root) return;
    const { fresh } = this;
    if (changed || fresh || stage.clientWidth !== this.width) {
      this.width = stage.clientWidth;
      this.layout(root);
      if (fresh) this.start(root); else this.scale(this.zoom, 0, 0);
    }
    this.reveal(false);
  }
  /** Everything at once if it stays easy to read, otherwise the top and what stands directly below it. */
  private start(root: PremiseItem): void {
    const { stage } = this, last = this.view.memory.looks.get(this.key);
    this.fresh = false;
    if (last) { this.scale(last.zoom, 0, 0); stage.scrollTo({ left: last.left, top: last.top, behavior: 'instant' }); return; }
    const next = root.children.flatMap((x) => x.children), reach = Math.max(root.width / 2, ...next.map((x) => Math.abs(x.x - root.x) + x.width / 2)), fit = this.whole();
    this.scale(fit >= 0.8 ? Math.min(1, fit) : Math.min(1, Math.max(0.6, (this.width - EDGE) / 2 / reach)), 0, 0);
    stage.scrollTo({ left: root.x * this.zoom + this.inset() - stage.clientWidth / 2, top: 0, behavior: 'instant' });
  }
  private layout(root: PremiseItem): void {
    const { canvas, lines, boxes } = this;
    canvas.toggleClass('is-narrow', this.stage.clientWidth < 560);
    for (const [x, b] of boxes) { x.width = b.offsetWidth; x.height = b.offsetHeight; }
    this.size = arrange(root, 14, 18);
    canvas.setCssStyles({ width: `${this.size.width}px`, height: `${this.size.height}px` });
    lines.setAttribute('width', String(this.size.width));
    lines.setAttribute('height', String(this.size.height));
    lines.empty();
    for (const [x, b] of boxes) {
      b.setCssStyles({ left: `${x.x - x.width / 2}px`, top: `${x.y}px` });
      for (const c of x.children) {
        const from = x.y + x.height - (x.kind === 'premise' ? 0 : x.height > 44 ? 4 : 12), to = c.y + (c.kind === 'proof' ? 12 : 0);
        const review = (x.kind === 'proof' ? x : c.kind === 'proof' ? c : null)?.syllogism.needsReview;
        lines.createSvg('path', { cls: review ? 'is-review' : '', attr: { d: `M${x.x} ${from}V${c.y - 9}H${c.x}V${to}` } });
      }
    }
  }

  // ---------- Fingers and mouse ----------

  private gestures(): void {
    const { stage } = this;
    stage.addEventListener('scroll', () => this.remember(), { passive: true });
    // Two fingers. One finger scrolls as usual, and Obsidian must not take that for a swipe to its side panels.
    let pinch: { apart: number; zoom: number } | null = null;
    const fingers = (e: TouchEvent) => {
      const [a, b] = [e.touches[0]!, e.touches[1]!], r = stage.getBoundingClientRect();
      return { apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top };
    };
    stage.addEventListener('touchstart', (e) => { e.stopPropagation(); pinch = e.touches.length === 2 ? { apart: fingers(e).apart, zoom: this.zoom } : null; }, { passive: true });
    stage.addEventListener('touchmove', (e) => {
      e.stopPropagation();
      if (!pinch || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      const f = fingers(e);
      this.scale(pinch.zoom * f.apart / pinch.apart, f.x, f.y);
    }, { passive: false });
    stage.addEventListener('touchend', (e) => { e.stopPropagation(); pinch = null; }, { passive: true });
    stage.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      this.scale(this.zoom * Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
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
}
