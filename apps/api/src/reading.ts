import { accessFor, type Db, schema } from '@atlas/db';
import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import { Hono } from 'hono';

import { sectionWithParts } from './sections.ts';
import { toUuid } from './uuid.ts';

const { blocks, highlights, readingPositions, sectionReads, sources } = schema;

/** Um destaque é um trecho, não uma cópia do capítulo. */
const MAX_QUOTE_LENGTH = 10_000;

/**
 * O que uma pessoa fez num livro: destaques, seções lidas e onde parou.
 * Vale também para um livro que outra pessoa compartilhou.
 */
export function readingRoutes(db: Db) {
  const app = new Hono<{ Variables: { user: { id: string } } }>();

  const fields = {
    id: highlights.id,
    startBlockId: highlights.startBlockId,
    startOffset: highlights.startOffset,
    endBlockId: highlights.endBlockId,
    endOffset: highlights.endOffset,
    quote: highlights.quote,
  };

  async function canRead(userId: string, sourceId: string) {
    const readable = accessFor(db, userId).allowed('read', 'Source');
    return (
      (await db.$count(
        sources,
        and(eq(sources.id, toUuid(sourceId)), readable),
      )) > 0
    );
  }

  app.get('/:id/reading', async (c) => {
    const userId = c.get('user').id;
    const sourceId = c.req.param('id');
    if (!(await canRead(userId, sourceId))) {
      return c.json({ error: 'not_found' }, 404);
    }
    const { allowed, readableHighlights } = accessFor(db, userId);
    const [highlightRows, reads, positions] = await Promise.all([
      db
        .select(fields)
        .from(highlights)
        // A ordem é a do texto, não a de quando foram feitos.
        .innerJoin(blocks, eq(blocks.id, highlights.startBlockId))
        .where(and(eq(highlights.sourceId, sourceId), readableHighlights()))
        .orderBy(asc(blocks.position), asc(highlights.startOffset)),
      db
        .select({ id: sectionReads.sectionId })
        .from(sectionReads)
        .where(
          and(
            eq(sectionReads.sourceId, sourceId),
            allowed('read', 'SectionRead'),
          ),
        ),
      db
        .select({ blockId: readingPositions.blockId })
        .from(readingPositions)
        .where(
          and(
            eq(readingPositions.sourceId, sourceId),
            allowed('read', 'ReadingPosition'),
          ),
        ),
    ]);
    return c.json({
      highlights: highlightRows,
      readSectionIds: reads.map(({ id }) => id),
      blockId: positions[0]?.blockId ?? null,
    });
  });

  app.post('/:id/highlights', async (c) => {
    const passage = readPassage(await c.req.json().catch(() => null));
    if (!passage) return c.json({ error: 'invalid' }, 400);
    const userId = c.get('user').id;
    const sourceId = toUuid(c.req.param('id'));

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
    if (!start || !end) return c.json({ error: 'not_found' }, 404);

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
    // O texto vale o do banco. O que a tela mandou só confirma o endereço.
    const quote = quoteOf(
      rows.map((row) => row.text),
      passage,
    );
    if (!quote || quote !== passage.quote) {
      return c.json({ error: 'text_mismatch' }, 409);
    }
    const [highlight] = await db
      .insert(highlights)
      .values({ ...passage, userId, sourceId })
      .returning(fields);
    return c.json(highlight, 201);
  });

  app.delete('/:id/highlights/:highlightId', async (c) => {
    const { allowed } = accessFor(db, c.get('user').id);
    const [deleted] = await db
      .delete(highlights)
      .where(
        and(
          eq(highlights.id, toUuid(c.req.param('highlightId'))),
          eq(highlights.sourceId, toUuid(c.req.param('id'))),
          allowed('delete', 'Highlight'),
        ),
      )
      .returning({ id: highlights.id });
    if (!deleted) return c.json({ error: 'not_found' }, 404);
    return c.body(null, 204);
  });

  /** Marca ou desmarca uma seção como lida, com as subseções dela. */
  app.put('/:id/sections/:sectionId/read', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const read = (body as { read?: unknown } | null)?.read;
    if (typeof read !== 'boolean') return c.json({ error: 'invalid' }, 400);

    const userId = c.get('user').id;
    const { allowed } = accessFor(db, userId);
    const { id: sourceId, sectionId } = c.req.param();
    const sectionIds = await sectionWithParts(
      db,
      { sourceId, sectionId },
      allowed('read', 'Source'),
    );
    if (sectionIds.length === 0) return c.json({ error: 'not_found' }, 404);

    if (read) {
      await db
        .insert(sectionReads)
        .values(sectionIds.map((id) => ({ userId, sourceId, sectionId: id })))
        .onConflictDoNothing();
    } else {
      await db
        .delete(sectionReads)
        .where(
          and(
            inArray(sectionReads.sectionId, sectionIds),
            allowed('delete', 'SectionRead'),
          ),
        );
    }
    return c.json({ read, sectionIds });
  });

  app.put('/:id/position', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const blockId = (body as { blockId?: unknown } | null)?.blockId;
    if (typeof blockId !== 'string') return c.json({ error: 'invalid' }, 400);

    const userId = c.get('user').id;
    const [block] = await db
      .select({ id: blocks.id, sourceId: blocks.sourceId })
      .from(blocks)
      .where(
        and(
          eq(blocks.id, toUuid(blockId)),
          eq(blocks.sourceId, toUuid(c.req.param('id'))),
          accessFor(db, userId).readableBlocks(),
        ),
      );
    if (!block) return c.json({ error: 'not_found' }, 404);
    await db
      .insert(readingPositions)
      .values({ userId, sourceId: block.sourceId, blockId: block.id })
      .onConflictDoUpdate({
        target: [readingPositions.userId, readingPositions.sourceId],
        set: { blockId: block.id, updatedAt: new Date() },
      });
    return c.body(null, 204);
  });

  return app;
}

interface Passage {
  startBlockId: string;
  startOffset: number;
  endBlockId: string;
  endOffset: number;
  quote: string;
}

function readPassage(body: unknown): Passage | undefined {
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
