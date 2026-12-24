import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

import * as schema from './schema.ts';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Abre um pool de conexões. Feche com `db.$client.end()`. */
export function createDb(url: string) {
  return drizzle(url, { schema });
}
