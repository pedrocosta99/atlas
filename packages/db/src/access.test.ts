import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';

import { accessFor } from './access.ts';
import {
  blocks,
  highlights,
  readingPositions,
  sectionReads,
  sections,
  sources,
  users,
} from './schema.ts';
import { createTestDb } from './testing.ts';

type TestDb = Awaited<ReturnType<typeof createTestDb>>;
let db: TestDb;

/** Um livro com um capítulo e dois parágrafos. */
async function addBook(ownerId: string, title: string) {
  const [source] = await db
    .insert(sources)
    .values({ ownerId, title, format: 'text', fileKey: title })
    .returning();
  const sourceId = source!.id;
  const [section] = await db
    .insert(sections)
    .values({ sourceId, position: 0 })
    .returning();
  const sectionId = section!.id;
  const [first, second] = await db
    .insert(blocks)
    .values([
      { sourceId, sectionId, position: 0, text: `${title}, um`, page: 'xii' },
      { sourceId, sectionId, position: 1, text: `${title}, dois` },
    ])
    .returning();
  return { sourceId, sectionId, first: first!.id, second: second!.id };
}
type Book = Awaited<ReturnType<typeof addBook>>;

const highlight = (userId: string, book: Book) => ({
  userId,
  sourceId: book.sourceId,
  startBlockId: book.first,
  startOffset: 0,
  endBlockId: book.first,
  endOffset: 4,
  quote: 'Anas',
});

let secret: Book;
let shared: Book;

beforeAll(async () => {
  db = await createTestDb();
  await db.insert(users).values([
    { id: 'ana', name: 'Ana', email: 'ana@example.com' },
    { id: 'bia', name: 'Bia', email: 'bia@example.com' },
  ]);
  secret = await addBook('ana', 'privado');
  shared = await addBook('ana', 'compartilhado');
  await db
    .update(sources)
    .set({ visibility: 'shared' })
    .where(eq(sources.id, shared.sourceId));

  const { sourceId, sectionId, first } = shared;
  await db.insert(highlights).values(highlight('ana', shared));
  await db.insert(sectionReads).values({ userId: 'ana', sourceId, sectionId });
  await db
    .insert(readingPositions)
    .values({ userId: 'ana', sourceId, blockId: first });
});

describe('quem vê o quê', () => {
  const titles = async (userId: string) => {
    const rows = await db
      .select()
      .from(sources)
      .where(accessFor(db, userId).allowed('read', 'Source'));
    return rows.map((row) => row.title).sort();
  };

  it('um livro nasce privado', async () => {
    const [row] = await db
      .select()
      .from(sources)
      .where(eq(sources.id, secret.sourceId));
    expect(row).toMatchObject({ visibility: 'private' });
  });

  it('a dona vê os dois livros; a convidada, só o compartilhado', async () => {
    expect(await titles('ana')).toEqual(['compartilhado', 'privado']);
    expect(await titles('bia')).toEqual(['compartilhado']);
  });

  it('capítulos e parágrafos seguem a permissão do livro', async () => {
    const access = accessFor(db, 'bia');
    const seenSections = await db
      .select()
      .from(sections)
      .where(access.readableSections());
    const seenBlocks = await db
      .select()
      .from(blocks)
      .where(access.readableBlocks());
    expect(seenSections.map((s) => s.sourceId)).toEqual([shared.sourceId]);
    expect(new Set(seenBlocks.map((b) => b.sourceId))).toEqual(
      new Set([shared.sourceId]),
    );
  });

  it('compartilhar um texto não compartilha a leitura', async () => {
    const seen = (userId: string) => {
      const { allowed } = accessFor(db, userId);
      return Promise.all([
        db.$count(highlights, allowed('read', 'Highlight')),
        db.$count(sectionReads, allowed('read', 'SectionRead')),
        db.$count(readingPositions, allowed('read', 'ReadingPosition')),
      ]);
    };
    expect(await seen('ana')).toEqual([1, 1, 1]);
    expect(await seen('bia')).toEqual([0, 0, 0]);
  });

  it('o destaque da convidada some com o livro privado e volta com ele', async () => {
    const book = await addBook('ana', 'emprestado');
    await db.insert(highlights).values(highlight('bia', book));
    const seen = async (visibility: 'private' | 'shared') => {
      await db
        .update(sources)
        .set({ visibility })
        .where(eq(sources.id, book.sourceId));
      return db.$count(highlights, accessFor(db, 'bia').readableHighlights());
    };
    expect(await seen('shared')).toBe(1);
    expect(await seen('private')).toBe(0);
    expect(await seen('shared')).toBe(1);
    await db.delete(sources).where(eq(sources.id, book.sourceId));
  });

  it.each(['update', 'delete'] as const)(
    'a convidada não pode fazer %s no livro compartilhado',
    async (action) => {
      const count = (userId: string) =>
        db.$count(
          sources,
          and(
            eq(sources.id, shared.sourceId),
            accessFor(db, userId).allowed(action, 'Source'),
          ),
        );
      expect(await count('bia')).toBe(0);
      expect(await count('ana')).toBe(1);
    },
  );
});

describe('endereço de um trecho', () => {
  const save = (change: Partial<typeof highlights.$inferInsert>) =>
    db.insert(highlights).values({ ...highlight('ana', shared), ...change });

  it('aceita um trecho que atravessa parágrafos', async () => {
    // O fim vem antes do começo em caracteres, mas em outro parágrafo.
    await save({ startOffset: 9, endBlockId: shared.second, endOffset: 2 });
  });

  it.each([
    ['parágrafo de outro livro', () => ({ endBlockId: secret.first })],
    ['trecho vazio', () => ({ startOffset: 4 })],
    ['começo negativo', () => ({ startOffset: -1 })],
    ['cópia das palavras vazia', () => ({ quote: '' })],
  ])('o banco recusa: %s', async (_, change) => {
    await expect(save(change())).rejects.toThrow();
  });
});

it('apagar um livro apaga o texto e a leitura dele', async () => {
  const book = await addBook('bia', 'descartado');
  await db.insert(highlights).values(highlight('bia', book));
  await db.delete(sources).where(eq(sources.id, book.sourceId));
  expect(
    await Promise.all([
      db.$count(blocks, eq(blocks.sourceId, book.sourceId)),
      db.$count(highlights, eq(highlights.sourceId, book.sourceId)),
    ]),
  ).toEqual([0, 0]);
});
