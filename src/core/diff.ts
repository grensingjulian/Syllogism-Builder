export interface Piece { text: string; kind: 'same' | 'old' | 'new' }

/** Compares two wordings word by word. */
export function diff(before: string, after: string): Piece[] {
  const a = before.match(/\s+|[^\s]+/g) ?? [], b = after.match(/\s+|[^\s]+/g) ?? [], out: Piece[] = [];
  const add = (text: string, kind: Piece['kind']) => { const l = out[out.length - 1]; if (l?.kind === kind) l.text += text; else out.push({ text, kind }); };
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail);
  if (head) add(a.slice(0, head).join(''), 'same');
  if (x.length * y.length > 400_000) { // far beyond any statement
    if (x.length) add(x.join(''), 'old');
    if (y.length) add(y.join(''), 'new');
  } else {
    const w = y.length + 1, len = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) len[i * w + j] = x[i] === y[j] ? len[(i + 1) * w + j + 1]! + 1 : Math.max(len[(i + 1) * w + j]!, len[i * w + j + 1]!);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { add(x[i++]!, 'same'); j++; }
      else if (i < x.length && (j >= y.length || len[(i + 1) * w + j]! >= len[i * w + j + 1]!)) add(x[i++]!, 'old');
      else add(y[j++]!, 'new');
    }
  }
  if (tail) add(a.slice(a.length - tail).join(''), 'same');
  return out;
}
