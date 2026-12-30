import {
  AbilityBuilder,
  createMongoAbility,
  type ForcedSubject,
  type MongoAbility,
} from '@casl/ability';
import { rulesToCondition } from '@casl/ability/extra';
import {
  and,
  type Column,
  eq,
  getTableColumns,
  inArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';

import type { Db } from './client.ts';
import {
  blocks,
  bookMaps,
  highlights,
  mapRuns,
  notes,
  readingPositions,
  sectionReads,
  sections,
  sources,
} from './schema.ts';

const tables = {
  Source: sources,
  Highlight: highlights,
  SectionRead: sectionReads,
  ReadingPosition: readingPositions,
  BookMap: bookMaps,
  MapRun: mapRuns,
  Note: notes,
};

type Subject = keyof typeof tables;
type Action = 'read' | 'create' | 'update' | 'delete';
// Liga cada regra às colunas da tabela: um nome de coluna errado não compila.
type Row = {
  [S in Subject]: (typeof tables)[S]['$inferSelect'] & ForcedSubject<S>;
}[Subject];
type Ability = MongoAbility<[Action, Subject | Row]>;

/** As regras de privacidade do Atlas. O que não está aqui é proibido. */
function rulesFor(userId: string): Ability {
  const { can, build } = new AbilityBuilder<Ability>(createMongoAbility);
  const everything: Action[] = ['read', 'create', 'update', 'delete'];

  can(everything, 'Source', { ownerId: userId });
  // Compartilhado: os convidados leem, mas só o dono muda ou apaga.
  can('read', 'Source', { visibility: 'shared' });

  // A leitura é de cada pessoa, mesmo num texto compartilhado.
  can(everything, 'Highlight', { userId });
  can(everything, 'SectionRead', { userId });
  can(everything, 'ReadingPosition', { userId });
  can(everything, 'BookMap', { userId });
  can(everything, 'MapRun', { userId });
  can(everything, 'Note', { userId });
  return build();
}

/** Transforma uma regra em filtro. Falha se não entender, em vez de liberar. */
function toFilter(
  subject: Subject,
  rule: { inverted: boolean; conditions?: object | undefined },
): SQL {
  if (rule.inverted) throw new Error('Regra "cannot" ainda não é suportada');
  const columns: Record<string, Column | undefined> = getTableColumns(
    tables[subject],
  );
  const conditions: Record<string, unknown> = { ...rule.conditions };
  const filters = Object.entries(conditions).map(([name, value]) => {
    const column = columns[name];
    if (!column || typeof value !== 'string') {
      throw new Error(`Regra não suportada: ${subject}.${name}`);
    }
    return eq(column, value);
  });
  return and(...filters) ?? sql`true`;
}

/**
 * Filtros do que uma pessoa pode fazer, para usar no `where` da consulta.
 * Assim o banco nem devolve o que ela não pode ver.
 */
export function accessFor(db: Db, userId: string) {
  const ability = rulesFor(userId);

  const allowed = (action: Action, subject: Subject): SQL =>
    rulesToCondition(
      ability.rulesFor(action, subject),
      (rule) => toFilter(subject, rule),
      {
        and: (conditions) => and(...conditions) ?? sql`true`,
        or: (conditions) => or(...conditions) ?? sql`false`,
        empty: () => sql`true`,
      },
    ) ?? sql`false`;

  const readableSources = () =>
    db
      .select({ id: sources.id })
      .from(sources)
      .where(allowed('read', 'Source'));

  return {
    allowed,
    /** O texto segue a permissão do livro a que pertence. */
    readableSections: () => inArray(sections.sourceId, readableSources()),
    /** Um destaque próprio some se o livro deixa de ser compartilhado, e volta com ele. */
    readableHighlights: () =>
      and(
        allowed('read', 'Highlight'),
        inArray(highlights.sourceId, readableSources()),
      ),
    /** O mapa cita o livro, então também depende de poder ler o livro. */
    readableBookMaps: () =>
      and(
        allowed('read', 'BookMap'),
        inArray(bookMaps.sourceId, readableSources()),
      ),
    readableBlocks: () => inArray(blocks.sourceId, readableSources()),
  };
}
