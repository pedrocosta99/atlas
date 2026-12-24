import { describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';

const DATABASE_URL = 'postgres://atlas:atlas@localhost:5432/atlas';

describe('loadConfig', () => {
  it('usa a porta 8080 por padrão', () => {
    expect(loadConfig({ DATABASE_URL })).toEqual({
      port: 8080,
      databaseUrl: DATABASE_URL,
    });
  });

  it('usa a porta definida pelo Cloud Run', () => {
    expect(loadConfig({ DATABASE_URL, PORT: '3000' }).port).toBe(3000);
  });

  it.each(['abc', '0', '70000', ''])('recusa PORT=%j', (PORT) => {
    expect(() => loadConfig({ DATABASE_URL, PORT })).toThrow('PORT');
  });

  it('exige DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow('DATABASE_URL');
  });
});
