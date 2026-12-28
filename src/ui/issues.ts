// What needs attention, with everything needed to settle it on the spot.
import { lostId, type Finding, type Kind } from '../core/checks.ts';
import { diff } from '../core/diff.ts';
import type { PremiseNode } from '../core/graph.ts';
import { readHistory, type Snapshot } from '../core/version.ts';
import { updateLinks } from '../core/write.ts';
import { t } from '../i18n.ts';
import { certaintyName, inferenceName, roleName } from '../labels.ts';
import { button, quiet, statementRow } from './parts.ts';
import { titleOf, type Item, type Show, type SyllogismView } from './view.ts';

export const kindTitles = (): Record<Kind, string> => ({
  needsReview: t('A premise has changed'), openObjection: t('Open objections'), circle: t('Circles'), contradiction: t('Contradictions between likely statements'), overrated: t('Rated higher than its proof'),
  inference: t('Not yet checked whether it follows'), termConflict: t('Possibly different meanings of a term'), noSource: t('Neither source nor proof'), scriptureNoSource: t('Explicit Scripture without a source'),
  unrated: t('Not rated yet'), incomplete: t('Incomplete arguments'), brokenLink: t('Broken links'), duplicateId: t('Same ID twice'), missingId: t('Notes without an ID'), versionConflict: t('Two texts for one version'), changedElsewhere: t('Changed outside this device'),
});
export function summary(f: Finding): string {
  switch (f.kind) {
    case 'needsReview': return f.at.premises.concat(f.at.conclusion ?? []).filter((r) => r.outdated).map((r) => t('{0}: version {1}, now {2}', roleName(r.role), r.link.version ?? 0, r.premise!.note.version)).join(' · ');
    case 'openObjection': return [f.objection.title, f.objection.objection].filter(Boolean).join(': ');
    case 'inference': return inferenceName(f.at.note.inference);
    case 'incomplete': return [f.premises ? t('fewer than two premises') : '', f.conclusion ? t('no conclusion') : ''].filter(Boolean).join(', ');
    case 'overrated': return t('You rated it {0}, its proof only reaches {1}.', certaintyName(f.at.note.certainty), certaintyName(f.level));
    case 'contradiction': return t('contradicts: {0}', f.other.statement);
    case 'termConflict': return `${f.term}: ${f.uses.map((u) => `“${u.definition}”`).join(' / ')}`;
    case 'circle': return t('In the end it rests on itself.');
    case 'brokenLink': return `${roleName(f.role)}: ${f.link.text}`;
    case 'duplicateId': return f.all.map((n) => n.name).join(' / ');
    default: return '';
  }
}
const concerns = (f: Finding, n: Item): boolean => f.at === n || (f.kind === 'duplicateId' && f.all.includes(n)) || (f.kind === 'contradiction' && f.other === n)
  || (f.kind === 'circle' && (f.circle.premises as Item[]).concat(f.circle.proofs).includes(n));

/** Everything about this part. Rating and inference are asked for right below, so they need no entry of their own. */
export function issues(el: HTMLElement, view: SyllogismView, n: Item, show: (s: Show) => void): void {
  const { plugin } = view, { store, tracker } = plugin, g = view.graph;
  const all = store.findings(tracker).filter((f) => f.kind !== 'unrated' && f.kind !== 'inference' && concerns(f, n)), names = kindTitles();
  for (const f of all) {
    if (f.kind === 'noSource' && all.some((x) => x.kind === 'scriptureNoSource')) continue;
    const box = el.createDiv({ cls: 'syl-issue' });
    box.createDiv({ cls: 'syl-issue-title', text: f.kind === 'openObjection' ? t('Open objection') : f.kind === 'circle' ? t('Circle') : f.kind === 'incomplete' ? t('Incomplete') : f.kind === 'brokenLink' ? t('Broken link') : f.kind === 'contradiction' ? t('Contradiction') : f.kind === 'missingId' ? t('No ID') : names[f.kind] });
    const detail = createDiv(), act = createDiv({ cls: 'syl-actions' });
    const now = (name: string, f2: () => Promise<unknown>, look: 'main' | 'text' = 'main') => { const b = button(act, name, () => { b.disabled = true; plugin.run(f2().finally(() => { b.disabled = false; })); }, look); };
    const text = summary(f);
    switch (f.kind) {
      case 'needsReview':
        quiet(detail, t('Does it still follow?'));
        for (const r of [...f.at.premises, ...(f.at.conclusion ? [f.at.conclusion] : [])]) {
          if (!r.outdated || !r.premise) continue;
          const at = detail.createDiv(), p = r.premise, old = store.index.savedVersion(p.note.id ?? '', r.link.version!);
          at.createDiv({ cls: 'syl-label', text: roleName(r.role) });
          plugin.run(Promise.all([saved(view, old?.path), current(view, p)]).then(([a, b]) => compare(at, a, b, [t('Old: version {0}', r.link.version!), t('New: version {0}', p.note.version)])));
        }
        now(t('Still holds'), () => tracker.edit(f.at.path, (src) => updateLinks(src, (l) => {
          const version = g.premises.get(store.index.follow(l.target, f.at.path) ?? '')?.note.version;
          return l.version !== null && version && version > l.version ? { version } : null;
        })));
        break;
      case 'versionConflict': case 'changedElsewhere': {
        const { id, version } = f.at.note, copy = f.kind === 'versionConflict' ? f.copy : null, path = store.index.savedVersion(id ?? '', version)?.path;
        if (copy) {
          plugin.run(saved(view, copy).then(async (other) => { if (other) compare(detail, await saved(view, store.index.savedVersion(id ?? '', other.version)?.path), other, [t('Saved as version {0}', other.version), t('Second copy')]); }));
          now(t('Remove the copy'), () => view.app.fileManager.trashFile(store.file(copy)));
        } else {
          plugin.run(Promise.all([saved(view, path), current(view, f.at)]).then(([a, b]) => compare(detail, a, b, [t('Saved as version {0}', version), t('In the note now')])));
          now(t('Save as new version'), () => tracker.decide(f.at.path, true));
          now(t('Only a typo'), () => tracker.decide(f.at.path, false), 'text');
        }
        break;
      }
      case 'brokenLink': {
        quiet(detail, text);
        plugin.run(saved(view, store.index.historyOf(n.note.id ?? '').filter((h) => !h.copy).pop()?.path).then((last) => {
          const id = last?.kind === 'syllogism' ? lostId(last.refs, f.role, f.link) : null, to = id ? g.byId.get(id)?.find((x): x is PremiseNode => x.note.kind === 'premise') : undefined;
          quiet(detail, to ? t('This statement now has another name:') : t('No statement with this name was found, and the history does not know which one it was.'));
          if (to) {
            detail.createDiv({ cls: 'syl-row-title', text: to.statement });
            now(t('Repair link'), () => tracker.edit(n.path, (src) => updateLinks(src, (l, r) => (l.target === f.link.target && r === f.role ? { target: store.linkTo(to.path, n.path) } : null))));
          } else button(act, t('Choose another'), () => show({ kind: 'edit' }));
        }));
        break;
      }
      case 'duplicateId':
        quiet(detail, t('These notes share the ID {0}, probably because a file was copied. Which one gets a new ID? The other one keeps the ID and its history.', n.note.id ?? ''));
        for (const x of f.all) {
          const row = detail.createDiv({ cls: 'syl-row' });
          row.createDiv({ cls: 'syl-row-title', text: titleOf(x) });
          quiet(row, x.path);
          button(row, t('New ID for this one'), () => plugin.run(tracker.giveNewId(x.path)));
        }
        break;
      case 'circle': {
        quiet(detail, text);
        const way = detail.createEl('ol', { cls: 'syl-circle' });
        for (const p of [...f.circle.premises, f.circle.premises[0]!]) way.createEl('li', { text: p.statement });
        break;
      }
      case 'contradiction': statementRow(detail, f.at === n ? f.other : f.at, () => view.select(f.at === n ? f.other : f.at)); break;
      case 'openObjection': { quiet(detail, text); const i = n.note.objections.indexOf(f.objection); button(act, t('Answer'), () => show({ kind: 'objection', n: i })); break; }
      case 'incomplete': quiet(detail, text); button(act, t('Complete it'), () => show({ kind: 'edit' })); break;
      case 'missingId': now(t('Assign one'), () => tracker.giveNewId(n.path)); break;
      case 'noSource': case 'scriptureNoSource': button(act, t('Add a source'), () => show({ kind: 'edit' })); if (f.kind === 'noSource') button(act, t('Add a proof'), () => show({ kind: 'prove' })); break;
      default: quiet(detail, text);
    }
    box.append(detail, act);
  }
}

export async function saved(view: SyllogismView, path: string | undefined): Promise<Snapshot | null> { return path ? readHistory(await view.plugin.store.read(path)) : null; }
export async function current(view: SyllogismView, n: Item): Promise<Snapshot> {
  const { store } = view.plugin, s = store.snapshot(n.path, await store.read(n.path));
  if (!s) throw new Error(t('This note no longer exists.'));
  return s;
}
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
