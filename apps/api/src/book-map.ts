import {
  type BookMap,
  BookMapError,
  type Chapter,
  costInMicros,
  expectedUsage,
  mapChapter,
  type ModelInfo,
  type Usage,
} from '@atlas/ai';
import { accessFor, type Db, schema } from '@atlas/db';
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';

import { sectionWithParts } from './sections.ts';
import { toUuid } from './uuid.ts';

const { aiUsage, blocks, bookMapPoints, bookMaps, sections, sources } = schema;

export interface Ai {
  /** Guardado com cada mapa e cada gasto. */
  id: string;
  info: ModelInfo;
  model: Parameters<typeof mapChapter>[0];
  monthlyLimitUsd: number;
}

// Menos que isso é uma folha de rosto; mais que isso passa do que foi testado.
const MIN_LETTERS = 500;
const MAX_LETTERS = 250_000;

type Obstacle =
  | 'not_configured'
  | 'not_by_author'
  | 'too_short'
  | 'too_long'
  | 'limit_reached';

export function bookMapRoutes(db: Db, ai: Ai | undefined) {
  const app = new Hono<{ Variables: { user: { id: string } } }>();

  /** O texto do capítulo com as partes dele, ou nada se a pessoa não puder ler. */
  async function findChapter(userId: string, at: Address) {
    const { allowed } = accessFor(db, userId);
    const sectionIds = await sectionWithParts(
      db,
      at,
      allowed('read', 'Source'),
    );
    if (sectionIds.length === 0) return undefined;
    const [heads, rows] = await Promise.all([
      db
        .select({
          book: sources.title,
          author: sources.author,
          title: sections.title,
        })
        .from(sections)
        .innerJoin(sources, eq(sources.id, sections.sourceId))
        .where(eq(sections.id, at.sectionId)),
      db
        .select({ id: blocks.id, text: blocks.text })
        .from(blocks)
        .innerJoin(sections, eq(sections.id, blocks.sectionId))
        .where(
          and(
            inArray(blocks.sectionId, sectionIds),
            // O prefácio do tradutor não entra no argumento do autor.
            eq(sections.byAuthor, true),
          ),
        )
        .orderBy(asc(blocks.position)),
    ]);
    const head = heads[0];
    return head && ({ ...head, paragraphs: rows } satisfies Chapter);
  }

  async function findMap(userId: string, { sourceId, sectionId }: Address) {
    const [map] = await db
      .select({
        id: bookMaps.id,
        model: bookMaps.model,
        dropped: bookMaps.dropped,
        createdAt: bookMaps.createdAt,
      })
      .from(bookMaps)
      .where(
        and(
          eq(bookMaps.sourceId, sourceId),
          eq(bookMaps.sectionId, sectionId),
          accessFor(db, userId).readableBookMaps(),
        ),
      );
    if (!map) return null;
    const { id, ...details } = map;
    const points = await db
      .select({
        id: bookMapPoints.id,
        kind: bookMapPoints.kind,
        term: bookMapPoints.term,
        text: bookMapPoints.text,
        blockId: bookMapPoints.blockId,
        quote: bookMapPoints.quote,
      })
      .from(bookMapPoints)
      .where(eq(bookMapPoints.mapId, id))
      .orderBy(asc(bookMapPoints.position));
    return { ...details, points };
  }

  const spentThisMonth = async (tx: Pick<Db, 'select'>, userId: string) => {
    const [row] = await tx
      .select({
        micros: sql<number>`coalesce(sum(${aiUsage.costMicros}), 0)`.mapWith(
          Number,
        ),
      })
      .from(aiUsage)
      .where(
        and(
          eq(aiUsage.userId, userId),
          gte(
            aiUsage.createdAt,
            sql`date_trunc('month', now() at time zone 'utc') at time zone 'utc'`,
          ),
        ),
      );
    return row?.micros ?? 0;
  };

  /**
   * Separa o máximo que a chamada pode custar antes de ela começar.
   * Pedidos ao mesmo tempo esperam um pelo outro, senão todos veriam saldo.
   */
  const reserve = (
    userId: string,
    { id, info, monthlyLimitUsd }: Ai,
    max: Usage,
  ) =>
    db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`ai_usage:${userId}`}))`,
      );
      const costMicros = costInMicros(info, max);
      const spent = await spentThisMonth(tx, userId);
      if (spent + costMicros > monthlyLimitUsd * 1e6) return undefined;
      const [row] = await tx
        .insert(aiUsage)
        .values({ userId, model: id, costMicros })
        .returning({ id: aiUsage.id });
      return row?.id;
    });

  const settle = (usageId: string, { info }: Ai, usage: Usage) =>
    db
      .update(aiUsage)
      .set({ ...usage, costMicros: costInMicros(info, usage) })
      .where(eq(aiUsage.id, usageId));

  const save = (userId: string, at: Address, model: string, map: BookMap) =>
    db.transaction(async (tx) => {
      await tx
        .delete(bookMaps)
        .where(
          and(
            eq(bookMaps.userId, userId),
            eq(bookMaps.sectionId, at.sectionId),
          ),
        );
      const [row] = await tx
        .insert(bookMaps)
        .values({ ...at, userId, model, dropped: map.dropped })
        .returning({ id: bookMaps.id });
      if (!row) throw new Error('O mapa não foi gravado');
      await tx.insert(bookMapPoints).values(
        map.points.map((point, position) => ({
          mapId: row.id,
          sourceId: at.sourceId,
          position,
          kind: point.kind,
          term: point.term,
          text: point.text,
          blockId: point.paragraphId,
          startOffset: point.start,
          endOffset: point.end,
          quote: point.quote,
        })),
      );
    });

  /** As seções deste livro que já têm mapa. */
  app.get('/:id/maps', async (c) => {
    const rows = await db
      .select({ sectionId: bookMaps.sectionId })
      .from(bookMaps)
      .where(
        and(
          eq(bookMaps.sourceId, toUuid(c.req.param('id'))),
          accessFor(db, c.get('user').id).readableBookMaps(),
        ),
      );
    return c.json(rows.map(({ sectionId }) => sectionId));
  });

  app.get('/:id/sections/:sectionId/map', async (c) => {
    const userId = c.get('user').id;
    const at = addressOf(c.req.param());
    const chapter = await findChapter(userId, at);
    if (!chapter) return c.json({ error: 'not_found' }, 404);

    let obstacle = obstacleIn(chapter, ai);
    let offer = null;
    if (ai && !obstacle) {
      const { typical, max } = expectedUsage(chapter);
      const spent = await spentThisMonth(db, userId);
      if (spent + costInMicros(ai.info, max) > ai.monthlyLimitUsd * 1e6) {
        obstacle = 'limit_reached';
      } else {
        offer = {
          model: ai.info.label,
          costUsd: costInMicros(ai.info, typical) / 1e6,
        };
      }
    }
    return c.json({ map: await findMap(userId, at), offer, obstacle });
  });

  app.post('/:id/sections/:sectionId/map', async (c) => {
    const userId = c.get('user').id;
    const at = addressOf(c.req.param());
    const chapter = await findChapter(userId, at);
    if (!chapter) return c.json({ error: 'not_found' }, 404);
    const obstacle = obstacleIn(chapter, ai);
    if (!ai || obstacle) return c.json({ error: obstacle }, 409);

    const usageId = await reserve(userId, ai, expectedUsage(chapter).max);
    if (!usageId) return c.json({ error: 'limit_reached' }, 429);

    let map;
    try {
      map = await mapChapter(ai.model, chapter);
    } catch (error) {
      if (!(error instanceof BookMapError)) throw error;
      // Sem saber o que foi cobrado, fica o máximo que estava separado.
      if (error.usage) await settle(usageId, ai, error.usage);
      // Só o tipo do erro: a mensagem pode trazer partes do livro.
      console.error(`Book Map falhou (${ai.id}): ${nameOf(error.cause)}`);
      return c.json({ error: 'model_failed' }, 502);
    }
    await settle(usageId, ai, map.usage);
    await save(userId, at, ai.id, map);
    return c.json({ map: await findMap(userId, at) }, 201);
  });

  app.delete('/:id/sections/:sectionId/map', async (c) => {
    const at = addressOf(c.req.param());
    const [deleted] = await db
      .delete(bookMaps)
      .where(
        and(
          eq(bookMaps.sourceId, at.sourceId),
          eq(bookMaps.sectionId, at.sectionId),
          accessFor(db, c.get('user').id).allowed('delete', 'BookMap'),
        ),
      )
      .returning({ id: bookMaps.id });
    if (!deleted) return c.json({ error: 'not_found' }, 404);
    return c.body(null, 204);
  });

  return app;
}

interface Address {
  sourceId: string;
  sectionId: string;
}

const addressOf = (params: { id: string; sectionId: string }): Address => ({
  sourceId: toUuid(params.id),
  sectionId: toUuid(params.sectionId),
});

function obstacleIn(
  { paragraphs }: Chapter,
  ai: Ai | undefined,
): Obstacle | null {
  if (!ai) return 'not_configured';
  if (paragraphs.length === 0) return 'not_by_author';
  const letters = paragraphs.reduce((sum, { text }) => sum + text.length, 0);
  if (letters < MIN_LETTERS) return 'too_short';
  if (letters > MAX_LETTERS) return 'too_long';
  return null;
}

const nameOf = (cause: unknown) =>
  cause instanceof Error ? cause.name : String(cause);
