import type { Db } from '@atlas/db';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { secureHeaders } from 'hono/secure-headers';

import { type Auth, CLIENT_IP_HEADER, isAllowed } from './auth.ts';
import { type Ai, bookMapRoutes } from './book-map.ts';
import type { FileStore } from './files.ts';
import { metricsRoutes } from './metrics.ts';
import { noteRoutes } from './notes.ts';
import { readingRoutes } from './reading.ts';
import { sourceRoutes } from './sources.ts';

interface Deps {
  db: Db;
  files: FileStore;
  auth: Auth;
  allowedEmails: ReadonlySet<string>;
  /** Quem vê as métricas. Sem ninguém, a página não existe. */
  adminEmails?: ReadonlySet<string> | undefined;
  /** Pasta com o build do React. Em dev fica vazia, porque o Vite serve a tela. */
  webDir?: string | undefined;
  /** Vazio enquanto não houver um modelo configurado. */
  ai?: Ai | undefined;
}

type User = Auth['$Infer']['Session']['user'];

/** Monta as rotas sem abrir porta, para os testes chamarem o app direto. */
export function createApp({
  db,
  files,
  auth,
  allowedEmails,
  adminEmails = new Set(),
  webDir,
  ai,
}: Deps) {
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

  app.use(compress());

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
    // Só decide se o link aparece. Quem protege as métricas é a rota delas.
    const admin = isAllowed(adminEmails, email);
    return c.json({ name, email, image, admin });
  });

  // Para os outros, a resposta é a mesma de um endereço que não existe.
  app.use('/api/admin/*', async (c, next) => {
    if (!isAllowed(adminEmails, c.get('user').email)) {
      return c.json({ error: 'not_found' }, 404);
    }
    return next();
  });
  app.route('/api/admin', metricsRoutes(db));

  app.route('/api/sources', sourceRoutes(db, files));
  app.route('/api/sources', readingRoutes(db));
  app.route('/api/notes', noteRoutes(db));
  app.route('/api/sources', bookMapRoutes(db, ai));

  // Um endereço errado da API não pode devolver a página.
  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

  if (webDir) {
    // O nome desses arquivos muda junto com o conteúdo: o navegador guarda para sempre.
    app.use('/assets/*', async (c, next) => {
      await next();
      if (c.res.ok) {
        c.header('Cache-Control', 'public, max-age=31536000, immutable');
      }
    });
    app.use(serveStatic({ root: webDir }));
    // Endereço de tela: quem monta é o React, a partir da página inicial.
    const page = serveStatic({ root: webDir, path: 'index.html' });
    app.get('/read/*', page);
    app.get('/notes', page);
    app.get('/metrics', page);
  }

  return app;
}
