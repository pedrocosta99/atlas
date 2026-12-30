import { modelInfo } from '@atlas/ai';
import { fakeModel } from '@atlas/ai/testing';
import { schema } from '@atlas/db';
import { createTestDb } from '@atlas/db/testing';
import { eq, like } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { type Ai, bookMapRoutes } from './book-map.ts';
import { sourceRoutes } from './sources.ts';

const { aiUsage, bookMaps, mapRunPoints, mapRuns, sections, sources, users } =
  schema;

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

interface MapPoint {
  id: string;
  kind: string;
  term: string;
  text: string;
  quote: string;
  blockId: string;
  yours: boolean;
  ai: { text: string; rating: string | null; comment: string } | null;
}
interface State {
  map: {
    dropped: number;
    points: MapPoint[];
    review: { rating: string | null; missing: string } | null;
  } | null;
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

const send = (who: string, method: string, url: string, body?: unknown) =>
  as(who).request(url, { method, body: JSON.stringify(body) });

/** O trecho que a pessoa selecionaria na tela, com um ponto dela. */
async function myPoint(quote = 'diz o autor') {
  const [block] = await db
    .select()
    .from(schema.blocks)
    .where(like(schema.blocks.text, `%${quote}%`));
  const startOffset = block!.text.indexOf(quote);
  return {
    kind: 'objection',
    text: '  My own point. ',
    blockId: block!.id,
    startOffset,
    endOffset: startOffset + quote.length,
    quote,
  };
}

it('a pessoa corrige, escreve e apaga pontos', async () => {
  const ai = aiWith({ points: [POINT] });
  await make('ana', ai);
  const [made] = (await see('ana')).map!.points;
  expect(made?.yours).toBe(false);
  const url = `/${book}/map-points/${made!.id}`;

  const concept = { kind: 'concept', term: ' Wunsch ', text: 'A wish.' };
  expect((await send('ana', 'PATCH', url, concept)).status).toBe(200);
  const added = await send('ana', 'POST', `${path()}/points`, await myPoint());
  expect(added.status).toBe(201);
  const { points } = (await see('ana')).map!;
  // A tela separa os pontos por tipo.
  points.sort((a, b) => a.kind.localeCompare(b.kind));
  expect(points).toMatchObject([
    { ...concept, term: 'Wunsch', quote: QUOTE, yours: true },
    { kind: 'objection', text: 'My own point.', term: '', yours: true },
  ]);

  expect((await send('ana', 'DELETE', url)).status).toBe(204);
  expect((await send('ana', 'DELETE', url)).status).toBe(404);
  expect((await see('ana')).map?.points).toHaveLength(1);
});

it('um ponto novo entra na ordem do livro', async () => {
  const argument = { ...POINT, kind: 'argument' as const };
  const points = [
    { ...argument, text: 'First.' },
    { ...argument, text: 'Third.', quote: 'texto texto texto' },
  ];
  await make('ana', aiWith({ points }));
  // O último trecho entra primeiro, para a ordem não depender de quando foi escrito.
  for (const [quote, text] of [
    ['o autor.', 'Second, b.'],
    ['diz o', 'Second, a.'],
  ] as const) {
    const mine = { ...(await myPoint(quote)), kind: 'argument', text };
    const res = await send('ana', 'POST', `${path()}/points`, mine);
    expect(res.status).toBe(201);
  }
  const map = (await see('ana')).map!;
  expect(map.points.map(({ text }) => text)).toEqual([
    'First.',
    'Second, a.',
    'Second, b.',
    'Third.',
  ]);
});

it('refazer o mapa mantém o que a pessoa escreveu ou corrigiu', async () => {
  const other = { ...POINT, kind: 'argument' as const, text: 'An argument.' };
  const ai = aiWith({ points: [POINT, other] });
  await make('ana', ai);
  const [claim] = (await see('ana')).map!.points;
  await send('ana', 'PATCH', `/${book}/map-points/${claim!.id}`, {
    kind: 'claim',
    text: 'My claim.',
  });
  await send('ana', 'POST', `${path()}/points`, await myPoint());

  await make('ana', aiWith({ points: [{ ...POINT, text: 'New claim.' }] }));
  const { points } = (await see('ana')).map!;
  expect(points.map(({ text }) => text).sort()).toEqual([
    'My claim.',
    'My own point.',
    'New claim.',
  ]);
});

it('um ponto só entra com um trecho que está mesmo no capítulo', async () => {
  const url = `${path()}/points`;
  const point = await myPoint();
  expect((await send('ana', 'POST', url, point)).status).toBe(404);
  await make('ana', aiWith({ points: [POINT] }));

  for (const [change, status] of [
    [{ quote: 'diz o leitor' }, 409],
    [{ endOffset: 1e6 }, 409],
    [await myPoint('curto'), 404],
    [{ blockId: 'x' }, 404],
    [{ startOffset: -1 }, 400],
    [{ endOffset: point.startOffset, quote: '' }, 400],
    [{ text: ' ' }, 400],
    [{ text: 'a'.repeat(2001) }, 400],
    [{ kind: 'concept' }, 400],
    [{ kind: 'opinion' }, 400],
  ] as const) {
    const res = await send('ana', 'POST', url, { ...point, ...change });
    expect(res.status, JSON.stringify(change).slice(0, 80)).toBe(status);
  }
  await db.update(sections).set({ byAuthor: false });
  expect((await send('ana', 'POST', url, point)).status).toBe(404);
  expect((await see('ana')).map?.points).toHaveLength(1);
});

it('ninguém mexe no mapa de outra pessoa, nem no de um livro que perdeu', async () => {
  const ai = aiWith({ points: [POINT] });
  await db.update(sources).set({ visibility: 'shared' });
  await make('ana', ai);
  await make('bia', ai);
  const change = { kind: 'claim', text: 'Changed.' };
  const point = await myPoint();
  const pointOf = async (who: string) => {
    const [first] = (await see(who)).map!.points;
    return `/${book}/map-points/${first!.id}`;
  };
  const anas = await pointOf('ana');
  const bias = await pointOf('bia');
  expect((await send('bia', 'PATCH', anas, change)).status).toBe(404);
  expect((await send('bia', 'DELETE', anas)).status).toBe(404);
  await send('bia', 'POST', `${path()}/points`, point);
  expect((await see('ana')).map?.points).toMatchObject([
    { text: POINT.text, yours: false },
  ]);

  await db.update(sources).set({ visibility: 'private' });
  expect((await send('bia', 'PATCH', bias, change)).status).toBe(404);
  expect((await send('bia', 'DELETE', bias)).status).toBe(404);
  const add = await send('bia', 'POST', `${path()}/points`, point);
  expect(add.status).toBe(404);
});

it('avalia os pontos da IA e o mapa, e compara com o original', async () => {
  const other = { ...POINT, kind: 'argument' as const, text: 'An argument.' };
  await make('ana', aiWith({ points: [POINT, other, FALSE_POINT] }));
  await send('ana', 'POST', `${path()}/points`, await myPoint());
  const { points, review } = (await see('ana')).map!;
  expect(review).toEqual({ rating: null, missing: '' });
  const urlOf = (text: string) =>
    `/${book}/map-points/${points.find((p) => p.text === text)!.id}`;
  const rate = (text: string, body: object) =>
    send('ana', 'PUT', `${urlOf(text)}/review`, body);

  const partly = { rating: 'partly', comment: ' Too strong. ' };
  expect((await rate(POINT.text, partly)).status).toBe(204);
  // O que a própria pessoa escreveu não se avalia.
  expect((await rate('My own point.', partly)).status).toBe(404);
  expect((await rate(POINT.text, { ...partly, rating: 'x' })).status).toBe(400);
  expect((await rate(POINT.text, { rating: null })).status).toBe(400);
  const whole = { rating: 'mixed', missing: 'The condition.' };
  const wholeUrl = `${path()}/review`;
  expect((await send('ana', 'PUT', wholeUrl, whole)).status).toBe(204);

  await send('ana', 'PATCH', urlOf(POINT.text), {
    kind: 'claim',
    text: 'Better.',
  });
  await send('ana', 'DELETE', urlOf(other.text));
  const after = (await see('ana')).map!;
  expect(after.review).toEqual(whole);
  expect(after.points.find((p) => p.text === 'Better.')).toMatchObject({
    yours: true,
    ai: { text: POINT.text, rating: 'partly', comment: 'Too strong.' },
  });
  expect(after.points.find((p) => p.text === 'My own point.')?.ai).toBeNull();

  // Refazer e apagar o mapa não apagam o que já foi avaliado.
  await make('ana', aiWith(new Error('sem rede')));
  await make('ana', aiWith({ points: [POINT] }));
  expect((await see('ana')).map?.review).toEqual({ rating: null, missing: '' });
  await send('ana', 'DELETE', path());
  const runs = await db.select().from(mapRuns).orderBy(mapRuns.createdAt);
  expect(runs).toMatchObject([
    { status: 'done', promptVersion: 1, dropped: 1, ...whole },
    { status: 'failed', rating: null },
    { status: 'done', rating: null },
  ]);
  const first = await db
    .select()
    .from(mapRunPoints)
    .where(eq(mapRunPoints.runId, runs[0]!.id))
    .orderBy(mapRunPoints.kind);
  expect(first).toMatchObject([
    { text: POINT.text, change: 'edited', rating: 'partly' },
    { text: other.text, change: 'removed', rating: null },
  ]);

  // Com o livro apagado ficam os números, sem as palavras dele.
  await send('ana', 'DELETE', `/${book}`);
  expect(
    (await db.select().from(mapRunPoints)).map(({ term, text, quote }) =>
      [term, text, quote].join(''),
    ),
  ).toEqual(['', '', '']);
  expect(await db.$count(mapRuns)).toBe(3);
});

it('ninguém avalia o mapa de outra pessoa', async () => {
  await db.update(sources).set({ visibility: 'shared' });
  await make('ana', aiWith({ points: [POINT] }));
  const [point] = (await see('ana')).map!.points;
  const review = { rating: 'unsupported', comment: '' };
  const url = `/${book}/map-points/${point!.id}/review`;
  expect((await send('bia', 'PUT', url, review)).status).toBe(404);
  const whole = { rating: 'poor', missing: '' };
  const res = await send('bia', 'PUT', `${path()}/review`, whole);
  expect(res.status).toBe(404);
  expect((await see('ana')).map).toMatchObject({
    points: [{ ai: { rating: null } }],
    review: { rating: null },
  });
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
