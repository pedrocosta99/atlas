import { accessFor, type Db, schema } from '@atlas/db';
import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';

import { toUuid } from './uuid.ts';

const { blocks } = schema;

/** Um trecho é um pedaço do texto, não uma cópia do capítulo. */
const MAX_QUOTE_LENGTH = 10_000;

export interface Passage {
  startBlockId: string;
  startOffset: number;
  endBlockId: string;
  endOffset: number;
  quote: string;
}

export function readPassage(body: unknown): Passage | undefined {
  const { startBlockId, startOffset, endBlockId, endOffset, quote } = (body ??
    {}) as Record<string, unknown>;
  const isOffset = (value: unknown): value is number =>
    Number.isInteger(value) && (value as number) >= 0;
  if (
    typeof startBlockId !== 'string' ||
    typeof endBlockId !== 'string' ||
    !isOffset(startOffset) ||
    !isOffset(endOffset) ||
    typeof quote !== 'string' ||
    quote.length > MAX_QUOTE_LENGTH
  ) {
    return undefined;
  }
  return {
    startBlockId: toUuid(startBlockId),
    startOffset,
    endBlockId: toUuid(endBlockId),
    endOffset,
    quote,
  };
}

/** Recorta o trecho dos blocos, na mesma conta de caracteres do navegador. */
function quoteOf(
  texts: string[],
  { startOffset, endOffset }: Passage,
): string | undefined {
  const last = texts.length - 1;
  // Um fim além do texto seria cortado em silêncio e guardaria um endereço errado.
  if (endOffset > (texts[last]?.length ?? 0)) return undefined;
  return texts
    .map((text, i) =>
      text.slice(i === 0 ? startOffset : 0, i === last ? endOffset : undefined),
    )
    .join('\n');
}

/**
 * Confere se o trecho está mesmo no livro e se a pessoa pode ler o livro.
 * O texto vale o do banco. O que a tela mandou só confirma o endereço.
 */
export async function problemWith(
  db: Db,
  userId: string,
  sourceId: string,
  passage: Passage,
) {
  const missing = { status: 404, body: { error: 'not_found' } } as const;
  const inSource = and(
    eq(blocks.sourceId, sourceId),
    accessFor(db, userId).readableBlocks(),
  );
  const ends = await db
    .select({ id: blocks.id, position: blocks.position })
    .from(blocks)
    .where(
      and(
        inSource,
        inArray(blocks.id, [passage.startBlockId, passage.endBlockId]),
      ),
    );
  const start = ends.find((b) => b.id === passage.startBlockId);
  const end = ends.find((b) => b.id === passage.endBlockId);
  if (!start || !end) return missing;

  const rows = await db
    .select({ text: blocks.text })
    .from(blocks)
    .where(
      and(
        inSource,
        gte(blocks.position, start.position),
        lte(blocks.position, end.position),
      ),
    )
    .orderBy(asc(blocks.position))
    // Um trecho aceito nunca passa disso, porque todo bloco tem texto.
    .limit(MAX_QUOTE_LENGTH);
  const quote = quoteOf(
    rows.map((row) => row.text),
    passage,
  );
  if (quote && quote === passage.quote) return undefined;
  return { status: 409, body: { error: 'text_mismatch' } } as const;
}
