// Page for a new or changed syllogism.
import { fileName, newId } from '../core/names.ts';
import { oneLine } from '../core/text.ts';
import { similar } from '../core/search.ts';
import type { PremiseNode } from '../core/graph.ts';
import { rank } from '../core/graph.ts';
import type { Role } from '../core/types.ts';
import { conclusionLine, newPremise, newSyllogism, replacePremises, replaceSection, type NewRef } from '../core/write.ts';
import { t } from '../i18n.ts';
import { roleName } from '../labels.ts';
import { drawCard, type CardLine } from './card.ts';
import { bar, button, quiet, textarea } from './parts.ts';
import { keyOf, type Place, type SyllogismView } from './view.ts';

/** Either an existing premise (key) or the wording of a new one. */
export interface Field { role: Role | 'conclusion'; key: string | null; text: string }
export interface Draft { /** The page it was begun on */ place: string; id: string; premises: Field[]; conclusion: Field; reasoning: string }
const STORED = 'syllogism-builder-draft';
const filled = (f: Field) => !!f.key || !!f.text.trim();
const empty = (d: Draft) => !filled(d.conclusion) && !d.premises.some(filled) && !d.reasoning.trim();

function begin(view: SyllogismView, place: Place & { page: 'edit' }): Draft {
  const s = place.id ? view.syllogism(place.id) : null;
  if (s) {
    const field = (role: Field['role'], premise: PremiseNode | null, text: string): Field => ({ role, key: premise && keyOf(premise), text: premise ? '' : text });
    return { place: JSON.stringify(place), id: place.id, premises: s.premises.map((r) => field(r.role, r.premise, r.link.text)), conclusion: field('conclusion', s.conclusion?.premise ?? null, s.conclusion?.link.text ?? ''), reasoning: s.note.reasoning };
  }
  const fresh: Draft = { place: JSON.stringify(place), id: '', premises: [{ role: 'major', key: null, text: '' }, { role: 'minor', key: null, text: '' }], conclusion: { role: 'conclusion', key: place.conclusion ?? null, text: '' }, reasoning: '' };
  // The phone may close the app in the middle of writing, so an unfinished draft is kept on the device.
  return place.conclusion ? fresh : (view.app.loadLocalStorage(STORED) as Draft | null) ?? fresh;
}

export function editorPage(el: HTMLElement, view: SyllogismView, place: Place & { page: 'edit' }): void {
  if (view.draft?.place !== JSON.stringify(place)) view.draft = null;
  const { plugin } = view, { store } = plugin, d = (view.draft ??= begin(view, place));
  const premises = () => [...store.index.graph.premises.values()];
  view.backLine(el);
  el.createEl('h2', { cls: 'syl-thesis', text: d.id ? t('Edit syllogism') : t('New syllogism') });
  const columns = el.createDiv({ cls: 'syl-columns' }), form = columns.createDiv(), side = columns.createDiv({ cls: 'syl-preview' });
  side.createDiv({ cls: 'syl-label', text: t('Preview') });
  const preview = side.createDiv();

  const line = (f: Field): CardLine | null => {
    if (!filled(f)) return null;
    const p = view.premise(f.key ?? undefined);
    return { role: f.role, statement: p?.statement ?? oneLine(f.text), certainty: p?.note.certainty ?? 'unrated', proof: p?.note.proof ?? null, premise: p, missing: false, outdated: false };
  };
  const changed = () => {
    if (!d.id) view.app.saveLocalStorage(STORED, empty(d) ? null : d);
    preview.empty();
    const lines = d.premises.flatMap((f) => line(f) ?? []), known = lines.length > 0 && lines.every((l) => l.certainty !== 'unrated');
    drawCard(preview, { lines, conclusion: line(d.conclusion), support: known ? lines.map((l) => l.certainty).reduce((a, b) => (rank(b) < rank(a) ? b : a)) : null, inference: view.syllogism(d.id)?.note.inference ?? 'unchecked', version: null, needsReview: false });
    save.disabled = empty(d);
  };

  const field = (at: HTMLElement, f: Field, remove?: () => void): void => {
    const box = at.createDiv({ cls: 'syl-editor-field' });
    const draw = (focus = false) => {
      box.empty();
      const p = view.premise(f.key ?? undefined), name = roleName(f.role);
      if (p) {
        box.createDiv({ cls: 'syl-label', text: name });
        box.createDiv({ cls: 'syl-row-title', text: p.statement });
        const row = box.createDiv({ cls: 'syl-meta' });
        bar(row, p.note.certainty);
        const change = button(row, t('Choose another'), () => { f.key = null; f.text = ''; draw(true); changed(); });
        if (remove) button(row, t('Remove'), remove);
        if (focus) change.focus();
        return;
      }
      const area = textarea(box, name, f.text, (v) => { f.text = v; suggest(); changed(); }, t('Search or write a new statement'), true);
      const found = box.createDiv({ cls: 'syl-suggest', attr: { role: 'group', 'aria-label': t('Similar premises') } });
      if (remove) button(box, t('Remove'), remove);
      const suggest = () => {
        found.empty();
        if (!f.text.trim()) return;
        const hits = similar(f.text, premises(), (x) => x.statement), same = hits[0]?.same;
        if (hits.length) quiet(found, same ? t('This premise already exists and will be used:') : t('Is it one of these?'));
        for (const h of same ? hits.slice(0, 1) : hits) {
          const b = button(found, '', () => { f.key = keyOf(h.item); f.text = ''; draw(true); changed(); }, 'row');
          b.createDiv({ cls: 'syl-row-title', text: h.item.statement });
          bar(b.createDiv({ cls: 'syl-meta' }), h.item.note.certainty);
        }
        if (!same) quiet(found, hits.length ? t('Otherwise it becomes a new premise.') : t('This becomes a new premise.'));
      };
      suggest();
      if (focus) area.focus();
    };
    draw();
  };

  const list = form.createDiv();
  const drawPremises = () => {
    list.empty();
    d.premises.forEach((f, i) => field(list, f, d.premises.length > 2 ? () => { d.premises.splice(i, 1); drawPremises(); changed(); } : undefined));
  };
  drawPremises();
  button(form, t('Add premise'), () => { d.premises.push({ role: 'premise', key: null, text: '' }); drawPremises(); changed(); });
  field(form, d.conclusion);
  textarea(form.createDiv({ cls: 'syl-editor-field' }), t('Inference'), d.reasoning, (v) => { d.reasoning = v; changed(); }, t('Why the conclusion follows (optional)'));
  const act = form.createDiv({ cls: 'syl-actions' });
  const save = button(act, t('Save'), () => { save.disabled = true; plugin.run(write(view, d).then((id) => { view.draft = null; view.go({ page: 'syllogism', id }); }).finally(() => { save.disabled = false; })); }, 'main');
  if (d.id) button(act, t('Cancel'), () => view.back());
  else button(act, t('Discard'), () => { view.app.saveLocalStorage(STORED, null); view.draft = null; view.back(); });
  changed();
}

/** Writes new premises first, then the syllogism that links to them. */
async function write(view: SyllogismView, d: Draft): Promise<string> {
  const { store, tracker } = view.plugin;
  const pathOf = async (f: Field): Promise<string | null> => {
    const known = view.premise(f.key ?? undefined);
    if (known) return known.path;
    const statement = f.text.trim();
    if (!statement) return null;
    const same = similar(statement, [...store.index.graph.premises.values()], (x) => x.statement, 1)[0];
    if (same?.same) return same.item.path;
    const file = await store.create(store.folder('Premises'), fileName(oneLine(statement), 'Premise'), newPremise({ id: newId('premise', store.index.graph.byId), statement }));
    await tracker.begin(file.path);
    return file.path;
  };
  const existing = d.id ? view.syllogism(d.id) : null, from = existing?.path ?? `${store.folder('Syllogisms')}/x.md`;
  const versionOf = (path: string) => store.index.graph.premises.get(path)!.note.version, refs: NewRef[] = [];
  for (const f of d.premises) {
    const path = await pathOf(f);
    if (!path) continue;
    // What is still there keeps the version it was checked against.
    const old = existing?.premises.find((r) => r.role === f.role && r.premise?.path === path);
    refs.push({ role: f.role as Role, target: store.linkTo(path, from), version: old?.link.version ?? versionOf(path) });
  }
  const end = await pathOf(d.conclusion), conclusion = end ? { target: store.linkTo(end, from), version: versionOf(end) } : null;
  if (existing) {
    const same = (a: string, b: string) => store.index.follow(a, from) === store.index.follow(b, from);
    await tracker.edit(existing.path, (src) => {
      let out = replacePremises(src, refs, same);
      if ((existing.conclusion?.premise?.path ?? null) !== end) out = replaceSection(out, 'conclusion', conclusion ? conclusionLine(conclusion) : '');
      return d.reasoning === existing.note.reasoning ? out : replaceSection(out, 'inference', d.reasoning);
    });
    return keyOf(existing);
  }
  const wording = end ? store.index.graph.premises.get(end)!.statement : '', id = newId('syllogism', store.index.graph.byId);
  const file = await store.create(store.folder('Syllogisms'), fileName(`Syllogism - ${wording}`, 'Syllogism'), newSyllogism({ id, premises: refs, conclusion, reasoning: d.reasoning }));
  await tracker.begin(file.path);
  view.app.saveLocalStorage(STORED, null);
  return id;
}
