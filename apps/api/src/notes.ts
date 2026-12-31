import { accessFor, type Db, schema } from '@atlas/db';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';

import { type Passage, problemWith, readPassage } from './passage.ts';
import { toUuid } from './uuid.ts';

const { notePassages, notes, sources } = schema;

/** Umas dez páginas. Acima disso, o navegador não termina de salvar ao fechar a aba. */
const MAX_NOTE_LENGTH = 20_000;
const MAX_PASSAGES = 50;

/** Um trecho sabe de que livro veio: uma nota pode juntar vários livros. */
interface NewPassage extends Passage {
  id: string;
  sourceId: string;
}

/** As notas de uma pessoa, de todos os livros. */
export function noteRoutes(db: Db) {
  const app = new Hono<{ Variables: { user: { id: string } } }>();

  const ownNote = (
    userId: string,
    action: 'read' | 'update' | 'delete',
    id: string,
  ) =>
    and(
      eq(notes.id, toUuid(id)),
      accessFor(db, userId).allowed(action, 'Note'),
    );

  async function findBook(userId: string, id: string) {
    const [book] = await db
      .select({ sourceId: sources.id, sourceTitle: sources.title })
      .from(sources)
      .where(
        and(
          eq(sources.id, toUuid(id)),
          accessFor(db, userId).allowed('read', 'Source'),
        ),
      );
    return book;
  }

  /** Confere o trecho e devolve o que guardar, ou o problema. */
  async function checkPassage(userId: string, passage: NewPassage) {
    const book = await findBook(userId, passage.sourceId);
    if (!book) return { problem: NOT_FOUND };
    const problem = await problemWith(db, userId, book.sourceId, passage);
    return problem ? { problem } : { row: { ...passage, ...book } };
  }

  /** As mais recentes primeiro. */
  app.get('/', async (c) => {
    const userId = c.get('user').id;
    const { allowed } = accessFor(db, userId);
    const own = allowed('read', 'Note');
    // O livro só entra na linha se a pessoa ainda pode ler.
    const readable = allowed('read', 'Source');
    const [rows, passages] = await Promise.all([
      db
        .select({
          id: notes.id,
          text: notes.text,
          sourceId: sources.id,
          sourceTitle: sql<string>`coalesce(${sources.title}, ${notes.sourceTitle})`,
        })
        .from(notes)
        .leftJoin(sources, and(eq(sources.id, notes.sourceId), readable))
        .where(own)
        .orderBy(desc(notes.updatedAt), asc(notes.id)),
      db
        .select({
          noteId: notePassages.noteId,
          id: notePassages.id,
          sourceId: sources.id,
          sourceTitle: sql<string>`coalesce(${sources.title}, ${notePassages.sourceTitle})`,
          language: sources.language,
          startBlockId: ifReadable(notePassages.startBlockId),
          startOffset: notePassages.startOffset,
          endBlockId: ifReadable(notePassages.endBlockId),
          endOffset: notePassages.endOffset,
          // De um livro apagado ficou a cópia. De um que deixou de ser
          // compartilhado, as palavras são de outra pessoa e não aparecem.
          quote: sql<string>`case when ${sources.id} is not null or ${notePassages.sourceId} is null then ${notePassages.quote} else '' end`,
        })
        .from(notePassages)
        .innerJoin(notes, eq(notes.id, notePassages.noteId))
        .leftJoin(sources, and(eq(sources.id, notePassages.sourceId), readable))
        .where(own)
        .orderBy(asc(notePassages.createdAt), asc(notePassages.id)),
    ]);
    const byNote = Map.groupBy(passages, ({ noteId }) => noteId);
    return c.json(
      rows.map((note) => ({
        ...note,
        passages: byNote.get(note.id) ?? [],
      })),
    );
  });

  /** Cria a nota ou troca o texto dela. Repetir o mesmo pedido não faz mal. */
  app.put('/:id', async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      text?: unknown;
      sourceId?: unknown;
      passage?: unknown;
    } | null;
    const id = c.req.param('id').toLowerCase();
    const text = body?.text;
    const passage = body?.passage ? readNewPassage(body.passage) : null;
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

    // Vale também para a nota de um livro que já não existe.
    const update = async () => {
      const [changed] = await db
        .update(notes)
        .set({ text, updatedAt: new Date() })
        .where(ownNote(userId, 'update', id))
        .returning({ id: notes.id });
      return changed;
    };
    if (await update()) return c.body(null, 204);

    const book =
      typeof body?.sourceId === 'string' &&
      (await findBook(userId, body.sourceId));
    if (!book) return c.json({ error: 'not_found' }, 404);
    const checked = passage && (await checkPassage(userId, passage));
    if (checked?.problem) {
      return c.json(checked.problem.body, checked.problem.status);
    }
    const created = await db.transaction(async (tx) => {
      const [note] = await tx
        .insert(notes)
        .values({ id, userId, text, ...book })
        .onConflictDoNothing()
        .returning({ id: notes.id });
      if (note && checked) {
        await tx.insert(notePassages).values({ noteId: id, ...checked.row });
      }
      return note;
    });
    if (created) return c.body(null, 201);
    // Outro pedido criou a nota neste meio-tempo, ou o id é de outra pessoa.
    if (await update()) return c.body(null, 204);
    return c.json({ error: 'not_found' }, 404);
  });

  app.delete('/:id', async (c) => {
    const [deleted] = await db
      .delete(notes)
      .where(ownNote(c.get('user').id, 'delete', c.req.param('id')))
      .returning({ id: notes.id });
    if (!deleted) return c.json({ error: 'not_found' }, 404);
    return c.body(null, 204);
  });

  /** Junta um trecho a uma nota que já existe. A tela escolhe o id, para poder repetir. */
  app.put('/:id/passages/:passageId', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const passage = readNewPassage({
      ...(body as object | null),
      id: c.req.param('passageId'),
    });
    if (!passage) return c.json({ error: 'invalid' }, 400);
    const userId = c.get('user').id;
    const { row, problem } = await checkPassage(userId, passage);
    if (problem) return c.json(problem.body, problem.status);

    const result = await db.transaction(async (tx) => {
      // Trava a nota: dois pedidos juntos não passam do limite.
      const [note] = await tx
        .update(notes)
        .set({ updatedAt: new Date() })
        .where(ownNote(userId, 'update', c.req.param('id')))
        .returning({ id: notes.id });
      if (!note) return 'not_found';
      const inNote = eq(notePassages.noteId, note.id);
      if ((await tx.$count(notePassages, inNote)) >= MAX_PASSAGES) {
        return 'too_many_passages';
      }
      await tx
        .insert(notePassages)
        .values({ noteId: note.id, ...row })
        .onConflictDoNothing();
      return null;
    });
    if (result)
      return c.json({ error: result }, result === 'not_found' ? 404 : 409);
    return c.body(null, 204);
  });

  app.delete('/:id/passages/:passageId', async (c) => {
    const mine = db
      .select({ id: notes.id })
      .from(notes)
      .where(ownNote(c.get('user').id, 'update', c.req.param('id')));
    const [deleted] = await db
      .delete(notePassages)
      .where(
        and(
          eq(notePassages.id, toUuid(c.req.param('passageId'))),
          inArray(notePassages.noteId, mine),
        ),
      )
      .returning({ id: notePassages.id });
    if (!deleted) return c.json({ error: 'not_found' }, 404);
    return c.body(null, 204);
  });

  return app;
}

const NOT_FOUND = { status: 404, body: { error: 'not_found' } } as const;

const ifReadable = (
  column: typeof notePassages.startBlockId | typeof notePassages.endBlockId,
) => sql<string | null>`case when ${sources.id} is not null then ${column} end`;

function readNewPassage(body: unknown): NewPassage | undefined {
  const passage = readPassage(body);
  const { id, sourceId } = (body ?? {}) as Record<string, unknown>;
  if (!passage || typeof id !== 'string' || typeof sourceId !== 'string') {
    return undefined;
  }
  if (toUuid(id) !== id.toLowerCase()) return undefined;
  return { ...passage, id: id.toLowerCase(), sourceId };
}
