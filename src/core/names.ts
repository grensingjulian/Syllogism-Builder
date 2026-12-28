/** Not allowed by Obsidian in links, or by Windows, Android or iOS in file names. */
const FORBIDDEN = /[\\/:*?"<>|#^[\]\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\ufeff]/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
const LONGEST = 80;

export function fileName(wording: string, fallback: string): string {
  // „3:28“ becomes „3.28“: with a space instead, the reference would be hard to read.
  let s = wording.normalize('NFC').replace(/(\d):(?=\d)/g, '$1.').replace(FORBIDDEN, ' ').replace(/%%/g, ' ').replace(/\s+/g, ' ').trim();
  if ([...s].length > LONGEST) {
    const cut = [...s].slice(0, LONGEST).join(''), space = cut.lastIndexOf(' ');
    s = space > LONGEST / 2 ? cut.slice(0, space) : cut;
  }
  s = s.replace(/^[\s.]+|[\s.,;-]+$/g, '');
  return !s ? fallback : RESERVED.test(s) ? `${s}_` : s;
}
const key = (s: string) => s.normalize('NFC').toLowerCase();
export const nameSet = (names: Iterable<string>) => new Set([...names].map(key));
/** Clashes are checked across the whole vault and without regard to case, so „[[Name]]“ always means one note. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  let s = name;
  for (let i = 2; taken.has(key(s)); i++) s = `${name} ${i}`;
  return s;
}

const LETTERS = '0123456789abcdefghijklmnopqrstuvwxyz';
export function newId(kind: 'premise' | 'syllogism', taken: { has(id: string): boolean }): string {
  for (;;) {
    const id = `${kind[0]}-${Array.from(crypto.getRandomValues(new Uint32Array(6)), (n) => LETTERS[n % 36]).join('')}`;
    if (!taken.has(id)) return id;
  }
}
