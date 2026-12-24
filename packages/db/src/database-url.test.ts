import { describe, expect, it } from 'vitest';

import { readDatabaseUrl } from './database-url.ts';

describe('readDatabaseUrl', () => {
  it.each(['postgres', 'postgresql'])('aceita %s://', (protocol) => {
    const url = `${protocol}://atlas:atlas@localhost:5432/atlas`;
    expect(readDatabaseUrl({ DATABASE_URL: url })).toBe(url);
  });

  it('falha quando a variável não existe', () => {
    expect(() => readDatabaseUrl({})).toThrow('não está definida');
  });

  it('recusa outro protocolo sem expor o valor no erro', () => {
    const read = () =>
      readDatabaseUrl({ DATABASE_URL: 'mysql://user:s3nha@host/db' });
    expect(read).toThrow('postgres://');
    expect(read).not.toThrow('s3nha');
  });
});
