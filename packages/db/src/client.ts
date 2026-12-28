import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

import * as schema from './schema.ts';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Abre um pool de conexões. Feche com `db.$client.end()`. */
export function createDb(url: string) {
  const db = drizzle(url, { schema });
  // O Neon fecha as conexões paradas quando desliga. Sem este aviso, o Node trata
  // isso como erro fatal e derruba a API; com ele, o pool só abre outra conexão.
  db.$client.on('error', (error) => {
    console.warn(`Conexão parada com o banco foi fechada: ${error.message}`);
  });
  return db;
}
