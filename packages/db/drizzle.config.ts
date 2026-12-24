import { existsSync } from 'node:fs';

import { defineConfig } from 'drizzle-kit';

import { readDatabaseUrl } from './src/database-url.ts';

// O .env fica na raiz do monorepo; na nuvem ele não existe e a variável já vem definida.
const envFile = new URL('../../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './migrations',
  dbCredentials: { url: readDatabaseUrl(process.env) },
});
