import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

import * as schema from './schema.ts';

/**
 * Postgres em memória com as migrations reais, para testar sem Docker.
 * Leva 1,5 s, mas passa de 10 s numa máquina ocupada como a do CI: quem usa
 * roda o Vitest com `--hookTimeout=60000`.
 */
export async function createTestDb() {
  const client = await PGlite.create({ extensions: { vector } });
  const db = drizzle(client, { schema });
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)),
  });
  return db;
}
