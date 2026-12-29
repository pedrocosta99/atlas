import { accessFor, type Db, schema } from '@atlas/db';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';

import { problemWith, readPassage } from './passage.ts';
import { sectionWithParts } from './sections.ts';
import { toUuid } from './uuid.ts';

const { blocks, highlights, readingPositions, sectionReads, sources } = schema;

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

    const problem = await problemWith(db, userId, sourceId, passage);
    if (problem) return c.json(problem.body, problem.status);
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
