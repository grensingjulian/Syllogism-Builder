// The forms: a statement, a proof, an objection. Same place, same buttons, and the map shows what is being written.
import type { Branch } from '../core/chain.ts';
import type { PremiseNode, RefNode, SyllogismNode } from '../core/graph.ts';
import { fileName, newId } from '../core/names.ts';
import { similar } from '../core/search.ts';
import { contentOf, oneLine, sections } from '../core/text.ts';
import { CERTAINTIES, PROOFS, type Certainty, type Objection, type ProofKind, type Role } from '../core/types.ts';
import { conclusionLine, newPremise, newSyllogism, replacePremises, replaceSection, writeContradicts, writeObjection, type NewRef } from '../core/write.ts';
import { t } from '../i18n.ts';
import { certaintyName, proofName, statusName } from '../labels.ts';
import type { Argument } from './argument.ts';
import { DRAFT } from './map.ts';
import { button, quiet, select, statementRow, textarea } from './parts.ts';
import { isStatement, keyOf, placeOf, type ArgumentPlace, type Item, type SyllogismView } from './view.ts';

export interface Form { /** True when the form itself answers a tap on this part of the map */ tapped(path: string): boolean }
export interface Frame { head: HTMLElement; body: HTMLElement; foot: HTMLElement; view: SyllogismView; place: ArgumentPlace; argument: Argument; item: Item | null }

export function form(f: Frame): Form {
  const { show } = f.place, { item } = f;
  if (show?.kind === 'objection' && item) return objectionForm(f, item, show.n);
  if (show?.kind === 'prove') return proofForm(f, null, item && isStatement(item) ? item : null);
  if (item && !isStatement(item)) return proofForm(f, item, null);
  return statementForm(f, item);
}

/** What was typed, together with what stood in the note when it was begun. Only what differs is written. */
interface Kept<T> { start: T; now: T }
function begin<T>({ view, place }: Frame, start: T): Kept<T> { return view.draft<Kept<T>>(place) ?? { start, now: structuredClone(start) }; }
const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

/** Title above, buttons below, for every form alike. */
function frame<T>({ head, foot, view, place }: Frame, title: string, kept: Kept<T>, ready: () => boolean, write: () => Promise<Item | null>): () => void {
  head.createSpan({ cls: 'syl-panel-title', text: title });
  const save = button(foot, t('Save'), () => {
    save.disabled = true;
    view.plugin.run(write().then((made) => { view.keepDraft(place, null); if (made) view.go(placeOf(view.graph, made, view.find(place.root)?.path)); else view.leave(place); }).finally(() => { save.disabled = false; }));
  }, 'main');
  const leave = button(foot, '', () => { view.keepDraft(place, null); view.leave(place); });
  const changed = () => {
    const dirty = differs(kept.start, kept.now);
    view.keepDraft(place, dirty ? kept : null);
    leave.setText(dirty ? t('Discard') : t('Cancel'));
    save.disabled = !ready();
  };
  changed();
  return changed;
}
const all = (view: SyllogismView) => [...view.graph.premises.values()];

// ---------- Statement ----------

/** One entry per line, without the dashes of the Markdown list. Anything more than a plain list is shown as it is. */
const asLines = (raw: string) => (raw.split('\n').every((l) => !l.trim() || /^- \S/.test(l)) ? raw.replace(/^- /gm, '') : raw);
const asList = (s: string) => s.split('\n').map((l) => (!l.trim() || /^(\s|[-*+] |\d+[.)] )/.test(l) ? l : `- ${l}`)).join('\n').trim();

interface StatementText { statement: string; terms: string; sources: string; notes: string; contradicts: string[]; certainty: Certainty; proof: ProofKind | '' }
function statementForm(f: Frame, item: PremiseNode | null): Form {
  const { view, body, argument } = f, { store, tracker } = view.plugin, title = f.head.createSpan();
  const fill = async () => {
    const src = item ? await store.read(item.path) : '';
    if (!title.isConnected) return; // something else was tapped meanwhile
    title.remove();
    const found = sections(src, ['statement', 'terms', 'sources', 'contradicts', 'objections', 'notes']), text = (name: string) => contentOf(src, found.get(name));
    const others = (item?.note.contradicts ?? []).map((l) => ({ l, to: view.graph.premises.get(store.index.follow(l.target, item!.path) ?? '') }));
    const kept = begin<StatementText>(f, { statement: text('statement'), terms: asLines(text('terms')), sources: asLines(text('sources')), notes: text('notes'), contradicts: others.flatMap((o) => (o.to ? [keyOf(o.to)] : [])), certainty: item?.note.certainty ?? 'unrated', proof: item?.note.proof ?? '' }), { start, now: v } = kept;

    const save = async (): Promise<Item | null> => {
      const targets = (from: string) => [...v.contradicts.flatMap((k) => { const p = view.statement(k); return p ? [store.linkTo(p.path, from)] : []; }), ...others.flatMap((o) => (o.to ? [] : [o.l.target]))];
      const same = (from: string) => (a: string, b: string) => a === b || (store.index.follow(a, from) ?? a) === (store.index.follow(b, from) ?? b);
      if (!item) {
        const id = newId('premise', view.graph.byId), file = await store.create(store.folder('Premises'), fileName(oneLine(v.statement), 'Premise'), newPremise({ id, statement: v.statement, terms: asList(v.terms), sources: asList(v.sources), certainty: v.certainty, proof: v.proof || null }));
        if (v.contradicts.length || v.notes.trim()) await store.change(file.path, (s) => replaceSection(writeContradicts(s, targets(file.path), same(file.path)), 'notes', v.notes));
        await tracker.begin(file.path);
        return view.graph.premises.get(file.path) ?? null;
      }
      if (v.certainty !== start.certainty || v.proof !== start.proof) await store.properties(item.path, (p) => { p['certainty'] = v.certainty; p['proof'] = v.proof || null; });
      await tracker.edit(item.path, (s) => {
        let out = v.statement === start.statement ? s : replaceSection(s, 'statement', v.statement);
        if (v.terms !== start.terms) out = replaceSection(out, 'terms', asList(v.terms));
        if (v.sources !== start.sources) out = replaceSection(out, 'sources', asList(v.sources));
        if (differs(v.contradicts, start.contradicts)) out = writeContradicts(out, targets(item.path), same(item.path));
        return v.notes === start.notes ? out : replaceSection(out, 'notes', v.notes);
      });
      return null;
    };
    const state = frame(f, item ? t('Edit statement') : t('New statement'), kept, () => !!v.statement.trim(), save);
    const changed = () => { state(); argument.imagine((root) => (item ? rewrite(root, (b) => (b.premise?.path === item.path ? { ...b, premise: { ...b.premise, statement: oneLine(v.statement) || item.name } } : b)) : leaf(node(v.statement, 'new'), null))); };

    const area = textarea(body, t('Statement'), v.statement, (x) => { v.statement = x; hint(); changed(); }, t('One sentence that is true or false'), true), hints = body.createDiv({ cls: 'syl-suggest' });
    const hint = () => {
      hints.empty();
      if (v.statement === start.statement) return;
      const hits = similar(v.statement, all(view).filter((x) => x.path !== item?.path), (x) => x.statement, 3).filter((h) => h.score > 0.6);
      if (hits.length) quiet(hints, t('You already have something similar:'));
      for (const h of hits) statementRow(hints, h.item, () => view.select(h.item));
    };
    hint();
    const pair = body.createDiv({ cls: 'syl-pair' });
    select(pair, t('How certain?'), CERTAINTIES.map((c) => [c, certaintyName(c)] as const), v.certainty, (x) => { v.certainty = x; changed(); });
    select(pair, t('Rests on'), [['', t('not set')] as const, ...PROOFS.map((x) => [x, proofName(x)] as const)], v.proof, (x) => { v.proof = x; changed(); });
    textarea(body, t('Sources'), v.sources, (x) => { v.sources = x; changed(); }, t('One per line'));
    textarea(body, t('Terms'), v.terms, (x) => { v.terms = x; changed(); }, t('One per line: term: definition'));
    const against = body.createDiv({ cls: 'syl-group' });
    const drawAgainst = () => {
      against.empty();
      against.createDiv({ cls: 'syl-label', text: t('Contradicts') });
      v.contradicts.forEach((k, i) => {
        const p = view.statement(k);
        if (!p) return;
        const row = against.createDiv({ cls: 'syl-row' });
        row.createDiv({ cls: 'syl-row-title', text: p.statement });
        button(row, t('Remove'), () => { v.contradicts.splice(i, 1); drawAgainst(); changed(); });
      });
      const found = createDiv({ cls: 'syl-suggest' });
      textarea(against, t('Add a statement that cannot be true together with this one'), '', (x) => {
        found.empty();
        for (const h of similar(x, all(view).filter((p) => p.path !== item?.path && !v.contradicts.includes(keyOf(p))), (p) => p.statement)) statementRow(found, h.item, () => { v.contradicts.push(keyOf(h.item)); drawAgainst(); changed(); });
      }, t('Search statements'));
      against.append(found);
    };
    drawAgainst();
    textarea(body, t('Notes'), v.notes, (x) => { v.notes = x; changed(); });
    changed();
    if (!item) area.focus();
  };
  view.plugin.run(fill());
  return { tapped: (path) => path === item?.path || path.startsWith(DRAFT) };
}

// ---------- Objection ----------

function objectionForm(f: Frame, n: Item, index: number): Form {
  const { view, body } = f, old = n.note.objections[index], kept = begin<Objection>(f, old ?? { title: '', type: 'denies', status: 'open', source: '', objection: '', reply: '' }), v = kept.now;
  const changed = frame(f, old ? t('Edit objection') : t('New objection'), kept, () => !!(v.title.trim() || v.objection.trim()), async () => {
    const title = v.title.trim() || oneLine(v.objection).split(' ').slice(0, 6).join(' ');
    await view.plugin.tracker.edit(n.path, (src) => writeObjection(src, index, { ...v, title }));
    return null;
  });
  const set = <K extends keyof Objection>(k: K) => (x: Objection[K]) => { v[k] = x; changed(); };
  quiet(body, isStatement(n) ? t('Against the statement:') : t('Against the step to:'));
  body.createDiv({ cls: 'syl-row-title', text: isStatement(n) ? n.statement : n.conclusion?.premise?.statement ?? n.name });
  textarea(body, t('Title'), v.title, set('title'), t('Who or what objects?'), true);
  textarea(body, t('Objection'), v.objection, set('objection'));
  textarea(body, t('Source'), v.source, set('source'));
  const pair = body.createDiv({ cls: 'syl-pair' });
  select(pair, t('Kind'), [['denies', isStatement(n) ? t('denies it') : t('denies that it follows')], ['distinguishes', t('distinguishes: true in one sense only')]] as const, v.type, set('type'));
  select(pair, t('Status'), (['open', 'answered', 'conceded'] as const).map((s) => [s, statusName(s)] as const), v.status, set('status'));
  textarea(body, t('Reply'), v.reply, set('reply'), t('Your answer'));
  return { tapped: () => false };
}

// ---------- Proof ----------

/** Either an existing statement (key) or the wording of a new one. */
interface Field { role: Role | 'conclusion'; key: string | null; text: string }
interface ProofText { conclusion: Field; premises: Field[]; reasoning: string; notes: string }
const filled = (x: Field) => !!x.key || !!x.text.trim();

function node(text: string, name: string): PremiseNode {
  return { path: DRAFT + name, name: '', statement: oneLine(text), note: { kind: 'premise', id: null, version: 1, topics: [], objections: [], notes: '', certainty: 'unrated', proof: null, statement: text, termsText: '', terms: [], sources: [], contradicts: [] } };
}
const leaf = (premise: PremiseNode, ref: RefNode | null): Branch => ({ premise, ref, proofs: [], stop: null });
const imaginedRef = (role: RefNode['role'], premise: PremiseNode): RefNode => ({ role, premise, outdated: false, link: { target: premise.path, text: premise.statement, version: null, range: [0, 0], versionRange: [0, 0] } });
/** A copy of the argument in which some parts are different. */
function rewrite(root: Branch | null, change: (b: Branch) => Branch): Branch | null {
  if (!root) return null;
  const out = { ...root }, todo = [out];
  for (let b = todo.pop(); b; b = todo.pop()) {
    Object.assign(b, change(b));
    b.proofs = b.proofs.map((p) => { const premises = p.premises.map((x) => ({ ...x })); todo.push(...premises); return { ...p, premises }; });
  }
  return out;
}

function proofForm(f: Frame, s: SyllogismNode | null, shown: PremiseNode | null): Form {
  const { view, body, argument } = f;
  const field = (role: Field['role'], premise: PremiseNode | null, text: string): Field => ({ role, key: premise && keyOf(premise), text: premise ? '' : text });
  const kept = begin<ProofText>(f, s
    ? { conclusion: field('conclusion', s.conclusion?.premise ?? null, s.conclusion?.link.text ?? ''), premises: s.premises.map((r) => field(r.role, r.premise, r.link.text)), reasoning: s.note.reasoning, notes: s.note.notes }
    : { conclusion: field('conclusion', shown, ''), premises: [field('major', null, ''), field('minor', null, '')], reasoning: '', notes: '' }), v = kept.now;
  while (v.premises.length < 2) v.premises.push(field(v.premises.length ? 'minor' : 'major', null, ''));

  const statementOf = (x: Field, name: string): PremiseNode => view.statement(x.key) ?? node(x.text, name);
  const nameOf = (x: Field) => (x === v.conclusion ? 'conclusion' : `premise ${v.premises.indexOf(x)}`);
  const preview = (root: Branch | null): Branch | null => {
    const end = statementOf(v.conclusion, 'conclusion'), refs = v.premises.map((x, i) => imaginedRef(x.role, statementOf(x, `premise ${i}`)));
    const mine: SyllogismNode = s ? { ...s, premises: refs } : { path: `${DRAFT}proof`, name: '', premises: refs, conclusion: null, needsReview: false, note: { kind: 'syllogism', id: null, version: 1, topics: [], objections: [], notes: '', inference: 'unchecked', premises: [], conclusion: null, reasoning: '' } };
    const proof = (number: number, had: Branch[]) => ({ syllogism: mine, number, premises: refs.map((r) => ({ ...(had.find((b) => b.premise && b.premise.path === r.premise!.path) ?? leaf(r.premise!, r)), ref: r })) });
    if (!s && !shown) return { ...leaf(end, null), proofs: [proof(1, [])] };
    let done = false;
    return rewrite(root, (b) => {
      if (s) return b.proofs.some((p) => p.syllogism.path === s.path) ? { ...b, premise: end, proofs: b.proofs.map((p) => (p.syllogism.path === s.path ? proof(p.number, p.premises) : p)) } : b;
      if (done || b.stop || b.premise?.path !== shown!.path) return b;
      done = true;
      return { ...b, proofs: [...b.proofs, proof(0, [])] };
    });
  };
  const state = frame(f, s ? t('Edit argument') : shown ? t('New proof') : t('New argument'), kept, () => filled(v.conclusion) || v.premises.some(filled), async () => {
    const path = await writeProof(view, s, kept);
    return s ? null : view.graph.syllogisms.get(path) ?? null;
  });
  const changed = () => { state(); argument.imagine(preview); };

  const focus = new Map<Field, () => void>();
  const draw = (at: HTMLElement, x: Field, name: string, hint: string, remove?: () => void) => {
    const box = at.createDiv({ cls: 'syl-group' });
    box.addEventListener('focusin', () => argument.mark(statementOf(x, nameOf(x)).path));
    const fill = (now = false) => {
      box.empty();
      const p = view.statement(x.key);
      if (p) {
        box.createDiv({ cls: 'syl-label', text: name });
        box.createDiv({ cls: 'syl-row-title', text: p.statement });
        const row = box.createDiv({ cls: 'syl-actions' }), other = button(row, t('Choose another'), () => { x.key = null; x.text = ''; fill(true); changed(); });
        if (remove) button(row, t('Remove'), remove);
        focus.set(x, () => other.focus());
        if (now) other.focus({ preventScroll: true });
        return;
      }
      const area = textarea(box, name, x.text, (text) => { x.text = text; suggest(); changed(); }, hint, true), found = box.createDiv({ cls: 'syl-suggest', attr: { role: 'group', 'aria-label': t('Similar statements') } });
      if (remove) button(box, t('Remove'), remove);
      const suggest = () => {
        found.empty();
        if (!x.text.trim()) return;
        const hits = similar(x.text, all(view), (y) => y.statement, 4), same = hits[0]?.same;
        if (hits.length) quiet(found, same ? t('You already have this statement. It will be used:') : t('Do you mean one of these? Tap to use it.'));
        for (const h of same ? hits.slice(0, 1) : hits) statementRow(found, h.item, () => { x.key = keyOf(h.item); x.text = ''; fill(true); changed(); });
        if (!same) quiet(found, hits.length ? t('Otherwise it is saved as a new statement.') : t('It is saved as a new statement.'));
        // Above the keyboard there is little room: what was found must be seen.
        if (hits.length && body.clientHeight < 300) box.scrollIntoView({ block: 'start', behavior: 'instant' });
      };
      suggest();
      focus.set(x, () => area.focus());
      if (now) area.focus();
    };
    fill();
  };
  // From the top down, as in the map: first what is to be shown, then why.
  if (shown) { const box = body.createDiv({ cls: 'syl-group' }); box.createDiv({ cls: 'syl-label', text: t('To be shown') }); box.createDiv({ cls: 'syl-row-title', text: shown.statement }); }
  else draw(body, v.conclusion, t('What do you want to show?'), t('Search or write a statement'));
  body.createDiv({ cls: 'syl-because', text: t('because') });
  const list = body.createDiv();
  const premises = () => {
    list.empty();
    v.premises.forEach((x, i) => draw(list, x, { major: t('Major premise: the general rule'), minor: t('Minor premise: the particular case'), premise: t('Further premise'), conclusion: '' }[x.role], t('Search or write a statement'), v.premises.length > 2 ? () => { v.premises.splice(i, 1); premises(); changed(); } : undefined));
    button(list, t('Add premise'), () => { const x = field('premise', null, ''); v.premises.push(x); premises(); changed(); focus.get(x)?.(); });
  };
  premises();
  textarea(body, t('Why does it follow? (optional)'), v.reasoning, (x) => { v.reasoning = x; changed(); });
  textarea(body, t('Notes'), v.notes, (x) => { v.notes = x; changed(); });
  changed();
  if (!s) focus.get(shown ? v.premises[0]! : v.conclusion)?.();
  return { tapped: (path) => {
    if (path === s?.path || path === `${DRAFT}proof` || path === shown?.path) return true;
    const x = [v.conclusion, ...v.premises].find((y) => statementOf(y, nameOf(y)).path === path);
    if (x) focus.get(x)?.();
    return !!x;
  } };
}

/** Writes new statements first, then the syllogism that links to them. Returns its path. */
async function writeProof(view: SyllogismView, s: SyllogismNode | null, { start, now: v }: Kept<ProofText>): Promise<string> {
  const { store, tracker } = view.plugin;
  const place = async (x: Field): Promise<string | null> => {
    const known = view.statement(x.key), text = x.text.trim();
    if (known) return known.path;
    if (!text) return null;
    const same = similar(text, all(view), (p) => p.statement, 1)[0];
    if (same?.same) return same.item.path;
    const file = await store.create(store.folder('Premises'), fileName(oneLine(text), 'Premise'), newPremise({ id: newId('premise', view.graph.byId), statement: text }));
    await tracker.begin(file.path);
    return file.path;
  };
  const from = s?.path ?? `${store.folder('Syllogisms')}/x.md`, versionOf = (path: string) => view.graph.premises.get(path)!.note.version, refs: NewRef[] = [];
  const touched = !s || differs(start.premises.filter(filled), v.premises.filter(filled));
  if (touched) for (const x of v.premises) {
    const path = await place(x);
    if (!path) continue;
    // What is still there keeps the version it was checked against.
    const old = s?.premises.find((r) => r.role === x.role && r.premise?.path === path);
    refs.push({ role: x.role as Role, target: store.linkTo(path, from), version: old?.link.version ?? versionOf(path) });
  }
  const moved = !s || differs(start.conclusion, v.conclusion), end = moved ? await place(v.conclusion) : null, conclusion = end ? { target: store.linkTo(end, from), version: versionOf(end) } : null;
  if (s) {
    const same = (a: string, b: string) => store.index.follow(a, from) === store.index.follow(b, from);
    await tracker.edit(s.path, (src) => {
      let out = touched ? replacePremises(src, refs, same) : src;
      if (moved) out = replaceSection(out, 'conclusion', conclusion ? conclusionLine(conclusion) : '');
      if (v.reasoning !== start.reasoning) out = replaceSection(out, 'inference', v.reasoning);
      return v.notes === start.notes ? out : replaceSection(out, 'notes', v.notes);
    });
    return s.path;
  }
  const wording = end ? view.graph.premises.get(end)!.statement : '';
  const file = await store.create(store.folder('Syllogisms'), fileName(`Syllogism - ${wording}`, 'Syllogism'), newSyllogism({ id: newId('syllogism', view.graph.byId), premises: refs, conclusion, reasoning: v.reasoning }));
  if (v.notes.trim()) await store.change(file.path, (src) => replaceSection(src, 'notes', v.notes));
  await tracker.begin(file.path);
  return file.path;
}
