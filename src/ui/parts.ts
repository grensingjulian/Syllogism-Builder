// Small building blocks of the interface.
import { MarkdownRenderer, setIcon, type App, type Component } from 'obsidian';
import { rank, type PremiseNode } from '../core/graph.ts';
import type { Certainty } from '../core/types.ts';
import { t } from '../i18n.ts';
import { certaintyName, proofName } from '../labels.ts';

export function button(el: HTMLElement, text: string, act: (e: MouseEvent) => void, look: 'main' | 'text' | 'row' = 'text'): HTMLButtonElement {
  const b = el.createEl('button', { text, cls: `syl-${look}`, attr: { type: 'button' } });
  b.addEventListener('click', act);
  return b;
}
export function iconButton(el: HTMLElement, icon: string, name: string, act: () => void): HTMLButtonElement {
  const b = el.createEl('button', { cls: 'syl-icon', attr: { type: 'button', 'aria-label': name } });
  setIcon(b, icon);
  b.addEventListener('click', act);
  return b;
}
export const quiet = (el: HTMLElement, text: string) => el.createDiv({ cls: 'syl-quiet', text });

/** Five parts and a word. The word alone says everything, so the bar is only decoration for a screen reader. */
export function bar(el: HTMLElement, level: Certainty | null): HTMLElement {
  const b = el.createSpan({ cls: 'syl-certainty' }), parts = b.createSpan({ cls: 'syl-bar', attr: { 'aria-hidden': 'true' } });
  for (let i = 1; i <= 5; i++) parts.createEl('i', { cls: level && i <= rank(level) ? 'is-full' : '' });
  b.createSpan({ text: level ? certaintyName(level) : t('unknown') });
  return b;
}
export function section(el: HTMLElement, title: string, count?: number): HTMLElement {
  const s = el.createEl('section', { cls: 'syl-section' }), h = s.createEl('h3', { text: title });
  if (count !== undefined) h.createSpan({ cls: 'syl-count', text: String(count) });
  return s;
}
export function select<T extends string>(el: HTMLElement, name: string, options: readonly (readonly [T, string])[], value: T, act: (v: T) => void): HTMLSelectElement {
  const l = el.createEl('label', { cls: 'syl-field' });
  l.createSpan({ cls: 'syl-label', text: name });
  const s = l.createEl('select', { cls: 'dropdown' });
  for (const [v, text] of options) s.createEl('option', { text, value: v });
  s.value = value;
  s.addEventListener('change', () => act(s.value as T));
  return s;
}
/** Text over several lines that grows with what is typed. */
export function textarea(el: HTMLElement, name: string, value: string, act: (v: string) => void, hint = '', serif = false): HTMLTextAreaElement {
  const l = el.createEl('label', { cls: 'syl-field' });
  l.createSpan({ cls: 'syl-label', text: name });
  const a = l.createEl('textarea', { cls: serif ? 'syl-serif' : '', attr: { rows: '1', placeholder: hint } });
  a.value = value;
  const grow = () => { a.setCssStyles({ height: 'auto' }); a.setCssStyles({ height: `${a.scrollHeight + 2}px` }); };
  a.addEventListener('input', () => { grow(); act(a.value); });
  window.requestAnimationFrame(grow);
  return a;
}
/** Free text from a note, with its links and emphasis. */
export function prose(el: HTMLElement, app: App, text: string, path: string, owner: Component): void {
  const d = el.createDiv({ cls: 'syl-prose' });
  void MarkdownRenderer.render(app, text, d, path, owner);
}
/** Puts the keyboard focus back on the same control after a redraw. */
export function keepFocus(el: HTMLElement): () => void {
  const had = el.ownerDocument.activeElement as HTMLElement | null;
  if (!had || had === el || !el.contains(had)) return () => undefined;
  const name = (x: Element) => x.getAttribute('aria-label') ?? x.textContent, alike = () => [...el.querySelectorAll<HTMLElement>(had.tagName)].filter((x) => x.className === had.className);
  const at = alike().indexOf(had), text = name(had), caret = had.matches('input') ? (had as HTMLInputElement).selectionStart : null;
  return () => {
    const now = alike(), same = now[at] && name(now[at]) === text ? now[at] : now.find((x) => name(x) === text) ?? now[at];
    same?.focus({ preventScroll: true });
    if (caret !== null && same?.matches('input')) (same as HTMLInputElement).setSelectionRange(caret, caret);
  };
}

/** One statement, the same everywhere. */
export function statementRow(el: HTMLElement, p: PremiseNode, act: () => void): HTMLElement {
  const b = button(el, '', act, 'row');
  b.createDiv({ cls: 'syl-row-title', text: p.statement });
  const meta = b.createDiv({ cls: 'syl-meta' });
  bar(meta, p.note.certainty);
  if (p.note.proof) meta.createSpan({ text: proofName(p.note.proof) });
  return b;
}
