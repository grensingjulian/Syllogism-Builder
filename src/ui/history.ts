// Earlier versions of the selected part: compare and restore.
import type { PremiseNode } from '../core/graph.ts';
import { readHistory, type Snapshot } from '../core/version.ts';
import { conclusionLine, replaceSection, type NewRef } from '../core/write.ts';
import { t } from '../i18n.ts';
import { compare, current } from './issues.ts';
import { button, quiet, select } from './parts.ts';
import type { Item, SyllogismView } from './view.ts';

interface Frame { head: HTMLElement; body: HTMLElement; foot: HTMLElement; view: SyllogismView; item: Item; leave: () => void }
export function history(f: Frame): void {
  button(f.head, t('‹ Back'), f.leave);
  f.head.createSpan({ cls: 'syl-panel-title', text: t('Earlier versions') });
  f.view.plugin.run(fill(f));
}
async function fill({ head, body, foot, view, item: n, leave }: Frame): Promise<void> {
  const { store } = view.plugin, title = head.lastElementChild, now = await current(view, n);
  const all: { name: string; s: Snapshot; saved: string }[] = [{ name: t('Now (version {0})', now.version), s: now, saved: '' }];
  for (const h of store.index.historyOf(n.note.id ?? '').reverse()) {
    const s = readHistory(await store.read(h.path));
    if (s) all.push({ name: h.copy ? t('Version {0}, second copy', h.version) : t('Version {0}', h.version), s, saved: s.saved });
  }
  if (!title?.isConnected) return; // something else was tapped meanwhile
  if (all.length === 1) { quiet(body, t('Nothing saved yet. The first version is saved as soon as you change this here.')); return; }
  let from = Math.min(all.length - 1, all[1]!.s.version === now.version && all.length > 2 ? 2 : 1), to = 0;
  const pair = body.createDiv({ cls: 'syl-stack' }), options = all.map((x, i) => [String(i), [x.name, x.saved].filter(Boolean).join(' · ')] as const), box = body.createDiv();
  const draw = () => {
    box.empty(); foot.empty();
    compare(box, all[from]!.s, all[to]!.s, [all[from]!.name, all[to]!.name]);
    if (all[from]!.s !== now && words(all[from]!.s) === words(now)) quiet(box, t('Same wording as now.'));
    else if (from) { const b = button(foot, t('Restore version {0}', all[from]!.s.version), () => { b.disabled = true; view.plugin.run(restore(view, n, all[from]!.s).then(leave).finally(() => { b.disabled = false; })); }, 'main'); }
  };
  select(pair, t('Compare'), options, String(from), (v) => { from = Number(v); draw(); });
  select(pair, t('with'), options, String(to), (v) => { to = Number(v); draw(); });
  draw();
}
const words = (s: Snapshot) => JSON.stringify(s.kind === 'premise' ? [s.statement.trim(), s.terms.trim()] : s.refs.map((r) => [r.role, r.id ?? r.name, r.version]));
/** The old wording becomes a new version. */
async function restore(view: SyllogismView, { path }: Item, s: Snapshot): Promise<void> {
  const { store, tracker } = view.plugin;
  if (s.kind === 'premise') { await tracker.edit(path, (src) => replaceSection(replaceSection(src, 'statement', s.statement), 'terms', s.terms)); return; }
  const lost: string[] = [], refs = s.refs.flatMap((r) => {
    const to = r.id ? store.index.graph.byId.get(r.id)?.find((x): x is PremiseNode => x.note.kind === 'premise') : undefined;
    if (!to) { lost.push(r.name); return []; }
    return [{ role: r.role, target: store.linkTo(to.path, path), version: r.version ?? to.note.version }];
  });
  if (lost.length) throw new Error(t('These notes no longer exist: {0}', lost.join(', ')));
  const end = refs.find((r) => r.role === 'conclusion'), premises = refs.filter((r): r is NewRef => r.role !== 'conclusion');
  await tracker.edit(path, (src) => replaceSection(replaceSection(src, 'premises', premises.map((r) => `- ${r.role[0]!.toUpperCase()}${r.role.slice(1)}: [[${r.target}]] (v${r.version})`).join('\n')), 'conclusion', end ? conclusionLine(end) : ''));
}
