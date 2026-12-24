import { Hono } from 'hono';

import { type Auth, isAllowed } from './auth.ts';

interface Deps {
  auth: Auth;
  allowedEmails: ReadonlySet<string>;
}

type User = Auth['$Infer']['Session']['user'];

/** Monta as rotas sem abrir porta, para os testes chamarem o app direto. */
export function createApp({ auth, allowedEmails }: Deps) {
  const app = new Hono<{ Variables: { user: User } }>();

  // Não consulta o banco: cada checagem acordaria o Neon, que desliga quando parado.
  app.get('/health', (c) => c.json({ status: 'ok' }));

  // Provisório: o botão da tela de login em React substitui esta rota.
  app.get('/login', async (c) => {
    const { headers, response } = await auth.api.signInSocial({
      body: { provider: 'google', callbackURL: '/api/me' },
      headers: c.req.raw.headers,
      returnHeaders: true,
    });
    if (!response.url) throw new Error('O Better Auth não devolveu a URL');
    for (const cookie of headers.getSetCookie()) {
      c.header('Set-Cookie', cookie, { append: true });
    }
    return c.redirect(response.url);
  });

  app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));

  // Tudo em /api registrado daqui para baixo exige login.
  app.use('/api/*', async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: 'unauthorized' }, 401);
    // Confere de novo: quem sai da lista perde o acesso mesmo com a sessão aberta.
    if (!isAllowed(allowedEmails, session.user.email)) {
      return c.json({ error: 'forbidden' }, 403);
    }
    c.set('user', session.user);
    return next();
  });

  app.get('/api/me', (c) => {
    const { name, email, image } = c.get('user');
    return c.json({ name, email, image });
  });

  return app;
}
