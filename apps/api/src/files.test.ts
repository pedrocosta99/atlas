import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFileStore } from './files.ts';

const bytes = new TextEncoder().encode('livro');
afterEach(() => {
  vi.unstubAllGlobals();
});

it('na pasta: guarda, não sobrescreve e apaga', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atlas-'));
  const store = createFileStore({ dir });
  await store.save('sources/1', bytes);
  expect(await readFile(join(dir, 'sources/1'), 'utf8')).toBe('livro');
  await expect(store.save('sources/1', bytes)).rejects.toThrow('EEXIST');
  await store.delete('sources/1');
  await store.delete('sources/1');
  expect(await readdir(join(dir, 'sources'))).toEqual([]);
  await rm(dir, { recursive: true });
});

describe('no bucket', () => {
  function stubGoogle(status: number) {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      if (url.startsWith('http://metadata.google.internal/')) {
        return Promise.resolve(Response.json({ access_token: 'curto' }));
      }
      calls.push({ url, init });
      return Promise.resolve(new Response(null, { status }));
    });
    return calls;
  }
  const store = createFileStore({ bucket: 'livros' });

  it('guarda com o acesso curto, sem sobrescrever', async () => {
    const calls = stubGoogle(200);
    await store.save('sources/1', bytes);
    expect(calls).toMatchObject([
      {
        url: 'https://storage.googleapis.com/upload/storage/v1/b/livros/o?uploadType=media&name=sources%2F1&ifGenerationMatch=0',
        init: {
          method: 'POST',
          body: bytes,
          headers: { authorization: 'Bearer curto' },
        },
      },
    ]);
  });

  it('apaga pelo nome inteiro', async () => {
    const calls = stubGoogle(204);
    await store.delete('sources/1');
    expect(calls).toMatchObject([
      {
        url: 'https://storage.googleapis.com/storage/v1/b/livros/o/sources%2F1',
        init: { method: 'DELETE' },
      },
    ]);
  });

  it('avisa quando o Google recusa', async () => {
    stubGoogle(403);
    await expect(store.save('a', bytes)).rejects.toThrow('403');
    await expect(store.delete('a')).rejects.toThrow('403');
  });

  it('apagar o que não existe não é erro', async () => {
    stubGoogle(404);
    await store.delete('a');
  });
});
