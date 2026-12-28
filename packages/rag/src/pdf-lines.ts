import type { getDocumentProxy } from 'unpdf';

import { readableText } from './pdf-glyphs.ts';
import { HEADING } from './plain-text.ts';

export type PdfDocument = Awaited<ReturnType<typeof getDocumentProxy>>;
type PdfPage = Awaited<ReturnType<PdfDocument['getPage']>>;

/** Uma linha impressa. `y` cresce para cima, como no PDF. */
export interface Line {
  text: string;
  x: number;
  right: number;
  y: number;
  size: number;
}

export interface Page {
  lines: Line[];
  /** O número impresso, quando dá para saber. */
  label: string | null;
}

/** Junta os pedaços de texto de uma página em linhas, na ordem em que o arquivo os escreve. */
export async function readLines(page: PdfPage): Promise<Line[]> {
  const { items } = await page.getTextContent();
  const lines: (Line & { sizes: Map<number, number> })[] = [];
  for (const item of items) {
    if (!('str' in item)) continue;
    const text = readableText(item.str);
    if (!text) continue;
    const [a, b, , d, x, y] = item.transform as number[];
    if (a === undefined || d === undefined || x === undefined) continue;
    // Texto girado é marca-d'água ou etiqueta de figura, não o livro.
    if (y === undefined || Math.abs(b ?? 0) > 0.01) continue;
    const size = Math.abs(d);
    const last = lines.at(-1);
    // Uma nota ou um expoente fica um pouco acima, mas é da mesma linha.
    const sameLine =
      last !== undefined &&
      Math.abs(last.y - y) < 0.5 * Math.max(last.size, size) &&
      x > last.right - size;
    if (!sameLine) {
      if (!text.trim()) continue;
      lines.push({
        text,
        x,
        right: x + item.width,
        y,
        size,
        sizes: new Map([[size, text.length]]),
      });
      continue;
    }
    // O arquivo nem sempre escreve o espaço; às vezes só deixa o vão.
    const gap = x - last.right > 0.2 * size;
    if (gap && !/\s$/.test(last.text) && !/^\s/.test(text)) {
      last.text += ' ';
    }
    last.text += text;
    if (!text.trim()) continue;
    last.right = Math.max(last.right, x + item.width);
    last.sizes.set(size, (last.sizes.get(size) ?? 0) + text.length);
    const main = mostCommon(last.sizes);
    if (main === size && last.size !== size) last.y = y;
    last.size = main ?? size;
  }
  return lines.map(({ text, x, right, y, size }) => ({
    text: text.trim(),
    x,
    right,
    y,
    size,
  }));
}

/** A chave de maior peso. */
export function mostCommon<K>(weights: ReadonlyMap<K, number>): K | undefined {
  let best: K | undefined;
  let most = -Infinity;
  for (const [key, weight] of weights) {
    if (weight > most) [best, most] = [key, weight];
  }
  return best;
}

export function tally<T, K>(
  items: Iterable<T>,
  key: (item: T) => K,
  weight: (item: T) => number = () => 1,
): Map<K, number> {
  const weights = new Map<K, number>();
  for (const item of items) {
    const k = key(item);
    weights.set(k, (weights.get(k) ?? 0) + weight(item));
  }
  return weights;
}

// ---- Cabeçalhos, rodapés e números de página ----

const EDGE_LINES = 2;
const MIN_REPEATS = 3;
/** Distância, em pontos, em que duas linhas estão na mesma altura da página. */
const SAME_HEIGHT = 3;
const NUMBER = /^\W*(\d{1,4}|[ivxlc]{1,8})\W*$/i;
const NUMBER_AT_EDGE =
  /^\W*(\d{1,4}|[ivxlc]{1,8})\b|\b(\d{1,4}|[ivxlc]{1,8})\W*$/i;

/**
 * Tira o que se repete no alto e no pé das páginas, e usa os números dali como
 * página impressa. Um cabeçalho no meio de uma frase estragaria uma citação.
 */
export function removeFurniture(pages: Line[][]): Page[] {
  const edges = pages.flatMap((lines, page) => {
    const sorted = [...lines].sort((a, b) => b.y - a.y);
    const top = sorted.slice(0, EDGE_LINES);
    const bottom = sorted.slice(EDGE_LINES).slice(-EDGE_LINES);
    return [...top, ...bottom].map((line) => ({ line, page }));
  });

  // O mesmo texto na mesma altura, em pelo menos três páginas.
  const byKey = Map.groupBy(
    edges,
    ({ line }) => `${repeatKey(line.text)}@${Math.round(line.y / SAME_HEIGHT)}`,
  );
  const furniture = new Set<Line>();
  for (const group of byKey.values()) {
    if (new Set(group.map((e) => e.page)).size < MIN_REPEATS) continue;
    for (const { line } of group) furniture.add(line);
  }
  // O título de um capítulo curto aparece poucas vezes, mas na altura dos outros.
  const byHeight = Map.groupBy(edges, ({ line }) =>
    Math.round(line.y / SAME_HEIGHT),
  );
  for (const group of byHeight.values()) {
    const repeated = group.filter(({ line }) => furniture.has(line)).length;
    if (repeated < MIN_REPEATS || repeated < group.length / 2) continue;
    for (const { line } of group) furniture.add(line);
  }

  const labels = printedNumbers(
    pages.length,
    edges.filter(({ line }) => furniture.has(line)),
  );
  // O número sozinho no pé da primeira página de um capítulo, fora do lugar comum.
  for (const { line, page } of edges) {
    const number = NUMBER.exec(line.text)?.[1];
    if (number && number === labels[page]) furniture.add(line);
  }
  return pages.map((lines, page) => ({
    lines: lines.filter((line) => !furniture.has(line)),
    label: labels[page] ?? null,
  }));
}

/** Só o número muda de uma página para outra. Num título de capítulo, ele é o título. */
function repeatKey(text: string): string {
  const key = text.toLowerCase().replace(/\s+/g, ' ');
  if (HEADING.test(text)) return key;
  return key.replace(/\d+/g, '#').replace(/^[ivxlc]+\b|\b[ivxlc]+$/g, '#');
}

/** Os números das páginas sobem de um em um: isso separa a página de um ano no título. */
function printedNumbers(
  count: number,
  edges: { line: Line; page: number }[],
): (string | null)[] {
  const labels = new Array<string | null>(count).fill(null);
  const arabic: { page: number; offset: number }[] = [];
  for (const { line, page } of edges) {
    const match = NUMBER_AT_EDGE.exec(line.text);
    const number = match?.[1] ?? match?.[2];
    if (!number) continue;
    if (/\d/.test(number)) arabic.push({ page, offset: +number - page });
    else if (NUMBER.test(line.text)) labels[page] = number.toLowerCase();
  }
  const offsets = tally(arabic, (a) => a.offset);
  const offset = mostCommon(offsets);
  if (offset === undefined || (offsets.get(offset) ?? 0) < MIN_REPEATS) {
    return labels;
  }
  const numbered = arabic.filter((a) => a.offset === offset).map((a) => a.page);
  // Uma página de abertura sem número, entre duas numeradas, também conta.
  for (let page = numbered[0]!; page <= numbered.at(-1)!; page += 1) {
    labels[page] = String(page + offset);
  }
  return labels;
}
