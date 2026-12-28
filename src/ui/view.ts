// The tab. Two screens: the lists, and one argument. An argument always looks the same: its map, and a panel about the part that is selected.
import { ItemView, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { thesisOf, tree } from '../core/chain.ts';
import { diagram, items } from '../core/diagram.ts';
import type { Graph, PremiseNode, SyllogismNode } from '../core/graph.ts';
import { locale, t } from '../i18n.ts';
import type SyllogismBuilder from '../main.ts';
import { Argument } from './argument.ts';
import { home } from './home.ts';
import { LIMIT, type Look } from './map.ts';
import { keepFocus, quiet } from './parts.ts';

export const VIEW = 'syllogism-builder';
export type Tab = 'arguments' | 'statements' | 'todo';
export type Item = PremiseNode | SyllogismNode;
/** What the panel shows instead of the selected part itself. prove: a new argument for the selected statement */
export type Show = { kind: 'edit' | 'prove' | 'history' } | { kind: 'objection'; n: number };
/** Pages use IDs, so that they still fit after a note was renamed. An empty root is an argument that is only being written. */
export type Place = { screen: 'home'; tab: Tab } | { screen: 'argument'; root: string; at: string; show?: Show };
export type ArgumentPlace = Place & { screen: 'argument' };
export type Size = 'low' | 'half' | 'tall';

let copied: ReadonlySet<string> = new Set();
/** The ID, or the path when the ID is missing or not unique. */
export const keyOf = (n: Item): string => (n.note.id && !copied.has(n.note.id) ? n.note.id : n.path);
export const isStatement = (n: Item): n is PremiseNode => n.note.kind === 'premise';
/** The statement a part of an argument is about */
export const titleOf = (n: Item): string => (isStatement(n) ? n.statement : n.conclusion?.premise?.statement ?? n.conclusion?.link.text ?? n.name);

function draws(g: Graph, root: string, path: string): boolean {
  const all = tree(g, root);
  return !!all && items(diagram(all, LIMIT)).some((x) => (x.kind === 'proof' ? x.syllogism.path : x.branch.premise?.path) === path);
}
/** Where something is shown: in the argument that is already open if it is part of it, otherwise in the largest one it belongs to. */
export function placeOf(g: Graph, n: Item, open?: string): ArgumentPlace {
  const own = isStatement(n) ? n : n.conclusion?.premise;
  if (!own) return { screen: 'argument', root: keyOf(n), at: keyOf(n) };
  const above = g.usedIn.get(own.path)?.find((s) => s.conclusion?.premise)?.conclusion!.premise!.path;
  const root = [open, thesisOf(g, own.path), above].find((r) => r && g.premises.has(r) && draws(g, r, n.path)) ?? own.path;
  return { screen: 'argument', root: keyOf(g.premises.get(root)!), at: keyOf(n) };
}

/** On the phone a note takes the place of this tab. What was seen before is kept for the way back. */
class Memory {
  place: Place = { screen: 'home', tab: 'arguments' };
  /** The list that „back to the list“ leads to */
  tab: Tab = 'arguments';
  search = { arguments: '', statements: '' };
  looks = new Map<string, Look>();
  scroll = new Map<string, number>();
  size: Size = 'half';
  /** Forms that were left without saving */
  drafts = new Map<string, unknown>();
}
const memories = new WeakMap<WorkspaceLeaf, Memory>();
const FRESH = 'syllogism-builder-new';

export class SyllogismView extends ItemView {
  readonly plugin: SyllogismBuilder;
  readonly memory: Memory;
  private argument: Argument | null = null;
  private drawn = '';

  constructor(leaf: WorkspaceLeaf, plugin: SyllogismBuilder) {
    super(leaf);
    this.plugin = plugin;
    this.navigation = true;
    this.memory = memories.get(leaf) ?? new Memory();
    memories.set(leaf, this.memory);
  }
  get place(): Place { return this.memory.place; }
  get graph(): Graph { return this.plugin.store.index.graph; }
  getViewType(): string { return VIEW; }
  getDisplayText(): string { return 'Syllogism Builder'; }
  override getIcon(): string { return 'triangle'; }

  protected override async onOpen(): Promise<void> {
    this.register(this.plugin.store.onChange(() => this.refresh()));
    // The arrows at the bottom of the phone otherwise notice only that another note was opened. Not in the official API, so it may be missing.
    const bar = (this.app as unknown as { mobileNavbar?: { onLeafChange?(): void } }).mobileNavbar;
    this.registerEvent(this.leaf.on('history-change' as 'pinned-change', () => bar?.onLeafChange?.()));
    this.draw();
  }
  protected override async onClose(): Promise<void> { this.keepScroll(); this.closeArgument(); }

  override getState(): Record<string, unknown> { return { place: this.place }; }
  override async setState(state: { place?: Place } | null, result: ViewStateResult): Promise<void> {
    const next = state?.place;
    if ((next?.screen === 'home' || next?.screen === 'argument') && JSON.stringify(next) !== JSON.stringify(this.place)) {
      // Obsidian's own arrows then undo one tap after the other. A form that is done is no place to go back to.
      result.history = !(this.place.screen === 'argument' && this.place.show && !this.memory.drafts.has(this.draftKey(this.place)));
      this.keepScroll();
      this.memory.place = next;
      this.draw();
    }
    await super.setState(state, result);
  }
  go(place: Place): void { this.plugin.run(this.leaf.setViewState({ type: VIEW, active: true, state: { place } })); }
  /** Selects a part of the argument that is open, or opens the one it belongs to. */
  select(n: Item, show?: Show): void {
    const { place } = this, open = place.screen === 'argument' ? this.find(place.root)?.path : undefined;
    this.go({ ...placeOf(this.graph, n, open), ...(show && { show }) });
  }
  /** Out of a form or the earlier versions, back to the part they belong to. */
  leave(place: ArgumentPlace): void {
    if (!place.at) { this.list(); return; }
    const to: Place = { screen: 'argument', root: place.root, at: place.at }, { history } = this.leaf as unknown as { history?: { backHistory?: { state?: { state?: { place?: Place } } }[]; back?(): Promise<void> } };
    // Otherwise the way back would lead to the same place twice. Not in the official API, so it may be missing.
    if (history?.back && JSON.stringify(history.backHistory?.at(-1)?.state?.state?.place) === JSON.stringify(to)) this.plugin.run(history.back()); else this.go(to);
  }
  list(): void { this.go({ screen: 'home', tab: this.memory.tab }); }

  find(key: string | undefined): Item | undefined {
    if (!key) return undefined;
    const g = this.graph;
    return g.premises.get(key) ?? g.syllogisms.get(key) ?? g.byId.get(key)?.[0];
  }
  statement(key: string | undefined | null): PremiseNode | null { const n = this.find(key ?? undefined); return n && isStatement(n) ? n : null; }

  // ---------- Forms ----------

  draftKey(p: ArgumentPlace): string { return JSON.stringify([p.at, p.show]); }
  /** What was typed into the form of this place so far. A new argument is also kept on the device, because the phone may close the app. */
  draft<T>(p: ArgumentPlace): T | null {
    return (this.memory.drafts.get(this.draftKey(p)) ?? (!p.at && p.show?.kind === 'prove' ? this.app.loadLocalStorage(FRESH) : null)) as T | null;
  }
  unfinished(at: string): Show | null {
    const key = [...this.memory.drafts.keys()].find((k) => (JSON.parse(k) as [string])[0] === at);
    return key && at ? (JSON.parse(key) as [string, Show])[1] : null;
  }
  keepDraft(p: ArgumentPlace, draft: unknown): void {
    if (draft) this.memory.drafts.set(this.draftKey(p), draft); else this.memory.drafts.delete(this.draftKey(p));
    if (!p.at && p.show?.kind === 'prove') this.app.saveLocalStorage(FRESH, draft);
  }

  // ---------- Drawing ----------

  private closeArgument(): void { if (this.argument) { this.removeChild(this.argument); this.argument = null; } }
  private keepScroll(): void { const page = this.contentEl.querySelector('.syl-home'); if (page && this.drawn) this.memory.scroll.set(this.drawn, page.scrollTop); }
  private refresh(): void {
    copied = new Set([...this.graph.byId].flatMap(([key, all]) => (all.length > 1 ? [key] : [])));
    if (this.argument && this.place.screen === 'argument') this.argument.refresh(); else { this.keepScroll(); this.draw(); }
  }
  draw(): void {
    const { contentEl: el, place, plugin: { store } } = this;
    el.addClass('syl', 'syl-view');
    el.lang = locale();
    if (!store.ready) { this.closeArgument(); el.empty(); quiet(el.createDiv({ cls: 'syl-home' }), t('Reading notes …')); return; }
    copied = new Set([...store.index.graph.byId].flatMap(([key, all]) => (all.length > 1 ? [key] : [])));
    if (place.screen === 'argument') {
      if (this.argument) { this.argument.show(place); return; }
      el.empty();
      this.argument = this.addChild(new Argument(el, this, place));
      return;
    }
    const again = this.drawn === place.tab && !this.argument ? keepFocus(el) : () => undefined;
    this.closeArgument();
    el.empty();
    this.memory.tab = place.tab;
    this.drawn = place.tab;
    home(el, this, place.tab).scrollTop = this.memory.scroll.get(place.tab) ?? 0;
    again();
  }
}
