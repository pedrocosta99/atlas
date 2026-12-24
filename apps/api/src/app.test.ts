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

function appFor(...emails: string[]) {
  const allowedEmails = new Set(emails);
  const auth = createAuth(db, {
    baseUrl: BASE_URL,
    secret: 'segredo-de-teste-com-mais-de-32-caracteres',
    googleClientId: CLIENT_ID,
    googleClientSecret: 'client-secret',
    allowedEmails,
  });
  return createApp({ auth, allowedEmails });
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

/** Faz o login inteiro, da rota /login até a volta do Google. */
async function login(app: App, email: string, emailVerified = true) {
  const start = await app.request('/login');
  const google = new URL(start.headers.get('location') ?? '');
  await stubGoogle({
    email,
    email_verified: emailVerified,
    nonce: google.searchParams.get('nonce') ?? undefined,
  });
  const state = google.searchParams.get('state') ?? '';
  const callback = await app.request(
    `${BASE_URL}/api/auth/callback/google?code=codigo&state=${encodeURIComponent(state)}`,
    { headers: { cookie: cookiesFrom(start) } },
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

it('/login leva ao Google com o endereço de volta registrado', async () => {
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
});

it('quem está na lista entra, mesmo com maiúsculas no e-mail', async () => {
  const app = appFor(INVITED);
  const { callback, cookie } = await login(app, 'Convidado@Example.com');
  expect(callback.headers.get('location')).toBe('/api/me');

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
  expect(callback.headers.get('location')).toContain('email_not_allowed');
  expect((await me(app, cookie)).status).toBe(401);
  expect(await db.select().from(schema.users)).toEqual([]);
});

it('quem sai da lista perde o acesso e não entra de novo', async () => {
  const { cookie } = await login(appFor(INVITED), INVITED);

  const app = appFor('outra@example.com');
  expect((await me(app, cookie)).status).toBe(403);
  const { callback } = await login(app, INVITED);
  expect(callback.headers.get('location')).toContain('email_not_allowed');
});
