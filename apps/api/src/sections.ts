import { type Db, schema } from '@atlas/db';
import { and, asc, eq, type SQL } from 'drizzle-orm';

import { toUuid } from './uuid.ts';

const { sections, sources } = schema;

/**
 * Uma seção e as subseções dela, só se o livro passar no filtro `allowed`.
 * Elas acabam na próxima seção do mesmo nível, ou acima.
 */
export async function sectionWithParts(
  db: Db,
  { sourceId, sectionId }: { sourceId: string; sectionId: string },
  allowed: SQL,
): Promise<string[]> {
  const rows = await db
    .select({ id: sections.id, level: sections.level })
    .from(sections)
    .innerJoin(sources, eq(sources.id, sections.sourceId))
    .where(and(eq(sources.id, toUuid(sourceId)), allowed))
    .orderBy(asc(sections.position));
  const start = rows.findIndex((row) => row.id === sectionId);
  const section = rows[start];
  if (!section) return [];
  const length = rows
    .slice(start + 1)
    .findIndex((row) => row.level <= section.level);
  const end = length === -1 ? rows.length : start + 1 + length;
  return rows.slice(start, end).map((row) => row.id);
}
