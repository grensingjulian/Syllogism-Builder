// The tab: which page is shown, and the way back.
import { Component, ItemView, Scope, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type { Choice } from '../core/chain.ts';
import type { PremiseNode, SyllogismNode } from '../core/graph.ts';
import { locale, t } from '../i18n.ts';
import type SyllogismBuilder from '../main.ts';
import { chainPage, type Strip } from './chain.ts';
import type { Look } from './diagram.ts';
import { editorPage, type Draft } from './editor.ts';
import { premisesPage, syllogismsPage } from './lists.ts';
import { loosePage } from './loose.ts';
import { button, keepFocus, quiet } from './parts.ts';
import { premisePage, syllogismPage } from './pages.ts';

export const VIEW = 'syllogism-builder';
/** Pages use IDs, so that they still fit after a note was renamed. */
export type Place =
  | { page: 'syllogisms' | 'premises' | 'loose' }
  | { page: 'premise' | 'syllogism'; id: string }
  /** id '': a new syllogism, for this conclusion if given */
  | { page: 'edit'; id: string; conclusion?: string }
  | { page: 'chain'; id?: string; filter?: 'all' | 'proof'; mode?: 'diagram' | 'strip' | 'outline'; choices?: Choice[]; step?: number };

let copied: ReadonlySet<string> = new Set();
/** The ID, or the path when the ID is missing or not unique. */
export const keyOf = (n: PremiseNode | SyllogismNode): string => (n.note.id && !copied.has(n.note.id) ? n.note.id : n.path);

export class SyllogismView extends ItemView {
  readonly plugin: SyllogismBuilder;
  place: Place = { page: 'syllogisms' };
  search = { syllogisms: '', premises: '' };
  shown = { syllogisms: 60, premises: 60 };
  draft: Draft | null = null;
  /** Everything Obsidian renders for the current page. Replaced with every redraw. */
  parts = new Component();
  strip: Strip | null = null;
  look: Look | null = null;
  private trail: Place[] = [];
  private scroll = new Map<string, number>();
  private drawn = '';

  constructor(leaf: WorkspaceLeaf, plugin: SyllogismBuilder) {
    super(leaf);
    this.plugin = plugin;
    // Notes opened on the phone take this tab, and „back“ returns to it.
    this.navigation = true;
    this.scope = new Scope(this.app.scope);
    for (const [key, by] of [['ArrowLeft', -1], ['ArrowRight', 1]] as const) this.scope.register([], key, (e) => {
      if (!this.strip || (e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
      this.strip.move(by);
      return false;
    });
  }
  getViewType(): string { return VIEW; }
  getDisplayText(): string { return 'Syllogism Builder'; }
  override getIcon(): string { return 'triangle'; }

  protected override async onOpen(): Promise<void> {
    this.addChild(this.parts);
    this.register(this.plugin.store.onChange(() => { if (this.place.page !== 'edit') this.draw(); }));
    this.draw();
  }
  protected override async onClose(): Promise<void> { this.strip = null; }

  override getState(): Record<string, unknown> { return { place: this.place }; }
  override async setState(state: { place?: Place } | null, result: ViewStateResult): Promise<void> {
    const next = state?.place;
    if (next?.page && JSON.stringify(next) !== JSON.stringify(this.place)) {
      const last = this.trail[this.trail.length - 1];
      if (last && JSON.stringify(last) === JSON.stringify(next)) this.trail.pop();
      else if (this.place.page !== 'edit') this.trail.push(this.place); // an editor that is done is no place to go back to
      this.place = next;
      result.history = true; // Obsidian's own „back“ then works page by page
      this.draw();
    }
    await super.setState(state, result);
  }
  go(place: Place): void {
    if (this.place.page === 'edit' && place.page !== 'edit') this.draft = null;
    this.plugin.run(this.leaf.setViewState({ type: VIEW, active: true, state: { place } }));
  }
  /** Same page, only a detail of it changed: nothing for the way back. */
  adjust(place: Place, redraw = true): void { this.place = place; this.app.workspace.requestSaveLayout(); if (redraw) this.draw(); }
  back(): void { this.go(this.trail[this.trail.length - 1] ?? { page: 'syllogisms' }); }

  find(key: string | undefined): PremiseNode | SyllogismNode | undefined {
    if (!key) return undefined;
    const g = this.plugin.store.index.graph;
    return g.premises.get(key) ?? g.syllogisms.get(key) ?? g.byId.get(key)?.[0];
  }
  premise(key: string | undefined): PremiseNode | null { const n = this.find(key); return n?.note.kind === 'premise' ? (n as PremiseNode) : null; }
  syllogism(key: string | undefined): SyllogismNode | null { const n = this.find(key); return n?.note.kind === 'syllogism' ? (n as SyllogismNode) : null; }

  draw(): void {
    const { store, tracker } = this.plugin, el = this.contentEl, id = this.place.page + ('id' in this.place ? this.place.id ?? '' : '');
    const old = el.querySelector('.syl-page');
    if (old && this.drawn) this.scroll.set(this.drawn, old.scrollTop);
    const refocus = this.drawn === id ? keepFocus(el) : () => undefined;
    this.drawn = id;
    this.removeChild(this.parts);
    this.parts = this.addChild(new Component());
    el.empty();
    el.addClass('syl', 'syl-view');
    el.lang = locale();
    if (!store.ready) { quiet(el.createDiv({ cls: 'syl-page' }), t('Reading notes …')); return; }
    copied = new Set([...store.index.graph.byId].flatMap(([key, all]) => (all.length > 1 ? [key] : [])));

    const loose = store.findings(tracker).length, page = this.place.page;
    const nav = el.createEl('nav', { cls: 'syl-tabs', attr: { 'aria-label': t('Sections') } });
    const tab = (to: 'syllogisms' | 'premises' | 'chain' | 'loose', text: string, active: boolean, count = 0) => {
      const b = button(nav, text, () => this.go(to === 'chain' ? this.lastChain() : { page: to }));
      if (count) b.createSpan({ cls: 'syl-count', text: String(count) });
      if (active) b.setAttribute('aria-current', 'page');
    };
    tab('syllogisms', t('Syllogisms'), page === 'syllogisms' || page === 'syllogism' || page === 'edit');
    tab('premises', t('Premises'), page === 'premises' || page === 'premise');
    tab('chain', t('Chain'), page === 'chain');
    tab('loose', t('Loose ends'), page === 'loose', loose);

    const main = el.createDiv({ cls: `syl-page syl-page-${page}` });
    this.strip = null;
    switch (this.place.page) {
      case 'syllogisms': syllogismsPage(main, this); break;
      case 'premises': premisesPage(main, this); break;
      case 'premise': premisePage(main, this, this.place.id); break;
      case 'syllogism': syllogismPage(main, this, this.place.id); break;
      case 'edit': editorPage(main, this, this.place); break;
      case 'chain': chainPage(main, this, this.place); break;
      case 'loose': loosePage(main, this); break;
    }
    // Links inside text from notes behave as they do in a note.
    main.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest?.('a.internal-link');
      if (!a) return;
      e.preventDefault();
      this.plugin.run(this.app.workspace.openLinkText(a.getAttribute('data-href') ?? '', '', !this.plugin.isPhone));
    });
    main.scrollTop = this.scroll.get(id) ?? 0;
    refocus();
  }
  private lastChain(): Place {
    if (this.place.page === 'chain') return this.place;
    return [...this.trail].reverse().find((p) => p.page === 'chain') ?? { page: 'chain' };
  }
  /** Line above a page that was opened from another one. */
  backLine(el: HTMLElement): HTMLElement {
    const d = el.createDiv({ cls: 'syl-backline' });
    button(d, t('‹ Back'), () => this.back());
    return d;
  }
}
