import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { schema } from '@atlas/db';
import { createTestDb } from '@atlas/db/testing';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vitest';

import { createApp } from './app.ts';
import { createAuth } from './auth.ts';

const BASE_URL = 'http://localhost:8080';
const CLIENT_ID = 'client-id';
const INVITED = 'convidado@example.com';

const keys = await generateKeyPair('RS256');
let db: Awaited<ReturnType<typeof createTestDb>>;

beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.$client.close());
beforeEach(async () => {
  await db.delete(schema.users);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

interface AppOptions {
  emails?: string[];
  admins?: string[];
  webDir?: string;
}

function appFor(...emails: string[]) {
  return appWith({ emails });
}

function appWith({ emails = [INVITED], admins = [], webDir }: AppOptions) {
  const allowedEmails = new Set(emails);
  const auth = createAuth(db, {
    baseUrl: BASE_URL,
    secret: 'segredo-de-teste-com-mais-de-32-caracteres',
    googleClientId: CLIENT_ID,
    googleClientSecret: 'client-secret',
    allowedEmails,
  });
  // Os testes daqui não enviam arquivos; ver sources.test.ts.
  const files = {
    save: () => Promise.reject(new Error('não usado')),
    delete: () => Promise.reject(new Error('não usado')),
  };
  const adminEmails = new Set(admins);
  return createApp({ db, files, auth, allowedEmails, adminEmails, webDir });
}
type App = ReturnType<typeof appFor>;

/** Responde no lugar do Google: troca o código por um id_token assinado. */
async function stubGoogle(claims: Record<string, unknown>) {
  const idToken = await new SignJWT({ name: 'Ana', sub: 'google-1', ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer('https://accounts.google.com')
    .setAudience(CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(keys.privateKey);
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256' };

  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      return Promise.resolve(
        Response.json({
          access_token: 'access',
          refresh_token: 'refresh',
          id_token: idToken,
          token_type: 'Bearer',
          expires_in: 3600,
        }),
      );
    }
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return Promise.resolve(Response.json({ keys: [jwk] }));
    }
    return Promise.reject(new Error(`fetch inesperado: ${url}`));
  });
}

const cookiesFrom = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');

/** Faz o login inteiro, do botão da tela até a volta do Google. */
async function login(app: App, email: string, emailVerified = true) {
  const start = await app.request(`${BASE_URL}/api/auth/sign-in/social`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE_URL },
    body: JSON.stringify({
      provider: 'google',
      callbackURL: '/',
      errorCallbackURL: '/',
    }),
  });
  const { url } = (await start.json()) as { url: string };
  const google = new URL(url);
  await stubGoogle({
    email,
    email_verified: emailVerified,
    nonce: google.searchParams.get('nonce') ?? undefined,
  });
  const state = google.searchParams.get('state') ?? '';
  const callback = await app.request(
    `${BASE_URL}/api/auth/callback/google?code=codigo&state=${encodeURIComponent(state)}`,
    {
      headers: {
        cookie: cookiesFrom(start),
        'x-atlas-client-ip': '1.1.1.1',
        'x-forwarded-for': '2.2.2.2, 203.0.113.7',
      },
    },
  );
  return { google, callback, cookie: cookiesFrom(callback) };
}

const me = (app: App, cookie = '') =>
  app.request(`${BASE_URL}/api/me`, { headers: { cookie } });

it('/health responde sem login', async () => {
  const res = await appFor(INVITED).request('/health');
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok' });
});

it('o login leva ao Google com o endereço de volta registrado', async () => {
  const { google } = await login(appFor(INVITED), INVITED);
  expect(google.origin).toBe('https://accounts.google.com');
  expect(google.searchParams.get('client_id')).toBe(CLIENT_ID);
  expect(google.searchParams.get('redirect_uri')).toBe(
    `${BASE_URL}/api/auth/callback/google`,
  );
});

it('sem login, qualquer rota de /api responde 401', async () => {
  const app = appFor(INVITED);
  expect((await me(app)).status).toBe(401);
  expect((await app.request('/api/nao-existe')).status).toBe(401);
  expect((await app.request('/api/sources')).status).toBe(401);
});

it('quem está na lista entra, mesmo com maiúsculas no e-mail', async () => {
  const app = appFor(INVITED);
  const { callback, cookie } = await login(app, 'Convidado@Example.com');
  expect(callback.headers.get('location')).toBe('/');

  const res = await me(app, cookie);
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ name: 'Ana', email: INVITED });
});

it('não guarda os tokens do Google', async () => {
  await login(appFor(INVITED), INVITED);
  expect(await db.select().from(schema.accounts)).toMatchObject([
    { accessToken: null, refreshToken: null, idToken: null },
  ]);
});

it.each([
  ['fora da lista', 'estranho@example.com', true],
  ['com e-mail não verificado', INVITED, false],
])('recusa quem está %s e não cria a conta', async (_, email, verified) => {
  const app = appFor(INVITED);
  const { callback, cookie } = await login(app, email, verified);
  expect(callback.headers.get('location')).toContain(
    '/?error=email_not_allowed',
  );
  expect((await me(app, cookie)).status).toBe(401);
  expect(await db.select().from(schema.users)).toEqual([]);
});

it('quem sai da lista perde o acesso e não entra de novo', async () => {
  const { cookie } = await login(appFor(INVITED), INVITED);

  const app = appFor('outra@example.com');
  expect((await me(app, cookie)).status).toBe(403);
  const { callback } = await login(app, INVITED);
  expect(callback.headers.get('location')).toContain(
    '/?error=email_not_allowed',
  );
});

it('serve a tela com uma política que bloqueia scripts de fora', async () => {
  const webDir = await mkdtemp(join(tmpdir(), 'atlas-web-'));
  try {
    await writeFile(join(webDir, 'index.html'), '<h1>Atlas</h1>');
    const res = await appWith({ webDir }).request('/');
    expect(await res.text()).toBe('<h1>Atlas</h1>');
    const csp = res.headers.get('content-security-policy');
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain('unsafe-inline');

    // O endereço de um livro abre a mesma página; um da API errado, não.
    const app = appWith({ webDir });
    expect(await (await app.request('/read/1')).text()).toBe('<h1>Atlas</h1>');
    expect(await (await app.request('/metrics')).text()).toBe('<h1>Atlas</h1>');
    expect((await app.request('/outro')).status).toBe(404);
    const { cookie } = await login(app, INVITED);
    const missing = await app.request('/api/outro', { headers: { cookie } });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'not_found' });
  } finally {
    await rm(webDir, { recursive: true });
  }
});

it('só o administrador convidado vê as métricas', async () => {
  const url = `${BASE_URL}/api/admin/metrics`;
  const admin = appWith({ admins: [INVITED] });
  expect((await admin.request(url)).status).toBe(401);
  const { cookie } = await login(admin, INVITED);
  const get = (app: App) => app.request(url, { headers: { cookie } });
  expect((await get(admin)).status).toBe(200);
  expect(await (await me(admin, cookie)).json()).toMatchObject({ admin: true });

  // Para os outros convidados, a página nem existe.
  const common = appWith({ admins: ['outra@example.com'] });
  const hidden = await get(common);
  expect(hidden.status).toBe(404);
  expect(await hidden.json()).toEqual({ error: 'not_found' });
  expect(await (await me(common, cookie)).json()).toMatchObject({
    admin: false,
  });

  // Fora da lista de convidados, ser administrador não basta.
  const out = appWith({ emails: ['outra@example.com'], admins: [INVITED] });
  expect((await get(out)).status).toBe(403);
});

it('registra o endereço visto pelo Cloud Run, não o que a pessoa inventou', async () => {
  await login(appFor(INVITED), INVITED);
  expect(await db.select().from(schema.sessions)).toMatchObject([
    { ipAddress: '203.0.113.7' },
  ]);
});
