import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNote, withoutLinks } from '../src/core/parse.ts';
import { newPremise, newSyllogism, replacePremises, replaceSection, updateLinks, writeContradicts, writeObjection } from '../src/core/write.ts';
import { fileName, freeName, nameSet, newId } from '../src/core/names.ts';
import { PREMISE, SYLLOGISM } from './helpers.ts';
import type { Premise, Syllogism } from '../src/core/types.ts';

const premise = (s: string) => parseNote(s) as Premise, syllogism = (s: string) => parseNote(s) as Syllogism;

test('reads the premise from the brief', () => {
  const p = premise(PREMISE);
  assert.deepEqual([p.id, p.version, p.certainty, p.proof, p.topics], ['p-7f3k2a', 2, 'probable', 'language-history', ['justification']]);
  assert.equal(p.statement, '"Works of the law" in Romans 3:28 means all works, not only ceremonies.');
  assert.deepEqual(p.terms, [{ name: 'works of the law', definition: 'everything the law of Moses commands' }]);
  assert.deepEqual(p.sources, ['Rom 4:4-5', 'Rom 7:7']);
  assert.equal(p.contradicts[0]!.target, 'Works of the law are only boundary markers');
  assert.deepEqual(p.objections, [{ title: 'New Perspective on Paul', type: 'denies', status: 'open', source: '', objection: 'The phrase mainly targets markers such as circumcision and food laws.', reply: '' }]);
});
test('reads the syllogism from the brief', () => {
  const s = syllogism(SYLLOGISM);
  assert.deepEqual(s.premises.map((r) => [r.role, r.target, r.version]), [['major', 'What faith receives apart from works is received by faith alone', 1], ['minor', 'Justification is received through faith apart from works', 1]]);
  assert.equal(s.conclusion!.target, 'Justification is received by faith alone');
  assert.equal(s.inference, 'valid');
  assert.equal(s.reasoning, 'Why the conclusion follows from the premises.');
});
test('reading and writing back unchanged gives the identical file', () => {
  for (const src of [PREMISE, SYLLOGISM, PREMISE.replaceAll('\n', '\r\n'), SYLLOGISM.trimEnd(), `\uFEFF${PREMISE}`]) {
    const n = parseNote(src)!;
    let out = src;
    if (n.kind === 'premise') { out = replaceSection(out, 'statement', n.statement); out = replaceSection(out, 'terms', n.termsText); out = replaceSection(out, 'notes', n.notes); }
    else {
      out = updateLinks(out, (l) => ({ version: l.version! }));
      out = replacePremises(out, n.premises.map((r) => ({ role: r.role, target: r.target, version: r.version! })), (a, b) => a === b);
      out = replaceSection(out, 'inference', n.reasoning);
    }
    assert.equal(out, src);
  }
});
test('unknown sections, comments and odd spacing survive an edit', () => {
  const src = '---\ntype: premise # mine\nid: p-1\nextra: [a, "b, c"]\n---\nIntro\n\n\n# My own section\n* keep  this\n\n### Statement ###\n\n\nOld text\n\n\n#### Detail\nmore\n\n# Another one\n```\n## Terms\nnot a section\n```\n%% hidden %%\n';
  assert.equal(premise(src).statement, 'Old text\n\n\n#### Detail\nmore');
  assert.equal(replaceSection(src, 'statement', 'New text'), src.replace('Old text\n\n\n#### Detail\nmore', 'New text'));
  assert.equal(premise(src).termsText, '');
});
test('is forgiving about order, levels, blank lines and case', () => {
  const p = premise('---\nTYPE: Premise\nid: "p-1"\ntopics: [grace, \'law\']\ncertainty: Strong\n---\n### notes\nfree\n### Terms\n#### Sources\n\n\n+ Rom 1\n\n1. Rom 2\nplain line\n\n# STATEMENT:\n\nText\n\n');
  assert.deepEqual([p.statement, p.sources, p.certainty, p.topics, p.notes], ['Text', ['Rom 1', 'Rom 2', 'plain line'], 'strong', ['grace', 'law'], 'free']);
});
test('a known name deeper down does not replace the real section', () => {
  const p = premise('---\ntype: premise\n---\n## Notes\n### Terms\n- a: from the notes\n\n## Terms\n- a: real\n');
  assert.deepEqual(p.terms, [{ name: 'a', definition: 'real' }]);
  assert.match(p.notes, /from the notes/);
});
test('objections: names like sections, several lines, no heading, same level', () => {
  const p = premise('---\ntype: premise\n---\n## Objections\n### Sources\n- Type: distinguishes\n- Status: Answered\n- Objection: first\n  second\n- Reply: yes\n\nmore\n### Two\nJust text\n## Three\n- Status: conceded\n- Objection: x\n## Notes\nn');
  assert.deepEqual(p.objections.map((o) => [o.title, o.type, o.status, o.objection, o.reply]), [['Sources', 'distinguishes', 'answered', 'first\nsecond', 'yes\n\nmore'], ['Two', 'denies', 'open', 'Just text', ''], ['Three', 'denies', 'conceded', 'x', '']]);
  assert.equal(p.notes, 'n');
  assert.deepEqual(p.sources, []);
  assert.equal(premise('---\ntype: premise\n---\n## Objections\n- Type: denies\n- Objection: plain').objections.length, 1);
});
test('links: alias, folder, heading, Markdown style, missing version, plain text', () => {
  const s = syllogism('---\ntype: syllogism\n---\n## Premises\n* **Major**: [[A/B note#Statement|shown]] (V3)\n- minor: [My text](P/My%20note.md)\n- Premise: only words\n- [[Third]]\nA remark\n- Major:\n## Conclusion\n[[C]]');
  assert.deepEqual(s.premises.map((r) => [r.role, r.target, r.text, r.version]), [['major', 'A/B note', 'shown', 3], ['minor', 'P/My note.md', 'My text', null], ['premise', '', 'only words', null], ['premise', 'Third', 'Third', null]]);
  assert.equal(s.conclusion!.target, 'C');
  assert.equal(withoutLinks('See [[Rom 3|Romans]] and [x](y.md), not [web](https://a.b)'), 'See Romans and x, not [web](https://a.b)');
});
test('a version number and a new target touch only their own characters', () => {
  assert.equal(updateLinks(SYLLOGISM, (_, role) => (role === 'minor' ? { version: 2 } : null)), SYLLOGISM.replace('apart from works]] (v1)\n\n', 'apart from works]] (v2)\n\n'));
  const bare = SYLLOGISM.replace('faith alone]] (v1)\n- Minor', 'faith alone]]\n- Minor');
  assert.equal(updateLinks(bare, (l) => (l.version ? null : { version: 1 })), SYLLOGISM);
  assert.equal(updateLinks(SYLLOGISM, (_, r) => (r === 'conclusion' ? { target: 'New', version: 4 } : null)), SYLLOGISM.replace('[[Justification is received by faith alone]] (v1)', '[[New]] (v4)'));
});
test('exchanging premises keeps remarks and unchanged lines', () => {
  const src = SYLLOGISM.replace('- Minor:', 'A remark\n- Minor:').replace('- Major: [[What faith', '*  Major:  [[What faith');
  const major = 'What faith receives apart from works is received by faith alone';
  const out = replacePremises(src, [{ role: 'major', target: major, version: 1 }, { role: 'minor', target: 'Other', version: 3 }, { role: 'premise', target: 'More', version: 1 }], (a, b) => a === b);
  assert.match(out, /\*  Major:  \[\[What faith[^\n]*\n- Minor: \[\[Other\]\] \(v3\)\n- Premise: \[\[More\]\] \(v1\)\nA remark\n\n## Conclusion/);
});
test('a missing section is added at its place, in the line endings of the note', () => {
  const src = '---\r\ntype: premise\r\n---\r\n\r\n### Statement\r\nA\r\n\r\n### Notes\r\nN';
  assert.equal(replaceSection(src, 'sources', '- x\n- y'), src.replace('### Notes', '### Sources\r\n- x\r\n- y\r\n\r\n### Notes'));
  assert.equal(premise(replaceSection('---\ntype: premise\n---\n## Notes', 'notes', 'x')).notes, 'x');
  assert.equal(replaceSection(PREMISE, 'notes', 'x'), `${PREMISE}x\n`);
});
test('new notes can be read again', () => {
  const p = premise(newPremise({ id: 'p-1', statement: 'S', terms: '- a: b', sources: '- Rom 1', certainty: 'strong', proof: 'scripture', topics: ['a: b', 'true', 'ok'] }));
  assert.deepEqual([p.statement, p.terms.length, p.sources, p.certainty, p.proof, p.topics], ['S', 1, ['Rom 1'], 'strong', 'scripture', ['a: b', 'true', 'ok']]);
  const s = syllogism(newSyllogism({ id: 's-1', premises: [{ role: 'major', target: 'A', version: 2 }], conclusion: { target: 'B', version: 1 } }));
  assert.deepEqual([s.premises[0]!.version, s.conclusion!.target, s.inference, s.topics], [2, 'B', 'unchecked', []]);
});
test('other notes are none of our business', () => {
  for (const s of ['', '# x', '---\ntype: book\n---', '---\ntype: history\n---', 'type: premise', '---\ntype: premise']) assert.equal(parseNote(s), null);
});
test('file names', () => {
  assert.equal(fileName('"Works of the law" in Romans 3:28 means: all?', 'x'), 'Works of the law in Romans 3.28 means all');
  assert.equal(fileName('[[a]] #b ^c | d\u0000\n e...', 'x'), 'a b c d e');
  assert.equal(fileName('???', 'Premise'), 'Premise');
  assert.equal(fileName('CON', 'x'), 'CON_');
  assert.equal(fileName('.hidden', 'x'), 'hidden');
  const long = fileName('Wort '.repeat(60), 'x');
  assert.ok(long.length <= 80 && !long.endsWith(' '));
  assert.ok([...fileName('𝔊'.repeat(200), 'x')].length <= 80);
  assert.equal(freeName('Grace', nameSet(['grace', 'Grace 2'])), 'Grace 3');
  assert.match(newId('premise', new Set()), /^p-[0-9a-z]{6}$/);
});

test('writing an objection changes only its own fields', () => {
  const o = parseNote(PREMISE)!.objections;
  const next = { ...o[0]!, status: 'answered' as const, reply: 'Rom 4 speaks of works in general.\n# not a heading' };
  const out = writeObjection(PREMISE, 0, next), again = parseNote(out)!;
  assert.equal(again.objections.length, o.length);
  assert.equal(again.objections[0]!.status, 'answered');
  assert.match(again.objections[0]!.reply, /general\.\n\\# not a heading/);
  assert.equal(writeObjection(PREMISE, 0, o[0]!), PREMISE);
  const lines = (s: string) => s.split('\n'), before = lines(PREMISE), after = lines(out);
  assert.deepEqual(before.filter((l) => !after.includes(l)), ['- Status: open', '- Reply:'].filter((l) => before.includes(l)));
  // A foreign line inside, a missing field, another line ending
  const odd = PREMISE.replace('- Status: open\n', '- Seen: 2024\n').replace(/\n/g, '\r\n'), changed = writeObjection(odd, 0, { ...parseNote(odd)!.objections[0]!, status: 'conceded' });
  assert.equal(parseNote(changed)!.objections[0]!.status, 'conceded');
  assert.ok(changed.includes('- Seen: 2024\r\n') && !/[^\r]\n/.test(changed));
});
test('a new objection goes behind the others, also into a note that has none', () => {
  const fresh = { title: 'New one', type: 'distinguishes' as const, status: 'open' as const, source: '', objection: 'Only in one sense.', reply: '' };
  const out = writeObjection(PREMISE, -1, fresh), all = parseNote(out)!.objections;
  assert.deepEqual(all.at(-1), fresh);
  assert.equal(all.length, parseNote(PREMISE)!.objections.length + 1);
  const bare = '---\ntype: premise\nid: p-1\n---\n\n## Statement\nA.\n\n## Notes\nMine.\n';
  const with1 = writeObjection(bare, -1, fresh);
  assert.deepEqual(parseNote(with1)!.objections, [fresh]);
  assert.equal(parseNote(with1)!.notes, 'Mine.');
});
test('contradictions are added and removed, remarks stay', () => {
  const same = (a: string, b: string) => a === b;
  const two = writeContradicts(PREMISE, ['Works of the law are only boundary markers', 'Other'], same), p = parseNote(two)!;
  assert.deepEqual(p.kind === 'premise' && p.contradicts.map((l) => l.target), ['Works of the law are only boundary markers', 'Other']);
  assert.equal(writeContradicts(PREMISE, ['Works of the law are only boundary markers'], same), PREMISE);
  const remark = PREMISE.replace('## Contradicts\n', '## Contradicts\nSee also my paper.\n'), none = writeContradicts(remark, [], same), q = parseNote(none)!;
  assert.ok(none.includes('See also my paper.') && q.kind === 'premise' && !q.contradicts.length);
});
