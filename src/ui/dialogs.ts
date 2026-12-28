import { Modal, Notice, SuggestModal } from 'obsidian';
import { lostId } from '../core/checks.ts';
import { diff } from '../core/diff.ts';
import { exportProof } from '../core/export.ts';
import type { PremiseNode, SyllogismNode } from '../core/graph.ts';
import { fileName, newId } from '../core/names.ts';
import { similar } from '../core/search.ts';
import { contentOf, oneLine, sections } from '../core/text.ts';
import { CERTAINTIES, PROOFS, type Certainty, type Link, type ProofKind } from '../core/types.ts';
import { readHistory, type Snapshot } from '../core/version.ts';
import { conclusionLine, newPremise, replaceSection, updateLinks, type NewRef } from '../core/write.ts';
import { t } from '../i18n.ts';
import { certaintyName, proofName, roleName } from '../labels.ts';
import { premiseRow } from './lists.ts';
import { button, quiet, section, select, textarea } from './parts.ts';
import { keyOf, type SyllogismView } from './view.ts';

type Node = PremiseNode | SyllogismNode;
const nameOf = (n: Node) => ('statement' in n ? n.statement : n.conclusion?.premise?.statement ?? n.name);

abstract class Dialog extends Modal {
  protected view: SyllogismView;
  constructor(view: SyllogismView, title: string) {
    super(view.app);
    this.view = view;
    this.modalEl.addClass('syl', 'syl-dialog');
    this.setTitle(title);
  }
  override onClose(): void { this.contentEl.empty(); }
  protected run(p: Promise<unknown>): void { this.view.plugin.run(p); }
}

// ---------- Premise ----------

/** One entry per line, without the dashes of the Markdown list. Anything more than a plain list is shown as it is. */
const asLines = (raw: string) => (raw.split('\n').every((l) => !l.trim() || /^- \S/.test(l)) ? raw.replace(/^- /gm, '') : raw);
const asList = (s: string) => s.split('\n').map((l) => (!l.trim() || /^(\s|[-*+] |\d+[.)] )/.test(l) ? l : `- ${l}`)).join('\n').trim();

export class PremiseEditor extends Dialog {
  private p: PremiseNode | null;
  constructor(view: SyllogismView, p: PremiseNode | null) { super(view, p ? t('Edit premise') : t('New premise')); this.p = p; }
  override onOpen(): void { this.run(this.fill()); }
  private async fill(): Promise<void> {
    const { contentEl: el, p, view } = this, { store } = view.plugin;
    const src = p ? await store.read(p.path) : '', all = sections(src, ['statement', 'terms', 'sources', 'contradicts', 'objections', 'notes']);
    const raw = { statement: contentOf(src, all.get('statement')), terms: contentOf(src, all.get('terms')), sources: contentOf(src, all.get('sources')) };
    const v = { statement: raw.statement, terms: asLines(raw.terms), sources: asLines(raw.sources), certainty: p?.note.certainty ?? 'unrated', proof: p?.note.proof ?? null }, start = { ...v };
    const area = textarea(el, t('Statement'), v.statement, (x) => { v.statement = x; hint(); }, t('One statement that is true or false'), true);
    const found = el.createDiv({ cls: 'syl-suggest' });
    const hint = () => {
      found.empty();
      save.disabled = !v.statement.trim();
      const hits = similar(v.statement, [...store.index.graph.premises.values()].filter((x) => x.path !== p?.path), (x) => x.statement, 3).filter((h) => h.score > 0.6);
      if (!hits.length) return;
      quiet(found, t('Similar premises'));
      for (const h of hits) premiseRow(found, h.item, () => { this.close(); view.go({ page: 'premise', id: keyOf(h.item) }); });
    };
    const pair = el.createDiv({ cls: 'syl-pair' });
    select(pair, t('Certainty'), CERTAINTIES.map((c) => [c, certaintyName(c)] as const), v.certainty as Certainty, (x) => { v.certainty = x; });
    select(pair, t('Proof type'), [['', t('not set')] as const, ...PROOFS.map((x) => [x, proofName(x)] as const)], (v.proof ?? '') as ProofKind | '', (x) => { v.proof = x || null; });
    textarea(el, t('Terms'), v.terms, (x) => { v.terms = x; }, t('One per line: term: definition'));
    textarea(el, t('Sources'), v.sources, (x) => { v.sources = x; }, t('One per line'));
    const act = el.createDiv({ cls: 'syl-actions' });
    const save = button(act, t('Save'), () => { save.disabled = true; this.run(this.save(v, start).finally(() => { save.disabled = false; })); }, 'main');
    button(act, t('Cancel'), () => this.close());
    hint();
    if (!p) area.focus();
  }
  private async save(v: { statement: string; terms: string; sources: string; certainty: Certainty; proof: ProofKind | null }, start: typeof v): Promise<void> {
    const { store, tracker } = this.view.plugin, { p } = this;
    if (p) {
      if (v.certainty !== start.certainty || v.proof !== start.proof) await store.properties(p.path, (x) => { x['certainty'] = v.certainty; x['proof'] = v.proof; });
      if (v.statement !== start.statement || v.terms !== start.terms || v.sources !== start.sources) await tracker.edit(p.path, (src) => {
        let out = v.statement === start.statement ? src : replaceSection(src, 'statement', v.statement);
        if (v.terms !== start.terms) out = replaceSection(out, 'terms', asList(v.terms));
        return v.sources === start.sources ? out : replaceSection(out, 'sources', asList(v.sources));
      });
      this.close();
      return;
    }
    const id = newId('premise', store.index.graph.byId), file = await store.create(store.folder('Premises'), fileName(oneLine(v.statement), 'Premise'), newPremise({ id, statement: v.statement, terms: asList(v.terms), sources: asList(v.sources), certainty: v.certainty, proof: v.proof }));
    await tracker.begin(file.path);
    this.close();
    this.view.go({ page: 'premise', id });
  }
}

// ---------- Comparing ----------

/** Both wordings next to each other, what differs is marked by a line as well as by colour. */
export function compare(el: HTMLElement, before: Snapshot | null, after: Snapshot, names: [string, string]): void {
  const text = (s: Snapshot): [string, string][] => (s.kind === 'premise'
    ? [[t('Statement'), s.statement], [t('Terms'), s.terms]]
    : [[t('Premises'), s.refs.filter((r) => r.role !== 'conclusion').map((r) => `${roleName(r.role)}: ${r.name}${r.version ? ` (v${r.version})` : ''}`).join('\n')], [t('Conclusion'), s.refs.filter((r) => r.role === 'conclusion').map((r) => `${r.name}${r.version ? ` (v${r.version})` : ''}`).join('\n')]]);
  const box = el.createDiv({ cls: 'syl-compare' }), left = box.createDiv(), right = box.createDiv();
  left.createDiv({ cls: 'syl-label', text: names[0] });
  right.createDiv({ cls: 'syl-label', text: names[1] });
  if (!before) quiet(left, t('This version was not saved.'));
  const a = before ? text(before) : [], b = text(after);
  b.forEach(([title, now], i) => {
    const was = a[i]?.[1] ?? '';
    if (!was && !now) return;
    const pieces = before ? diff(was, now) : [{ text: now, kind: 'same' as const }];
    for (const [side, skip] of [[left, 'new'], [right, 'old']] as const) {
      if (side === left && !before) continue;
      if (i) side.createDiv({ cls: 'syl-quiet', text: title });
      const p = side.createEl('p', { cls: 'syl-row-title' });
      for (const x of pieces) if (x.kind !== skip) { if (x.kind === 'same') p.appendText(x.text); else p.createEl(x.kind === 'old' ? 'del' : 'ins', { text: x.text }); }
    }
  });
}
async function saved(view: SyllogismView, path: string | undefined): Promise<Snapshot | null> { return path ? readHistory(await view.plugin.store.read(path)) : null; }
async function current(view: SyllogismView, n: Node): Promise<Snapshot> {
  const { store } = view.plugin, s = store.snapshot(n.path, await store.read(n.path));
  if (!s) throw new Error(t('This note no longer exists.'));
  return s;
}

/** The syllogism uses an older version of a premise. */
export class ReviewDialog extends Dialog {
  private s: SyllogismNode;
  constructor(view: SyllogismView, s: SyllogismNode) { super(view, t('Does the argument still hold?')); this.s = s; }
  override onOpen(): void { this.run(this.fill()); }
  private async fill(): Promise<void> {
    const { contentEl: el, s, view } = this, { index } = view.plugin.store;
    el.createEl('p', { cls: 'syl-statement', text: `∴ ${nameOf(s)}` });
    for (const r of [...s.premises, ...(s.conclusion ? [s.conclusion] : [])]) {
      if (!r.outdated || !r.premise) continue;
      const box = section(el, roleName(r.role)), old = index.savedVersion(r.premise.note.id ?? '', r.link.version!);
      compare(box, await saved(view, old?.path), await current(view, r.premise), [t('Old: version {0}', r.link.version!), t('New: version {0}', r.premise.note.version)]);
    }
    const act = el.createDiv({ cls: 'syl-actions' });
    const holds = button(act, t('Still holds'), () => { holds.disabled = true; this.run(this.accept().then(() => this.close())); }, 'main');
    button(act, t('Open syllogism'), () => { this.close(); this.run(view.plugin.openNote(s.path, view.leaf)); });
  }
  private accept(): Promise<void> {
    const { store, tracker } = this.view.plugin;
    return tracker.edit(this.s.path, (src) => updateLinks(src, (l) => {
      const now = store.index.graph.premises.get(store.index.follow(l.target, this.s.path) ?? '')?.note.version;
      return l.version !== null && now && now > l.version ? { version: now } : null;
    }));
  }
}

export class HistoryDialog extends Dialog {
  private n: Node;
  constructor(view: SyllogismView, n: Node) { super(view, t('History')); this.n = n; }
  override onOpen(): void { this.run(this.fill()); }
  private async fill(): Promise<void> {
    const { contentEl: el, n, view } = this, { store } = view.plugin, now = await current(view, n);
    const all: { name: string; s: Snapshot; saved: string }[] = [{ name: t('Now (version {0})', now.version), s: now, saved: '' }];
    for (const h of store.index.historyOf(n.note.id ?? '').reverse()) {
      const s = readHistory(await store.read(h.path));
      if (s) all.push({ name: h.copy ? t('Version {0}, second copy', h.version) : t('Version {0}', h.version), s, saved: s.saved });
    }
    el.empty();
    if (all.length === 1) { quiet(el, t('Nothing saved yet. The first version is saved as soon as you change this note here.')); return; }
    let from = Math.min(all.length - 1, all[1]!.s.version === now.version && all.length > 2 ? 2 : 1), to = 0;
    const pair = el.createDiv({ cls: 'syl-pair' }), options = all.map((x, i) => [String(i), [x.name, x.saved].filter(Boolean).join(' · ')] as const), box = el.createDiv();
    const act = el.createDiv({ cls: 'syl-actions' });
    const draw = () => {
      box.empty(); act.empty();
      compare(box, all[from]!.s, all[to]!.s, [all[from]!.name, all[to]!.name]);
      if (from) button(act, t('Restore version {0}', all[from]!.s.version), () => this.run(this.restore(all[from]!.s).then(() => this.close())), 'main');
    };
    select(pair, t('Compare'), options, String(from), (v) => { from = Number(v); draw(); });
    select(pair, t('with'), options, String(to), (v) => { to = Number(v); draw(); });
    draw();
  }
  /** The old wording becomes a new version. */
  private async restore(s: Snapshot): Promise<void> {
    const { store, tracker } = this.view.plugin, { path } = this.n;
    if (s.kind === 'premise') { await tracker.edit(path, (src) => replaceSection(replaceSection(src, 'statement', s.statement), 'terms', s.terms)); return; }
    const lost: string[] = [], refs = s.refs.flatMap((r) => {
      const to = r.id ? store.index.graph.byId.get(r.id)?.find((x) => x.note.kind === 'premise') : undefined;
      if (!to) { lost.push(r.name); return []; }
      return [{ role: r.role, target: store.linkTo(to.path, path), version: r.version ?? to.note.version }];
    });
    if (lost.length) throw new Error(t('These notes no longer exist: {0}', lost.join(', ')));
    const end = refs.find((r) => r.role === 'conclusion'), premises = refs.filter((r): r is NewRef => r.role !== 'conclusion');
    await tracker.edit(path, (src) => replaceSection(replaceSection(src, 'premises', premises.map((r) => `- ${r.role[0]!.toUpperCase()}${r.role.slice(1)}: [[${r.target}]] (v${r.version})`).join('\n')), 'conclusion', end ? conclusionLine(end) : ''));
  }
}

/** The note and its history disagree about one version. */
export class ChangeDialog extends Dialog {
  private n: Node;
  private copy: string | null;
  constructor(view: SyllogismView, n: Node, copy: string | null) { super(view, copy ? t('Two texts for one version') : t('Changed outside this device')); this.n = n; this.copy = copy; }
  override onOpen(): void { this.run(this.fill()); }
  private async fill(): Promise<void> {
    const { contentEl: el, n, view, copy } = this, { store, tracker } = view.plugin, { version, id } = n.note;
    const kept = store.index.savedVersion(id ?? '', version), act = createDiv({ cls: 'syl-actions' });
    if (copy) {
      const other = await saved(view, copy), same = other && (await saved(view, store.index.savedVersion(id ?? '', other.version)?.path));
      if (other) compare(el, same, other, [t('Saved as version {0}', other.version), t('Second copy')]);
      button(act, t('Remove the copy'), () => this.run(this.app.fileManager.trashFile(store.file(copy)).then(() => this.close())), 'main');
      button(act, t('Keep both'), () => this.close());
    } else {
      compare(el, await saved(view, kept?.path), await current(view, n), [t('Saved as version {0}', version), t('In the note now')]);
      button(act, t('Save as new version'), () => this.run(tracker.decide(n.path, true).then(() => this.close())), 'main');
      button(act, t('Only a typo'), () => this.run(tracker.decide(n.path, false).then(() => this.close())));
    }
    el.append(act);
  }
}

/** A link leads nowhere. The last saved version knows the ID it had. */
export class RepairDialog extends Dialog {
  private n: Node;
  private link: Link;
  private role: string;
  constructor(view: SyllogismView, n: Node, link: Link, role: string) { super(view, t('Broken link')); this.n = n; this.link = link; this.role = role; }
  override onOpen(): void { this.run(this.fill()); }
  private async fill(): Promise<void> {
    const { contentEl: el, n, link, role, view } = this, { store, tracker } = view.plugin, g = store.index.graph;
    const last = await saved(view, store.index.historyOf(n.note.id ?? '').filter((h) => !h.copy).pop()?.path);
    const id = last?.kind === 'syllogism' ? lostId(last.refs, role, link) : null, to = id ? g.byId.get(id)?.find((x): x is PremiseNode => 'statement' in x) : undefined;
    el.createDiv({ cls: 'syl-label', text: roleName(role) });
    el.createEl('p', { cls: 'syl-statement', text: link.text });
    quiet(el, to ? t('This premise now has another name:') : t('No premise with this name was found, and the history does not know which one it was.'));
    if (to) el.createEl('p', { cls: 'syl-statement', text: to.statement });
    const act = el.createDiv({ cls: 'syl-actions' });
    if (to) button(act, t('Repair link'), () => this.run(tracker.edit(n.path, (src) => updateLinks(src, (l, r) => (l.target === link.target && r === role ? { target: store.linkTo(to.path, n.path) } : null))).then(() => this.close())), 'main');
    button(act, t('Open note'), () => { this.close(); this.run(view.plugin.openNote(n.path, view.leaf)); });
  }
}

export class DuplicateDialog extends Dialog {
  private all: Node[];
  constructor(view: SyllogismView, all: Node[]) { super(view, t('Which note gets a new ID?')); this.all = all; }
  override onOpen(): void {
    const { contentEl: el, view } = this;
    quiet(el, t('These notes share the ID {0}, probably because a file was copied. The other one keeps the ID and its history.', this.all[0]!.note.id ?? ''));
    for (const n of this.all) {
      const box = el.createDiv({ cls: 'syl-row' });
      box.createDiv({ cls: 'syl-row-title', text: nameOf(n) });
      quiet(box, n.path);
      button(box, t('New ID for this one'), () => this.run(view.plugin.tracker.giveNewId(n.path).then(() => this.close())));
    }
  }
}

// ---------- Choosing and exporting ----------

export class PickPremise extends SuggestModal<PremiseNode> {
  private view: SyllogismView;
  private act: (p: PremiseNode) => void;
  constructor(view: SyllogismView, act: (p: PremiseNode) => void) { super(view.app); this.view = view; this.act = act; this.modalEl.addClass('syl', 'syl-pick'); this.setPlaceholder(t('Which premise?')); }
  override getSuggestions(query: string): PremiseNode[] {
    const g = this.view.plugin.store.index.graph, all = [...g.premises.values()];
    // Without a search, those with the most to show come first: conclusions that carry nothing further.
    if (!query.trim()) return all.filter((p) => g.provenBy.has(p.path)).sort((a, b) => Number(g.usedIn.has(a.path)) - Number(g.usedIn.has(b.path)) || a.statement.localeCompare(b.statement)).slice(0, 50);
    return similar(query, all, (p) => p.statement, 50).map((x) => x.item);
  }
  override renderSuggestion(p: PremiseNode, el: HTMLElement): void { el.createDiv({ cls: 'syl-row-title', text: p.statement }); }
  override onChooseSuggestion(p: PremiseNode): void { this.act(p); }
}

export async function exportNote(view: SyllogismView, p: PremiseNode): Promise<void> {
  const { store } = view.plugin, file = await store.create(store.base, fileName(`${t('Proof')} - ${p.statement}`, t('Proof')), exportProof(store.index.graph, p.path));
  new Notice(t('Exported: {0}', file.path));
  await view.plugin.openNote(file.path, view.leaf);
}
