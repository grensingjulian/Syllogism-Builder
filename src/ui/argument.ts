// One argument: the map above (on a wide screen: to the left), the panel below (to the right). Neither ever takes the place of the other.
import { Component } from 'obsidian';
import { tree, type Branch } from '../core/chain.ts';
import { diagram, items } from '../core/diagram.ts';
import type { PremiseNode, SyllogismNode } from '../core/graph.ts';
import { t } from '../i18n.ts';
import { roleName } from '../labels.ts';
import { ArgumentMap, LIMIT, pathOf } from './map.ts';
import { Panel } from './panel.ts';
import { button } from './parts.ts';
import { isStatement, keyOf, type ArgumentPlace, type Item, type Size, type SyllogismView } from './view.ts';

const ORDER: Size[] = ['low', 'half', 'tall'];

export class Argument extends Component {
  private view: SyllogismView;
  private place: ArgumentPlace;
  private map: ArgumentMap;
  private panel: Panel;
  private box: HTMLElement;
  private back: HTMLButtonElement;
  /** Changes the map while a form is being filled in */
  private preview: ((root: Branch | null) => Branch | null) | null = null;
  private timer = 0;
  private tree: Branch | null = null;
  /** The parts in reading order. Something that appears twice counts once. */
  private parts = new Map<string, { name: string; cut: boolean }>();

  constructor(el: HTMLElement, view: SyllogismView, place: ArgumentPlace) {
    super();
    this.view = view;
    this.place = place;
    const top = el.createDiv({ cls: 'syl-top' });
    this.back = button(top, '', () => view.list());
    const split = el.createDiv({ cls: 'syl-split' });
    this.map = this.addChild(new ArgumentMap(split, top, view, (path) => this.tap(path)));
    this.box = split.createDiv({ cls: 'syl-panel', attr: { role: 'region', 'aria-label': t('Selected part') } });
    this.panel = this.addChild(new Panel(this.box, view, this));
    this.draw(true);
  }
  override onunload(): void { window.clearTimeout(this.timer); }

  show(place: ArgumentPlace): void {
    const moved = place.root !== this.place.root, form = !!this.preview;
    this.place = place;
    this.draw(moved, form);
  }
  /** The notes changed. A form that is being filled in stays as it is. */
  refresh(): void {
    this.read();
    if (!this.isForm()) this.panel.draw(this.place, true);
    this.drawMap();
  }
  private isForm(): boolean { return !!this.place.show && this.place.show.kind !== 'history'; }
  private draw(moved: boolean, redraw = true): void {
    const { memory } = this.view;
    this.back.setText({ arguments: t('‹ All arguments'), statements: t('‹ All statements'), todo: t('‹ To do') }[memory.tab]);
    window.clearTimeout(this.timer);
    this.preview = null;
    this.read();
    this.box.toggleClass('is-form', this.isForm());
    this.resize(memory.size);
    this.panel.draw(this.place, false); // first, because a form decides what the map shows
    if (moved || redraw || this.preview) this.drawMap(moved); else this.map.select(this.path());
  }
  private path(): string { return this.view.find(this.place.at)?.path ?? ''; }
  private read(): void {
    const { view } = this, root = view.find(this.place.root);
    this.tree = !root ? null : isStatement(root) ? tree(view.graph, root.path) : { premise: null, ref: null, stop: null, proofs: [{ syllogism: root, number: 1, premises: root.premises.map((ref) => ({ premise: ref.premise, ref, proofs: [], stop: null })) }] };
    this.parts.clear();
    for (const x of this.tree ? items(diagram(this.tree, LIMIT)) : []) {
      const path = pathOf(x), name = x.kind === 'proof' ? (x.of > 1 ? t('Proof {0} of {1}', x.number, x.of) : t('Why it follows')) : !x.branch.ref ? (x.branch.proofs.length ? t('Conclusion') : t('Statement')) : roleName(x.branch.ref.role);
      const had = this.parts.get(path), cut = x.kind === 'premise' && x.more;
      if (path && !had) this.parts.set(path, { name, cut }); else if (had && cut) had.cut = true;
    }
  }
  order(): string[] { return [...this.parts.keys()]; }
  has(n: Item): boolean { return this.parts.has(n.path); }
  /** Its reasons did not fit into the map any more */
  cut(p: PremiseNode): boolean { return !!this.parts.get(p.path)?.cut; }
  nameOf(n: PremiseNode | SyllogismNode): string { return this.parts.get(n.path)?.name ?? (isStatement(n) ? t('Statement') : t('Why it follows')); }

  /** Called by a form whenever something is typed. */
  imagine(change: (root: Branch | null) => Branch | null): void {
    const first = !this.preview;
    this.preview = change;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.drawMap(), first ? 0 : 120);
  }
  mark(path: string): void { this.map.select(path); }
  private drawMap(moved = false): void {
    window.clearTimeout(this.timer);
    this.map.draw(this.place.root, this.preview ? this.preview(this.tree) : this.tree, this.path(), moved);
  }
  /** The map stays what it is as long as the part is in it. */
  select(n: Item): void {
    if (this.view.memory.size === 'low') this.resize('half');
    if (this.has(n)) this.view.go({ screen: 'argument', root: this.place.root, at: keyOf(n) }); else this.view.select(n);
  }
  private tap(path: string): void {
    if (this.panel.tapped(path)) return;
    const n = this.view.find(path);
    if (n) this.select(n);
  }

  // ---------- Size of the panel on a narrow screen ----------

  resize(size: Size): void {
    this.view.memory.size = size;
    this.setSize(this.isForm() ? 'tall' : size);
  }
  /** A form needs all the room there is, above the keyboard. */
  private setSize(size: Size): void {
    this.box.setCssProps({ '--syl-height': '' });
    this.box.dataset['size'] = size;
  }
  /** Larger until it fills the screen, then small again */
  step(): void { const size = this.box.dataset['size'] as Size; this.take(size === 'tall' ? 'half' : ORDER[ORDER.indexOf(size) + 1]!); }
  /** Chosen by hand. Within a form it holds only for this form. */
  private take(size: Size): void { if (this.isForm()) this.setSize(size); else this.resize(size); }
  /** Lets the panel be pulled up and down by its upper edge. */
  grip(el: HTMLElement): void {
    let from: { y: number; height: number; moved: boolean } | null = null;
    // Obsidian must not take this for one of its own gestures.
    for (const e of ['touchstart', 'touchmove', 'touchend']) this.registerDomEvent(el, e as 'touchstart', (x) => x.stopPropagation(), { passive: true });
    this.registerDomEvent(el, 'pointerdown', (e) => { if (e.isPrimary && !this.wide()) from = { y: e.clientY, height: this.box.offsetHeight, moved: false }; });
    this.registerDomEvent(el, 'pointermove', (e) => {
      if (!from) return;
      if (!from.moved) { if (Math.abs(e.clientY - from.y) < 6) return; from.moved = true; el.setPointerCapture(e.pointerId); this.box.addClass('is-dragged'); }
      this.box.setCssProps({ '--syl-height': `${Math.max(60, from.height + from.y - e.clientY)}px` });
    });
    const end = (e: PointerEvent) => {
      if (!from) return;
      const { moved, y } = from, all = this.box.parentElement!.clientHeight, now = this.box.offsetHeight / all, way = y - e.clientY;
      from = null;
      this.box.removeClass('is-dragged');
      if (!moved) return;
      const near = ORDER[now < 0.32 ? 0 : now < 0.76 ? 1 : 2]!, last = this.box.dataset['size'] as Size;
      // A short pull is enough to reach the next size.
      this.take(near === last && Math.abs(way) > 30 ? ORDER[Math.min(2, Math.max(0, ORDER.indexOf(last) + Math.sign(way)))]! : near);
    };
    this.registerDomEvent(el, 'pointerup', end);
    this.registerDomEvent(el, 'pointercancel', end);
  }
  private wide(): boolean { return this.box.parentElement!.clientWidth >= 720; }
}

