import { readDatabaseUrl } from '@atlas/db';

export interface AuthConfig {
  /** Endereço público do Atlas. O Google só devolve o login para ele. */
  baseUrl: string;
  secret: string;
  googleClientId: string;
  googleClientSecret: string;
  allowedEmails: ReadonlySet<string>;
}

/** Onde ficam os arquivos originais: um bucket na nuvem ou uma pasta no computador. */
export type FilesConfig = { bucket: string } | { dir: string };

export interface Config {
  port: number;
  databaseUrl: string;
  /** Pasta com o build do React (`WEB_DIR`). Só em produção. */
  webDir: string | undefined;
  files: FilesConfig;
  auth: AuthConfig;
}

/** Valida o ambiente na subida, para falhar no deploy e não na primeira requisição. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  // O Cloud Run define PORT; 8080 é o padrão dele.
  const port = Number(env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT precisa ser um inteiro entre 1 e 65535');
  }
  return {
    port,
    databaseUrl: readDatabaseUrl(env),
    webDir: env.WEB_DIR || undefined,
    files: loadFilesConfig(env),
    auth: loadAuthConfig(env),
  };
}

function loadFilesConfig(env: NodeJS.ProcessEnv): FilesConfig {
  if (env.FILES_BUCKET) return { bucket: env.FILES_BUCKET };
  if (env.FILES_DIR) return { dir: env.FILES_DIR };
  // Sem padrão: no Cloud Run, uma pasta some quando o serviço desliga.
  throw new Error('Defina FILES_BUCKET ou FILES_DIR');
}

function loadAuthConfig(env: NodeJS.ProcessEnv): AuthConfig {
  const baseUrl = required(env, 'BETTER_AUTH_URL');
  if (!URL.canParse(baseUrl)) {
    throw new Error('BETTER_AUTH_URL precisa ser uma URL completa');
  }

  const secret = required(env, 'BETTER_AUTH_SECRET');
  if (secret.length < 32) {
    throw new Error('BETTER_AUTH_SECRET precisa ter pelo menos 32 caracteres');
  }

  const allowedEmails = new Set(
    required(env, 'AUTH_ALLOWED_EMAILS')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
  if (allowedEmails.size === 0) {
    throw new Error('AUTH_ALLOWED_EMAILS precisa ter pelo menos um e-mail');
  }

  return {
    baseUrl,
    secret,
    googleClientId: required(env, 'GOOGLE_CLIENT_ID'),
    googleClientSecret: required(env, 'GOOGLE_CLIENT_SECRET'),
    allowedEmails,
  };
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} não está definida`);
  return value;
}
