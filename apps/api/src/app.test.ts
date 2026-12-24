import { describe, expect, it } from 'vitest';

import { createApp } from './app.ts';

describe('GET /health', () => {
  it('responde 200', async () => {
    const res = await createApp().request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});

it('responde 404 em rota desconhecida', async () => {
  const res = await createApp().request('/nao-existe');
  expect(res.status).toBe(404);
});
