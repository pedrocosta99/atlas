import { isModelId, KEY_NAMES, type ModelId, modelInfo } from '@atlas/ai';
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

export interface AiConfig {
  model: ModelId;
  apiKey: string;
  /** Teto de cada pessoa por mês, em dólares. */
  monthlyLimitUsd: number;
}

export interface Config {
  port: number;
  databaseUrl: string;
  /** Pasta com o build do React (`WEB_DIR`). Só em produção. */
  webDir: string | undefined;
  files: FilesConfig;
  auth: AuthConfig;
  /** Quem vê as métricas. Também precisa estar entre os convidados. Vazio: ninguém. */
  adminEmails: ReadonlySet<string>;
  /** Sem ele, o Atlas funciona e só o Book Map fica desligado. */
  ai: AiConfig | undefined;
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
    adminEmails: readEmails(env.ADMIN_EMAILS),
    ai: loadAiConfig(env),
  };
}

function loadFilesConfig(env: NodeJS.ProcessEnv): FilesConfig {
  if (env.FILES_BUCKET) return { bucket: env.FILES_BUCKET };
  if (env.FILES_DIR) return { dir: env.FILES_DIR };
  // Sem padrão: no Cloud Run, uma pasta some quando o serviço desliga.
  throw new Error('Defina FILES_BUCKET ou FILES_DIR');
}

function loadAiConfig(env: NodeJS.ProcessEnv): AiConfig | undefined {
  const model = env.AI_MODEL?.trim();
  if (!model) return undefined;
  if (!isModelId(model)) throw new Error('AI_MODEL não é um modelo conhecido');
  const info = modelInfo(model);
  // Os livros das pessoas não podem ir para um provedor que aprende com eles.
  if (!info.keepsTextPrivate) {
    throw new Error('AI_MODEL só serve para testes com textos públicos');
  }
  const monthlyLimitUsd = Number(env.AI_MONTHLY_LIMIT_USD ?? 3);
  if (!(monthlyLimitUsd > 0 && monthlyLimitUsd <= 100)) {
    throw new Error('AI_MONTHLY_LIMIT_USD precisa estar entre 0 e 100');
  }
  return {
    model,
    apiKey: required(env, KEY_NAMES[info.provider]),
    monthlyLimitUsd,
  };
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

  const allowedEmails = readEmails(required(env, 'AUTH_ALLOWED_EMAILS'));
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

const readEmails = (list = '') =>
  new Set(
    list
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} não está definida`);
  return value;
}
