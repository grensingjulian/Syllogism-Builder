// The lists: arguments, single statements, and what still needs attention. A tap always opens the same kind of screen.
import { within } from '../core/chain.ts';
import type { Finding, Kind } from '../core/checks.ts';
import type { PremiseNode } from '../core/graph.ts';
import { matches, plain } from '../core/search.ts';
import { t } from '../i18n.ts';
import { kindTitles, summary } from './issues.ts';
import { button, quiet, section, statementRow } from './parts.ts';
import { placeOf, titleOf, type SyllogismView, type Tab } from './view.ts';

const PAGE = 60;

export function home(el: HTMLElement, view: SyllogismView, tab: Tab): HTMLElement {
  const { store, tracker } = view.plugin, findings = store.findings(tracker);
  const nav = el.createEl('nav', { cls: 'syl-tabs', attr: { 'aria-label': t('Sections') } });
  for (const [to, text] of [['arguments', t('Arguments')], ['statements', t('Statements')], ['todo', t('To do')]] as const) {
    const b = button(nav, text, () => view.go({ screen: 'home', tab: to }));
    if (to === 'todo' && findings.length) b.createSpan({ cls: 'syl-count', text: String(findings.length) });
    if (to === tab) b.setAttribute('aria-current', 'page');
  }
  const page = el.createDiv({ cls: 'syl-home' });
  if (tab === 'todo') todo(page, view, findings); else list(page, view, tab, findings);
  return page;
}

function list(el: HTMLElement, view: SyllogismView, tab: 'arguments' | 'statements', findings: Finding[]): void {
  const g = view.graph, { search } = view.memory, proofs = tab === 'arguments';
  const title = (x: { statement: string }) => plain(x.statement), sorted = [...g.premises.values()].filter((p) => !proofs || g.provenBy.has(p.path)).map((p) => [title(p), p] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((x) => x[1]);
  // A syllogism without a conclusion belongs to no statement and would otherwise be nowhere.
  const loose = proofs ? [...g.syllogisms.values()].filter((s) => !s.conclusion?.premise) : [];
  const head = el.createDiv({ cls: 'syl-toolbar' }), name = proofs ? t('Search arguments') : t('Search statements');
  const input = head.createEl('input', { cls: 'syl-search', attr: { type: 'search', placeholder: name, 'aria-label': name } });
  input.value = search[tab];
  button(head, proofs ? t('New argument') : t('New statement'), () => view.go({ screen: 'argument', root: '', at: '', show: { kind: proofs ? 'prove' : 'edit' } }), 'main');
  const status = el.createDiv({ cls: 'syl-quiet', attr: { role: 'status' } }), body = el.createDiv();
  if (!sorted.length && !loose.length) {
    body.createDiv({ cls: 'syl-empty', text: proofs ? t('An argument starts with what you want to show. Then come the two premises it follows from.') : t('Every sentence you argue with is kept here once and can be used in many arguments.') });
    return;
  }
  const row = (at: HTMLElement, p: PremiseNode) => {
    const b = statementRow(at, p, () => view.go(placeOf(g, p, proofs ? p.path : undefined)));
    if (!proofs) return;
    const inside = within(g, p.path), open = findings.filter((f) => inside.has(f.at.path)).length, meta = b.querySelector<HTMLElement>('.syl-meta')!;
    meta.empty();
    const steps = [...inside].filter((x) => g.syllogisms.has(x)).length;
    meta.createSpan({ text: steps === 1 ? t('1 step') : t('{0} steps', steps) });
    if (open) meta.createSpan({ cls: 'syl-flag', text: t('{0} to do', open) });
  };
  const text = (p: PremiseNode) => [p.statement, p.name, ...p.note.topics, ...(proofs ? g.provenBy.get(p.path)!.flatMap((s) => s.premises.map((r) => r.premise?.statement ?? r.link.text)) : [])].join(' ');
  let shown = PAGE;
  const draw = () => {
    body.empty();
    const query = search[tab], fits = matches(query), found = query.trim() ? sorted.filter((p) => fits(text(p))) : sorted;
    status.setText(!query.trim() ? '' : found.length ? t('{0} of {1}', found.length, sorted.length) : t('Nothing found.'));
    const whole = proofs ? found.filter((p) => !g.usedIn.has(p.path)) : found, parts = proofs ? found.filter((p) => g.usedIn.has(p.path)) : [];
    let left = shown;
    const group = (all: PremiseNode[], at: HTMLElement) => { for (const p of all.slice(0, left)) row(at, p); left = Math.max(0, left - all.length); };
    group(whole, body);
    if (loose.length && !query.trim()) { const s = section(body, t('Without a conclusion')); for (const x of loose) { const b = button(s, '', () => view.go(placeOf(g, x)), 'row'); b.createDiv({ cls: 'syl-row-title', text: titleOf(x) }); } }
    if (parts.length && left) group(parts, whole.length ? section(body, t('Steps inside other arguments')) : body);
    if (found.length > shown) button(body, t('Show more'), () => { shown += 100; draw(); });
  };
  input.addEventListener('input', () => { search[tab] = input.value; shown = PAGE; draw(); });
  draw();
}

function todo(el: HTMLElement, view: SyllogismView, all: Finding[]): void {
  if (!all.length) { el.createDiv({ cls: 'syl-empty', text: t('Nothing to do.') }); return; }
  const names = kindTitles(), groups = new Map<Kind, Finding[]>();
  for (const f of all) groups.set(f.kind, [...(groups.get(f.kind) ?? []), f]);
  for (const [kind, found] of groups) {
    const rows = section(el, names[kind], found.length).createDiv();
    const more = (from: number) => {
      for (const f of found.slice(from, from + 30)) {
        const b = button(rows, '', () => view.go(placeOf(view.graph, f.at)), 'row'), detail = summary(f);
        b.createDiv({ cls: 'syl-row-title', text: titleOf(f.at) });
        if (detail) quiet(b, detail);
      }
      if (found.length > from + 30) { const b = button(rows, t('Show more'), () => { b.remove(); more(from + 30); }); }
    };
    more(0);
  }
}
