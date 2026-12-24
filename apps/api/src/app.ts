import { Hono } from 'hono';

/** Monta as rotas sem abrir porta, para os testes chamarem o app direto. */
export function createApp() {
  const app = new Hono();

  // Não consulta o banco: cada checagem acordaria o Neon, que desliga quando parado.
  app.get('/health', (c) => c.json({ status: 'ok' }));

  return app;
}
