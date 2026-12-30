import { randomUUID } from 'node:crypto';

import {
  type BookMap,
  BookMapError,
  type Chapter,
  costInMicros,
  expectedUsage,
  mapChapter,
  type ModelInfo,
  PROMPT_VERSION,
  type Usage,
} from '@atlas/ai';
import { accessFor, type Db, schema } from '@atlas/db';
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';

import { sectionWithParts } from './sections.ts';
import { toUuid } from './uuid.ts';

const {
  aiUsage,
  blocks,
  bookMapPoints,
  bookMaps,
  mapRunPoints,
  mapRuns,
  sections,
  sources,
} = schema;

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
// Folga para três frases longas; a tela usa os mesmos limites.
const MAX_POINT_LENGTH = 2000;
const MAX_TERM_LENGTH = 200;
const MAX_COMMENT_LENGTH = 2000;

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
        // O Drizzle devolve nulo se a primeira coluna for nula, e a nota pode ser.
        review: { missing: mapRuns.missing, rating: mapRuns.rating },
      })
      .from(bookMaps)
      .leftJoin(mapRuns, eq(mapRuns.id, bookMaps.runId))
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
        yours: bookMapPoints.yours,
        // Vazio num ponto que a própria pessoa escreveu: não há o que avaliar.
        ai: {
          kind: mapRunPoints.kind,
          term: mapRunPoints.term,
          text: mapRunPoints.text,
          rating: mapRunPoints.rating,
          comment: mapRunPoints.comment,
        },
      })
      .from(bookMapPoints)
      .leftJoin(mapRunPoints, eq(mapRunPoints.id, bookMapPoints.id))
      .innerJoin(blocks, eq(blocks.id, bookMapPoints.blockId))
      .where(eq(bookMapPoints.mapId, id))
      // Um ponto da pessoa divide a posição com outro: aí vale a ordem do livro.
      .orderBy(
        asc(bookMapPoints.position),
        asc(blocks.position),
        asc(bookMapPoints.startOffset),
        asc(bookMapPoints.id),
      );
    return { ...details, points };
  }

  /** Quem perdeu o acesso ao livro também não mexe no mapa dele. */
  const editableMaps = (userId: string) => {
    const { allowed, readableBookMaps } = accessFor(db, userId);
    return and(allowed('update', 'BookMap'), readableBookMaps());
  };

  const ownPoint = (userId: string, params: { id: string; pointId: string }) =>
    and(
      eq(bookMapPoints.id, toUuid(params.pointId)),
      eq(bookMapPoints.sourceId, toUuid(params.id)),
      inArray(
        bookMapPoints.mapId,
        db
          .select({ id: bookMaps.id })
          .from(bookMaps)
          .where(editableMaps(userId)),
      ),
    );

  /** Um ponto que a pessoa escreveu não tem original, e nada muda. */
  const recordChange = (
    tx: Pick<Db, 'update'>,
    id: string,
    change: 'edited' | 'removed',
  ) => tx.update(mapRunPoints).set({ change }).where(eq(mapRunPoints.id, id));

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

  /** Troca os pontos do modelo e mantém os que a pessoa escreveu ou corrigiu. */
  const save = (
    userId: string,
    at: Address,
    { model, runId }: { model: string; runId: string },
    map: BookMap,
  ) =>
    db.transaction(async (tx) => {
      const { dropped } = map;
      const made = { model, runId, dropped, createdAt: new Date() };
      const points = map.points.map((point) => ({
        ...point,
        id: randomUUID(),
      }));
      await tx
        .update(mapRuns)
        .set({ status: 'done', dropped })
        .where(eq(mapRuns.id, runId));
      await tx.insert(mapRunPoints).values(
        points.map(({ id, kind, term, text, quote }) => ({
          id,
          runId,
          kind,
          term,
          text,
          quote,
        })),
      );
      const [row] = await tx
        .insert(bookMaps)
        .values({ ...at, userId, ...made })
        .onConflictDoUpdate({
          target: [bookMaps.userId, bookMaps.sectionId],
          set: made,
        })
        .returning({ id: bookMaps.id });
      if (!row) throw new Error('O mapa não foi gravado');
      await tx
        .delete(bookMapPoints)
        .where(
          and(eq(bookMapPoints.mapId, row.id), eq(bookMapPoints.yours, false)),
        );
      await tx.insert(bookMapPoints).values(
        points.map((point, position) => ({
          id: point.id,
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

    const [run] = await db
      .insert(mapRuns)
      .values({
        userId,
        usageId,
        sourceId: at.sourceId,
        promptVersion: PROMPT_VERSION,
      })
      .returning({ id: mapRuns.id });
    if (!run) throw new Error('O pedido não foi registrado');

    let map;
    try {
      map = await mapChapter(ai.model, chapter);
    } catch (error) {
      if (!(error instanceof BookMapError)) throw error;
      // Sem saber o que foi cobrado, fica o máximo que estava separado.
      if (error.usage) await settle(usageId, ai, error.usage);
      await db
        .update(mapRuns)
        .set({ status: 'failed' })
        .where(eq(mapRuns.id, run.id));
      // Só o tipo do erro: a mensagem pode trazer partes do livro.
      console.error(`Book Map falhou (${ai.id}): ${nameOf(error.cause)}`);
      return c.json({ error: 'model_failed' }, 502);
    }
    await settle(usageId, ai, map.usage);
    await save(userId, at, { model: ai.id, runId: run.id }, map);
    return c.json({ map: await findMap(userId, at) }, 201);
  });

  /** Um ponto escrito pela pessoa, com um trecho que ela selecionou no capítulo. */
  app.post('/:id/sections/:sectionId/map/points', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const point = readPoint(body);
    const passage = readPassage(body);
    if (!point || !passage) return c.json({ error: 'invalid' }, 400);
    const userId = c.get('user').id;
    const at = addressOf(c.req.param());
    const chapter = await findChapter(userId, at);
    const block = chapter?.paragraphs.find(({ id }) => id === passage.blockId);
    if (!block) return c.json({ error: 'not_found' }, 404);
    // O texto vale o do banco. O que a tela mandou só confirma o endereço.
    const { startOffset, endOffset, quote } = passage;
    if (
      endOffset > block.text.length ||
      block.text.slice(startOffset, endOffset) !== quote
    ) {
      return c.json({ error: 'text_mismatch' }, 409);
    }
    const [map] = await db
      .select({ id: bookMaps.id })
      .from(bookMaps)
      .where(and(eq(bookMaps.sectionId, at.sectionId), editableMaps(userId)));
    if (!map) return c.json({ error: 'not_found' }, 404);
    // Entra depois do último ponto do mesmo tipo que vem antes no livro.
    const places = new Map(chapter?.paragraphs.map(({ id }, i) => [id, i]));
    const place = places.get(block.id) ?? 0;
    const before = (
      await db
        .select()
        .from(bookMapPoints)
        .where(
          and(
            eq(bookMapPoints.mapId, map.id),
            eq(bookMapPoints.kind, point.kind),
          ),
        )
    ).filter((other) => {
      const otherPlace = places.get(other.blockId) ?? 0;
      return otherPlace === place
        ? other.startOffset <= startOffset
        : otherPlace < place;
    });
    const position = Math.max(-1, ...before.map((other) => other.position));
    const [added] = await db
      .insert(bookMapPoints)
      .values({
        ...point,
        ...passage,
        mapId: map.id,
        sourceId: at.sourceId,
        position,
        yours: true,
      })
      .returning({ id: bookMapPoints.id });
    return c.json(added, 201);
  });

  app.patch('/:id/map-points/:pointId', async (c) => {
    const point = readPoint(await c.req.json().catch(() => null));
    if (!point) return c.json({ error: 'invalid' }, 400);
    const changed = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(bookMapPoints)
        .set({ ...point, yours: true })
        .where(ownPoint(c.get('user').id, c.req.param()))
        .returning({ id: bookMapPoints.id });
      if (row) await recordChange(tx, row.id, 'edited');
      return row;
    });
    if (!changed) return c.json({ error: 'not_found' }, 404);
    return c.json(changed);
  });

  app.delete('/:id/map-points/:pointId', async (c) => {
    const deleted = await db.transaction(async (tx) => {
      const [row] = await tx
        .delete(bookMapPoints)
        .where(ownPoint(c.get('user').id, c.req.param()))
        .returning({ id: bookMapPoints.id });
      if (row) await recordChange(tx, row.id, 'removed');
      return row;
    });
    if (!deleted) return c.json({ error: 'not_found' }, 404);
    return c.body(null, 204);
  });

  /** O que a pessoa achou de um ponto da IA. Vale o texto original, mesmo se ela o corrigiu. */
  app.put('/:id/map-points/:pointId/review', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const rating = readRating(body, schema.pointRating.enumValues);
    const comment = readComment(body, 'comment');
    if (rating === undefined || comment === undefined) {
      return c.json({ error: 'invalid' }, 400);
    }
    const mine = db
      .select({ id: bookMapPoints.id })
      .from(bookMapPoints)
      .where(ownPoint(c.get('user').id, c.req.param()));
    const [changed] = await db
      .update(mapRunPoints)
      .set({ rating, comment })
      .where(inArray(mapRunPoints.id, mine))
      .returning({ id: mapRunPoints.id });
    if (!changed) return c.json({ error: 'not_found' }, 404);
    return c.body(null, 204);
  });

  /** O que a pessoa achou do mapa inteiro. */
  app.put('/:id/sections/:sectionId/map/review', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const rating = readRating(body, schema.mapRating.enumValues);
    const missing = readComment(body, 'missing');
    if (rating === undefined || missing === undefined) {
      return c.json({ error: 'invalid' }, 400);
    }
    const at = addressOf(c.req.param());
    const mine = db
      .select({ id: bookMaps.runId })
      .from(bookMaps)
      .where(
        and(
          eq(bookMaps.sourceId, at.sourceId),
          eq(bookMaps.sectionId, at.sectionId),
          editableMaps(c.get('user').id),
        ),
      );
    const [changed] = await db
      .update(mapRuns)
      .set({ rating, missing })
      .where(inArray(mapRuns.id, mine))
      .returning({ id: mapRuns.id });
    if (!changed) return c.json({ error: 'not_found' }, 404);
    return c.body(null, 204);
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

/** O que a pessoa pode escrever num ponto. O trecho vem à parte e não muda depois. */
function readPoint(body: unknown) {
  const input = (body ?? {}) as Record<string, unknown>;
  const kind = schema.mapPointKind.enumValues.find((k) => k === input.kind);
  if (!kind || typeof input.text !== 'string') return undefined;
  const text = input.text.trim();
  if (!text || text.length > MAX_POINT_LENGTH) return undefined;
  if (kind !== 'concept') return { kind, text, term: '' };
  if (typeof input.term !== 'string') return undefined;
  const term = input.term.trim();
  if (!term || term.length > MAX_TERM_LENGTH) return undefined;
  return { kind, text, term };
}

/** Nulo desfaz a avaliação. */
function readRating<T extends string>(
  body: unknown,
  ratings: readonly T[],
): T | null | undefined {
  const { rating } = (body ?? {}) as { rating?: unknown };
  return rating === null ? null : ratings.find((r) => r === rating);
}

function readComment(body: unknown, name: string): string | undefined {
  const value = ((body ?? {}) as Record<string, unknown>)[name];
  if (typeof value !== 'string') return undefined;
  const comment = value.trim();
  return comment.length > MAX_COMMENT_LENGTH ? undefined : comment;
}

function readPassage(body: unknown) {
  const { blockId, startOffset, endOffset, quote } = (body ?? {}) as Record<
    string,
    unknown
  >;
  if (
    typeof blockId !== 'string' ||
    typeof quote !== 'string' ||
    !quote.trim() ||
    typeof startOffset !== 'number' ||
    typeof endOffset !== 'number' ||
    !Number.isInteger(startOffset) ||
    !Number.isInteger(endOffset) ||
    startOffset < 0 ||
    startOffset >= endOffset
  ) {
    return undefined;
  }
  return { blockId: toUuid(blockId), startOffset, endOffset, quote };
}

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
