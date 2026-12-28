import type { Finding, Kind } from '../core/checks.ts';
import type { PremiseNode, SyllogismNode } from '../core/graph.ts';
import { t } from '../i18n.ts';
import { certaintyName, inferenceName, roleName } from '../labels.ts';
import { ChangeDialog, DuplicateDialog, RepairDialog, ReviewDialog } from './dialogs.ts';
import { button, section } from './parts.ts';
import { keyOf, type SyllogismView } from './view.ts';

const titles = (): Record<Kind, string> => ({
  needsReview: t('Needs review'), openObjection: t('Open objections'), circle: t('Circles'), contradiction: t('Contradictions between likely premises'), overrated: t('Rated higher than the support'),
  inference: t('Inference unchecked or disputed'), termConflict: t('Possibly different meanings of a term'), noSource: t('Neither source nor proof'), scriptureNoSource: t('Explicit Scripture without a source'),
  unrated: t('Not rated yet'), incomplete: t('Incomplete syllogisms'), brokenLink: t('Broken links'), duplicateId: t('Same ID twice'), missingId: t('Notes without an ID'), versionConflict: t('Version conflicts'), changedElsewhere: t('Changed outside this device'),
});
const statement = (n: PremiseNode | SyllogismNode) => ('statement' in n ? n.statement : `∴ ${n.conclusion?.premise?.statement ?? n.name}`);

export function loosePage(el: HTMLElement, view: SyllogismView): void {
  const all = view.plugin.store.findings(view.plugin.tracker), names = titles(), groups = new Map<Kind, Finding[]>();
  if (!all.length) { el.createDiv({ cls: 'syl-empty', text: t('No loose ends.') }); return; }
  for (const f of all) groups.set(f.kind, [...(groups.get(f.kind) ?? []), f]);
  for (const [kind, list] of groups) {
    const s = section(el, names[kind], list.length), rows = s.createDiv();
    const more = (from: number) => {
      for (const f of list.slice(from, from + 30)) entry(rows, view, f);
      if (list.length > from + 30) { const b = button(rows, t('Show more'), () => { b.remove(); more(from + 30); }); }
    };
    more(0);
  }
}

function entry(el: HTMLElement, view: SyllogismView, f: Finding): void {
  const { plugin } = view, page = (n: PremiseNode | SyllogismNode) => () => view.go({ page: n.note.kind, id: keyOf(n) });
  const row = (n: PremiseNode | SyllogismNode, detail: string, act: () => void) => {
    const b = button(el, '', act, 'row');
    b.createDiv({ cls: 'syl-row-title', text: statement(n) });
    if (detail) b.createDiv({ cls: 'syl-quiet', text: detail });
    return b;
  };
  switch (f.kind) {
    case 'needsReview': row(f.at, f.at.premises.concat(f.at.conclusion ?? []).filter((r) => r.outdated).map((r) => t('{0}: version {1}, now {2}', roleName(r.role), r.link.version ?? 0, r.premise!.note.version)).join(' · '), () => new ReviewDialog(view, f.at).open()); break;
    case 'openObjection': row(f.at, [f.objection.title, f.objection.objection].filter(Boolean).join(': '), page(f.at)); break;
    case 'inference': row(f.at, inferenceName(f.at.note.inference), page(f.at)); break;
    case 'incomplete': row(f.at, [f.premises ? t('fewer than two premises') : '', f.conclusion ? t('no conclusion') : ''].filter(Boolean).join(', '), page(f.at)); break;
    case 'overrated': row(f.at, t('Rated {0}, support only {1}', certaintyName(f.at.note.certainty), certaintyName(f.level)), page(f.at)); break;
    case 'contradiction': row(f.at, t('contradicts: {0}', f.other.statement), page(f.at)); break;
    case 'termConflict': row(f.at, `${f.term}: ${f.uses.map((u) => `“${u.definition}”`).join(' / ')}`, page(f.at)); break;
    case 'circle': {
      const b = row(f.at, '', () => view.go({ page: 'chain', id: keyOf(f.at), filter: 'proof' })), way = b.createEl('ol', { cls: 'syl-circle' });
      for (const p of [...f.circle.premises.slice(1), f.at]) way.createEl('li', { text: t('rests on: {0}', p.statement) });
      break;
    }
    case 'brokenLink': row(f.at, `${roleName(f.role)}: ${f.link.text}`, () => new RepairDialog(view, f.at, f.link, f.role).open()); break;
    case 'duplicateId': row(f.at, f.all.map((n) => n.name).join(' / '), () => new DuplicateDialog(view, f.all).open()); break;
    case 'missingId': row(f.at, t('Tap to assign one'), () => plugin.run(plugin.tracker.giveNewId(f.at.path))); break;
    case 'versionConflict': case 'changedElsewhere': row(f.at, t('Version {0}', f.at.note.version), () => new ChangeDialog(view, f.at, f.kind === 'versionConflict' ? f.copy : null).open()); break;
    default: row(f.at, '', page(f.at));
  }
}
