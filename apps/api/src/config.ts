import { readDatabaseUrl } from '@atlas/db';

export interface Config {
  port: number;
  databaseUrl: string;
}

/** Valida o ambiente na subida, para falhar no deploy e não na primeira requisição. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  // O Cloud Run define PORT; 8080 é o padrão dele.
  const port = Number(env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT precisa ser um inteiro entre 1 e 65535');
  }
  return { port, databaseUrl: readDatabaseUrl(env) };
}
