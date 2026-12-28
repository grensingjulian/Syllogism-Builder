// Raises versions: once per edit, only for edits made on this device, and never while somebody is typing.
import { FileView, Notice, type App, type Editor, type MarkdownFileInfo, type MarkdownView, type Plugin } from 'obsidian';
import { snapshotOf } from '../core/graph.ts';
import { newId } from '../core/names.ts';
import { updateLinks } from '../core/write.ts';
import { fingerprint, historyText, readHistory, sameContent, settle, type EditSession, type Snapshot } from '../core/version.ts';
import { t } from '../i18n.ts';
import type { Store } from './store.ts';

interface Device { sessions: Record<string, EditSession>; conflicts: Record<string, number> }
const KEY = 'syllogism-builder-device';
export const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };

export class Tracker {
  private app: App;
  private store: Store;
  /** Stays on this device: another one must not think that it was edited there. */
  private device: Device;
  /** Notes typed in since they were opened, whether or not the wording changed */
  private touched = new Set<string>();
  /** One thing after the other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(app: App, store: Store) {
    this.app = app;
    this.store = store;
    this.device = { sessions: {}, conflicts: {}, ...(app.loadLocalStorage(KEY) as Partial<Device> | null) };
  }
  private save(): void { this.app.saveLocalStorage(KEY, this.device); }
  private enqueue<T>(f: () => Promise<T>): Promise<T> {
    const p = this.queue.then(f);
    this.queue = p.catch(() => undefined);
    return p;
  }
  private report = (e: unknown) => { console.error('Syllogism Builder', e); new Notice(t('Something went wrong: {0}', e instanceof Error ? e.message : String(e)), 10000); };

  editing = (path: string): boolean => path in this.device.sessions;
  conflict = (id: string, version: number): boolean => this.device.conflicts[id] === version;

  watch(plugin: Plugin): void {
    const { workspace, vault } = this.app;
    plugin.registerEvent(workspace.on('editor-change', (editor, info) => this.typed(editor, info)));
    const left = () => this.checkLeft();
    plugin.registerEvent(workspace.on('active-leaf-change', left));
    plugin.registerEvent(workspace.on('file-open', left));
    plugin.registerEvent(workspace.on('layout-change', left));
    plugin.registerEvent(vault.on('rename', (file, old) => {
      if (this.touched.delete(old)) this.touched.add(file.path);
      const s = this.device.sessions[old];
      if (s) { delete this.device.sessions[old]; this.device.sessions[file.path] = s; this.save(); }
    }));
    // The phone may close the app at any time after this. The number goes into the note now, the rest follows when the note is left.
    plugin.registerDomEvent(document, 'visibilitychange', () => { if (document.hidden) void this.pause().catch(this.report); });
    plugin.registerEvent(workspace.on('quit', (tasks) => { tasks.addPromise(this.pause()); }));
  }
  /** Edits that were cut off when the app was closed. */
  start(): void { for (const path of Object.keys(this.device.sessions)) void this.enqueue(() => this.finish(path)).catch(this.report); }

  private typed(editor: Editor, info: MarkdownView | MarkdownFileInfo): void {
    const { file } = info;
    if (!file || !this.store.ready || !this.store.isNote(file.path)) return;
    const { path } = file, text = editor.getValue();
    if (this.store.wroteItself(path, text)) return;
    const g = this.store.index.graph, node = g.premises.get(path) ?? g.syllogisms.get(path), before = node && snapshotOf(node);
    void this.enqueue(async () => {
      // Obsidian reports changes that come from the file, for example through sync, just like typing. Only then do both say the same.
      const disk = await this.app.vault.cachedRead(file);
      if (disk.replace(/\r\n/g, '\n') === text) return;
      this.touched.add(path);
      const now = this.store.snapshot(path, text);
      if (this.device.sessions[path] || !before?.id || !now || sameContent(before, now)) return;
      this.device.sessions[path] = { baseline: before, raised: null };
      this.save();
    }).catch(this.report);
  }

  private checkLeft(): void {
    const view = this.app.workspace.getMostRecentLeaf()?.view, open = view instanceof FileView ? view.file?.path : undefined;
    void this.enqueue(async () => {
      for (const path of new Set([...this.touched, ...Object.keys(this.device.sessions)])) if (path !== open) await this.finish(path);
    }).catch(this.report);
  }
  private pause(): Promise<void> {
    return this.enqueue(async () => {
      for (const [path, s] of Object.entries(this.device.sessions)) {
        if (!this.app.vault.getFileByPath(path)) continue;
        await this.store.change(path, (src) => src); // saves what is still only in the editor
        const now = this.store.snapshot(path, await this.store.read(path));
        if (!now) continue;
        const o = settle(s, now);
        if (o.do !== 'raise' && o.do !== 'revert') continue;
        if (o.do === 'raise') await this.saveVersion(s.baseline, false);
        if (now.version !== o.version) await this.setVersion(path, o.version);
        s.raised = o.do === 'raise' ? o.version : null;
        this.save();
      }
    });
  }
  private setVersion(path: string, version: number): Promise<void> { return this.store.properties(path, (p) => { p['version'] = version; }); }

  /** The note was left: complete it, raise the version if its wording changed, keep the wording. */
  private async finish(path: string): Promise<void> {
    const s = this.device.sessions[path];
    this.touched.delete(path);
    try {
      if (!this.app.vault.getFileByPath(path)) return;
      let now = await this.complete(path);
      if (!now) return;
      const o = s ? settle(s, now) : { do: 'nothing' as const };
      if (o.do === 'leave') return;
      if (o.do === 'nothing') { await this.saveVersion(now, false); return; }
      if (now.version !== o.version) await this.setVersion(path, o.version);
      now = { ...now, version: o.version };
      if (o.do === 'revert') return;
      await this.saveVersion(o.from, false);
      const own = await this.saveVersion(now, true);
      this.announce(path, o.from, now, own === 'saved');
    } finally {
      if (s) { delete this.device.sessions[path]; this.save(); this.store.changed(); }
    }
  }

  /** Notes written by hand may lack an ID or the versions behind their links. */
  private async complete(path: string): Promise<Snapshot | null> {
    const { store } = this;
    const note = store.index.notes.get(path);
    if (note && !note.id) await store.properties(path, (p) => { p['id'] = newId(note.kind, store.index.graph.byId); p['version'] ??= 1; });
    const g = store.index.graph, versionOf = (target: string) => g.premises.get(store.index.follow(target, path) ?? '')?.note.version;
    const text = await store.read(path), full = updateLinks(text, (l) => { const v = l.version === null ? versionOf(l.target) : undefined; return v ? { version: v } : null; });
    if (full !== text) await store.change(path, () => full);
    return store.snapshot(path, full);
  }

  /** One file per version. What is already there is never replaced. */
  async saveVersion(s: Snapshot, isNew: boolean): Promise<'saved' | 'known' | 'conflict'> {
    if (!s.id) return 'known';
    const path = `${this.store.folder('History')}/${s.id}/v${s.version}.md`, there = this.app.vault.getFileByPath(path), print = fingerprint(s);
    if (!there) { await this.store.createHistory(path, historyText(s, today()), print); return 'saved'; }
    const old = readHistory(await this.app.vault.read(there));
    if (old && sameContent(old, s)) return 'known';
    if (!isNew) return 'known'; // the baseline differs from its history: that is already listed under loose ends
    this.device.conflicts[s.id] = s.version;
    this.save();
    new Notice(t('Version {0} was already saved with a different text. Nothing was overwritten. See loose ends.', s.version), 10000);
    return 'conflict';
  }

  private announce(path: string, from: Snapshot, to: Snapshot, saved: boolean): void {
    const notice = new Notice(createFragment((f) => {
      const box = f.createDiv({ cls: 'syl-notice' });
      box.createSpan({ text: t('Version {0}: {1}', to.version, to.name) });
      box.createEl('button', { text: t('Only a typo') }).addEventListener('click', () => { notice.hide(); void this.enqueue(() => this.typo(path, from.version, to, saved)).catch(this.report); });
    }), 15000);
  }
  /** Back to the old number. The saved wording stays, and the corrected one is noted as belonging to the same version. */
  private async typo(path: string, version: number, wrong: Snapshot, saved: boolean): Promise<void> {
    const now = this.store.snapshot(path, await this.store.read(path));
    if (!now || now.version !== wrong.version || !sameContent(now, wrong)) { new Notice(t('The note has been changed again in the meantime.')); return; }
    await this.setVersion(path, version);
    await this.accept({ ...now, version });
    const extra = saved && this.app.vault.getFileByPath(`${this.store.folder('History')}/${wrong.id}/v${wrong.version}.md`);
    if (extra) await this.app.fileManager.trashFile(extra);
  }
  private async accept(s: Snapshot): Promise<void> {
    if (await this.saveVersion(s, false) === 'saved') return;
    const print = fingerprint(s), h = this.store.index.savedVersion(s.id!, s.version);
    if (!print || !h || h.accepted.includes(print)) return;
    await this.store.properties(h.path, (p) => { p['accepted'] = [...(Array.isArray(p['accepted']) ? (p['accepted'] as unknown[]) : []), print]; });
    this.store.index.setHistory({ ...h, accepted: [...h.accepted, print] });
    this.store.changed();
  }

  // ---------- Changes the plugin makes when asked to ----------

  /** Changes the wording from the plugin's own interface. */
  edit(path: string, f: (src: string) => string): Promise<void> {
    return this.enqueue(async () => {
      const before = this.store.snapshot(path, await this.store.read(path));
      if (before && !this.device.sessions[path]) this.device.sessions[path] = { baseline: before, raised: null };
      await this.store.change(path, f);
      await this.finish(path);
    });
  }
  /** Decision about a change that came from elsewhere, or about a conflict. */
  decide(path: string, asNew: boolean): Promise<void> {
    return this.enqueue(async () => {
      const now = this.store.snapshot(path, await this.store.read(path));
      if (!now?.id) return;
      if (asNew) {
        const version = Math.max(now.version, ...this.store.index.historyOf(now.id).map((h) => h.version)) + 1;
        await this.setVersion(path, version);
        await this.saveVersion({ ...now, version }, true);
      } else await this.accept(now);
      if (this.device.conflicts[now.id] === now.version) { delete this.device.conflicts[now.id]; this.save(); }
      this.store.changed();
    });
  }
  /** For a note the plugin has just created. */
  begin(path: string): Promise<unknown> { return this.enqueue(async () => { const s = this.store.snapshot(path, await this.store.read(path)); if (s) await this.saveVersion(s, false); }); }
  giveNewId(path: string): Promise<void> {
    return this.enqueue(async () => {
      const note = this.store.index.notes.get(path);
      if (!note) return;
      await this.store.properties(path, (p) => { p['id'] = newId(note.kind, this.store.index.graph.byId); });
      const s = this.store.snapshot(path, await this.store.read(path));
      if (s) await this.saveVersion(s, false);
    });
  }
}
