// Behaviour in the real app. OBSIDIAN=/path/to/obsidian node e2e/run.mjs [name of a group]
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { start } from './app.mjs';

const B = 'Syllogism Builder', works = 'Works of the law in Romans 3.28 means all works', worksPath = `${B}/Premises/${works}.md`;
const TODO = { screen: 'home', tab: 'todo' }, thesis = 'p-8c3q6z', worksId = 'p-7f3k2a', step1 = 's-3m8q1z';
const at = (id, root = thesis, show) => ({ screen: 'argument', root, at: id, ...(show && { show }) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 60; i++) { if (await f()) return; await wait(100); } throw new Error(`Timed out: ${what}`); };
const tools = (a) => {
  const file = (p) => join(a.vault, p), read = (p) => readFileSync(file(p), 'utf8');
  return {
    file, read, version: (p) => Number(/^version: (\d+)/m.exec(read(p))[1]),
    history: (id) => (existsSync(file(`${B}/History/${id}`)) ? readdirSync(file(`${B}/History/${id}`)).sort() : []),
    openNote: async (p) => { await a.page.evaluate((p) => window.app.workspace.getLeaf('tab').openFile(window.app.vault.getFileByPath(p), { state: { mode: 'source' } }), p); await wait(400); },
    /** Real keystrokes right after a piece of text */
    type: async (after, text) => {
      await a.page.evaluate((after) => { const e = window.app.workspace.activeEditor.editor, at = e.getValue().indexOf(after) + after.length; e.setCursor(e.offsetToPos(at)); e.focus(); }, after);
      await a.page.keyboard.type(text, { delay: 5 });
    },
    title: () => a.page.locator('.syl-panel .syl-thesis').innerText(),
    /** The map and the panel are both there, and the map still shows the same argument */
    whole: async (what) => {
      const r = await a.page.evaluate(() => ['.syl-stage', '.syl-panel'].map((q) => { const e = document.querySelector(q)?.getBoundingClientRect(); return e ? Math.min(e.width, e.height) : 0; }));
      assert.ok(r[0] > 60 && r[1] > 60, `${what}: map and panel ${r}`);
    },
    loose: () => a.page.evaluate(() => { const p = window.app.plugins.plugins['syllogism-builder']; return p.store.findings(p.tracker).map((f) => `${f.kind}: ${f.at.name}`); }),
  };
};

const groups = {
  async versions(a) {
    const t = tools(a), leave = () => a.go({ screen: 'home', tab: 'statements' }), before = t.read(worksPath);
    await t.openNote(worksPath);
    await t.type('## Notes\n', 'A thought.');
    await leave(); await wait(400);
    assert.equal(t.version(worksPath), 1, 'typing in the notes');
    assert.equal(t.read(worksPath), before.replace('## Notes\n', '## Notes\nA thought.'));
    await t.openNote(worksPath);
    await t.type('means all', ' the');
    await wait(2600);
    assert.equal(t.version(worksPath), 1, 'never while the note is open');
    assert.ok(!(await t.loose()).some((x) => x.startsWith('changedElsewhere')), 'being edited is not a loose end');
    await t.type('means all the', ' many');
    await leave();
    await until(() => t.version(worksPath) === 2, 'version 2');
    await wait(500);
    assert.equal(t.version(worksPath), 2, 'exactly once');
    assert.deepEqual(t.history('p-7f3k2a'), ['v1.md', 'v2.md']);
    assert.ok(t.read(`${B}/History/p-7f3k2a/v2.md`).includes('means all the many works'));
    assert.ok((await t.loose()).includes('needsReview: Syllogism 2 - Justification is received through faith apart from works'));
    // Only a typo
    await a.page.locator('.syl-notice button').click();
    await until(() => t.version(worksPath) === 1, 'typo: old number');
    await until(() => t.history('p-7f3k2a').length === 1, 'typo: no second version');
    assert.ok(t.read(`${B}/History/p-7f3k2a/v1.md`).includes('means all works'), 'saved wording stays');
    await wait(400);
    assert.ok(!(await t.loose()).some((x) => /changedElsewhere|versionConflict|needsReview: Syllogism 2/.test(x)));
  },
  async sync(a) {
    const t = tools(a);
    await a.go(TODO);
    writeFileSync(t.file(worksPath), t.read(worksPath).replace('means all works', 'means most works'));
    await until(async () => (await t.loose()).includes(`changedElsewhere: ${works}`), 'listed');
    assert.equal(t.version(worksPath), 1, 'closed note');
    // The same while the note is open in the editor
    const other = `${B}/Premises/What faith receives apart from works is received by faith alone.md`;
    await t.openNote(other);
    writeFileSync(t.file(other), t.read(other).replace('by faith alone.\n', 'by nothing but faith.\n'));
    await wait(1500);
    await a.go(TODO); await wait(600);
    assert.equal(t.version(other), 1, 'open note');
    assert.ok((await t.loose()).some((x) => x.startsWith('changedElsewhere: What faith')));
    // Sync brings a new wording while somebody types in the notes of the same premise
    await t.openNote(other);
    await t.type('## Notes\n', 'mine '); await wait(2500);
    writeFileSync(t.file(other), t.read(other).replace('by nothing but faith', 'by faith only')); await wait(1500);
    await a.go(TODO); await wait(600);
    assert.equal(t.version(other), 1, 'typing in the notes does not claim the change from sync');
    assert.ok(t.read(other).includes('mine'));
    // Deciding
    await a.page.locator('.syl-row', { hasText: 'means most works' }).last().click();
    await a.page.getByRole('button', { name: 'Save as new version' }).click();
    await until(() => t.version(worksPath) === 2 && t.history('p-7f3k2a').length === 2, 'decided');
    // A different text is already saved under the next number
    writeFileSync(t.file(`${B}/History/p-7f3k2a/v3.md`), t.read(`${B}/History/p-7f3k2a/v2.md`).replace('version: 2', 'version: 3').replace('most works', 'other works').replace(/fingerprint: .*/, 'fingerprint: "zzz"'));
    await wait(600);
    const foreign = t.read(`${B}/History/p-7f3k2a/v3.md`);
    await t.openNote(worksPath); await t.type('means most', ' real'); await a.go(TODO);
    await until(async () => (await t.loose()).includes(`versionConflict: ${works}`), 'conflict listed');
    assert.equal(t.read(`${B}/History/p-7f3k2a/v3.md`), foreign, 'never overwritten');
  },
  async background(a) {
    const t = tools(a), hide = (hidden) => a.page.evaluate((hidden) => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
    await t.openNote(worksPath);
    await t.type('means all', ' x');
    await hide(true);
    await until(() => t.version(worksPath) === 2, 'number written in the background');
    assert.deepEqual(t.history('p-7f3k2a'), ['v1.md']);
    await hide(false);
    await t.type('means all x', 'yz');
    await hide(true); await wait(500); await hide(false);
    assert.equal(t.version(worksPath), 2, 'not a second time');
    // The phone closes the app; on the next start the rest is done
    await a.page.reload(); await a.loaded();
    await until(() => t.history('p-7f3k2a').length === 2, 'history after restart');
    assert.equal(t.version(worksPath), 2);
    assert.ok(t.read(`${B}/History/p-7f3k2a/v2.md`).includes('means all xyz works'));
  },
  /** Tapping only ever selects: the map stays, the panel stays */
  async map(a) {
    const t = tools(a), { page } = a, zoom = () => page.locator('.syl-percent').innerText(), selected = () => page.locator('.syl-canvas .is-selected').allInnerTexts();
    const tidy = async () => assert.deepEqual(await page.evaluate(() => {
      const r = [...document.querySelectorAll('.syl-canvas > button')].map((e) => ({ n: e.textContent, ...e.getBoundingClientRect().toJSON() })), bad = [];
      for (const [i, x] of r.entries()) for (const y of r.slice(i + 1)) if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) bad.push(`${x.n} / ${y.n}`);
      return bad;
    }), []);
    await a.go({ screen: 'home', tab: 'arguments' });
    await page.locator('.syl-row').first().click(); await wait(400);
    assert.equal(await page.locator('.syl-box').count(), 5); assert.equal(await page.locator('.syl-joint').count(), 2); assert.equal(await page.locator('.syl-lines path').count(), 6);
    await tidy(); assert.equal(await t.title(), 'Justification is received by faith alone.');
    const texts = () => page.locator('.syl-canvas > button').allInnerTexts(), all = await texts(), n = all.length;
    for (let i = 0; i < n; i++) {
      await page.locator('.syl-canvas > button').nth(i).click(); await wait(250);
      assert.deepEqual(await texts(), all, 'the map does not change'); await t.whole(`part ${i}`);
      assert.deepEqual(await selected(), [all[i]]);
    }
    // Rows in the panel do the same as the map
    await page.locator('.syl-canvas > .is-thesis').click(); await wait(250);
    await page.locator('.syl-panel .syl-section .syl-row').first().click(); await wait(250); assert.match((await selected())[0], /because/);
    await page.locator('.syl-panel .syl-row').nth(1).click(); await wait(250); assert.match((await selected())[0], /^Minor/); assert.deepEqual(await texts(), all);
    // Part by part
    for (let i = n; i > 1 && await page.getByLabel('Previous part').isEnabled(); i--) { await page.getByLabel('Previous part').click(); await wait(200); }
    assert.match(await page.locator('.syl-panel-head').innerText(), /1 of 7/);
    for (let i = 1; i < n; i++) { await page.getByLabel('Next part').click(); await wait(200); assert.match(await page.locator('.syl-panel-head').innerText(), new RegExp(`${i + 1} of 7`)); await t.whole('stepping'); }
    // Enlarging, moving, and what is selected comes into sight
    const first = parseInt(await zoom()); await page.getByLabel('Zoom in').click(); await page.getByLabel('Zoom in').click(); await page.getByLabel('Zoom in').click();
    assert.ok(parseInt(await zoom()) > first * 1.5);
    const box = await page.locator('.syl-stage').boundingBox(), scroll = () => page.locator('.syl-stage').evaluate((e) => e.scrollTop), was = await scroll();
    await page.mouse.move(box.x + 30, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 40, box.y + 330, { steps: 5 }); await page.mouse.up();
    assert.ok(await scroll() < was - 50 || was < 50, 'dragged');
    for (let i = 1; i < n; i++) await page.getByLabel('Previous part').click(); await wait(700);
    assert.ok(await page.locator('.syl-box.is-thesis').evaluate((e) => { const r = e.getBoundingClientRect(), s = document.querySelector('.syl-stage').getBoundingClientRect(); return r.top >= s.top && r.left >= s.left - 1 && r.bottom <= s.bottom; }), 'the selected part is visible');
    await page.getByLabel('Show everything').click(); await wait(200);
    assert.ok(await page.locator('.syl-stage').evaluate((e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1), 'everything fits');
    // A circle ends and says so
    await a.go(at('p-test01', 'p-test01')); await tidy();
    assert.equal(await page.locator('.syl-box', { hasText: 'Circle: already used above' }).count(), 1);
    assert.match(await page.locator('.syl-issue').first().innerText(), /Circle[\s\S]*rests on itself/);
    // Another argument is only opened from „Used to show“, and says so
    writeFileSync(t.file(`${B}/Syllogisms/Elsewhere.md`), t.read(`${B}/Syllogisms/TEST circle 1.md`).replace('s-test01', 's-else').replace(/## Premises\n[\s\S]*?\n\n/, `## Premises\n- Major: [[${works}]] (v1)\n- Minor: [[TEST circle helper]] (v1)\n\n`).replace(/## Conclusion\n.*/, '## Conclusion\n- [[TEST conclusion]] (v1)'));
    await wait(700); await a.go(at(worksId));
    await page.locator('.syl-row', { hasText: 'in another argument' }).click(); await wait(400);
    assert.match(await page.locator('.syl-box.is-thesis').innerText(), /creed/); assert.match((await selected())[0], /because/);
    // Export, and the card in a note
    await a.go(at(thesis)); await page.getByLabel('More', { exact: true }).click(); await page.locator('.menu-item', { hasText: 'Export the proof' }).click(); await wait(800);
    const out = readdirSync(join(a.vault, B)).find((f) => f.startsWith('Proof - '));
    assert.match(readFileSync(join(a.vault, B, out), 'utf8'), /^# Justification is received by faith alone\.\n/);
    await page.evaluate(() => window.app.workspace.getLeaf('tab').openFile(window.app.vault.getFileByPath('Start here.md'))); await wait(500);
    const card = page.locator('.workspace-leaf.mod-active .syl-block').first(); assert.match(await card.innerText(), /Justification is received by faith alone/);
    await page.evaluate(() => { const e = window.app.workspace.activeEditor.editor; e.setCursor(e.lastLine(), 0); window.app.commands.executeCommandById('syllogism-builder:insert-card'); }); await wait(300);
    await page.keyboard.type('received through faith'); await page.keyboard.press('Enter'); await wait(300);
    assert.match(await page.evaluate(() => window.app.workspace.activeEditor.editor.getValue()), /```syllogism\ns-[^\n]+\n```\s*$/);
    await card.locator('.syl-statement').first().click(); await wait(500); assert.match(await t.title(), /What is received through faith/); await t.whole('from a card');
  },
  async forms(a) {
    const t = tools(a), { page } = a, save = () => page.getByRole('button', { name: 'Save', exact: true }).click(), boxes = () => page.locator('.syl-canvas').innerText();
    await a.go({ screen: 'home', tab: 'arguments' });
    await page.getByRole('button', { name: 'New argument' }).click(); await wait(400);
    assert.equal(await page.locator('.syl-box.is-draft').count(), 3, 'an empty argument is drawn');
    await page.getByLabel('What do you want to show?').fill('Something entirely fresh follows.');
    await page.getByLabel('Major premise').fill('justification is received by fa');
    await page.locator('.syl-suggest .syl-row').first().click();
    await page.getByLabel('Minor premise').fill('What is "new" / strange: a <b> [[link]] #1?'); await wait(300);
    assert.match(await boxes(), /entirely fresh[\s\S]*because[\s\S]*Justification is received[\s\S]*strange/, 'drawn while it is written');
    await page.locator('.syl-box', { hasText: 'entirely fresh' }).click(); assert.ok(await page.getByLabel('What do you want to show?').evaluate((e) => e === document.activeElement), 'a tap in the map leads to the field');
    await a.go(TODO); await a.go({ screen: 'argument', root: '', at: '', show: { kind: 'prove' } });
    assert.equal(await page.getByLabel('What do you want to show?').inputValue(), 'Something entirely fresh follows.', 'the draft is kept');
    await save(); await page.locator('.syl-panel .syl-thesis').waitFor(); await wait(300); await t.whole('saved');
    assert.match(await page.locator('.syl-joint.is-selected').innerText(), /because/);
    const made = `${B}/Syllogisms/${readdirSync(t.file(`${B}/Syllogisms`)).find((f) => f.includes('entirely fresh'))}`, text = t.read(made), id = /^id: (.*)$/m.exec(text)[1];
    assert.match(text, /- Major: \[\[Justification is received[^\]]*\]\] \(v1\)\n- Minor: \[\[What is new strange a b link 1\]\] \(v1\)/);
    assert.deepEqual(t.history(id), ['v1.md']);
    // Changing it raises the version once
    const edit = (name) => page.getByRole('button', { name: `Edit: ${name}`, exact: true }).click();
    await edit('Because'); await page.getByRole('button', { name: 'Add premise' }).click();
    await page.getByLabel('Further premise').fill('One more.'); await save();
    await until(() => t.version(made) === 2, 'second version');
    assert.match(t.read(made), /\n- Premise: \[\[One more\]\] \(v1\)\n/); assert.deepEqual(t.history(id), ['v1.md', 'v2.md']); await wait(400);
    // Restoring the first one makes a third
    await page.getByLabel('More', { exact: true }).click(); await page.locator('.menu-item', { hasText: 'Earlier versions' }).click(); await wait(400); await t.whole('history');
    await page.getByRole('button', { name: 'Restore version 1' }).click();
    await until(() => t.version(made) === 3, 'restored'); assert.ok(!t.read(made).includes('One more'));
    // Rating without a form: only the property changes
    await a.go(at(worksId)); const before = t.read(worksPath);
    await page.getByLabel('How certain?').selectOption('strong'); await until(() => t.read(worksPath).includes('certainty: strong'), 'rated');
    assert.equal(t.read(worksPath), before.replace('certainty: probable', 'certainty: strong')); await wait(300);
    // Everything about a statement can be written here
    await edit('Sources');
    await page.getByLabel('Sources').fill('Rom 4:4-5\nRom 7:7\nGal 2:16'); await page.getByLabel('Notes').fill('My own note.');
    await page.getByLabel('Add a statement that cannot be true').fill('TEST: Statement A, which is proven by B'); await page.locator('.syl-suggest .syl-row').first().click(); await save();
    await until(() => t.read(worksPath).includes('- Rom 7:7\n- Gal 2:16\n'), 'source added'); await wait(400);
    assert.match(t.read(worksPath), /## Contradicts\n- \[\[Works of the law are only boundary markers\]\]\n- \[\[TEST circle A\]\]\n/); assert.match(t.read(worksPath), /## Notes\nMy own note\.\n/); assert.equal(t.version(worksPath), 1);
    // Answering an objection, and adding one
    await page.getByRole('button', { name: 'Answer', exact: true }).click(); await wait(300);
    await page.getByLabel('Reply').fill('Rom 4 speaks of works in general.'); await page.getByLabel('Status').selectOption('answered'); await save();
    await until(() => /- Status: answered/.test(t.read(worksPath)), 'answered'); await wait(400); assert.match(t.read(worksPath), /- Reply: Rom 4 speaks/); assert.equal(await page.locator('.syl-issue').count(), 0, 'settled');
    await page.getByRole('button', { name: 'Add an objection' }).click(); await wait(200); await page.getByLabel('Objection', { exact: true }).fill('It is only one sense.'); await save();
    await until(() => /### It is only one sense\./.test(t.read(worksPath)), 'objection added'); await wait(300); await t.whole('objection');
    // A proof for a statement that has none, without leaving its argument
    await page.getByRole('button', { name: 'Add a proof' }).last().click(); await wait(300);
    await page.getByLabel('Major premise').fill('Rule.'); await page.getByLabel('Minor premise').fill('Case.'); await wait(300); assert.match(await boxes(), /Justification is received by faith alone[\s\S]*Rule\.[\s\S]*Case\./);
    await save(); await wait(700); assert.equal(await page.locator('.syl-joint').count(), 3); assert.match(await page.locator('.syl-box.is-thesis').innerText(), /by faith alone/);
  },
  /** Every entry leads to the same screen, with what it needs on top */
  async todo(a) {
    const t = tools(a), { page } = a, s = `${B}/Syllogisms/TEST outdated reference.md`;
    await a.go(TODO); const n = await page.locator('.syl-row').count(); assert.ok(n > 5);
    for (let i = 0; i < n; i++) { await a.go(TODO); await page.locator('.syl-row').nth(i).click(); await wait(300); await t.whole(`entry ${i}`); assert.equal(await page.locator('.syl-canvas .is-selected').count() > 0, true, `entry ${i} is selected in the map`); }
    assert.equal(await page.locator('.modal').count(), 0);
    await a.go(TODO); await page.locator('.syl-row').first().click();
    assert.match(await page.locator('.syl-compare').innerText(), /old wording[\s\S]*new wording/);
    await page.getByRole('button', { name: 'Still holds' }).click();
    await until(() => t.version(s) === 2, 'syllogism raised'); assert.match(t.read(s), /TEST changed premise\]\] \(v2\)/);
    await until(async () => !(await t.loose()).some((x) => x.startsWith('needsReview')), 'no longer listed'); await wait(200); await t.whole('settled');
    // Broken link: renamed outside Obsidian
    renameSync(t.file(`${B}/Premises/TEST meaning two.md`), t.file(`${B}/Premises/TEST other name.md`));
    await until(async () => (await t.loose()).some((x) => x.startsWith('brokenLink')), 'broken link');
    await a.go(TODO); await page.locator('.syl-row', { hasText: 'Minor: TEST meaning two' }).click();
    await page.getByRole('button', { name: 'Repair link' }).click();
    await until(() => t.read(`${B}/Syllogisms/TEST one term with two meanings.md`).includes('[[TEST other name]] (v1)'), 'repaired');
    assert.equal(t.version(`${B}/Syllogisms/TEST one term with two meanings.md`), 1, 'a new name is no new version');
    // Copied file
    writeFileSync(t.file(`${B}/Premises/Copy.md`), t.read(worksPath));
    await until(async () => (await t.loose()).some((x) => x.startsWith('duplicateId')), 'duplicate');
    await a.go(TODO); await page.locator('.syl-row', { hasText: 'Copy /' }).or(page.locator('.syl-row', { hasText: '/ Copy' })).first().click(); await wait(300);
    await page.locator('.syl-issue .syl-row', { hasText: 'Copy.md' }).getByRole('button').click();
    await until(() => !t.read(`${B}/Premises/Copy.md`).includes('p-7f3k2a'), 'new ID');
    // Renaming inside Obsidian keeps everything together
    await page.evaluate(() => window.app.vault.setConfig('alwaysUpdateLinks', true));
    await page.evaluate((p) => window.app.fileManager.renameFile(window.app.vault.getFileByPath(p), 'Syllogism Builder/Premises/Renamed.md'), worksPath);
    await wait(800); assert.equal(t.version(`${B}/Premises/Renamed.md`), 1);
    assert.ok(!(await t.loose()).some((x) => x.startsWith('brokenLink') || x.startsWith('changedElsewhere')), JSON.stringify(await t.loose()));
  },
  /** The arrows of the title bar, on the phone */
  async arrows(a) {
    const t = tools(a), { page } = a, top = '.workspace-leaf.mod-active .view-header-nav-buttons > *', bottom = '.mobile-navbar-action > .clickable-icon';
    const tap = async (i) => { await page.locator(top).nth(i).click(); await wait(500); }, back = () => tap(0), forward = () => tap(1);
    const on = async (want, where) => {
      const got = await page.evaluate(([top, bottom]) => [top, bottom].map((q) => [...document.querySelectorAll(q)].slice(0, 2).map((e) => e.getAttribute('aria-disabled') === 'false')), [top, bottom]);
      assert.deepEqual(got, [want, want], where);
    };
    const home = async () => assert.ok(await page.locator('.syl-home').count(), 'the list'), shows = async (x) => assert.match(await t.title(), x);
    await a.go({ screen: 'home', tab: 'arguments' }); await on([false, false], 'first page');
    assert.deepEqual(await page.evaluate((q) => [...document.querySelectorAll(q)].map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.x >= 0 && r.right <= innerWidth]; }), top), [[44, 44, true], [44, 44, true]]);
    await page.locator('.syl-row').first().click(); await wait(400); await on([true, false], 'argument');
    await a.go(at(worksId)); await shows(/Works of the law/);
    await back(); await shows(/by faith alone/); await back(); await home(); await on([false, true], 'at the start');
    await forward(); await forward(); await shows(/Works of the law/);
    // A note in between
    await page.evaluate(() => { const p = window.app.plugins.plugins['syllogism-builder']; return p.openNote('Start here.md', window.app.workspace.activeLeaf); }); await wait(600);
    await page.locator(bottom).first().click(); await wait(800); await shows(/Works of the law/); await on([true, true], 'after a note');
    // Unsaved changes survive the arrows, a saved form is not returned to
    const why = page.getByLabel('Why does it follow?'), edit = async () => { await page.getByRole('button', { name: 'Edit: Because' }).click(); await wait(400); };
    await a.go(at(step1)); await edit(); await why.fill('Not saved yet');
    await back(); assert.match(await page.locator('.syl-issue').first().innerText(), /Not saved yet/); await page.getByRole('button', { name: 'Go on writing' }).click(); await wait(400); assert.equal(await why.inputValue(), 'Not saved yet');
    await a.go(TODO); await back(); assert.equal(await why.inputValue(), 'Not saved yet', 'left for the list');
    await page.getByRole('button', { name: 'Save', exact: true }).click(); await wait(900); assert.equal(await why.count(), 0); assert.equal(await page.locator('.syl-issue').count(), 0);
    assert.match(t.read(`${B}/Syllogisms/Syllogism 1 - Justification is received by faith alone.md`), /## Inference\nNot saved yet\n/);
    await edit(); await why.fill('Thrown away'); await page.getByRole('button', { name: 'Discard' }).click(); await wait(500);
    // One step back leads to something else, not to the same page again
    await back(); const same = await page.locator('.syl-joint.is-selected').count(), form = await why.count(); assert.ok(!same || form, 'no dead step');
    await a.go(at(step1)); await edit(); assert.equal(await why.inputValue(), 'Not saved yet');
  },
  async life(a) {
    const t = tools(a), { page } = a, id = 'syllogism-builder';
    // Another folder: empty, and nothing is created until something is saved
    await page.evaluate((id) => { window.app.setting.open(); window.app.setting.openTabById(id); }, id);
    await wait(400);
    // Newer versions show the settings in a window of their own
    await page.evaluate(() => { const i = window.app.setting.activeTab.containerEl.querySelector('input[type=text]'); i.value = 'Study/Arguments'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(1300);
    await page.evaluate(() => window.app.setting.close());
    await a.go({ screen: 'home', tab: 'arguments' });
    assert.match(await page.locator('.syl-home').innerText(), /An argument starts with/);
    assert.ok(!existsSync(t.file('Study')), 'nothing created yet');
    await a.go({ screen: 'home', tab: 'statements' });
    await page.getByRole('button', { name: 'New statement' }).click();
    await page.getByLabel('Statement', { exact: true }).fill('A first statement: true / false?');
    await page.getByRole('button', { name: 'Save' }).click();
    await until(() => existsSync(t.file('Study/Arguments/Premises')) && readdirSync(t.file('Study/Arguments/Premises')).length === 1, 'folder on first use');
    const [name] = readdirSync(t.file('Study/Arguments/Premises'));
    assert.match(t.read(`Study/Arguments/Premises/${name}`), /## Statement\nA first statement: true \/ false\?\n/);
    // Keyboard only: tab to a row, open it, the focus is visible
    await a.go({ screen: 'home', tab: 'statements' });
    await page.locator('.syl-view .syl-search').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => { const e = document.activeElement, c = getComputedStyle(e); return { row: e.className, seen: c.outlineStyle !== 'none' || c.boxShadow !== 'none' }; });
    assert.ok(/syl-row/.test(focus.row) && focus.seen, JSON.stringify(focus));
    await page.keyboard.press('Enter'); await wait(400);
    assert.ok(await page.locator('.syl-panel .syl-thesis').count());
    // Switching off removes everything, switching on brings it back
    await page.evaluate((id) => window.app.plugins.disablePlugin(id), id); await wait(500);
    assert.deepEqual(await page.evaluate(() => [document.querySelectorAll('.syl, .syl-view, .syl-notice').length, Object.keys(window.app.commands.commands).filter((c) => c.startsWith('syllogism-builder')).length, document.querySelectorAll('.side-dock-ribbon-action[aria-label="Syllogism Builder"]').length]), [0, 0, 0]);
    writeFileSync(t.file(`Study/Arguments/Premises/${name}`), t.read(`Study/Arguments/Premises/${name}`).replace('true', 'really true')); await wait(600);
    await page.evaluate((id) => window.app.plugins.enablePlugin(id), id); await a.loaded(); await wait(300);
    assert.equal((await t.loose()).filter((x) => x.startsWith('changedElsewhere')).length, 1, 'a change made meanwhile is noticed');
  },
  async phone(a) {
    const t = tools(a), { page } = a, panels = () => page.evaluate(() => [window.app.workspace.leftSplit.collapsed, window.app.workspace.rightSplit.collapsed]);
    const height = () => page.locator('.syl-panel').evaluate((e) => e.offsetHeight), grip = async (by) => { const b = await page.locator('.syl-grip').boundingBox(); await a.swipe(195, 195, b.y + 14, b.y + 14 + by); };
    await a.go(at(thesis)); const half = await height();
    // The panel is pulled up and down, but never away
    await grip(-250); const tall = await height(); assert.ok(tall > half + 100, `${half} -> ${tall}`); await t.whole('tall');
    await grip(200); assert.ok(Math.abs(await height() - half) < 3, 'half again'); await grip(320); const low = await height(); assert.ok(low < half - 100 && low > 60, `low ${low}`);
    await page.locator('.syl-box').nth(1).click(); await wait(500); assert.ok(Math.abs(await height() - half) < 3, 'a tap in the map opens the panel'); await t.whole('opened');
    await page.getByLabel('Panel larger or smaller').click(); await wait(400); assert.ok(Math.abs(await height() - tall) < 3, 'also by a tap');
    await page.locator('.syl-panel-body').evaluate((e) => { e.scrollTop = 0; }); await a.swipe(200, 200, 650, 350); assert.ok(await page.locator('.syl-panel-body').evaluate((e) => e.scrollTop) > 50, 'scrolling inside the panel'); assert.ok(Math.abs(await height() - tall) < 3);
    await grip(200); assert.deepEqual(await panels(), [true, true], 'pulling the panel');
    // One finger moves the map, two enlarge it, the side panels stay closed
    const stage = await page.locator('.syl-stage').boundingBox(), y = stage.y + stage.height / 2, size = () => page.locator('.syl-canvas').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a);
    for (const [x, to] of [[5, 300], [60, 340], [330, 40], [330, 40], [330, 40]]) await a.swipe(x, to, y);
    assert.deepEqual(await panels(), [true, true], 'swiping in the map');
    const before = await size(); await a.pinch(60, 150, y); assert.ok(await size() > before * 1.5, `pinched ${before} -> ${await size()}`);
    await a.pinch(150, 40, y); assert.deepEqual(await panels(), [true, true], 'pinching');
    // Everything that can be tapped is large enough, and nothing is too wide
    for (const place of [{ screen: 'home', tab: 'arguments' }, { screen: 'home', tab: 'statements' }, TODO, at(thesis), at(worksId), at(step1), at(worksId, thesis, { kind: 'edit' }), at(worksId, thesis, { kind: 'objection', n: 0 }), at(worksId, thesis, { kind: 'history' }), at('s-test03', 'p-test05'), { screen: 'argument', root: '', at: '', show: { kind: 'prove' } }]) {
      await a.go(place); await wait(200); const name = JSON.stringify(place);
      const small = await page.evaluate(() => [...document.querySelectorAll('.syl-view :is(button, select, textarea, input)')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.matches('.syl-grip > button') && (e.closest('.syl-canvas') ? e.offsetHeight : r.height) < 43.5; }).map((e) => `${e.className} ${e.textContent.slice(0, 30)} ${e.getBoundingClientRect().height}`));
      assert.deepEqual(small, [], name);
      const wide = await page.evaluate(() => { const p = document.querySelector('.syl-home, .syl-panel-body'); return p.scrollWidth - p.clientWidth; }); assert.ok(wide <= 0, `${name} is ${wide}px too wide`);
      if (place.screen === 'argument') await t.whole(name);
    }
    // The buttons of a form stay above Obsidian's bar
    const bar = await page.evaluate(() => [document.querySelector('.syl-main').getBoundingClientRect().bottom, document.querySelector('.mobile-navbar').getBoundingClientRect().top]); assert.ok(bar[0] <= bar[1] + 1, `save button at ${bar}`);
    // The keyboard: Obsidian makes the app shorter by its height
    const field = page.getByLabel('Minor premise'); await page.evaluate(() => document.documentElement.style.setProperty('--keyboard-height', '336px')); await field.focus(); await wait(500); await field.scrollIntoViewIfNeeded();
    const seen = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); return { field: document.activeElement.getBoundingClientRect().bottom, foot: r('.syl-panel-foot').top, save: r('.syl-main').bottom, room: r('.syl-panel-body').height }; });
    assert.ok(seen.field <= seen.foot && seen.save <= 844 - 336 && seen.room > 150, JSON.stringify(seen)); await page.screenshot({ path: 'e2e/out/keyboard.png' });
    await page.keyboard.type('justification'); await wait(300); assert.ok(await page.locator('.syl-suggest .syl-row').first().evaluate((e) => e.getBoundingClientRect().bottom <= document.querySelector('.syl-panel-foot').getBoundingClientRect().top), 'the first suggestion is visible above the keyboard');
    await page.evaluate(() => document.documentElement.style.removeProperty('--keyboard-height')); await wait(200);
    // A note takes the tab, and back returns
    await a.go(at(step1)); await page.getByLabel('More', { exact: true }).click(); await wait(300); await page.locator('.menu-item', { hasText: 'Open note' }).click(); await wait(700);
    assert.equal(await page.evaluate(() => window.app.workspace.getLeavesOfType('markdown').length), 1);
    await page.evaluate(() => window.app.commands.executeCommandById('app:go-back')); await wait(700); assert.equal(await page.locator('.syl-joint.is-selected').count(), 1, 'back to the step');
  },
};

const only = process.argv.slice(2), names = Object.keys(groups).filter((n) => !only.length || only.includes(n));
// Each group has an app of its own. Three at a time, so that they do not slow each other down.
const queue = names.map((n) => [n, 9410 + Object.keys(groups).indexOf(n)]);
let failed = 0;
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let job; (job = queue.shift()); ) {
    const [name, port] = job, from = Date.now();
    let a;
    try {
      a = await start({ port, phone: name === 'phone' || name === 'arrows' });
      a.page.setDefaultTimeout(5000);
      await Promise.race([groups[name](a), wait(45000).then(() => { throw new Error('Took longer than 45 seconds'); })]);
      const bad = a.errors.filter((e) => !/net::|Failed to load resource/.test(e));
      if (bad.length) throw new Error(`Console: ${bad.join('\n')}`);
      console.log(`ok   ${name} ${Math.round((Date.now() - from) / 1000)} s`);
    } catch (e) { failed++; console.log(`FAIL ${name}\n${e.stack.split('\n').slice(0, 14).join('\n')}`); await a?.page.screenshot({ path: `e2e/out/fail-${name}.png` }).catch(() => {}); } finally { await a?.stop(); }
  }
}));
process.exit(failed ? 1 : 0);
