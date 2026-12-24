import { serve } from '@hono/node-server';

import { createApp } from './app.ts';
import { loadConfig } from './config.ts';

const { port } = loadConfig(process.env);

const server = serve({ fetch: createApp().fetch, port }, (info) => {
  console.log(`API em http://localhost:${info.port}`);
});

// O Cloud Run manda SIGTERM antes de desligar: termina as requisições abertas e sai.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => server.close());
}
