// The syllogism as a page in a book, and what stands below it.
import type { App, Component } from 'obsidian';
import { isProven, reviewBelow } from '../core/chain.ts';
import { overrated, support, supportOf, type Graph, type PremiseNode, type RefNode, type SyllogismNode } from '../core/graph.ts';
import type { Certainty, InferenceStatus, Objection, ProofKind } from '../core/types.ts';
import { t } from '../i18n.ts';
import { inferenceName, proofName, roleName, statusName } from '../labels.ts';
import { bar, prose, quiet, section } from './parts.ts';
import { keyOf, type Place } from './view.ts';

export interface CardLine { role: string; statement: string; certainty: Certainty; proof: ProofKind | null; premise: PremiseNode | null; missing: boolean; outdated: boolean }
export interface CardModel { lines: CardLine[]; conclusion: CardLine | null; support: Certainty | null; inference: InferenceStatus; version: number | null; needsReview: boolean }

export const lineOf = (r: RefNode): CardLine => ({
  role: r.role, statement: r.premise?.statement ?? r.link.text, certainty: r.premise?.note.certainty ?? 'unrated', proof: r.premise?.note.proof ?? null,
  premise: r.premise, missing: !r.premise, outdated: r.outdated,
});
export const modelOf = (s: SyllogismNode): CardModel => ({
  lines: s.premises.map(lineOf), conclusion: s.conclusion && lineOf(s.conclusion), support: supportOf(s), inference: s.note.inference, version: s.note.version, needsReview: s.needsReview,
});

export interface CardOptions {
  graph?: Graph;
  open?: (p: Place) => void;
  /** In a note: the way into the plugin */
  link?: boolean;
  /** In a chain: a proven premise leads to the card that proves it */
  follow?: { chosen: PremiseNode | null; back: (r: RefNode) => number; act: (r: RefNode) => void };
}

/** The face of the card. */
export function drawCard(el: HTMLElement, m: CardModel, o: CardOptions = {}, refs: RefNode[] = []): HTMLElement {
  const card = el.createDiv({ cls: 'syl-card' }), body = card.createDiv({ cls: 'syl-premises' });
  m.lines.forEach((l, i) => {
    const box = body.createDiv({ cls: 'syl-line' });
    box.createDiv({ cls: 'syl-label', text: roleName(l.role) });
    statement(box, l, o);
    const meta = box.createDiv({ cls: 'syl-meta' });
    if (l.missing) { meta.createSpan({ cls: 'syl-flag', text: t('note not found') }); return; }
    bar(meta, l.certainty);
    if (l.proof) meta.createSpan({ text: proofName(l.proof) });
    if (l.outdated) meta.createSpan({ cls: 'syl-flag', text: t('changed since') });
    const r = refs[i];
    if (r && o.graph && o.follow && isProven(o.graph, r)) follow(box, r, o.graph, o.follow);
  });
  if (!m.lines.length) quiet(body, t('No premises yet'));
  const end = card.createDiv({ cls: 'syl-line syl-conclusion' });
  end.createSpan({ cls: 'syl-therefore', text: '∴', attr: { role: 'img', 'aria-label': t('Therefore') } });
  const right = end.createDiv();
  if (m.conclusion) statement(right, m.conclusion, o); else quiet(right, t('No conclusion yet'));
  const meta = right.createDiv({ cls: 'syl-meta' });
  meta.createSpan({ text: t('Support') });
  bar(meta, m.support);
  if (m.inference !== 'valid') meta.createSpan({ cls: 'syl-flag', text: t('inference {0}', inferenceName(m.inference)) });
  if (m.conclusion?.missing) meta.createSpan({ cls: 'syl-flag', text: t('note not found') });
  return card;
}
function statement(el: HTMLElement, l: CardLine, o: CardOptions): void {
  const p = l.premise;
  if (!p || !o.open || o.follow) { el.createEl('p', { cls: 'syl-statement', text: l.statement }); return; }
  el.createEl('button', { cls: 'syl-statement', text: l.statement, attr: { type: 'button' } }).addEventListener('click', () => o.open!({ page: 'premise', id: keyOf(p) }));
}
function follow(el: HTMLElement, r: RefNode, g: Graph, f: NonNullable<CardOptions['follow']>): void {
  const back = f.back(r), chosen = back < 0 && f.chosen === r.premise;
  const b = el.createEl('button', { cls: 'syl-follow', attr: { type: 'button' } });
  if (back < 0) b.setAttribute('aria-pressed', String(chosen));
  b.createSpan({ text: back >= 0 ? t('Circle: back to step {0}', back + 1) : t('Its proof') });
  b.createSpan({ text: back >= 0 ? '↺' : '→', attr: { 'aria-hidden': 'true' } });
  if (back < 0 && reviewBelow(g, r.premise!.path).length) b.createSpan({ cls: 'syl-quiet', text: t('needs review below') });
  b.addEventListener('click', () => f.act(r));
}

function foot(card: HTMLElement, s: SyllogismNode, o: CardOptions): void {
  const f = card.createDiv({ cls: 'syl-foot' });
  f.createSpan({ text: t('Version {0}', s.note.version) });
  f.createSpan({ text: t('Inference {0}¦foot', inferenceName(s.note.inference)) });
  if (s.needsReview) f.createSpan({ cls: 'syl-flag', text: t('needs review') });
  if (o.link && o.open) f.createEl('button', { cls: 'syl-text', text: t('Open card'), attr: { type: 'button' } }).addEventListener('click', () => o.open!({ page: 'syllogism', id: keyOf(s) }));
}
export function syllogismCard(el: HTMLElement, s: SyllogismNode, o: CardOptions = {}): HTMLElement {
  const card = drawCard(el, modelOf(s), o, s.premises);
  foot(card, s, o);
  return card;
}

/** „Support: probable, inference unchecked“, for a premise that has a proof. */
export function supportLine(el: HTMLElement, g: Graph, p: PremiseNode): void {
  const s = support(g, p.path);
  if (!s) return;
  const line = el.createDiv({ cls: 'syl-meta' }), many = g.provenBy.get(p.path)!.length;
  line.createSpan({ text: t('Support') });
  bar(line, s.level);
  if (many > 1) line.createSpan({ text: t('best of {0} proofs', many) });
  if (s.proof.note.inference !== 'valid') line.createSpan({ cls: 'syl-flag', text: t('inference {0}', inferenceName(s.proof.note.inference)) });
  const over = overrated(g, p);
  if (over) el.createDiv({ cls: 'syl-warning', text: t('Your rating is higher than the support.') });
}

export function objectionList(el: HTMLElement, app: App, owner: Component, all: { o: Objection; path: string; against: string }[]): void {
  for (const { o, path, against } of all) {
    const d = el.createDiv({ cls: 'syl-objection' });
    d.createDiv({ cls: 'syl-objection-title', text: o.title || t('Objection') });
    const meta = d.createDiv({ cls: 'syl-meta' });
    meta.createSpan({ text: against });
    meta.createSpan({ cls: o.status === 'open' ? 'syl-flag' : '', text: statusName(o.status) });
    if (o.source) meta.createSpan({ text: o.source });
    if (o.objection) prose(d, app, o.objection, path, owner);
    if (o.reply) { d.createDiv({ cls: 'syl-label', text: t('Reply') }); prose(d, app, o.reply, path, owner); }
  }
}
export function against(o: Objection, role: string): string {
  if (role === 'inference') return o.type === 'distinguishes' ? t('Distinguishes the inference') : t('Denies the inference');
  if (role === 'major') return o.type === 'distinguishes' ? t('Distinguishes the major premise') : t('Denies the major premise');
  if (role === 'minor') return o.type === 'distinguishes' ? t('Distinguishes the minor premise') : t('Denies the minor premise');
  return o.type === 'distinguishes' ? t('Distinguishes the premise') : t('Denies the premise');
}

/** Everything below the face, reached by scrolling down. */
export function cardDetails(el: HTMLElement, app: App, owner: Component, s: SyllogismNode): void {
  const box = el.createDiv({ cls: 'syl-details' });
  const premises = section(box, t('Premises'));
  for (const r of s.premises) {
    const d = premises.createDiv({ cls: 'syl-row' }), meta = d.createDiv({ cls: 'syl-meta' });
    meta.createSpan({ cls: 'syl-label', text: roleName(r.role) });
    if (!r.premise) { meta.createSpan({ cls: 'syl-flag', text: t('note not found') }); continue; }
    bar(meta, r.premise.note.certainty);
    meta.createSpan({ text: r.premise.note.proof ? proofName(r.premise.note.proof) : t('proof type not set') });
    for (const x of r.premise.note.sources) prose(d, app, x, r.premise.path, owner);
    for (const x of r.premise.note.terms) prose(d, app, `*${x.name}:* ${x.definition}`, r.premise.path, owner);
  }
  const inference = section(box, t('Inference'));
  inference.createDiv({ cls: 'syl-meta' }).createSpan({ cls: s.note.inference === 'valid' ? '' : 'syl-flag', text: inferenceName(s.note.inference) });
  if (s.note.reasoning) prose(inference, app, s.note.reasoning, s.path, owner);
  const all = [
    ...s.premises.flatMap((r) => (r.premise?.note.objections ?? []).map((o) => ({ o, path: r.premise!.path, against: against(o, r.role) }))),
    ...s.note.objections.map((o) => ({ o, path: s.path, against: against(o, 'inference') })),
  ];
  if (all.length) objectionList(section(box, t('Objections'), all.length), app, owner, all);
  if (s.note.notes) prose(section(box, t('Notes')), app, s.note.notes, s.path, owner);
}
