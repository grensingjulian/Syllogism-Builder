// The panel: everything about the selected part, and the forms to change it. It stays in its place, only its content changes.
import { Component, Menu, Notice } from 'obsidian';
import { exportProof } from '../core/export.ts';
import { support, supportOf, type PremiseNode, type SyllogismNode } from '../core/graph.ts';
import { fileName } from '../core/names.ts';
import { CERTAINTIES, INFERENCES, PROOFS, type Objection, type ProofKind } from '../core/types.ts';
import { t } from '../i18n.ts';
import { certaintyName, inferenceName, proofName, roleName, statusName } from '../labels.ts';
import type { Argument } from './argument.ts';
import { form, type Form } from './forms.ts';
import { history } from './history.ts';
import { issues } from './issues.ts';
import { bar, button, iconButton, keepFocus, prose, quiet, section, select, statementRow } from './parts.ts';
import { isStatement, titleOf, type ArgumentPlace, type Item, type Show, type SyllogismView } from './view.ts';

export class Panel extends Component {
  private view: SyllogismView;
  private argument: Argument;
  private el: HTMLElement;
  private head: HTMLElement;
  private body: HTMLElement;
  private foot: HTMLElement;
  private parts = new Component();
  private form: Form | null = null;
  private key = '';

  constructor(el: HTMLElement, view: SyllogismView, argument: Argument) {
    super();
    this.view = view;
    this.argument = argument;
    this.el = el;
    const grip = el.createDiv({ cls: 'syl-grip' });
    button(grip, '', () => argument.step()).setAttribute('aria-label', t('Panel larger or smaller'));
    this.head = grip.createDiv({ cls: 'syl-panel-head' });
    argument.grip(grip);
    this.body = el.createDiv({ cls: 'syl-panel-body' });
    this.foot = el.createDiv({ cls: 'syl-panel-foot' });
  }
  /** A form decides itself what a tap in the map means for the parts it is about. */
  tapped(path: string): boolean { return !!this.form?.tapped(path); }

  draw(place: ArgumentPlace, again: boolean): void {
    const { view, head, body, foot } = this, n = view.find(place.at), key = JSON.stringify([place.at, place.show]);
    const same = again || key === this.key, focus = again ? keepFocus(this.el) : () => undefined, top = same ? body.scrollTop : 0;
    this.key = key;
    this.form = null;
    this.removeChild(this.parts);
    this.parts = this.addChild(new Component());
    for (const x of [head, body, foot]) x.empty();
    const { show } = place;
    if (show && show.kind !== 'history') this.form = form({ head, body, foot, view, place, argument: this.argument, item: n ?? null });
    else if (!n) quiet(body, t('This note no longer exists.'));
    else if (show) history({ head, body, foot, view, item: n, leave: () => view.leave(place) });
    else {
      this.header(place, n);
      if (view.unfinished(place.at)) { const box = body.createDiv({ cls: 'syl-issue' }); box.createDiv({ cls: 'syl-issue-title', text: t('Not saved yet') }); button(box, t('Go on writing'), () => this.open(place, view.unfinished(place.at)!)); }
      if (isStatement(n)) this.statement(place, n); else this.proof(place, n);
    }
    body.scrollTop = top;
    focus();
  }
  private open(place: ArgumentPlace, show: Show): void { this.view.go({ screen: 'argument', root: place.root, at: place.at, show }); }

  private header(place: ArgumentPlace, n: Item): void {
    const { head, view, argument } = this, order = argument.order(), at = order.indexOf(n.path);
    const step = (by: number) => { const to = view.find(order[(at + by + order.length) % order.length]); if (to) argument.select(to); };
    head.createSpan({ cls: 'syl-label', text: argument.nameOf(n) });
    if (order.length > 1 && at >= 0) {
      const steps = head.createDiv({ cls: 'syl-steps' });
      iconButton(steps, 'chevron-left', t('Previous part'), () => step(-1)).disabled = at === 0;
      steps.createSpan({ cls: 'syl-label', text: t('{0} of {1}', at + 1, order.length) });
      iconButton(steps, 'chevron-right', t('Next part'), () => step(1)).disabled = at === order.length - 1;
    }
    const more = iconButton(head, 'more-horizontal', t('More'), () => {
      const menu = new Menu(), { plugin } = view, r = more.getBoundingClientRect();
      menu.addItem((i) => i.setTitle(t('Open note')).setIcon('file-text').onClick(() => plugin.run(plugin.openNote(n.path, view.leaf))));
      if (n.note.id) menu.addItem((i) => i.setTitle(t('Earlier versions')).setIcon('history').onClick(() => this.open(place, { kind: 'history' })));
      const whole = isStatement(n) ? n : n.conclusion?.premise;
      if (whole && view.graph.provenBy.has(whole.path)) menu.addItem((i) => i.setTitle(t('Export the proof as a note')).setIcon('download').onClick(() => plugin.run(this.export(whole))));
      menu.showAtPosition({ x: r.right, y: r.bottom, left: true });
    });
    more.addClass('syl-more');
  }
  private async export(p: PremiseNode): Promise<void> {
    const { plugin } = this.view, { store } = plugin;
    const file = await store.create(store.base, fileName(`${t('Proof')} - ${p.statement}`, t('Proof')), exportProof(store.index.graph, p.path));
    new Notice(t('Exported: {0}', file.path));
    await plugin.openNote(file.path, this.view.leaf);
  }
  private set(path: string, name: string, value: string): void { this.view.plugin.run(this.view.plugin.store.properties(path, (p) => { p[name] = value; })); }
  /** Heading with „Edit“ or „Add“ next to it */
  private part(title: string, name: string, act: () => void): HTMLElement {
    const s = section(this.body, title), b = button(s.querySelector('h3')!, name, act);
    b.setAttribute('aria-label', `${name}: ${title}`);
    return s;
  }

  private statement(place: ArgumentPlace, p: PremiseNode): void {
    const { body, view, argument, parts } = this, { app, plugin } = view, g = view.graph, n = p.note, edit = () => this.open(place, { kind: 'edit' });
    body.createEl('h2', { cls: 'syl-thesis', text: p.statement });
    issues(body, view, p, (show) => this.open(place, show));
    const rate = body.createDiv({ cls: 'syl-pair' });
    const sure = select(rate, t('How certain?'), CERTAINTIES.map((c) => [c, certaintyName(c)] as const), n.certainty, (v) => this.set(p.path, 'certainty', v));
    select(rate, t('Rests on'), [...(n.proof ? [] : [['', t('not set')] as const]), ...PROOFS.map((x) => [x, proofName(x)] as const)], (n.proof ?? '') as ProofKind | '', (v) => { if (v) this.set(p.path, 'proof', v); });
    // The word is in the field already.
    const drawn = bar(createDiv(), n.certainty).querySelector('.syl-bar');
    if (drawn) sure.previousElementSibling!.append(drawn);

    const proofs = g.provenBy.get(p.path) ?? [], why = this.part(t('Because'), proofs.length ? t('Add another proof') : t('Add a proof'), () => this.open(place, { kind: 'prove' }));
    if (argument.cut(p)) button(why, t('Show its reasons in the map'), () => view.go({ screen: 'argument', root: place.at, at: place.at }));
    proofs.forEach((s, i) => {
      const b = button(why, '', () => argument.select(s), 'row');
      if (proofs.length > 1) b.createDiv({ cls: 'syl-label', text: t('Proof {0} of {1}', i + 1, proofs.length) });
      for (const r of s.premises) b.createDiv({ cls: 'syl-row-title', text: r.premise?.statement ?? r.link.text });
    });
    const best = support(g, p.path);
    if (best) {
      const line = why.createDiv({ cls: 'syl-meta' });
      line.createSpan({ text: proofs.length > 1 ? t('The best proof reaches') : t('This proof reaches') });
      bar(line, best.level);
      if (best.proof.note.inference !== 'valid') line.createSpan({ cls: 'syl-flag', text: t('inference {0}', inferenceName(best.proof.note.inference)) });
    } else quiet(why, n.proof === 'principle' ? t('First principle, not proven further.') : t('No proof yet.'));

    const sources = this.part(t('Sources'), t('Edit'), edit);
    for (const x of n.sources) prose(sources, app, x, p.path, parts);
    if (!n.sources.length) quiet(sources, t('No source given.'));
    const terms = this.part(t('Terms'), t('Edit'), edit);
    for (const x of n.terms) prose(terms, app, `*${x.name}:* ${x.definition}`, p.path, parts);
    if (!n.terms.length) quiet(terms, t('No term explained.'));
    this.objections(place, p, n.objections.map((o, i) => ({ o, i, path: p.path, against: against(o, 'premise') })));
    const other = this.part(t('Contradicts'), t('Edit'), edit);
    for (const l of n.contradicts) { const o = g.premises.get(plugin.store.index.follow(l.target, p.path) ?? ''); if (o) statementRow(other, o, () => argument.select(o)); else quiet(other, l.text); }
    if (!n.contradicts.length) quiet(other, t('Nothing entered.'));
    const used = g.usedIn.get(p.path) ?? [];
    if (used.length) {
      const s = section(body, t('Used to show'));
      for (const x of used) { const b = button(s, '', () => argument.select(x), 'row'); b.createDiv({ cls: 'syl-row-title', text: titleOf(x) }); if (!argument.has(x)) quiet(b, t('in another argument')); }
    }
    this.notes(p, edit);
  }

  private proof(place: ArgumentPlace, s: SyllogismNode): void {
    const { body, view, argument, parts } = this, edit = () => this.open(place, { kind: 'edit' });
    body.createEl('h2', { cls: 'syl-thesis', text: titleOf(s) });
    issues(body, view, s, (show) => this.open(place, show));
    const why = this.part(t('Because'), t('Edit'), edit);
    for (const r of s.premises) {
      const p = r.premise;
      if (!p) { const d = why.createDiv({ cls: 'syl-row' }); d.createDiv({ cls: 'syl-label', text: roleName(r.role) }); d.createDiv({ cls: 'syl-row-title', text: r.link.text }); d.createDiv({ cls: 'syl-flag', text: t('note not found') }); continue; }
      statementRow(why, p, () => argument.select(p)).prepend(createDiv({ cls: 'syl-label', text: roleName(r.role) }));
    }
    if (!s.premises.length) quiet(why, t('No premises yet'));
    const line = why.createDiv({ cls: 'syl-meta' });
    line.createSpan({ text: t('Only as strong as the weakest premise:') });
    bar(line, supportOf(s));
    const follows = this.part(t('Does it follow?'), t('Edit'), edit);
    select(follows, t('Your judgement'), INFERENCES.map((i) => [i, inferenceName(i)] as const), s.note.inference, (v) => this.set(s.path, 'inference', v));
    if (s.note.reasoning) prose(follows, view.app, s.note.reasoning, s.path, parts);
    this.objections(place, s, [
      ...s.note.objections.map((o, i) => ({ o, i, path: s.path, against: against(o, 'inference') })),
      ...s.premises.flatMap((r) => (r.premise?.note.objections ?? []).map((o) => ({ o, i: -1, path: r.premise!.path, against: against(o, r.role), premise: r.premise! }))),
    ]);
    this.notes(s, edit);
  }

  private objections(place: ArgumentPlace, n: Item, all: { o: Objection; i: number; path: string; against: string; premise?: PremiseNode }[]): void {
    const { view, parts, argument } = this, s = this.part(t('Objections'), t('Add an objection'), () => this.open(place, { kind: 'objection', n: -1 }));
    if (!all.length) quiet(s, isStatement(n) ? t('None against this statement.') : t('None against this step.'));
    for (const { o, i, path, against: what, premise } of all) {
      const d = s.createDiv({ cls: 'syl-objection' }), head = d.createDiv({ cls: 'syl-objection-title', text: o.title || t('Objection') }), meta = d.createDiv({ cls: 'syl-meta' });
      const b = button(head, premise ? t('Show') : t('Edit'), () => { if (premise) argument.select(premise); else this.open(place, { kind: 'objection', n: i }); });
      b.setAttribute('aria-label', `${b.textContent ?? ''}: ${o.title}`);
      meta.createSpan({ text: what });
      meta.createSpan({ cls: o.status === 'open' ? 'syl-flag' : '', text: statusName(o.status) });
      if (o.source) meta.createSpan({ text: o.source });
      if (o.objection) prose(d, view.app, o.objection, path, parts);
      if (o.reply) { d.createDiv({ cls: 'syl-label', text: t('Reply') }); prose(d, view.app, o.reply, path, parts); }
    }
  }
  private notes(n: Item, edit: () => void): void {
    const s = this.part(t('Notes'), t('Edit'), edit);
    if (n.note.notes) prose(s, this.view.app, n.note.notes, n.path, this.parts); else quiet(s, t('Nothing entered.'));
    quiet(this.body, t('Version {0}', n.note.version)).addClass('syl-version');
  }
}

function against(o: Objection, role: string): string {
  if (role === 'inference') return o.type === 'distinguishes' ? t('Distinguishes the inference') : t('Denies the inference');
  if (role === 'major') return o.type === 'distinguishes' ? t('Distinguishes the major premise') : t('Denies the major premise');
  if (role === 'minor') return o.type === 'distinguishes' ? t('Distinguishes the minor premise') : t('Denies the minor premise');
  return o.type === 'distinguishes' ? t('Distinguishes the premise') : t('Denies the premise');
}
