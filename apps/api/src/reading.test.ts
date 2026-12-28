import { schema } from '@atlas/db';
import { createTestDb } from '@atlas/db/testing';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

import { readingRoutes } from './reading.ts';
import { sourceRoutes } from './sources.ts';

const { sources, users } = schema;

let db: Awaited<ReturnType<typeof createTestDb>>;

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
  return app.route('/', sourceRoutes(db, files)).route('/', readingRoutes(db));
}

const send = (who: string, method: string, path: string, body?: unknown) =>
  as(who).request(path, { method, body: JSON.stringify(body) });

async function read<T>(who: string, path: string) {
  return (await (await as(who).request(path)).json()) as T;
}

interface Reading {
  highlights: { id: string; quote: string }[];
  readSectionIds: string[];
  blockId: string | null;
}

let book: string;
let sections: string[];
let blocks: string[];

async function upload(text: string) {
  const body = new FormData();
  body.set('file', new File([text], 'Freud.txt'));
  const res = await as('ana').request('/', { method: 'POST', body });
  return ((await res.json()) as { id: string }).id;
}

const blockIds = async (id: string) =>
  (
    await read<{ sections: { blocks: { id: string }[] }[] }>('ana', `/${id}`)
  ).sections.flatMap((s) => s.blocks.map((b) => b.id));

beforeEach(async () => {
  await db.delete(sources);
  book = await upload(
    'Chapter 1\n\num dois três\n\nquatro\n\nChapter 2\n\nfim',
  );
  const { sections: rows } = await read<{ sections: { id: string }[] }>(
    'ana',
    `/${book}`,
  );
  sections = rows.map((s) => s.id);
  blocks = await blockIds(book);
});

const share = (visibility: 'shared' | 'private') =>
  db.update(sources).set({ visibility });
const reading = (who: string) => read<Reading>(who, `/${book}/reading`);

const passage = (change = {}) => ({
  startBlockId: blocks[1],
  startOffset: 3,
  endBlockId: blocks[1],
  endOffset: 7,
  quote: 'dois',
  ...change,
});
const highlight = (who: string, change = {}) =>
  send(who, 'POST', `/${book}/highlights`, passage(change));

it('um livro novo não tem leitura', async () => {
  expect(await reading('ana')).toEqual({
    highlights: [],
    readSectionIds: [],
    blockId: null,
  });
  expect(await read('ana', '/')).toMatchObject([{ progress: null }]);
});

it('guarda destaques e os devolve na ordem do texto', async () => {
  const across = {
    startOffset: 8,
    endBlockId: blocks[2],
    endOffset: 6,
    quote: 'três\nquatro',
  };
  expect((await highlight('ana', across)).status).toBe(201);
  expect((await highlight('ana')).status).toBe(201);
  const { highlights } = await reading('ana');
  expect(highlights.map((h) => h.quote)).toEqual(['dois', 'três\nquatro']);
});

it.each<[string, () => object, number]>([
  ['palavras diferentes do texto', () => ({ quote: 'treis' }), 409],
  ['trecho vazio', () => ({ endOffset: 3, quote: '' }), 409],
  ['fim além do parágrafo', () => ({ endOffset: 99, quote: 'dois três' }), 409],
  [
    'blocos na ordem inversa',
    () => ({ startBlockId: blocks[2], endBlockId: blocks[1] }),
    409,
  ],
  ['parágrafo que não existe', () => ({ endBlockId: 'x' }), 404],
  ['posição negativa', () => ({ startOffset: -1 }), 400],
  ['posição quebrada', () => ({ endOffset: 1.5 }), 400],
  ['trecho enorme', () => ({ quote: 'x'.repeat(10_001) }), 400],
])('recusa um destaque com %s', async (_, change, status) => {
  expect((await highlight('ana', change())).status).toBe(status);
  expect((await reading('ana')).highlights).toEqual([]);
});

it('recusa um parágrafo de outro livro', async () => {
  const [other] = await blockIds(await upload('outro'));
  const res = await highlight('ana', { startBlockId: other });
  expect(res.status).toBe(404);
  const move = { blockId: other };
  expect((await send('ana', 'PUT', `/${book}/position`, move)).status).toBe(
    404,
  );
});

it('marca e desmarca uma seção como lida', async () => {
  const mark = (value: unknown) =>
    send('ana', 'PUT', `/${book}/sections/${sections[0]}/read`, {
      read: value,
    });
  expect((await mark(true)).status).toBe(200);
  // Marcar de novo não é erro.
  expect((await mark(true)).status).toBe(200);
  expect((await reading('ana')).readSectionIds).toEqual([sections[0]]);
  await mark(false);
  expect((await reading('ana')).readSectionIds).toEqual([]);
  expect((await mark('sim')).status).toBe(400);
});

it('lembra onde a pessoa parou e mostra o progresso na biblioteca', async () => {
  const move = (blockId: unknown) =>
    send('ana', 'PUT', `/${book}/position`, { blockId });
  await move(blocks[1]);
  expect((await move(blocks[2])).status).toBe(204);
  expect((await reading('ana')).blockId).toBe(blocks[2]);
  // Cinco blocos, do 0 ao 4: o do meio é metade do livro.
  expect(await read('ana', '/')).toMatchObject([{ progress: 0.5 }]);
  expect((await move(7)).status).toBe(400);
});

it('num livro privado, outra pessoa não lê nem escreve nada', async () => {
  const section = `/${book}/sections/${sections[0]}/read`;
  const answers = await Promise.all([
    as('bia').request(`/${book}/reading`),
    highlight('bia'),
    send('bia', 'PUT', section, { read: true }),
    send('bia', 'PUT', `/${book}/position`, { blockId: blocks[0] }),
  ]);
  expect(answers.map((res) => res.status)).toEqual([404, 404, 404, 404]);
});

it('num livro compartilhado, cada pessoa tem a própria leitura', async () => {
  await share('shared');
  const res = await highlight('ana');
  const { id } = (await res.json()) as { id: string };
  await send('ana', 'PUT', `/${book}/position`, { blockId: blocks[4] });
  const section = `/${book}/sections/${sections[0]}/read`;
  await send('ana', 'PUT', section, { read: true });

  expect(await reading('bia')).toEqual({
    highlights: [],
    readSectionIds: [],
    blockId: null,
  });
  // Desmarcar a própria leitura não mexe na da outra pessoa.
  await send('bia', 'PUT', section, { read: false });
  expect((await reading('ana')).readSectionIds).toEqual([sections[0]]);
  expect(await read('bia', '/')).toMatchObject([{ progress: null }]);
  const path = `/${book}/highlights/${id}`;
  expect((await send('bia', 'DELETE', path)).status).toBe(404);
  expect((await reading('ana')).highlights).toHaveLength(1);

  // A convidada também destaca. O destaque some com o livro e volta com ele.
  expect((await highlight('bia')).status).toBe(201);
  await share('private');
  expect((await as('bia').request(`/${book}/reading`)).status).toBe(404);
  await share('shared');
  expect((await reading('bia')).highlights).toHaveLength(1);

  expect((await send('ana', 'DELETE', path)).status).toBe(204);
  expect((await reading('ana')).highlights).toEqual([]);
});
