import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { FilesConfig } from './config.ts';

/** Guarda os arquivos originais. As chaves são criadas pelo Atlas, nunca pela pessoa. */
export interface FileStore {
  save(key: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  /** Apagar o que já não existe não é erro. */
  delete(key: string): Promise<void>;
}

export const createFileStore = (config: FilesConfig): FileStore =>
  'bucket' in config ? bucketStore(config.bucket) : folderStore(config.dir);

function folderStore(dir: string): FileStore {
  return {
    async save(key, bytes) {
      const path = join(dir, key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: 'wx' });
    },
    delete: (key) => rm(join(dir, key), { force: true }),
  };
}

const STORAGE = 'https://storage.googleapis.com';
const TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

/** Cloud Storage pela API HTTP: são duas chamadas, e a biblioteca oficial é grande. */
function bucketStore(bucket: string): FileStore {
  const call = async (url: string, init: RequestInit) => {
    // Dentro do Cloud Run, o Google entrega um acesso curto: não existe chave guardada.
    const token = await fetch(TOKEN_URL, {
      headers: { 'metadata-flavor': 'Google' },
    });
    if (!token.ok) throw new Error(`Acesso ao bucket negado: ${token.status}`);
    const { access_token } = (await token.json()) as { access_token: string };
    return fetch(url, {
      ...init,
      headers: {
        authorization: `Bearer ${access_token}`,
        'content-type': 'application/octet-stream',
      },
    });
  };
  return {
    async save(key, bytes) {
      // ifGenerationMatch=0: só grava se ainda não existir, e o original nunca muda.
      const query = new URLSearchParams({
        uploadType: 'media',
        name: key,
        ifGenerationMatch: '0',
      });
      const res = await call(
        `${STORAGE}/upload/storage/v1/b/${bucket}/o?${query.toString()}`,
        { method: 'POST', body: bytes },
      );
      if (!res.ok) throw new Error(`O bucket recusou o arquivo: ${res.status}`);
    },
    async delete(key) {
      const res = await call(
        `${STORAGE}/storage/v1/b/${bucket}/o/${encodeURIComponent(key)}`,
        { method: 'DELETE' },
      );
      if (!res.ok && res.status !== 404) {
        throw new Error(`O bucket não apagou o arquivo: ${res.status}`);
      }
    },
  };
}
