import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Tabelas do login. O Better Auth exige estes campos; ele gera os ids como texto.
const instant = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = instant('created_at').notNull().defaultNow();
const updatedAt = instant('updated_at').notNull().defaultNow();

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt,
  updatedAt,
});

const userId = () =>
  text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: userId(),
    token: text('token').notNull().unique(),
    expiresAt: instant('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt,
    updatedAt,
  },
  (t) => [index().on(t.userId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    userId: userId(),
    providerId: text('provider_id').notNull(),
    accountId: text('account_id').notNull(),
    // Exigidos pelo Better Auth, mas ficam vazios: o Atlas não chama APIs do Google.
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: instant('access_token_expires_at'),
    refreshTokenExpiresAt: instant('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt,
    updatedAt,
  },
  (t) => [index().on(t.userId), uniqueIndex().on(t.providerId, t.accountId)],
);

/** Dados de curta duração, como o "state" de um login em andamento. */
export const verifications = pgTable(
  'verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: instant('expires_at').notNull(),
    createdAt,
    updatedAt,
  },
  (t) => [index().on(t.identifier)],
);

// Biblioteca e leitura. Os nomes seguem o GLOSSARY.md; o desenho está em docs/milestone-1.md.

export const sourceFormat = pgEnum('source_format', ['epub', 'text', 'pdf']);
export const sourceStatus = pgEnum('source_status', [
  'processing',
  'ready',
  'failed',
]);
export const visibility = pgEnum('visibility', ['private', 'shared']);
export const blockKind = pgEnum('block_kind', [
  'paragraph',
  'heading',
  'quote',
  'footnote',
]);

const id = () => uuid('id').primaryKey().defaultRandom();

/** Um texto da biblioteca. Quem pode ver está em `access.ts`. */
export const sources = pgTable(
  'sources',
  {
    id: id(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    author: text('author'),
    /** Código da língua original, como "de" ou "pt-BR". */
    language: text('language'),
    format: sourceFormat('format').notNull(),
    /** Endereço do arquivo original no Cloud Storage, que nunca é alterado. */
    fileKey: text('file_key').notNull().unique(),
    status: sourceStatus('status').notNull().default('processing'),
    visibility: visibility('visibility').notNull().default('private'),
    createdAt,
    updatedAt,
  },
  (t) => [index().on(t.ownerId)],
);

const sourceId = () =>
  uuid('source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' });

/** Capítulos e subcapítulos, na ordem do livro. */
export const sections = pgTable(
  'sections',
  {
    id: id(),
    sourceId: sourceId(),
    position: integer('position').notNull(),
    /** 1 para capítulo, 2 para subcapítulo, e assim por diante. */
    level: integer('level').notNull().default(1),
    title: text('title'),
    /** Falso para prefácio e notas de tradutor ou editor: não são palavras do autor. */
    byAuthor: boolean('by_author').notNull().default(true),
  },
  (t) => [
    unique().on(t.sourceId, t.position),
    // Alvo das chaves compostas abaixo.
    unique().on(t.sourceId, t.id),
  ],
);

/** Do caractere `start` ao `end`, sem incluir o último. */
export interface BlockStyle {
  style: 'italic' | 'bold';
  start: number;
  end: number;
}

/**
 * Parágrafos do texto, a base do endereço de um trecho.
 * Não mudam depois da extração: destaques, notas e ligações apontam para eles.
 */
export const blocks = pgTable(
  'blocks',
  {
    id: id(),
    sourceId: sourceId(),
    sectionId: uuid('section_id').notNull(),
    /** Ordem no livro inteiro, não só na seção. */
    position: integer('position').notNull(),
    kind: blockKind('kind').notNull().default('paragraph'),
    text: text('text').notNull(),
    /** Itálico e negrito ficam à parte: o endereço de um destaque conta só o texto. */
    styles: jsonb('styles').$type<BlockStyle[]>().notNull().default([]),
    /** Página impressa onde o bloco começa. É texto porque existem páginas como "xii". */
    page: text('page'),
  },
  (t) => [
    unique().on(t.sourceId, t.position),
    unique().on(t.sourceId, t.id),
    index().on(t.sectionId),
    foreignKey({
      name: 'blocks_section_fk',
      columns: [t.sourceId, t.sectionId],
      foreignColumns: [sections.sourceId, sections.id],
    }).onDelete('cascade'),
  ],
);

/** Um trecho marcado: do caractere `startOffset` ao `endOffset`, sem incluir o último. */
export const highlights = pgTable(
  'highlights',
  {
    id: id(),
    userId: userId(),
    sourceId: sourceId(),
    startBlockId: uuid('start_block_id').notNull(),
    startOffset: integer('start_offset').notNull(),
    endBlockId: uuid('end_block_id').notNull(),
    endOffset: integer('end_offset').notNull(),
    /** Cópia das palavras: revela um endereço que deixou de bater com o texto. */
    quote: text('quote').notNull(),
    createdAt,
  },
  (t) => [
    index().on(t.userId, t.sourceId),
    // As chaves compostas impedem um trecho com blocos de outro livro.
    foreignKey({
      name: 'highlights_start_block_fk',
      columns: [t.sourceId, t.startBlockId],
      foreignColumns: [blocks.sourceId, blocks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'highlights_end_block_fk',
      columns: [t.sourceId, t.endBlockId],
      foreignColumns: [blocks.sourceId, blocks.id],
    }).onDelete('cascade'),
    check(
      'highlights_range',
      sql`${t.startOffset} >= 0 and ${t.endOffset} > 0 and (${t.startBlockId} <> ${t.endBlockId} or ${t.startOffset} < ${t.endOffset})`,
    ),
    check('highlights_quote', sql`${t.quote} <> ''`),
  ],
);

/** Seções que a pessoa marcou como lidas. */
export const sectionReads = pgTable(
  'section_reads',
  {
    userId: userId(),
    sourceId: sourceId(),
    sectionId: uuid('section_id').notNull(),
    readAt: instant('read_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.sectionId] }),
    index().on(t.userId, t.sourceId),
    foreignKey({
      name: 'section_reads_section_fk',
      columns: [t.sourceId, t.sectionId],
      foreignColumns: [sections.sourceId, sections.id],
    }).onDelete('cascade'),
  ],
);

/** Onde a pessoa parou: o bloco no topo da tela, que não depende do tamanho dela. */
export const readingPositions = pgTable(
  'reading_positions',
  {
    userId: userId(),
    sourceId: sourceId(),
    blockId: uuid('block_id').notNull(),
    updatedAt,
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.sourceId] }),
    foreignKey({
      name: 'reading_positions_block_fk',
      columns: [t.sourceId, t.blockId],
      foreignColumns: [blocks.sourceId, blocks.id],
    }).onDelete('cascade'),
  ],
);

export const mapPointKind = pgEnum('map_point_kind', [
  'claim',
  'argument',
  'concept',
  'objection',
]);

/**
 * O que cada chamada a um modelo custou. Não aponta para o livro nem para o mapa:
 * apagar um deles não devolve o dinheiro.
 */
export const aiUsage = pgTable(
  'ai_usage',
  {
    id: id(),
    userId: userId(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    /** Milionésimos de dólar. Durante a chamada, guarda o máximo que ela pode custar. */
    costMicros: integer('cost_micros').notNull(),
    createdAt,
  },
  (t) => [
    index().on(t.userId, t.createdAt),
    check('ai_usage_cost', sql`${t.costMicros} >= 0`),
  ],
);

export const mapRunStatus = pgEnum('map_run_status', [
  'running',
  'done',
  'failed',
]);
export const mapRating = pgEnum('map_rating', ['good', 'mixed', 'poor']);
export const pointRating = pgEnum('point_rating', [
  'supported',
  'partly',
  'unsupported',
]);
export const pointChange = pgEnum('point_change', [
  'kept',
  'edited',
  'removed',
]);

/**
 * Cada vez que um modelo fez um mapa, e o que a pessoa achou do resultado.
 * Fica guardado quando o mapa é refeito ou apagado, para comparar modelos e instruções.
 */
export const mapRuns = pgTable(
  'map_runs',
  {
    id: id(),
    userId: userId(),
    /** Só para limpar as palavras do livro quando ele é apagado. */
    sourceId: uuid('source_id').references(() => sources.id, {
      onDelete: 'set null',
    }),
    /** O modelo e o custo estão aqui. */
    usageId: uuid('usage_id')
      .notNull()
      .references(() => aiUsage.id, { onDelete: 'cascade' }),
    promptVersion: integer('prompt_version').notNull(),
    status: mapRunStatus('status').notNull().default('running'),
    /** Pontos descartados porque a citação não estava no capítulo. */
    dropped: integer('dropped').notNull().default(0),
    rating: mapRating('rating'),
    /** O que o mapa deixou de fora, nas palavras da pessoa. */
    missing: text('missing').notNull().default(''),
    createdAt,
  },
  (t) => [index().on(t.userId), index().on(t.sourceId), index().on(t.usageId)],
);

/** O ponto como o modelo escreveu. Tem o mesmo id do ponto que a pessoa vê e edita. */
export const mapRunPoints = pgTable(
  'map_run_points',
  {
    id: id(),
    runId: uuid('run_id')
      .notNull()
      .references(() => mapRuns.id, { onDelete: 'cascade' }),
    kind: mapPointKind('kind').notNull(),
    // Vazios depois que o livro é apagado: sobram só os números e o comentário.
    term: text('term').notNull(),
    text: text('text').notNull(),
    quote: text('quote').notNull(),
    change: pointChange('change').notNull().default('kept'),
    rating: pointRating('rating'),
    comment: text('comment').notNull().default(''),
  },
  (t) => [index().on(t.runId)],
);

/** O mapa de um capítulo (Book Map). Cada pessoa tem um por seção. */
export const bookMaps = pgTable(
  'book_maps',
  {
    id: id(),
    userId: userId(),
    sourceId: sourceId(),
    sectionId: uuid('section_id').notNull(),
    model: text('model').notNull(),
    /** Pontos descartados porque a citação não estava no capítulo. */
    dropped: integer('dropped').notNull().default(0),
    runId: uuid('run_id').references(() => mapRuns.id, {
      onDelete: 'set null',
    }),
    createdAt,
  },
  (t) => [
    unique().on(t.userId, t.sectionId),
    index().on(t.runId),
    unique().on(t.sourceId, t.id),
    foreignKey({
      name: 'book_maps_section_fk',
      columns: [t.sourceId, t.sectionId],
      foreignColumns: [sections.sourceId, sections.id],
    }).onDelete('cascade'),
  ],
);

/**
 * O que uma pessoa escreveu num livro. Continua existindo se o livro for apagado:
 * por isso as ligações com ele ficam vazias em vez de levar a nota junto.
 */
export const notes = pgTable(
  'notes',
  {
    // A tela escolhe o id, para salvar de novo sem criar outra nota.
    id: uuid('id').primaryKey(),
    userId: userId(),
    text: text('text').notNull(),
    sourceId: uuid('source_id').references(() => sources.id, {
      onDelete: 'set null',
    }),
    /** O título de quando a nota foi criada, para quando o livro não existir mais. */
    sourceTitle: text('source_title').notNull(),
    createdAt,
    updatedAt,
  },
  (t) => [index().on(t.userId, t.sourceId), index().on(t.sourceId)],
);

/** Os trechos de uma nota, com uma cópia das palavras. */
export const notePassages = pgTable(
  'note_passages',
  {
    id: id(),
    noteId: uuid('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id').references(() => sources.id, {
      onDelete: 'set null',
    }),
    sourceTitle: text('source_title').notNull(),
    startBlockId: uuid('start_block_id').references(() => blocks.id, {
      onDelete: 'set null',
    }),
    startOffset: integer('start_offset').notNull(),
    endBlockId: uuid('end_block_id').references(() => blocks.id, {
      onDelete: 'set null',
    }),
    endOffset: integer('end_offset').notNull(),
    /** Vazio se era de outra pessoa, que deixou de compartilhar e apagou o livro. */
    quote: text('quote').notNull(),
    createdAt,
  },
  (t) => [
    index().on(t.noteId),
    index().on(t.sourceId),
    // Apagar um livro procura por cada bloco dele aqui.
    index().on(t.startBlockId),
    index().on(t.endBlockId),
  ],
);

/** Um ponto do mapa e o trecho que o sustenta, sempre dentro de um bloco. */
export const bookMapPoints = pgTable(
  'book_map_points',
  {
    id: id(),
    mapId: uuid('map_id').notNull(),
    sourceId: sourceId(),
    position: integer('position').notNull(),
    kind: mapPointKind('kind').notNull(),
    /** O nome do conceito, na língua do livro. Vazio nos outros pontos. */
    term: text('term').notNull().default(''),
    text: text('text').notNull(),
    blockId: uuid('block_id').notNull(),
    startOffset: integer('start_offset').notNull(),
    endOffset: integer('end_offset').notNull(),
    quote: text('quote').notNull(),
    /** Escrito ou corrigido pela pessoa: um mapa novo não apaga. */
    yours: boolean('yours').notNull().default(false),
  },
  (t) => [
    // Pode repetir: os pontos da pessoa ficam onde estavam quando o mapa é refeito.
    index().on(t.mapId, t.position),
    foreignKey({
      name: 'book_map_points_map_fk',
      columns: [t.sourceId, t.mapId],
      foreignColumns: [bookMaps.sourceId, bookMaps.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'book_map_points_block_fk',
      columns: [t.sourceId, t.blockId],
      foreignColumns: [blocks.sourceId, blocks.id],
    }).onDelete('cascade'),
    check(
      'book_map_points_range',
      sql`${t.startOffset} >= 0 and ${t.startOffset} < ${t.endOffset}`,
    ),
  ],
);
