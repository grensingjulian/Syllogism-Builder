// Everything that touches the vault: reading into the index, and every single write.
import { MarkdownView, TFile, normalizePath, type App, type CachedMetadata, type Plugin, type TAbstractFile } from 'obsidian';
import { check, type DeviceState, type Finding } from '../core/checks.ts';
import { NoteIndex } from '../core/graph.ts';
import { freeName, nameSet } from '../core/names.ts';
import { parseNote } from '../core/parse.ts';
import { historyFile, snapshot, type Snapshot } from '../core/version.ts';

export interface Settings { folder: string }
export const DEFAULTS: Settings = { folder: 'Syllogism Builder' };
type Folder = 'Premises' | 'Syllogisms' | 'History';

const lf = (s: string) => s.replace(/\r\n/g, '\n');

export class Store {
  readonly index: NoteIndex;
  ready = false;
  private app: App;
  private settings: () => Settings;
  private found: Finding[] | null = null;
  private listeners = new Set<() => void>();
  private timer = 0;
  private run = 0;
  /** What the plugin itself last wrote into an open editor, so that it is not taken for typing. */
  private written = new Map<string, string>();

  constructor(app: App, settings: () => Settings) {
    this.app = app;
    this.settings = settings;
    this.index = new NoteIndex((target, from) => app.metadataCache.getFirstLinkpathDest(target, from)?.path ?? null);
  }

  get base(): string { return normalizePath(this.settings().folder.trim() || DEFAULTS.folder); }
  folder(name: Folder): string { return `${this.base}/${name}`; }
  /** A premise or syllogism may lie in any subfolder of the base folder, only the history is something else. */
  private mine(path: string): boolean { return path.startsWith(`${this.base}/`) && path.endsWith('.md'); }
  private isHistory(path: string): boolean { return path.startsWith(`${this.folder('History')}/`); }
  isNote(path: string): boolean { return this.mine(path) && !this.isHistory(path); }

  // ---------- Reading ----------

  watch(plugin: Plugin): void {
    const { metadataCache, vault } = this.app;
    plugin.registerEvent(metadataCache.on('changed', (file, data, cache) => {
      if (!this.ready || !this.mine(file.path)) return;
      if (this.isHistory(file.path)) this.takeHistory(file.path, cache);
      else if (!this.index.set(file.path, data)) return;
      this.changed();
    }));
    plugin.registerEvent(vault.on('create', (file) => { if (this.ready && this.isNote(file.path)) this.index.forgetLinks(); }));
    plugin.registerEvent(vault.on('delete', (file) => { if (this.mine(file.path)) { this.index.delete(file.path); this.changed(); } }));
    plugin.registerEvent(vault.on('rename', (file, old) => void this.renamed(file, old)));
    plugin.register(() => { window.clearTimeout(this.timer); this.listeners.clear(); });
  }
  private async renamed(file: TAbstractFile, old: string): Promise<void> {
    if (!(file instanceof TFile) || !(this.mine(file.path) || this.mine(old))) return;
    if (this.isNote(file.path) && this.isNote(old) && this.index.notes.has(old)) this.index.rename(old, file.path);
    else {
      this.index.delete(old);
      if (this.isHistory(file.path)) this.takeHistory(file.path, this.app.metadataCache.getFileCache(file));
      else if (this.isNote(file.path)) this.index.set(file.path, await this.app.vault.cachedRead(file));
    }
    this.changed();
  }
  private takeHistory(path: string, cache: CachedMetadata | null): void {
    const h = historyFile(path, this.folder('History'), cache?.frontmatter);
    if (h) this.index.setHistory(h);
  }

  async load(): Promise<void> {
    const run = ++this.run;
    this.ready = false;
    const files = this.app.vault.getMarkdownFiles().filter((f) => this.mine(f.path)), texts = new Map<string, string>();
    const notes = files.filter((f) => !this.isHistory(f.path));
    for (let i = 0; i < notes.length; i += 100) await Promise.all(notes.slice(i, i + 100).map(async (f) => {
      // One unreadable file must not hide all the others.
      try { texts.set(f.path, await this.app.vault.cachedRead(f)); } catch (e) { console.error(`Syllogism Builder: ${f.path}`, e); }
    }));
    if (run !== this.run) return;
    this.index.clear();
    for (const [path, text] of texts) this.index.set(path, text);
    for (const f of files) if (this.isHistory(f.path)) this.takeHistory(f.path, this.app.metadataCache.getFileCache(f));
    this.ready = true;
    this.changed();
  }

  onChange(f: () => void): () => void { this.listeners.add(f); return () => this.listeners.delete(f); }
  /** Several changes at once lead to one redraw. */
  changed(): void {
    this.found = null;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { for (const f of [...this.listeners]) f(); }, 60);
  }

  /** Loose ends, worked out once after each change. */
  findings(device: DeviceState): Finding[] { return (this.found ??= check(this.index, (l, from) => !!this.index.follow(l.target, from), device)); }

  file(path: string): TFile {
    const f = this.app.vault.getFileByPath(path);
    if (!f) throw new Error(`File not found: ${path}`);
    return f;
  }
  read(path: string): Promise<string> { return this.app.vault.read(this.file(path)); }
  /** From the text, because the index may be a moment behind. */
  snapshot(path: string, text: string): Snapshot | null {
    return snapshot(text, this.file(path).basename, (target) => {
      const to = this.index.follow(target, path), note = to && this.index.notes.get(to), file = to && this.app.vault.getFileByPath(to);
      return note && file && note.kind === 'premise' ? { id: note.id, name: file.basename, version: note.version } : null;
    });
  }

  // ---------- Writing ----------

  private views(path: string): MarkdownView[] {
    return this.app.workspace.getLeavesOfType('markdown').flatMap((l) => (l.view instanceof MarkdownView && l.view.file?.path === path ? [l.view] : []));
  }
  wroteItself(path: string, text: string): boolean { return this.written.get(path) === lf(text); }

  /** Changes the text of a note: through the editor if it is open for writing, otherwise in the background. */
  async change(path: string, f: (src: string) => string): Promise<void> {
    const file = this.file(path), view = this.views(path).find((v) => v.getMode() === 'source');
    if (!view) { await this.app.vault.process(file, (src) => this.remember(path, f(src))); await this.reindex(path); return; }
    const { editor } = view, old = editor.getValue(), next = lf(f(old));
    if (next !== old) {
      this.written.set(path, next);
      // Only the part that differs, so that cursor, folds and undo stay as they are.
      let a = 0, z = 0;
      while (a < old.length && a < next.length && old[a] === next[a]) a++;
      while (z < old.length - a && z < next.length - a && old[old.length - 1 - z] === next[next.length - 1 - z]) z++;
      editor.replaceRange(next.slice(a, next.length - z), editor.offsetToPos(a), editor.offsetToPos(old.length - z));
    }
    await view.save();
    await this.reindex(path);
  }
  private remember(path: string, text: string): string { this.written.set(path, lf(text)); return text; }

  async properties(path: string, f: (p: Record<string, unknown>) => void): Promise<void> {
    for (const v of this.views(path)) await v.save(); // otherwise Obsidian would have to merge typing that is not saved yet
    const file = this.file(path);
    await this.app.fileManager.processFrontMatter(file, f);
    this.remember(path, await this.app.vault.read(file));
    if (this.isHistory(path)) return;
    await this.reindex(path);
  }
  /** Straight after a write, so that the next step does not work with old data. */
  private async reindex(path: string): Promise<void> { if (this.isNote(path) && this.index.set(path, await this.read(path))) this.changed(); }

  async ensureFolder(path: string): Promise<void> {
    let at = '';
    for (const part of path.split('/')) {
      at = at ? `${at}/${part}` : part;
      if (this.app.vault.getAbstractFileByPath(at)) continue;
      try { await this.app.vault.createFolder(at); } catch (e) { if (!this.app.vault.getAbstractFileByPath(at)) throw e; } // sync may have been faster
    }
  }
  /** Creates a note under a name that exists nowhere else in the vault. */
  async create(folder: string, name: string, text: string): Promise<TFile> {
    await this.ensureFolder(folder);
    const free = freeName(name, nameSet(this.app.vault.getMarkdownFiles().map((f) => f.basename)));
    const file = await this.app.vault.create(normalizePath(`${folder}/${free}.md`), text);
    if (parseNote(text)) { this.index.set(file.path, text); this.changed(); }
    return file;
  }
  async createHistory(path: string, text: string, fingerprint: string | null): Promise<void> {
    await this.ensureFolder(path.slice(0, path.lastIndexOf('/')));
    await this.app.vault.create(path, text);
    const h = historyFile(path, this.folder('History'), { fingerprint });
    if (h) this.index.setHistory(h);
    this.changed();
  }
  /** What to write between the brackets of a link. */
  linkTo(path: string, from: string): string { return this.app.metadataCache.fileToLinktext(this.file(path), from, true); }
}
