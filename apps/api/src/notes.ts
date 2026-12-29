import { accessFor, type Db, schema } from '@atlas/db';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';

import { problemWith, readPassage } from './passage.ts';
import { toUuid } from './uuid.ts';

const { blocks, notePassages, notes, sources } = schema;

/** Umas dez páginas. Acima disso, o navegador não termina de salvar ao fechar a aba. */
const MAX_NOTE_LENGTH = 20_000;

/** As notas de uma pessoa num livro, dela ou compartilhado. */
export function noteRoutes(db: Db) {
  const app = new Hono<{ Variables: { user: { id: string } } }>();

  async function findBook(userId: string, id: string) {
    const [book] = await db
      .select({ id: sources.id, title: sources.title })
      .from(sources)
      .where(
        and(
          eq(sources.id, toUuid(id)),
          accessFor(db, userId).allowed('read', 'Source'),
        ),
      );
    return book;
  }

  app.get('/:id/notes', async (c) => {
    const userId = c.get('user').id;
    const book = await findBook(userId, c.req.param('id'));
    if (!book) return c.json({ error: 'not_found' }, 404);
    const rows = await db
      .select({
        id: notes.id,
        text: notes.text,
        passage: {
          startBlockId: notePassages.startBlockId,
          startOffset: notePassages.startOffset,
          endBlockId: notePassages.endBlockId,
          endOffset: notePassages.endOffset,
          quote: notePassages.quote,
        },
      })
      .from(notes)
      .leftJoin(
        notePassages,
        and(
          eq(notePassages.noteId, notes.id),
          eq(notePassages.sourceId, book.id),
          isNotNull(notePassages.startBlockId),
        ),
      )
      .leftJoin(blocks, eq(blocks.id, notePassages.startBlockId))
      .where(
        and(
          eq(notes.sourceId, book.id),
          accessFor(db, userId).allowed('read', 'Note'),
        ),
      )
      // Na ordem do livro. As notas sem trecho ficam no fim.
      .orderBy(
        sql`${blocks.position} asc nulls last`,
        asc(notePassages.startOffset),
        asc(notes.createdAt),
      );
    return c.json(rows);
  });

  /** Cria a nota ou troca o texto dela. Repetir o mesmo pedido não faz mal. */
  app.put('/:id/notes/:noteId', async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      text?: unknown;
      passage?: unknown;
    } | null;
    const id = c.req.param('noteId').toLowerCase();
    const text = body?.text;
    const passage = body?.passage ? readPassage(body.passage) : null;
    if (
      toUuid(id) !== id ||
      typeof text !== 'string' ||
      !text.trim() ||
      text.length > MAX_NOTE_LENGTH ||
      passage === undefined
    ) {
      return c.json({ error: 'invalid' }, 400);
    }
    const userId = c.get('user').id;
    const book = await findBook(userId, c.req.param('id'));
    if (!book) return c.json({ error: 'not_found' }, 404);

    const update = async () => {
      const [changed] = await db
        .update(notes)
        .set({ text, updatedAt: new Date() })
        .where(
          and(
            eq(notes.id, id),
            eq(notes.sourceId, book.id),
            accessFor(db, userId).allowed('update', 'Note'),
          ),
        )
        .returning({ id: notes.id });
      return changed;
    };
    if (await update()) return c.body(null, 204);

    if (passage) {
      const problem = await problemWith(db, userId, book.id, passage);
      if (problem) return c.json(problem.body, problem.status);
    }
    const from = { sourceId: book.id, sourceTitle: book.title };
    const created = await db.transaction(async (tx) => {
      const [note] = await tx
        .insert(notes)
        .values({ id, userId, text, ...from })
        .onConflictDoNothing()
        .returning({ id: notes.id });
      if (note && passage) {
        await tx
          .insert(notePassages)
          .values({ noteId: id, ...from, ...passage });
      }
      return note;
    });
    if (created) return c.body(null, 201);
    // Outro pedido criou a nota neste meio-tempo, ou o id é de outra pessoa.
    if (await update()) return c.body(null, 204);
    return c.json({ error: 'not_found' }, 404);
  });

  app.delete('/:id/notes/:noteId', async (c) => {
    const [deleted] = await db
      .delete(notes)
      .where(
        and(
          eq(notes.id, toUuid(c.req.param('noteId'))),
          eq(notes.sourceId, toUuid(c.req.param('id'))),
          accessFor(db, c.get('user').id).allowed('delete', 'Note'),
        ),
      )
      .returning({ id: notes.id });
    if (!deleted) return c.json({ error: 'not_found' }, 404);
    return c.body(null, 204);
  });

  return app;
}
