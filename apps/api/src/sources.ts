import { randomUUID } from 'node:crypto';

import { accessFor, type Db, schema } from '@atlas/db';
import {
  type ExtractedText,
  extractText,
  type TextFormat,
  UnreadableFileError,
} from '@atlas/rag';
import { and, asc, desc, eq, gt, gte, lt, lte, min } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import type { FileStore } from './files.ts';

const { sources, sections, blocks } = schema;

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_FIELD_LENGTH = 500;
// O Postgres aceita até 65.535 valores por comando, e cada bloco usa 6.
const ROWS_PER_INSERT = 5000;
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Rotas da biblioteca. Quem monta garante que `user` já está logado. */
export function sourceRoutes(db: Db, files: FileStore) {
  const app = new Hono<{ Variables: { user: { id: string } } }>();

  const publicFields = {
    id: sources.id,
    title: sources.title,
    author: sources.author,
    language: sources.language,
    format: sources.format,
    status: sources.status,
    visibility: sources.visibility,
    createdAt: sources.createdAt,
  };

  app.get('/', async (c) => {
    const userId = c.get('user').id;
    const rows = await db
      .select({ ...publicFields, ownerId: sources.ownerId })
      .from(sources)
      .where(accessFor(db, userId).allowed('read', 'Source'))
      .orderBy(desc(sources.createdAt));
    return c.json(
      rows.map(({ ownerId, ...source }) => ({
        ...source,
        mine: ownerId === userId,
      })),
    );
  });

  app.post(
    '/',
    bodyLimit({
      maxSize: MAX_FILE_BYTES,
      onError: (c) => c.json({ error: 'too_large' }, 413),
    }),
    async (c) => {
      const { file } = await c.req.parseBody();
      if (!(file instanceof File)) return c.json({ error: 'no_file' }, 400);
      const format = formatOf(file.name);
      if (!format) return c.json({ error: 'unsupported_format' }, 415);

      const bytes = new Uint8Array(await file.arrayBuffer());
      let text: ExtractedText;
      try {
        text = extractText(bytes, format);
      } catch (error) {
        if (!(error instanceof UnreadableFileError)) throw error;
        return c.json({ error: error.reason }, 422);
      }

      const fileKey = `sources/${randomUUID()}`;
      await files.save(fileKey, bytes);
      try {
        const source = await insertSource({
          ownerId: c.get('user').id,
          title: (text.title ?? file.name.replace(/\.\w+$/, '')).slice(
            0,
            MAX_FIELD_LENGTH,
          ),
          author: text.author?.slice(0, MAX_FIELD_LENGTH) ?? null,
          language: canonicalLanguage(text.language),
          format,
          fileKey,
          text,
        });
        return c.json({ ...source, mine: true }, 201);
      } catch (error) {
        // Sem o livro no banco, o arquivo ficaria perdido no bucket.
        await files.delete(fileKey);
        throw error;
      }
    },
  );

  /** O livro inteiro: até os maiores cabem numa resposta de poucos MB, comprimida. */
  app.get('/:id', async (c) => {
    const userId = c.get('user').id;
    const access = accessFor(db, userId);
    const sourceId = toUuid(c.req.param('id'));
    const [source] = await db
      .select({ ...publicFields, ownerId: sources.ownerId })
      .from(sources)
      .where(and(eq(sources.id, sourceId), access.allowed('read', 'Source')));
    if (!source) return c.json({ error: 'not_found' }, 404);

    const [sectionRows, blockRows] = await Promise.all([
      db
        .select({
          id: sections.id,
          title: sections.title,
          level: sections.level,
          byAuthor: sections.byAuthor,
        })
        .from(sections)
        .where(and(eq(sections.sourceId, sourceId), access.readableSections()))
        .orderBy(asc(sections.position)),
      db
        .select({
          sectionId: blocks.sectionId,
          id: blocks.id,
          kind: blocks.kind,
          text: blocks.text,
          page: blocks.page,
        })
        .from(blocks)
        .where(and(eq(blocks.sourceId, sourceId), access.readableBlocks()))
        .orderBy(asc(blocks.position)),
    ]);
    const bySection = Map.groupBy(blockRows, (block) => block.sectionId);
    const { ownerId, ...fields } = source;
    return c.json({
      ...fields,
      mine: ownerId === userId,
      sections: sectionRows.map((section) => ({
        ...section,
        blocks: (bySection.get(section.id) ?? []).map(
          ({ id, kind, text, page }) => ({ id, kind, text, page }),
        ),
      })),
    });
  });

  /** Diz se o autor escreveu uma seção. Vale também para as subseções dela. */
  app.patch('/:id/sections/:sectionId', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const byAuthor = (body as { byAuthor?: unknown } | null)?.byAuthor;
    if (typeof byAuthor !== 'boolean') return c.json({ error: 'invalid' }, 400);

    const [section] = await db
      .select({
        sourceId: sections.sourceId,
        position: sections.position,
        level: sections.level,
      })
      .from(sections)
      .innerJoin(sources, eq(sources.id, sections.sourceId))
      .where(
        and(
          eq(sections.id, toUuid(c.req.param('sectionId'))),
          ownSource(c.get('user').id, c.req.param('id'), 'update'),
        ),
      );
    if (!section) return c.json({ error: 'not_found' }, 404);

    const inSource = eq(sections.sourceId, section.sourceId);
    // A próxima seção do mesmo nível, ou acima, é onde as subseções acabam.
    const [next] = await db
      .select({ position: min(sections.position) })
      .from(sections)
      .where(
        and(
          inSource,
          gt(sections.position, section.position),
          lte(sections.level, section.level),
        ),
      );
    const changed = await db
      .update(sections)
      .set({ byAuthor })
      .where(
        and(
          inSource,
          gte(sections.position, section.position),
          next?.position == null
            ? undefined
            : lt(sections.position, next.position),
        ),
      )
      .returning({ id: sections.id });
    return c.json({ byAuthor, sectionIds: changed.map(({ id }) => id) });
  });

  /** A pessoa corrige o que o arquivo informou errado. */
  app.patch('/:id', async (c) => {
    const changes = readChanges(await c.req.json().catch(() => null));
    if (!changes) return c.json({ error: 'invalid' }, 400);
    const [source] = await db
      .update(sources)
      .set({ ...changes, updatedAt: new Date() })
      .where(ownSource(c.get('user').id, c.req.param('id'), 'update'))
      .returning(publicFields);
    if (!source) return c.json({ error: 'not_found' }, 404);
    return c.json({ ...source, mine: true });
  });

  app.delete('/:id', async (c) => {
    const [source] = await db
      .delete(sources)
      .where(ownSource(c.get('user').id, c.req.param('id'), 'delete'))
      .returning({ fileKey: sources.fileKey });
    if (!source) return c.json({ error: 'not_found' }, 404);
    await files.delete(source.fileKey);
    return c.body(null, 204);
  });

  /** "Não é seu" e "não existe" dão a mesma resposta, para não revelar livros privados. */
  function ownSource(userId: string, id: string, action: 'update' | 'delete') {
    return and(
      eq(sources.id, toUuid(id)),
      accessFor(db, userId).allowed(action, 'Source'),
    );
  }

  /** Grava o livro inteiro ou nada. */
  function insertSource({
    text,
    ...values
  }: Omit<typeof sources.$inferInsert, 'id'> & { text: ExtractedText }) {
    const sourceId = randomUUID();
    const sectionRows = text.sections.map((section, position) => ({
      id: randomUUID(),
      sourceId,
      position,
      level: section.level,
      title: section.title,
      byAuthor: section.byAuthor,
    }));
    const blockRows = text.sections
      .flatMap((section, i) =>
        section.blocks.map((block) => ({
          ...block,
          sourceId,
          sectionId: sectionRows[i]!.id,
        })),
      )
      .map((block, position) => ({ ...block, position }));

    return db.transaction(async (tx) => {
      const [source] = await tx
        .insert(sources)
        .values({ ...values, id: sourceId, status: 'ready' })
        .returning(publicFields);
      for (const rows of chunks(sectionRows)) {
        await tx.insert(sections).values(rows);
      }
      for (const rows of chunks(blockRows))
        await tx.insert(blocks).values(rows);
      return source!;
    });
  }

  return app;
}

/** O Postgres daria erro ao comparar um uuid com outro texto. */
const toUuid = (id: string) =>
  UUID.test(id) ? id : '00000000-0000-0000-0000-000000000000';

function formatOf(name: string): TextFormat | undefined {
  if (/\.epub$/i.test(name)) return 'epub';
  if (/\.txt$/i.test(name)) return 'text';
  return undefined;
}

function* chunks<T>(rows: T[]) {
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    yield rows.slice(i, i + ROWS_PER_INSERT);
  }
}

/** "EN-us" vira "en-US"; o que não é código de língua vira nulo. */
function canonicalLanguage(value: string | null): string | null {
  try {
    return (value && Intl.getCanonicalLocales(value)[0]) || null;
  } catch {
    return null;
  }
}

interface Changes {
  title?: string;
  author?: string | null;
  language?: string | null;
}

/** Aceita só os três campos conhecidos. Devolve `undefined` se algum valor não servir. */
function readChanges(body: unknown): Changes | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const changes: Changes = {};
  for (const [name, value] of Object.entries(body)) {
    if (typeof value !== 'string' || value.length > MAX_FIELD_LENGTH) {
      return undefined;
    }
    const text = value.trim();
    if (name === 'title' && text) changes.title = text;
    else if (name === 'author') changes.author = text || null;
    else if (name === 'language') {
      changes.language = canonicalLanguage(text);
      if (text && !changes.language) return undefined;
    } else return undefined;
  }
  return Object.keys(changes).length > 0 ? changes : undefined;
}
