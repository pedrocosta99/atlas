import { schema } from '@atlas/db';
import { createTestDb } from '@atlas/db/testing';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

import { metricsRoutes } from './metrics.ts';

const { aiUsage, mapRunPoints, mapRuns, sources, users } = schema;

let db: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  db = await createTestDb();
  await db.insert(users).values([
    { id: 'ana', name: 'Ana', email: 'ana@example.com' },
    { id: 'bia', name: 'Bia', email: 'bia@example.com' },
  ]);
});
afterAll(() => db.$client.close());
beforeEach(async () => {
  await db.delete(aiUsage);
  await db.delete(sources);
});

async function see(id = 'ana') {
  const app = new Hono<{ Variables: { user: { id: string } } }>();
  app.use(async (c, next) => {
    c.set('user', { id });
    await next();
  });
  const res = await app.route('/', metricsRoutes(db)).request('/metrics');
  return (await res.json()) as {
    monthCostUsd: number;
    versions: unknown[];
    comments: unknown[];
  };
}

type Run = Partial<typeof mapRuns.$inferInsert> & {
  model?: string;
  costMicros?: number;
  spentAt?: Date;
};
async function addRun(
  { model = 'claude-sonnet-5-6', costMicros = 0, spentAt, ...run }: Run,
  points: Partial<typeof mapRunPoints.$inferInsert>[] = [],
) {
  const userId = run.userId ?? 'ana';
  const [usage] = await db
    .insert(aiUsage)
    .values({
      userId,
      model,
      costMicros,
      ...(spentAt && { createdAt: spentAt }),
    })
    .returning();
  const [row] = await db
    .insert(mapRuns)
    .values({
      status: 'done',
      promptVersion: 1,
      ...run,
      userId,
      usageId: usage!.id,
    })
    .returning();
  if (points.length === 0) return;
  await db.insert(mapRunPoints).values(
    points.map((point) => ({
      runId: row!.id,
      kind: 'claim' as const,
      term: '',
      text: 'AI text',
      quote: 'quote',
      ...point,
    })),
  );
}

it('sem nenhum mapa, não há o que mostrar', async () => {
  expect(await see()).toEqual({ monthCostUsd: 0, versions: [], comments: [] });
});

it('soma por modelo e versão, sem contar um mapa duas vezes', async () => {
  const longAgo = new Date('2020-01-01');
  await addRun({ costMicros: 100_000, dropped: 2, rating: 'good' }, [
    { rating: 'supported' },
    { rating: 'supported', change: 'edited' },
    { rating: 'unsupported', change: 'removed' },
    {},
  ]);
  await addRun(
    { userId: 'bia', costMicros: 300_000, spentAt: longAgo, rating: 'poor' },
    [{ rating: 'partly' }],
  );
  await addRun({ status: 'failed', costMicros: 50_000 });
  await addRun({ status: 'running' });
  await addRun({ status: 'running', createdAt: longAgo });
  await addRun({ promptVersion: 2 }, [{}]);
  await addRun({ model: 'antigo' });
  // Gasto que não virou mapa também entra no total do mês.
  await db
    .insert(aiUsage)
    .values({ userId: 'ana', model: 'antigo', costMicros: 1_000_000 });

  const { monthCostUsd, versions } = await see();
  expect(monthCostUsd).toBeCloseTo(1.15);
  expect(versions).toMatchObject([
    { model: 'antigo', maps: 1, points: 0 },
    { model: 'Claude Sonnet 5.6', promptVersion: 2, maps: 1, points: 1 },
    {
      promptVersion: 1,
      maps: 2,
      failures: 2,
      dropped: 2,
      good: 1,
      mixed: 0,
      poor: 1,
      points: 5,
      supported: 2,
      partly: 1,
      unsupported: 1,
      edited: 1,
      removed: 1,
      mapsCostUsd: 0.4,
      monthCostUsd: 0.15,
    },
  ]);
});

it('de outras pessoas, só números', async () => {
  const [book] = await db
    .insert(sources)
    .values({
      ownerId: 'bia',
      title: 'Livro secreto',
      format: 'text',
      visibility: 'shared',
      fileKey: 'x',
    })
    .returning();
  const sourceId = book!.id;
  await addRun({ userId: 'bia', sourceId, missing: 'Segredo da Bia.' }, [
    { text: 'Texto da Bia', comment: 'Comentário da Bia.' },
  ]);
  await addRun({ sourceId, missing: 'The condition.' }, [
    { rating: 'partly', text: 'About the book', comment: 'Too strong.' },
  ]);

  const shared = await see();
  expect(JSON.stringify(shared)).not.toMatch(/Bia|bia|secreto/);
  expect(shared.comments).toHaveLength(2);
  expect(shared.comments).toContainEqual(
    expect.objectContaining({
      about: 'point',
      text: 'About the book',
      comment: 'Too strong.',
      rating: 'partly',
    }),
  );

  // O livro deixou de ser compartilhado: o comentário fica, o resumo dele não.
  await db.update(sources).set({ visibility: 'private' });
  const hidden = JSON.stringify(await see());
  expect(hidden).toContain('Too strong.');
  expect(hidden).not.toContain('About the book');
});
