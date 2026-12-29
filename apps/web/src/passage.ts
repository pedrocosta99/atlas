import type { Block, Passage, Section } from './api.ts';

/** O mesmo limite da API. */
export const MAX_QUOTE_LENGTH = 10_000;

/** O trecho selecionado no texto, sem espaços nas pontas, ou nulo se não houver. */
export function selectedPassage(root: Element): Passage | null {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return null;
  }
  const range = selection.getRangeAt(0);
  const parts = [...root.querySelectorAll<HTMLElement>('[data-block]')]
    .filter((element) => range.intersectsNode(element))
    .map((element) => {
      const text = element.textContent ?? '';
      // A seleção pode começar ou acabar fora do texto, como no número da página.
      let start = element.contains(range.startContainer)
        ? offsetIn(element, range.startContainer, range.startOffset)
        : 0;
      let end = element.contains(range.endContainer)
        ? offsetIn(element, range.endContainer, range.endOffset)
        : text.length;
      const picked = text.slice(start, end);
      start += picked.length - picked.trimStart().length;
      end -= picked.length - picked.trimEnd().length;
      return { id: element.dataset.block ?? '', text, start, end };
    })
    // Três cliques selecionam até o começo do parágrafo seguinte, que fica de fora.
    .filter(({ start, end }) => start < end);

  const first = parts[0];
  const last = parts.at(-1);
  if (!first || !last) return null;
  const quote = parts
    .map((part) =>
      part.text.slice(
        part === first ? part.start : 0,
        part === last ? part.end : undefined,
      ),
    )
    .join('\n');
  return {
    startBlockId: first.id,
    startOffset: first.start,
    endBlockId: last.id,
    endOffset: last.end,
    quote,
  };
}

/** Caracteres do começo do bloco até um ponto, mesmo com destaques no meio. */
function offsetIn(element: Element, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  range.setEnd(node, offset);
  return range.toString().length;
}

export interface Mark {
  id: string;
  kind: 'highlight' | 'note';
  start: number;
  end: number;
}

/** Divide cada destaque e cada trecho de nota pelos blocos que ele atravessa. */
export function marksByBlock(
  sections: Section[],
  passages: (Passage & Pick<Mark, 'id' | 'kind'>)[],
): Map<string, Mark[]> {
  const blocks = sections.flatMap((section) => section.blocks);
  const order = new Map(blocks.map((block, index) => [block.id, index]));
  const marks = new Map<string, Mark[]>();
  for (const passage of passages) {
    const first = order.get(passage.startBlockId);
    const last = order.get(passage.endBlockId);
    if (first === undefined || last === undefined) continue;
    for (const [i, block] of blocks.slice(first, last + 1).entries()) {
      const mark = {
        id: passage.id,
        kind: passage.kind,
        start: i === 0 ? passage.startOffset : 0,
        end: first + i === last ? passage.endOffset : block.text.length,
      };
      marks.set(block.id, [...(marks.get(block.id) ?? []), mark]);
    }
  }
  return marks;
}

export interface TextPart {
  text: string;
  start: number;
  highlightId: string | undefined;
  noteId: string | undefined;
  italic: boolean;
  bold: boolean;
}

/**
 * Corta o texto onde um destaque ou um estilo começa ou acaba.
 * Num cruzamento de destaques, ou de notas, vale o último.
 */
export function splitText(
  text: string,
  marks: Mark[],
  styles: Block['styles'],
): TextPart[] {
  const edges = [...marks, ...styles].flatMap(({ start, end }) => [start, end]);
  const cuts = [...new Set([0, ...edges, text.length])].sort((a, b) => a - b);
  const last = (kind: Mark['kind'], at: number) =>
    marks.findLast((m) => m.kind === kind && m.start <= at && at < m.end)?.id;
  const has = (style: 'italic' | 'bold', at: number) =>
    styles.some((s) => s.style === style && s.start <= at && at < s.end);
  return cuts.slice(0, -1).map((start, i) => ({
    text: text.slice(start, cuts[i + 1]),
    start,
    highlightId: last('highlight', start),
    noteId: last('note', start),
    italic: has('italic', start),
    bold: has('bold', start),
  }));
}
