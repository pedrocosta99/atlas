import { randomUUID } from 'node:crypto';

import { schema } from '@atlas/db';
import { createTestDb } from '@atlas/db/testing';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

import { noteRoutes } from './notes.ts';
import { sourceRoutes } from './sources.ts';

const { blocks, notePassages, notes, sources, users } = schema;

let db: Awaited<ReturnType<typeof createTestDb>>;
let book: string;
let ids: string[];

beforeAll(async () => {
  db = await createTestDb();
  await db.insert(users).values([
    { id: 'ana', name: 'Ana', email: 'ana@example.com' },
    { id: 'bia', name: 'Bia', email: 'bia@example.com' },
  ]);
});
afterAll(() => db.$client.close());

function as(id: string) {
  const files = {
    save: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  };
  const app = new Hono<{ Variables: { user: { id: string } } }>();
  app.use(async (c, next) => {
    c.set('user', { id });
    await next();
  });
  return app.route('/', sourceRoutes(db, files)).route('/', noteRoutes(db));
}

beforeEach(async () => {
  await db.delete(notes);
  await db.delete(sources);
  const body = new FormData();
  body.set('file', new File(['um dois três\n\nquatro'], 'Freud.txt'));
  const res = await as('ana').request('/', { method: 'POST', body });
  book = ((await res.json()) as { id: string }).id;
  const rows = await db.select().from(blocks).orderBy(blocks.position);
  ids = rows.map((row) => row.id);
});

const passage = (change = {}) => ({
  startBlockId: ids[0],
  startOffset: 3,
  endBlockId: ids[0],
  endOffset: 7,
  quote: 'dois',
  ...change,
});
const status = async (
  who: string,
  method: string,
  url: string,
  body?: object,
) =>
  (
    await as(who).request(url, {
      method,
      ...(body && { body: JSON.stringify(body) }),
    })
  ).status;
const write = (who: string, id: string, body: object) =>
  status(who, 'PUT', `/${book}/notes/${id}`, body);
const list = async (who: string) =>
  (await (await as(who).request(`/${book}/notes`)).json()) as {
    id: string;
    text: string;
    passage: { quote: string } | null;
  }[];
const share = (visibility: 'shared' | 'private') =>
  db.update(sources).set({ visibility });

it('salva enquanto a pessoa escreve, sem repetir a nota, na ordem do livro', async () => {
  const [free, last, first] = [randomUUID(), randomUUID(), randomUUID()];
  expect(await write('ana', free, { text: 'livre' })).toBe(201);
  const four = passage({
    startBlockId: ids[1],
    startOffset: 0,
    endBlockId: ids[1],
    endOffset: 6,
    quote: 'quatro',
  });
  await write('ana', last, { text: 'depois', passage: four });
  await write('ana', first, { text: 'a', passage: passage() });
  expect(await write('ana', first, { text: 'antes' })).toBe(204);
  expect(await list('ana')).toMatchObject([
    { id: first, text: 'antes', passage: { quote: 'dois' } },
    { id: last, text: 'depois', passage: { quote: 'quatro' } },
    { id: free, text: 'livre', passage: null },
  ]);

  const url = `/${book}/notes/${first}`;
  expect(await status('ana', 'DELETE', url)).toBe(204);
  expect(await status('ana', 'DELETE', url)).toBe(404);
  expect(await list('ana')).toHaveLength(2);
});

it('dois pedidos ao mesmo tempo criam uma nota só', async () => {
  const id = randomUUID();
  const body = { text: 'a', passage: passage() };
  const both = await Promise.all([
    write('ana', id, body),
    write('ana', id, body),
  ]);
  expect(both.sort()).toEqual([201, 204]);
  expect(await db.$count(notePassages)).toBe(1);
});

it('recusa uma nota vazia, enorme ou com um trecho que não existe', async () => {
  const id = randomUUID();
  for (const [body, expected] of [
    [{ text: '  ' }, 400],
    [{ text: 'a'.repeat(20_001) }, 400],
    [{ text: 1 }, 400],
    [{ text: 'a', passage: { quote: 'dois' } }, 400],
    [{ text: 'a', passage: passage({ quote: 'nove' }) }, 409],
    [{ text: 'a', passage: passage({ endBlockId: randomUUID() }) }, 404],
  ] as const) {
    expect(await write('ana', id, body)).toBe(expected);
  }
  expect(await write('ana', 'x', { text: 'a' })).toBe(400);
  expect(await db.$count(notes)).toBe(0);
});

it('a nota é só de quem escreveu, mesmo num livro compartilhado', async () => {
  const id = randomUUID();
  await write('ana', id, { text: 'da Ana' });
  expect(await write('bia', randomUUID(), { text: 'b' })).toBe(404);
  await share('shared');
  expect(await list('bia')).toEqual([]);
  expect(await write('bia', id, { text: 'trocada' })).toBe(404);
  expect(await status('bia', 'DELETE', `/${book}/notes/${id}`)).toBe(404);
  expect(await list('ana')).toMatchObject([{ text: 'da Ana' }]);
});

it('apagar o livro mantém as notas, com as palavras do trecho', async () => {
  await share('shared');
  await write('ana', randomUUID(), { text: 'da Ana', passage: passage() });
  await write('bia', randomUUID(), { text: 'da Bia', passage: passage() });
  expect(await status('ana', 'DELETE', `/${book}`)).toBe(204);
  expect(await db.select().from(notes).orderBy(notes.userId)).toMatchObject([
    { text: 'da Ana', sourceId: null, sourceTitle: 'Freud' },
    { text: 'da Bia', sourceId: null, sourceTitle: 'Freud' },
  ]);
  expect(await db.select().from(notePassages)).toMatchObject(
    Array(2).fill({ quote: 'dois', sourceId: null, startBlockId: null }),
  );
});

it('as palavras de um livro que deixou de ser compartilhado não ficam com os outros', async () => {
  await share('shared');
  await write('ana', randomUUID(), { text: 'da Ana', passage: passage() });
  await write('bia', randomUUID(), { text: 'da Bia', passage: passage() });
  await share('private');
  expect((await as('bia').request(`/${book}/notes`)).status).toBe(404);
  expect(await status('bia', 'DELETE', `/${book}`)).toBe(404);
  expect(await status('ana', 'DELETE', `/${book}`)).toBe(204);
  const rows = await db
    .select({ text: notes.text, quote: notePassages.quote })
    .from(notes)
    .innerJoin(notePassages, eq(notePassages.noteId, notes.id))
    .orderBy(notes.userId);
  expect(rows).toEqual([
    { text: 'da Ana', quote: 'dois' },
    { text: 'da Bia', quote: '' },
  ]);
});
