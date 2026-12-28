/** Lower case, without accents and punctuation, so that „Rechtfertigung“ is found whatever it stands next to. */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const words = (s: string) => plain(s).split(' ').filter(Boolean);

/** Every word typed has to appear, also as part of a longer one. */
export function matches(query: string): (text: string) => boolean {
  const q = words(query);
  return (text) => { const t = plain(text); return q.every((w) => t.includes(w)); };
}

export interface Similar<T> { item: T; score: number; /** Same words in the same order */ same: boolean }
/**
 * Premises that say nearly the same, best first. Rare words weigh more than „is“ and „the“.
 * The last word may still be incomplete, because it is being typed.
 */
export function similar<T>(query: string, items: readonly T[], text: (x: T) => string, limit = 5): Similar<T>[] {
  const q = [...new Set(words(query))], whole = plain(query);
  if (!q.length) return [];
  const all = items.map((item) => { const p = plain(text(item)); return { item, p, set: new Set(p.split(' ')) }; });
  const count = new Map<string, number>();
  for (const x of all) for (const w of x.set) count.set(w, (count.get(w) ?? 0) + 1);
  const weight = (w: string) => Math.log(1 + all.length / (count.get(w) ?? 0.5));
  const last = q[q.length - 1]!;
  return all.flatMap(({ item, p, set }): Similar<T>[] => {
    let hit = 0, asked = 0, there = 0;
    for (const w of set) there += weight(w);
    for (const w of q) {
      const found = set.has(w) ? w : w === last && w.length > 1 ? [...set].find((x) => x.startsWith(w)) : undefined, value = weight(found ?? w);
      asked += value;
      if (found) hit += value;
    }
    // How much of what was typed is there, and a little of the other way round, so that shorter statements come first.
    const score = p === whole ? 2 : (hit / asked) * 0.8 + (hit / there) * 0.2;
    return score >= 0.4 ? [{ item, score, same: p === whole }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, limit);
}
