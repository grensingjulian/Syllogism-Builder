import { FuzzySuggestModal, MarkdownRenderChild, Notice, Platform, Plugin, getLanguage, type Editor, type WorkspaceLeaf } from 'obsidian';
import type { SyllogismNode } from './core/graph.ts';
import { setLanguage, t } from './i18n.ts';
import { SettingsTab } from './settings.ts';
import { syllogismCard } from './ui/card.ts';
import { placeOf, SyllogismView, VIEW, type Place } from './ui/view.ts';
import { DEFAULTS, Store, type Settings } from './vault/store.ts';
import { Tracker } from './vault/tracker.ts';

export default class SyllogismBuilder extends Plugin {
  settings: Settings = { ...DEFAULTS };
  readonly isPhone = Platform.isPhone;
  store!: Store;
  tracker!: Tracker;

  override async onload(): Promise<void> {
    setLanguage(getLanguage());
    await this.readSettings();
    this.store = new Store(this.app, () => this.settings);
    this.tracker = new Tracker(this.app, this.store);
    this.registerView(VIEW, (leaf) => new SyllogismView(leaf, this));
    this.addRibbonIcon('triangle', 'Syllogism Builder', () => this.run(this.open()));
    this.addCommand({ id: 'open', name: t('Open'), callback: () => this.run(this.open()) });
    this.addCommand({ id: 'new-syllogism', name: t('New argument'), callback: () => this.run(this.open({ screen: 'argument', root: '', at: '', show: { kind: 'prove' } })) });
    this.addCommand({ id: 'insert-card', name: t('Insert syllogism card'), editorCallback: (editor) => new PickSyllogism(this, editor).open() });
    this.registerMarkdownCodeBlockProcessor('syllogism', (source, el, ctx) => { ctx.addChild(new CardBlock(el, source.trim(), ctx.sourcePath, this)); });
    this.addSettingTab(new SettingsTab(this.app, this));
    this.store.watch(this);
    this.tracker.watch(this);
    this.app.workspace.onLayoutReady(() => this.run(this.store.load().then(() => this.tracker.start())));
  }
  override async onExternalSettingsChange(): Promise<void> {
    const before = this.settings.folder;
    await this.readSettings();
    if (this.settings.folder !== before) await this.store.load();
  }
  private async readSettings(): Promise<void> { this.settings = { ...DEFAULTS, ...((await this.loadData()) as Partial<Settings> | null) }; }
  async setFolder(folder: string): Promise<void> {
    this.settings.folder = folder.trim() || DEFAULTS.folder;
    await this.saveData(this.settings);
    await this.store.load();
  }

  /** Errors reach the reader instead of only the console. */
  run(p: Promise<unknown>): void {
    p.catch((e: unknown) => { console.error('Syllogism Builder', e); new Notice(t('Something went wrong: {0}', e instanceof Error ? e.message : String(e)), 10000); });
  }

  async open(place?: Place): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) { leaf = workspace.getLeaf('tab'); await leaf.setViewState({ type: VIEW, active: true }); }
    await workspace.revealLeaf(leaf);
    if (place && leaf.view instanceof SyllogismView) leaf.view.go(place);
  }
  async openNote(path: string, from?: WorkspaceLeaf): Promise<void> {
    const { workspace } = this.app, file = this.store.file(path);
    const there = workspace.getLeavesOfType('markdown').find((l) => l.getViewState().state?.['file'] === path);
    // On the phone the note takes the place of the map, so that „back“ leads to them again.
    if (this.isPhone && from) await from.openFile(file);
    else if (there) await workspace.revealLeaf(there);
    else await workspace.getLeaf('tab').openFile(file);
  }
}

/** The card inside a note. */
class CardBlock extends MarkdownRenderChild {
  private id: string;
  private path: string;
  private plugin: SyllogismBuilder;
  constructor(el: HTMLElement, id: string, path: string, plugin: SyllogismBuilder) { super(el); this.id = id; this.path = path; this.plugin = plugin; }
  override onload(): void { this.register(this.plugin.store.onChange(() => this.draw())); this.draw(); }
  private draw(): void {
    const { store } = this.plugin, el = this.containerEl;
    el.empty();
    el.addClass('syl', 'syl-block');
    if (!store.ready) return;
    const g = store.index.graph, found = this.id === 'this' ? g.syllogisms.get(this.path) : g.byId.get(this.id)?.find((n): n is SyllogismNode => n.note.kind === 'syllogism');
    if (found) syllogismCard(el, found, (n) => this.plugin.run(this.plugin.open(placeOf(g, n))));
    else el.createDiv({ cls: 'syl-quiet', text: this.id === 'this' ? t('This note is not a syllogism in the folder “{0}”.', store.base) : t('No syllogism with the ID “{0}”.', this.id) });
  }
}

class PickSyllogism extends FuzzySuggestModal<SyllogismNode> {
  private plugin: SyllogismBuilder;
  private editor: Editor;
  constructor(plugin: SyllogismBuilder, editor: Editor) { super(plugin.app); this.plugin = plugin; this.editor = editor; this.setPlaceholder(t('Which syllogism?')); }
  override getItems(): SyllogismNode[] { return [...this.plugin.store.index.graph.syllogisms.values()].filter((s) => s.note.id); }
  override getItemText(s: SyllogismNode): string { return [s.conclusion?.premise?.statement ?? s.name, ...s.premises.map((r) => r.premise?.statement ?? '')].join(' · '); }
  override onChooseItem(s: SyllogismNode): void {
    const at = this.editor.getCursor(), before = this.editor.getLine(at.line).slice(0, at.ch).trim() ? '\n\n' : '';
    this.editor.replaceSelection(`${before}\`\`\`syllogism\n${s.note.id}\n\`\`\`\n`);
  }
}
