// Interface language. English stands in the code, German in de.ts. Notes are always English in their properties and headings.
import { DE } from './de.ts';

let german = false;
export const setLanguage = (code: string) => { german = /^de\b/i.test(code); };
export const locale = () => (german ? 'de' : 'en');

/** t('Step {0} of {1}', 2, 5). What follows „¦“ only tells apart equal English words with different German ones. */
export function t(text: string, ...values: (string | number)[]): string {
  const s = (german ? DE[text] : undefined) ?? text.replace(/¦.*$/, '');
  return values.length ? s.replace(/\{(\d)\}/g, (_, i: string) => String(values[Number(i)] ?? '')) : s;
}
