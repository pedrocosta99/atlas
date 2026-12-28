import { modelInfo } from '@atlas/ai';
import { fakeModel } from '@atlas/ai/testing';
import { schema } from '@atlas/db';
import { createTestDb } from '@atlas/db/testing';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { type Ai, bookMapRoutes } from './book-map.ts';
import { sourceRoutes } from './sources.ts';

const { aiUsage, bookMaps, sections, sources, users } = schema;

const QUOTE = 'o sonho realiza um desejo';
const LONG = `Aqui ${QUOTE}, diz o autor. `.padEnd(600, 'texto ');
const POINT = {
  kind: 'claim' as const,
  term: '',
  text: 'Dreams fulfil wishes.',
  paragraph: 2,
  quote: QUOTE,
};
const FALSE_POINT = { ...POINT, quote: 'palavras que ninguém escreveu' };

let db: Awaited<ReturnType<typeof createTestDb>>;
let book: string;
let chapters: string[];

const aiWith = (
  reply: Parameters<typeof fakeModel>[0],
  { monthlyLimitUsd = 3, wait = Promise.resolve() } = {},
) => ({
  id: 'claude-sonnet-5-6',
  info: modelInfo('claude-sonnet-5-6'),
  model: fakeModel(reply, { wait }),
  monthlyLimitUsd,
});

function as(id: string, ai?: Ai) {
  const files = {
    save: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  };
  const app = new Hono<{ Variables: { user: { id: string } } }>();
  app.use(async (c, next) => {
    c.set('user', { id });
    await next();
  });
  return app
    .route('/', sourceRoutes(db, files))
    .route('/', bookMapRoutes(db, ai));
}

const path = (chapter = 0) => `/${book}/sections/${chapters[chapter]}/map`;
const make = (who: string, ai?: Ai, chapter = 0) =>
  as(who, ai).request(path(chapter), { method: 'POST' });

interface State {
  map: { dropped: number; points: { quote: string; blockId: string }[] } | null;
  offer: { model: string; costUsd: number } | null;
  obstacle: string | null;
}
const see = async (who: string, ai?: Ai, chapter = 0) =>
  (await (await as(who, ai).request(path(chapter))).json()) as State;

beforeAll(async () => {
  db = await createTestDb();
  await db.insert(users).values([
    { id: 'ana', name: 'Ana', email: 'ana@example.com' },
    { id: 'bia', name: 'Bia', email: 'bia@example.com' },
  ]);
});
afterAll(() => db.$client.close());

beforeEach(async () => {
  vi.spyOn(console, 'error').mockReturnValue();
  await db.delete(sources);
  await db.delete(aiUsage);
  const body = new FormData();
  const text = `Chapter 1\n\n${LONG}\n\nChapter 2\n\ncurto`;
  body.set('file', new File([text], 'Freud.txt'));
  const res = await as('ana').request('/', { method: 'POST', body });
  book = ((await res.json()) as { id: string }).id;
  const rows = await db
    .select({ id: sections.id })
    .from(sections)
    .orderBy(sections.position);
  chapters = rows.map(({ id }) => id);
});

it('faz o mapa, guarda só o que confere e registra o gasto', async () => {
  const ai = aiWith({ points: [POINT, FALSE_POINT] });
  expect(await see('ana', ai)).toMatchObject({
    map: null,
    offer: { model: 'Claude Sonnet 5.6' },
    obstacle: null,
  });
  expect((await make('ana', ai)).status).toBe(201);
  const { map } = await see('ana', ai);
  const listed = await as('ana').request(`/${book}/maps`);
  expect(await listed.json()).toEqual([chapters[0]]);
  expect(map).toMatchObject({ dropped: 1, points: [{ quote: QUOTE }] });
  // 1000 tokens a US$ 2 e 500 a US$ 10 por milhão.
  expect(await db.select().from(aiUsage)).toMatchObject([
    { userId: 'ana', costMicros: 7000, inputTokens: 1000, outputTokens: 500 },
  ]);
});

it('refazer troca o mapa, e apagar não devolve o gasto', async () => {
  const ai = aiWith({ points: [POINT] });
  await make('ana', ai);
  await make('ana', ai);
  expect(await db.$count(bookMaps)).toBe(1);
  const remove = () => as('ana').request(path(), { method: 'DELETE' });
  expect((await remove()).status).toBe(204);
  expect((await remove()).status).toBe(404);
  expect((await see('ana', ai)).map).toBeNull();
  expect(await db.$count(aiUsage)).toBe(2);
});

it('o mapa é de cada pessoa e some se o livro deixa de ser compartilhado', async () => {
  const ai = aiWith({ points: [POINT] });
  await make('ana', ai);
  expect((await make('bia', ai)).status).toBe(404);
  expect((await as('bia', ai).request(path())).status).toBe(404);
  expect(ai.model.doGenerateCalls).toHaveLength(1);

  await db.update(sources).set({ visibility: 'shared' });
  expect((await see('bia', ai)).map).toBeNull();
  const listed = await as('bia').request(`/${book}/maps`);
  expect(await listed.json()).toEqual([]);
  const remove = await as('bia').request(path(), { method: 'DELETE' });
  expect(remove.status).toBe(404);
  expect((await make('bia', ai)).status).toBe(201);
  expect(await db.$count(bookMaps)).toBe(2);

  await db.update(sources).set({ visibility: 'private' });
  expect((await as('bia', ai).request(path())).status).toBe(404);
});

it('o teto vale por pessoa e segura pedidos ao mesmo tempo', async () => {
  // Um pedido separa uns US$ 0,17 e gasta menos de um centavo.
  let open = () => {};
  const wait = new Promise<void>((resolve) => (open = resolve));
  const ai = aiWith({ points: [POINT] }, { monthlyLimitUsd: 0.2, wait });
  const statuses: number[] = [];
  const requests = [make('ana', ai), make('ana', ai), make('ana', ai)].map(
    async (request) => statuses.push((await request).status),
  );
  // O primeiro ainda espera o modelo, e os outros já não têm saldo.
  await vi.waitFor(() => expect(statuses).toEqual([429, 429]));
  open();
  await Promise.all(requests);
  expect(statuses).toEqual([429, 429, 201]);

  await db
    .insert(aiUsage)
    .values({ userId: 'ana', model: 'x', costMicros: 1e5 });
  expect(await see('ana', ai)).toMatchObject({
    offer: null,
    obstacle: 'limit_reached',
  });
  expect((await make('ana', ai)).status).toBe(429);
  await db.update(sources).set({ visibility: 'shared' });
  expect((await make('bia', ai)).status).toBe(201);
});

it('o gasto do mês passado não conta', async () => {
  const ai = aiWith({ points: [POINT] });
  const createdAt = new Date(Date.now() - 32 * 24 * 3600 * 1000);
  await db
    .insert(aiUsage)
    .values({ userId: 'ana', model: 'x', costMicros: 3e6, createdAt });
  expect((await make('ana', ai)).status).toBe(201);
});

it('se o modelo falha, mantém o mapa antigo e o gasto certo', async () => {
  await make('ana', aiWith({ points: [POINT] }));
  await db.delete(aiUsage);

  const failed = await make('ana', aiWith({ points: [FALSE_POINT] }));
  expect(failed.status).toBe(502);
  expect((await see('ana')).map?.points).toHaveLength(1);
  expect(await db.select().from(aiUsage)).toMatchObject([{ costMicros: 7000 }]);

  // A conexão caiu: não se sabe o que foi cobrado, então conta o máximo.
  await make('ana', aiWith(new Error(LONG)));
  const [, unknown] = await db
    .select()
    .from(aiUsage)
    .orderBy(aiUsage.createdAt);
  expect(unknown?.costMicros).toBeGreaterThan(100_000);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
    QUOTE,
  );
});

it('diz por que um capítulo não pode ter mapa, sem chamar o modelo', async () => {
  const ai = aiWith({ points: [POINT] });
  expect((await see('ana')).obstacle).toBe('not_configured');
  expect((await make('ana')).status).toBe(409);
  expect((await see('ana', ai, 1)).obstacle).toBe('too_short');
  expect((await make('ana', ai, 1)).status).toBe(409);
  await db.update(sections).set({ byAuthor: false });
  expect((await see('ana', ai)).obstacle).toBe('not_by_author');
  expect((await make('ana', ai)).status).toBe(409);
  expect(ai.model.doGenerateCalls).toHaveLength(0);
});

it('endereços que não existem dão 404', async () => {
  const ai = aiWith({ points: [POINT] });
  for (const url of [
    `/${book}/sections/x/map`,
    `/x/sections/${chapters[0]}/map`,
  ]) {
    expect((await as('ana', ai).request(url)).status).toBe(404);
  }
});
