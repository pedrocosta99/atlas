import type { Db } from '@atlas/db';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';

import { type Auth, CLIENT_IP_HEADER, isAllowed } from './auth.ts';
import type { FileStore } from './files.ts';
import { sourceRoutes } from './sources.ts';

interface Deps {
  db: Db;
  files: FileStore;
  auth: Auth;
  allowedEmails: ReadonlySet<string>;
  /** Pasta com o build do React. Em dev fica vazia, porque o Vite serve a tela. */
  webDir?: string | undefined;
}

type User = Auth['$Infer']['Session']['user'];

/** Monta as rotas sem abrir porta, para os testes chamarem o app direto. */
export function createApp({ db, files, auth, allowedEmails, webDir }: Deps) {
  const app = new Hono<{ Variables: { user: User } }>();

  // O navegador só roda scripts do próprio Atlas, o que limita um XSS.
  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    }),
  );

  // Não consulta o banco: cada checagem acordaria o Neon, que desliga quando parado.
  app.get('/health', (c) => c.json({ status: 'ok' }));

  app.on(['GET', 'POST'], '/api/auth/*', (c) => {
    // Quem chama pode inventar o começo do X-Forwarded-For; só o último endereço
    // é escrito pelo Cloud Run. É ele que conta no limite de tentativas de login.
    const headers = new Headers(c.req.raw.headers);
    const ip = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
    headers.delete(CLIENT_IP_HEADER);
    if (ip) headers.set(CLIENT_IP_HEADER, ip);
    return auth.handler(new Request(c.req.raw, { headers }));
  });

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

  app.route('/api/sources', sourceRoutes(db, files));

  if (webDir) app.use(serveStatic({ root: webDir }));

  return app;
}
