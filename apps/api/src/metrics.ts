import { isModelId, modelInfo } from '@atlas/ai';
import { accessFor, type Db, schema } from '@atlas/db';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';

const { aiUsage, mapRunPoints, mapRuns, sources } = schema;

const MAX_COMMENTS = 100;

const count = (condition?: ReturnType<typeof sql>) =>
  condition
    ? sql<number>`count(*) filter (where ${condition})`.mapWith(Number)
    : sql<number>`count(*)`.mapWith(Number);

const dollars = (condition: ReturnType<typeof sql>) =>
  sql<number>`coalesce(sum(${aiUsage.costMicros}) filter (where ${condition}), 0) / 1000000.0`.mapWith(
    Number,
  );

const thisMonth = sql`${aiUsage.createdAt} >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'`;
// Um pedido parado há uma hora caiu no meio: o servidor desligou antes de terminar.
const failed = sql`(${mapRuns.status} = 'failed' or (${mapRuns.status} = 'running' and ${mapRuns.createdAt} < now() - interval '1 hour'))`;

/**
 * Como cada modelo se sai, com os mapas de todo mundo. Só o administrador chega aqui.
 * De outras pessoas saem apenas contagens: nunca textos, títulos, comentários ou nomes.
 */
export function metricsRoutes(db: Db) {
  const app = new Hono<{ Variables: { user: { id: string } } }>();

  app.get('/metrics', async (c) => {
    const group = {
      model: aiUsage.model,
      promptVersion: mapRuns.promptVersion,
    };
    const [runs, points, [month], comments] = await Promise.all([
      db
        .select({
          ...group,
          maps: count(sql`${mapRuns.status} = 'done'`),
          failures: count(failed),
          dropped: sql<number>`coalesce(sum(${mapRuns.dropped}), 0)`.mapWith(
            Number,
          ),
          good: count(sql`${mapRuns.rating} = 'good'`),
          mixed: count(sql`${mapRuns.rating} = 'mixed'`),
          poor: count(sql`${mapRuns.rating} = 'poor'`),
          mapsCostUsd: dollars(sql`${mapRuns.status} = 'done'`),
          monthCostUsd: dollars(thisMonth),
        })
        .from(mapRuns)
        .innerJoin(aiUsage, eq(aiUsage.id, mapRuns.usageId))
        .groupBy(aiUsage.model, mapRuns.promptVersion)
        .orderBy(aiUsage.model, desc(mapRuns.promptVersion)),
      db
        .select({
          ...group,
          points: count(),
          supported: count(sql`${mapRunPoints.rating} = 'supported'`),
          partly: count(sql`${mapRunPoints.rating} = 'partly'`),
          unsupported: count(sql`${mapRunPoints.rating} = 'unsupported'`),
          edited: count(sql`${mapRunPoints.change} = 'edited'`),
          removed: count(sql`${mapRunPoints.change} = 'removed'`),
        })
        .from(mapRunPoints)
        .innerJoin(mapRuns, eq(mapRuns.id, mapRunPoints.runId))
        .innerJoin(aiUsage, eq(aiUsage.id, mapRuns.usageId))
        .groupBy(aiUsage.model, mapRuns.promptVersion),
      // Conta tudo o que foi gasto, mesmo o que não virou mapa.
      db.select({ costUsd: dollars(thisMonth) }).from(aiUsage),
      ownComments(db, c.get('user').id),
    ]);

    return c.json({
      monthCostUsd: month?.costUsd ?? 0,
      versions: runs.map((run) => {
        const found = points.find(
          (p) => p.model === run.model && p.promptVersion === run.promptVersion,
        );
        const none = {
          points: 0,
          supported: 0,
          partly: 0,
          unsupported: 0,
          edited: 0,
          removed: 0,
        };
        return { ...none, ...found, ...run, model: labelOf(run.model) };
      }),
      comments,
    });
  });

  return app;
}

/** O que o próprio administrador escreveu ao avaliar os mapas dele. */
async function ownComments(db: Db, userId: string) {
  const { allowed } = accessFor(db, userId);
  const own = allowed('read', 'MapRun');
  const readable = db
    .select({ id: sources.id })
    .from(sources)
    .where(allowed('read', 'Source'));
  const about = {
    model: aiUsage.model,
    promptVersion: mapRuns.promptVersion,
    createdAt: mapRuns.createdAt,
  };
  const [onPoints, onMaps] = await Promise.all([
    db
      .select({
        ...about,
        id: mapRunPoints.id,
        rating: mapRunPoints.rating,
        // O texto da IA resume o livro: some para quem perdeu o acesso a ele.
        text: sql<string>`case when ${inArray(mapRuns.sourceId, readable)} then ${mapRunPoints.text} else '' end`,
        comment: mapRunPoints.comment,
      })
      .from(mapRunPoints)
      .innerJoin(mapRuns, eq(mapRuns.id, mapRunPoints.runId))
      .innerJoin(aiUsage, eq(aiUsage.id, mapRuns.usageId))
      .where(and(own, ne(mapRunPoints.comment, '')))
      .orderBy(desc(mapRuns.createdAt), mapRunPoints.id)
      .limit(MAX_COMMENTS),
    db
      .select({
        ...about,
        id: mapRuns.id,
        rating: mapRuns.rating,
        comment: mapRuns.missing,
      })
      .from(mapRuns)
      .innerJoin(aiUsage, eq(aiUsage.id, mapRuns.usageId))
      .where(and(own, ne(mapRuns.missing, '')))
      .orderBy(desc(mapRuns.createdAt))
      .limit(MAX_COMMENTS),
  ]);
  return [
    ...onPoints.map((row) => ({ ...row, about: 'point' as const })),
    ...onMaps.map((row) => ({ ...row, text: '', about: 'map' as const })),
  ]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, MAX_COMMENTS)
    .map((row) => ({ ...row, model: labelOf(row.model) }));
}

/** Um modelo que saiu da lista continua nas métricas, com o nome que foi guardado. */
const labelOf = (model: string) =>
  isModelId(model) ? modelInfo(model).label : model;
