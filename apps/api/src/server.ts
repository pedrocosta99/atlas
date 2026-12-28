import { createDb } from '@atlas/db';
import { serve } from '@hono/node-server';

import { createApp } from './app.ts';
import { createAuth } from './auth.ts';
import { loadConfig } from './config.ts';
import { createFileStore } from './files.ts';

const config = loadConfig(process.env);
const db = createDb(config.databaseUrl);
const app = createApp({
  db,
  files: createFileStore(config.files),
  auth: createAuth(db, config.auth),
  allowedEmails: config.auth.allowedEmails,
  webDir: config.webDir,
});

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`API em http://localhost:${info.port}`);
});

// O Cloud Run manda SIGTERM antes de desligar: termina as requisições abertas e sai.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => server.close(() => void db.$client.end()));
}
