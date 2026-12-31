import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
} from '@tanstack/react-router';

import { App } from './app.tsx';
import { Library } from './library.tsx';
import { MetricsPage } from './metrics.tsx';
import { NotesPage } from './notes-page.tsx';
import { Reader } from './reader.tsx';
import { useSession } from './session.ts';

const rootRoute = createRootRoute({
  component: App,
  notFoundComponent: NotFound,
});

function NotFound() {
  return (
    <div className="notice">
      <p>There is no page at this address.</p>
      <Link to="/">Go to your library</Link>
    </div>
  );
}

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: Library,
});

const readerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/read/$sourceId',
  validateSearch: ({ at }: Record<string, unknown>): { at?: string } =>
    typeof at === 'string' ? { at } : {},
  component: function ReaderPage() {
    const { sourceId } = readerRoute.useParams();
    const { at } = readerRoute.useSearch();
    // A chave recomeça a tela quando a pessoa troca de livro ou de trecho.
    return <Reader key={`${sourceId} ${at}`} sourceId={sourceId} at={at} />;
  },
});

const notesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/notes',
  component: NotesPage,
});

const metricsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/metrics',
  component: function MetricsRoute() {
    const session = useSession();
    const admin =
      session.data?.status === 'signed-in' && session.data.user.admin;
    return admin ? <MetricsPage /> : <NotFound />;
  },
});

const routeTree = rootRoute.addChildren([
  libraryRoute,
  readerRoute,
  notesRoute,
  metricsRoute,
]);

/** Um roteador novo a cada chamada, para os testes não dividirem estado. */
export const createAppRouter = () =>
  createRouter({ routeTree, scrollRestoration: false });

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
