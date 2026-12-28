import test from 'node:test';
import assert from 'node:assert/strict';
import { differsFromHistory } from '../src/core/graph.ts';
import { check, lostId } from '../src/core/checks.ts';
import { fingerprint, historyFile, historyText, readHistory, sameContent, settle, snapshot, type Snapshot } from '../src/core/version.ts';
import { updateLinks } from '../src/core/write.ts';
import { reviewBelow } from '../src/core/chain.ts';
import { PREMISE, SYLLOGISM, vault } from './helpers.ts';

const lookup = (t: string) => ({ id: `p-${t.length}${t[0]}`, name: t, version: 1 });
const snap = (s: string, name = 'N') => snapshot(s, name, lookup)!;
const same = (a: string, b: string) => sameContent(snap(a), snap(b, 'Other name'));

test('notes, certainty, sources, topics, file name and white space do not raise the version', () => {
  for (const [from, to] of [['## Notes\n', '## Notes\nA thought.\n'], ['certainty: probable', 'certainty: certain'], ['- Rom 7:7\n', '- Rom 7:7\n- Gal 2:16\n'], ['  - justification', '  - law'], ['Status: open', 'Status: answered'],
    ['means all works', 'means  all\nworks'], ['- works of the law: ', '*   works of the law:  '], ['\n\n## Terms', '\n\n\n\n## Terms']] as const) {
    assert.notEqual(PREMISE.replace(from, to), PREMISE);
    assert.ok(same(PREMISE, PREMISE.replace(from, to)), to);
  }
  assert.ok(same(SYLLOGISM, SYLLOGISM.replace('Why the', 'This is why the').replace('inference: valid', 'inference: disputed')));
});
test('statement, terms, premises, roles and conclusion do', () => {
  assert.ok(!same(PREMISE, PREMISE.replace('all works', 'some works')));
  assert.ok(!same(PREMISE, PREMISE.replace('everything', 'all that')));
  assert.ok(!same(SYLLOGISM, SYLLOGISM.replace('- Minor:', '- Premise:')));
  assert.ok(!same(SYLLOGISM, SYLLOGISM.replace(/- Minor.*\n/, '')));
  assert.ok(!same(SYLLOGISM, SYLLOGISM.replace('[[Justification is received by faith alone]]', '[[Another]]')));
});
test('changing the statement raises the version exactly once', () => {
  const session = { baseline: snap(PREMISE), raised: null as number | null };
  const half = PREMISE.replace('all works', 'al'), done = PREMISE.replace('all works', 'every work');
  const first = settle(session, snap(half)); // the phone puts the app in the background
  assert.deepEqual([first.do, 'version' in first && first.version], ['raise', 3]);
  session.raised = 3;
  const second = settle(session, snap(done.replace('version: 2', 'version: 3')));
  assert.deepEqual([second.do, 'version' in second && second.version], ['raise', 3]);
  const back = settle(session, snap(PREMISE.replace('version: 2', 'version: 3')));
  assert.deepEqual([back.do, 'version' in back && back.version], ['revert', 2]);
  assert.equal(settle({ baseline: snap(PREMISE), raised: null }, snap(PREMISE.replace('## Notes', '## Notes\nx'))).do, 'nothing');
});
test('a number changed by somebody else is left alone', () => {
  assert.equal(settle({ baseline: snap(PREMISE), raised: null }, snap(PREMISE.replace('version: 2', 'version: 5').replace('all works', 'x'))).do, 'leave');
});
test('a missing version in a link and a broken link are no change', () => {
  const s = snap(SYLLOGISM), noVersion = snap(SYLLOGISM.replaceAll(' (v1)', '')), broken = snapshot(SYLLOGISM, 'N', () => null)!;
  assert.ok(sameContent(s, noVersion) && sameContent(broken, s));
  assert.equal(fingerprint(broken), null);
  assert.ok(!sameContent(s, snap(SYLLOGISM.replace('works]] (v1)', 'works]] (v2)'))));
});
test('history can be read back and holds no links', () => {
  for (const s of [snap(PREMISE.replace('means all', 'means [[Rom 3|all]]')), snap(SYLLOGISM), snap(PREMISE.replace(/## Terms\n.*\n/, '## Terms\n'))]) {
    const text = historyText(s, '2026-12-28'), back = readHistory(text)!;
    assert.ok(!text.includes('[['));
    assert.ok(sameContent(s, back as Snapshot));
    assert.equal(fingerprint(back as Snapshot), fingerprint(s));
    assert.deepEqual([back.id, back.version, back.name, back.saved], [s.id, s.version, s.name, '2026-12-28']);
  }
});
test('history files are recognised by their path', () => {
  const f = (p: string) => historyFile(p, 'B/History', { fingerprint: 'x', accepted: ['y'] });
  assert.deepEqual(f('B/History/p-1/v2.md'), { path: 'B/History/p-1/v2.md', id: 'p-1', version: 2, copy: false, accepted: ['x', 'y'] });
  assert.equal(f('B/History/p-1/v2 (conflict).md')!.copy, true);
  assert.equal(f('B/History/p-1/v2 2.md')!.copy, true);
  assert.equal(f('B/History/p-1/note.md'), null);
  assert.equal(f('B/Premises/v1.md'), null);
});
test('a changed premise marks every syllogism that uses the old version, and the chain above', () => {
  const v = vault();
  for (const x of 'TABC') v.premise(x);
  v.syllogism('1', ['A', 'B'], 'T'); v.syllogism('2', ['C', 'B'], 'A'); v.syllogism('3', ['C', 'A'], 'B'); v.syllogism('4', ['A', 'A'], 'T');
  assert.equal(reviewBelow(v.index.graph, 'P/T.md').length, 0);
  v.set('P/C.md', v.files.get('P/C.md')!.replace('version: 1', 'version: 2'));
  assert.deepEqual([...v.index.graph.syllogisms.values()].filter((s) => s.needsReview).map((s) => s.name), ['2', '3']);
  assert.deepEqual(reviewBelow(v.index.graph, 'P/T.md').map((s) => s.name).sort(), ['2', '3']);
  v.set('S/2.md', updateLinks(v.files.get('S/2.md')!, (l) => (l.target === 'C' ? { version: 2 } : null)));
  assert.deepEqual([...v.index.graph.syllogisms.values()].filter((s) => s.needsReview).map((s) => s.name), ['3']);
});
test('a change that came from elsewhere is listed, not raised', () => {
  const v = vault(), path = v.premise('A');
  const node = () => v.index.graph.premises.get(path)!;
  const print = fingerprint(snapshot(v.files.get(path)!, 'A', () => null)!)!;
  v.index.setHistory(historyFile('H/p-A/v1.md', 'H', { fingerprint: print })!);
  const kinds = (editing = false, conflict = false) => check(v.index, () => true, { editing: () => editing, conflict: () => conflict }).map((f) => f.kind).filter((k) => /version|changed/i.test(k));
  assert.deepEqual(kinds(), []);
  v.set(path, v.files.get(path)!.replace('A.', 'Something else.'));
  assert.equal(node().note.version, 1);
  assert.deepEqual([kinds(), kinds(true), kinds(false, true)], [['changedElsewhere'], [], ['versionConflict']]);
  v.index.setHistory(historyFile('H/p-A/v1.md', 'H', { fingerprint: print, accepted: [fingerprint(snapshot(v.files.get(path)!, 'A', () => null)!)!] })!);
  assert.ok(!differsFromHistory(node(), v.index.savedVersion('p-A', 1)));
});
test('a broken link is recognised from the last saved version', () => {
  const link = { target: 'Old name', text: 'Old name', version: 1, range: [0, 0] as [number, number], versionRange: [0, 0] as [number, number] };
  const refs = [{ role: 'major', id: 'p-1', name: 'Other' }, { role: 'minor', id: 'p-2', name: 'Old name' }];
  assert.equal(lostId(refs, 'minor', link), 'p-2');
  assert.equal(lostId(refs, 'major', { ...link, text: 'x', target: 'x' }), null);
});
