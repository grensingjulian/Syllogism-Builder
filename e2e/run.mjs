// Behaviour in the real app. OBSIDIAN=/path/to/obsidian node e2e/run.mjs [name of a group]
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { start } from './app.mjs';

const B = 'Syllogism Builder', works = 'Works of the law in Romans 3.28 means all works', worksPath = `${B}/Premises/${works}.md`;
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
    loose: () => a.page.evaluate(() => { const p = window.app.plugins.plugins['syllogism-builder']; return p.store.findings(p.tracker).map((f) => `${f.kind}: ${f.at.name}`); }),
  };
};

const groups = {
  async versions(a) {
    const t = tools(a), leave = () => a.go({ page: 'premises' }), before = t.read(worksPath);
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
    await a.go({ page: 'loose' });
    writeFileSync(t.file(worksPath), t.read(worksPath).replace('means all works', 'means most works'));
    await until(async () => (await t.loose()).includes(`changedElsewhere: ${works}`), 'listed');
    assert.equal(t.version(worksPath), 1, 'closed note');
    // The same while the note is open in the editor
    const other = `${B}/Premises/What faith receives apart from works is received by faith alone.md`;
    await t.openNote(other);
    writeFileSync(t.file(other), t.read(other).replace('by faith alone.\n', 'by nothing but faith.\n'));
    await wait(1500);
    await a.go({ page: 'loose' }); await wait(600);
    assert.equal(t.version(other), 1, 'open note');
    assert.ok((await t.loose()).some((x) => x.startsWith('changedElsewhere: What faith')));
    // Sync brings a new wording while somebody types in the notes of the same premise
    await t.openNote(other);
    await t.type('## Notes\n', 'mine '); await wait(2500);
    writeFileSync(t.file(other), t.read(other).replace('by nothing but faith', 'by faith only')); await wait(1500);
    await a.go({ page: 'loose' }); await wait(600);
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
    await t.openNote(worksPath); await t.type('means most', ' real'); await a.go({ page: 'loose' });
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
  async editor(a) {
    const t = tools(a), { page } = a;
    await a.go({ page: 'syllogisms' });
    await page.getByRole('button', { name: 'New syllogism' }).click();
    await page.getByLabel('Major').fill('justification is received by fa');
    await page.locator('.syl-suggest .syl-row').first().click();
    await page.getByLabel('Minor').fill('What is "new" / strange: a <b> [[link]] #1?');
    await page.getByLabel('Conclusion').fill('Something entirely fresh follows.');
    assert.match(await page.locator('.syl-preview .syl-card').innerText(), /Something entirely fresh/);
    await a.go({ page: 'loose' }); await a.go({ page: 'edit', id: '' });
    assert.equal(await page.getByLabel('Conclusion').inputValue(), 'Something entirely fresh follows.', 'the draft is kept');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.locator('.syl-page-syllogism .syl-card').waitFor();
    const made = readdirSync(t.file(`${B}/Syllogisms`)).find((f) => f.includes('entirely fresh')), text = t.read(`${B}/Syllogisms/${made}`);
    assert.match(text, /- Major: \[\[Justification is received[^\]]*\]\] \(v1\)\n- Minor: \[\[What is new strange a b link 1\]\] \(v1\)/);
    const id = /^id: (.*)$/m.exec(text)[1];
    assert.deepEqual(t.history(id), ['v1.md']);
    // Changing it raises the version once
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: 'Add premise' }).click();
    await page.getByLabel('Premise', { exact: true }).fill('One more.');
    await page.getByRole('button', { name: 'Save' }).click();
    await until(() => t.version(`${B}/Syllogisms/${made}`) === 2, 'second version');
    assert.match(t.read(`${B}/Syllogisms/${made}`), /\n- Premise: \[\[One more\]\] \(v1\)\n/);
    assert.deepEqual(t.history(id), ['v1.md', 'v2.md']);
    // Restoring the first one makes a third
    await page.getByRole('button', { name: 'History' }).click();
    await page.getByRole('button', { name: 'Restore version 1' }).click();
    await until(() => t.version(`${B}/Syllogisms/${made}`) === 3, 'restored');
    assert.ok(!t.read(`${B}/Syllogisms/${made}`).includes('One more'));
    // Premise dialog
    await page.keyboard.press('Escape');
    await a.go({ page: 'premise', id: 'p-7f3k2a' });
    const before = t.read(worksPath);
    await page.getByLabel('Certainty').selectOption('strong');
    await until(() => t.read(worksPath).includes('certainty: strong'), 'rated');
    assert.equal(t.read(worksPath), before.replace('certainty: probable', 'certainty: strong'), 'only the property');
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Sources').fill('Rom 4:4-5\nRom 7:7\nGal 2:16');
    await page.getByRole('button', { name: 'Save' }).click();
    await until(() => t.read(worksPath).includes('- Rom 7:7\n- Gal 2:16\n'), 'source added');
    await wait(300);
    assert.equal(t.version(worksPath), 1);
  },
  async review(a) {
    const t = tools(a), { page } = a, s = `${B}/Syllogisms/TEST outdated reference.md`;
    await a.go({ page: 'loose' });
    await page.locator('.syl-row').first().click();
    assert.match(await page.locator('.syl-compare').innerText(), /old wording[\s\S]*new wording/);
    await page.getByRole('button', { name: 'Still holds' }).click();
    await until(() => t.version(s) === 2, 'syllogism raised');
    assert.match(t.read(s), /TEST changed premise\]\] \(v2\)/);
    await until(async () => !(await t.loose()).some((x) => x.startsWith('needsReview')), 'no longer listed');
    // Broken link: renamed outside Obsidian
    renameSync(t.file(`${B}/Premises/TEST meaning two.md`), t.file(`${B}/Premises/TEST other name.md`));
    await until(async () => (await t.loose()).some((x) => x.startsWith('brokenLink')), 'broken link');
    await page.locator('.syl-row', { hasText: 'Minor: TEST meaning two' }).click();
    await page.getByRole('button', { name: 'Repair link' }).click();
    await until(() => t.read(`${B}/Syllogisms/TEST one term with two meanings.md`).includes('[[TEST other name]] (v1)'), 'repaired');
    assert.equal(t.version(`${B}/Syllogisms/TEST one term with two meanings.md`), 1, 'a new name is no new version');
    // Copied file
    writeFileSync(t.file(`${B}/Premises/Copy.md`), t.read(worksPath));
    await until(async () => (await t.loose()).some((x) => x.startsWith('duplicateId')), 'duplicate');
    await page.locator('.syl-row', { hasText: 'Copy /' }).or(page.locator('.syl-row', { hasText: '/ Copy' })).first().click();
    await page.locator('.syl-dialog .syl-row', { hasText: 'Copy.md' }).getByRole('button').click();
    await until(() => !t.read(`${B}/Premises/Copy.md`).includes('p-7f3k2a'), 'new ID');
    // Renaming inside Obsidian keeps everything together
    await page.evaluate(() => window.app.vault.setConfig('alwaysUpdateLinks', true));
    await page.evaluate((p) => window.app.fileManager.renameFile(window.app.vault.getFileByPath(p), 'Syllogism Builder/Premises/Renamed.md'), worksPath);
    await wait(800);
    assert.equal(t.version(`${B}/Premises/Renamed.md`), 1);
    assert.ok(!(await t.loose()).some((x) => x.startsWith('brokenLink') || x.startsWith('changedElsewhere')), JSON.stringify(await t.loose()));
  },
  async chain(a) {
    const { page } = a, where = () => page.locator('.syl-position span').innerText();
    writeFileSync(join(a.vault, `${B}/Syllogisms/Second proof.md`), readFileSync(join(a.vault, `${B}/Syllogisms/TEST circle 1.md`), 'utf8').replace('s-test01', 's-second').replace(/## Conclusion\n.*/, '## Conclusion\n- [[Justification is received by faith alone]] (v1)'));
    await wait(600);
    await a.go({ page: 'chain', id: 'p-8c3q6z', filter: 'proof', mode: 'strip' });
    assert.equal(await where(), 'Step 1 of 2');
    // The other proven premise: the path to the right changes, and tapping leads there
    await page.locator('.syl-slide').first().getByRole('button', { name: /Its proof/ }).nth(1).click(); await wait(700);
    assert.equal(await where(), 'Step 2 of 3');
    await page.keyboard.press('ArrowLeft'); await wait(600);
    assert.equal(await where(), 'Step 1 of 3');
    await page.keyboard.press('ArrowRight'); await wait(600);
    assert.equal(await where(), 'Step 2 of 3');
    await page.keyboard.press('ArrowLeft'); await wait(600);
    await page.getByLabel('Next proof').click(); await wait(400);
    assert.equal(await where(), 'Step 1 of 2');
    assert.match(await page.locator('.syl-slide').first().innerText(), /Proof 2 of 2/);
    await page.locator('.syl-slide').first().getByRole('button', { name: /Its proof/ }).click(); await wait(700);
    assert.equal(await where(), 'Step 2 of 2');
    // A circle ends the path and leads back
    await a.go({ page: 'chain', id: 'p-test01', filter: 'proof', mode: 'strip' });
    await page.locator('.syl-slide').first().getByRole('button', { name: /Its proof/ }).nth(1).click(); await wait(700);
    await page.getByRole('button', { name: /Circle: back to step 1/ }).click(); await wait(600);
    assert.match(await where(), /Step 1/);
    await page.getByRole('button', { name: 'Outline' }).click(); await wait(300);
    assert.match(await page.locator('.syl-outline').innerText(), /Circle: already used above/);
    await page.getByRole('button', { name: 'All with it' }).click(); await wait(300);
    assert.equal(await where(), 'Syllogism 1 of 2');
    // Obsidian's own back goes page by page
    await page.evaluate(() => window.app.commands.executeCommandById('app:go-back')); await wait(400);
    assert.ok(await page.locator('.syl-outline').count());
    // Export
    await a.go({ page: 'chain', id: 'p-8c3q6z', filter: 'proof', mode: 'strip' });
    await page.getByLabel('Export as note').click(); await wait(800);
    const out = readdirSync(join(a.vault, B)).find((f) => f.startsWith('Proof - '));
    assert.match(readFileSync(join(a.vault, B, out), 'utf8'), /^# Justification is received by faith alone\.\n/);
    // Insert a card and see it in the note
    await page.evaluate(() => window.app.workspace.getLeaf('tab').openFile(window.app.vault.getFileByPath('Start here.md'))); await wait(500);
    assert.match(await page.locator('.workspace-leaf.mod-active .syl-block').innerText(), /Justification is received by faith alone/);
    await page.evaluate(() => { const e = window.app.workspace.activeEditor.editor; e.setCursor(e.lastLine(), 0); window.app.commands.executeCommandById('syllogism-builder:insert-card'); }); await wait(300);
    await page.keyboard.type('received through faith'); await page.keyboard.press('Enter'); await wait(300);
    assert.match(await page.evaluate(() => window.app.workspace.activeEditor.editor.getValue()), /```syllogism\ns-[^\n]+\n```\s*$/);
  },
  async diagram(a) {
    const { page } = a, zoom = () => page.locator('.syl-zoom').innerText();
    // Nothing may cover anything else, at any place
    const tidy = async () => assert.deepEqual(await page.evaluate(() => {
      const r = [...document.querySelectorAll('.syl-canvas > button')].map((e) => ({ n: e.textContent, ...e.getBoundingClientRect().toJSON() })), bad = [];
      for (const [i, x] of r.entries()) for (const y of r.slice(i + 1)) if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) bad.push(`${x.n} / ${y.n}`);
      return bad;
    }), []);
    await a.go({ page: 'premise', id: 'p-8c3q6z' });
    await page.getByRole('button', { name: 'Show chain' }).click(); await wait(500);
    assert.equal(await page.locator('.syl-box').count(), 5); assert.equal(await page.locator('.syl-joint').count(), 2);
    assert.equal(await page.locator('.syl-lines path').count(), 6);
    await tidy();
    const first = parseInt(await zoom());
    await page.getByLabel('Zoom in').click(); await page.getByLabel('Zoom in').click();
    const now = await zoom(); assert.ok(parseInt(now) > first * 1.5, `${first} -> ${now}`);
    const box = await page.locator('.syl-diagram').boundingBox();
    await page.mouse.move(box.x + 30, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 20, box.y + 100, { steps: 5 }); await page.mouse.up();
    const top = await page.locator('.syl-diagram').evaluate((e) => e.scrollTop); assert.ok(top > 50, `dragged (${top})`);
    // The card, and back to the same place
    await page.locator('.syl-joint').last().click(); await wait(400);
    assert.match(await page.locator('.syl-page-syllogism').innerText(), /apart from all works/);
    await page.getByRole('button', { name: '‹ Back' }).click(); await wait(500);
    assert.equal(await zoom(), now); assert.ok(Math.abs(await page.locator('.syl-diagram').evaluate((e) => e.scrollTop) - top) < 60);
    await page.getByLabel('Show everything').click(); await wait(200);
    assert.ok(await page.locator('.syl-diagram').evaluate((e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1), 'everything fits');
    // A circle ends, says so, and leads back up
    await a.go({ page: 'chain', id: 'p-test01', filter: 'proof' }); await tidy();
    assert.equal(await page.locator('.syl-box', { hasText: 'Circle: already used above' }).count(), 1);
    await page.locator('.syl-box', { hasText: 'Circle: already used above' }).click(); await wait(500);
    assert.ok(await page.evaluate(() => document.activeElement.classList.contains('is-thesis')));
  },
  /** The arrows of the title bar, on the phone */
  async arrows(a) {
    const { page } = a, top = '.workspace-leaf.mod-active .view-header-nav-buttons > *', bottom = '.mobile-navbar-action > .clickable-icon';
    const tap = async (i) => { await page.locator(top).nth(i).click(); await wait(600); }, back = () => tap(0), forward = () => tap(1);
    const on = async (want, where) => {
      const got = await page.evaluate(([top, bottom]) => [top, bottom].map((q) => [...document.querySelectorAll(q)].slice(0, 2).map((e) => e.getAttribute('aria-disabled') === 'false')), [top, bottom]);
      assert.deepEqual(got, [want, want], where);
    };
    const shows = async (page_) => assert.ok(await page.locator(`.syl-page-${page_}`).count(), page_);
    await a.go({ page: 'syllogisms' }); await on([false, false], 'first page');
    await a.go({ page: 'premise', id: 'p-8c3q6z' });
    await page.getByRole('button', { name: 'Show chain' }).click(); await wait(500); await on([true, false], 'chain');
    for (const place of [{ page: 'premises' }, { page: 'loose' }]) {
      await a.go(place);
      const size = await page.evaluate((q) => [...document.querySelectorAll(q)].map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.x >= 0 && r.right <= innerWidth]; }), top);
      assert.deepEqual(size, [[44, 44, true], [44, 44, true]], place.page);
    }
    await back(); await shows('premises'); await back(); await shows('chain'); await on([true, true], 'in the middle');
    await page.getByLabel('Zoom in').click(); await page.getByLabel('Zoom in').click(); const zoom = await page.locator('.syl-zoom').innerText();
    await back(); await shows('premise'); await back(); await shows('syllogisms'); await on([false, true], 'at the start');
    await forward(); await forward(); await shows('chain'); assert.equal(await page.locator('.syl-zoom').innerText(), zoom);
    // A note in between: there and back, and the diagram is still as it was
    await page.evaluate(() => { const p = window.app.plugins.plugins['syllogism-builder']; return p.openNote('Start here.md', window.app.workspace.activeLeaf); }); await wait(600);
    await page.locator(bottom).first().click(); await wait(800);
    await shows('chain'); assert.equal(await page.locator('.syl-zoom').innerText(), zoom, 'after a note'); await on([true, true], 'after a note');
    await forward(); assert.equal(await page.evaluate(() => window.app.workspace.activeLeaf.view.getViewType()), 'markdown');
    await page.locator(bottom).first().click(); await wait(800);
    // Unsaved changes survive the arrows, a saved editor is not returned to
    await a.go({ page: 'syllogism', id: 's-3m8q1z' });
    await page.getByRole('button', { name: 'Edit' }).click(); await wait(400);
    await page.getByLabel('Inference').fill('Not saved yet');
    await back(); await shows('syllogism'); await forward(); await shows('edit');
    assert.equal(await page.getByLabel('Inference').inputValue(), 'Not saved yet');
    await a.go({ page: 'loose' }); await back(); assert.equal(await page.getByLabel('Inference').inputValue(), 'Not saved yet', 'left through a tab');
    await page.getByRole('button', { name: 'Save' }).click(); await wait(900); await shows('syllogism');
    await back(); assert.equal(await page.locator('.syl-page-edit').count(), 0, 'saved editor');
    // „Edit“ starts from the note
    await a.go({ page: 'syllogism', id: 's-3m8q1z' }); await page.getByRole('button', { name: 'Edit' }).click(); await wait(400);
    await page.getByLabel('Inference').fill('Thrown away'); await page.getByRole('button', { name: 'Cancel' }).click(); await wait(500); await shows('syllogism');
    await page.getByRole('button', { name: 'Edit' }).click(); await wait(400); assert.equal(await page.getByLabel('Inference').inputValue(), 'Not saved yet');
  },
  async life(a) {
    const t = tools(a), { page } = a, id = 'syllogism-builder';
    // Another folder: empty, and nothing is created until something is saved
    await page.evaluate((id) => { window.app.setting.open(); window.app.setting.openTabById(id); }, id);
    await wait(400);
    // Newer versions show the settings in a window of their own
    await page.evaluate(() => { const i = window.app.setting.activeTab.containerEl.querySelector('input[type=text]'); i.value = 'Study/Arguments'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(1300);
    await page.evaluate(() => window.app.setting.close());
    await a.go({ page: 'syllogisms' });
    assert.match(await page.locator('.syl-page').innerText(), /Start with one argument/);
    assert.ok(!existsSync(t.file('Study')), 'nothing created yet');
    await a.go({ page: 'premises' });
    await page.getByRole('button', { name: 'New premise' }).click();
    await page.locator('.syl-dialog textarea').first().fill('A first statement: true / false?');
    await page.locator('.syl-dialog').getByRole('button', { name: 'Save' }).click();
    await until(() => existsSync(t.file('Study/Arguments/Premises')) && readdirSync(t.file('Study/Arguments/Premises')).length === 1, 'folder on first use');
    const [name] = readdirSync(t.file('Study/Arguments/Premises'));
    assert.match(t.read(`Study/Arguments/Premises/${name}`), /## Statement\nA first statement: true \/ false\?\n/);
    // Keyboard only: tab to a row, open it, the focus is visible
    await a.go({ page: 'premises' });
    await page.locator('.syl-view input').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => { const e = document.activeElement, c = getComputedStyle(e); return { row: e.className, seen: c.outlineStyle !== 'none' || c.boxShadow !== 'none' }; });
    assert.ok(/syl-row/.test(focus.row) && focus.seen, JSON.stringify(focus));
    await page.keyboard.press('Enter'); await wait(400);
    assert.ok(await page.locator('.syl-page-premise').count());
    // Switching off removes everything, switching on brings it back
    await page.evaluate((id) => window.app.plugins.disablePlugin(id), id); await wait(500);
    assert.deepEqual(await page.evaluate(() => [document.querySelectorAll('.syl, .syl-view, .syl-notice').length, Object.keys(window.app.commands.commands).filter((c) => c.startsWith('syllogism-builder')).length, document.querySelectorAll('.side-dock-ribbon-action[aria-label="Syllogism Builder"]').length]), [0, 0, 0]);
    writeFileSync(t.file(`Study/Arguments/Premises/${name}`), t.read(`Study/Arguments/Premises/${name}`).replace('true', 'really true')); await wait(600);
    await page.evaluate((id) => window.app.plugins.enablePlugin(id), id); await a.loaded(); await wait(300);
    assert.equal((await t.loose()).filter((x) => x.startsWith('changedElsewhere')).length, 1, 'a change made meanwhile is noticed');
  },
  async phone(a) {
    const { page } = a, where = () => page.locator('.syl-position span').innerText();
    const panels = () => page.evaluate(() => [window.app.workspace.leftSplit.collapsed, window.app.workspace.rightSplit.collapsed]);
    await a.go({ page: 'chain', id: 'p-8c3q6z', filter: 'proof', mode: 'strip' });
    const box = await page.locator('.syl-strip').boundingBox(), y = box.y + box.height / 2;
    await a.swipe(60, 340, y); assert.deepEqual(await panels(), [true, true], 'swipe back at the first card');
    await a.swipe(5, 300, y); assert.deepEqual(await panels(), [true, true], 'from the edge');
    await a.swipe(330, 60, y); assert.equal(await where(), 'Step 2 of 2');
    await a.swipe(330, 60, y); assert.deepEqual(await panels(), [true, true], 'swipe on at the last card');
    await a.swipe(200, 200, y, y - 200); assert.ok(await page.locator('.syl-slide').nth(1).evaluate((e) => e.scrollTop) > 50, 'scrolling inside a card');
    await a.swipe(200, 200, y - 150, y + 200);
    const gap = await page.evaluate(() => { const s = [...document.querySelectorAll('.syl-slide')].map((x) => x.getBoundingClientRect()); return { first: s[0].right, second: s[1].left, width: innerWidth }; });
    await page.getByLabel('Previous', { exact: true }).click(); await wait(600);
    const second = await page.evaluate(() => document.querySelectorAll('.syl-slide')[1].getBoundingClientRect().left);
    assert.ok(second < gap.width - 5, `the edge of the next card is visible (${second})`);
    // The diagram: one finger moves it, two enlarge it, the side panels stay closed
    await a.go({ page: 'chain', id: 'p-8c3q6z', filter: 'proof' });
    const stage = await page.locator('.syl-diagram').boundingBox(), sy = stage.y + stage.height / 2, size = async () => parseInt(await page.locator('.syl-zoom').innerText());
    for (const [x, to] of [[5, 300], [60, 340], [330, 40], [330, 40], [330, 40]]) await a.swipe(x, to, sy);
    assert.deepEqual(await panels(), [true, true], 'swiping in the diagram');
    const before = await size(); await a.pinch(60, 150, sy); assert.ok(await size() > before * 1.5, `pinched ${before} -> ${await size()}`);
    await a.pinch(150, 40, sy); assert.deepEqual(await panels(), [true, true], 'pinching');
    // Everything that can be tapped is large enough
    for (const place of [{ page: 'syllogisms' }, { page: 'premise', id: 'p-7f3k2a' }, { page: 'chain', id: 'p-8c3q6z' }, { page: 'edit', id: '' }, { page: 'loose' }]) {
      await a.go(place);
      const small = await page.evaluate(() => [...document.querySelectorAll('.syl-view :is(button, select, textarea, input, summary)')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (e.closest('.syl-canvas') ? e.offsetHeight : r.height) < 43.5; }).map((e) => `${e.className} ${e.textContent.slice(0, 30)} ${e.getBoundingClientRect().height}`));
      assert.deepEqual(small, [], place.page);
      const wide = await page.evaluate(() => { const p = document.querySelector('.syl-page'); return p.scrollWidth - p.clientWidth; });
      assert.ok(wide <= 0, `${place.page} is ${wide}px too wide`);
    }
    // A note opened from a card takes the tab, and back returns
    await a.go({ page: 'syllogism', id: 's-3m8q1z' });
    await page.getByRole('button', { name: 'Open note' }).click(); await wait(700);
    assert.equal(await page.evaluate(() => window.app.workspace.getLeavesOfType('markdown').length), 1);
    await page.evaluate(() => window.app.commands.executeCommandById('app:go-back')); await wait(700);
    assert.ok(await page.locator('.syl-page-syllogism .syl-card').count(), 'back to the card');
  },
};

const only = process.argv.slice(2), names = Object.keys(groups).filter((n) => !only.length || only.includes(n));
// Each group has an app of its own. Three at a time, so that they do not slow each other down.
const queue = names.map((n) => [n, 9410 + Object.keys(groups).indexOf(n)]);
let failed = 0;
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let job; (job = queue.shift()); ) {
    const [name, port] = job;
    let a;
    try {
      a = await start({ port, phone: name === 'phone' || name === 'arrows' });
      a.page.setDefaultTimeout(5000);
      await Promise.race([groups[name](a), wait(45000).then(() => { throw new Error('Took longer than 45 seconds'); })]);
      const bad = a.errors.filter((e) => !/net::|Failed to load resource/.test(e));
      if (bad.length) throw new Error(`Console: ${bad.join('\n')}`);
      console.log(`ok   ${name}`);
    } catch (e) { failed++; console.log(`FAIL ${name}\n${e.stack.split('\n').slice(0, 14).join('\n')}`); await a?.page.screenshot({ path: `e2e/out/fail-${name}.png` }).catch(() => {}); } finally { await a?.stop(); }
  }
}));
process.exit(failed ? 1 : 0);
