import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
} from '@tanstack/react-router';

import { App } from './app.tsx';
import { Library } from './library.tsx';
import { Reader } from './reader.tsx';

const rootRoute = createRootRoute({
  component: App,
  notFoundComponent: () => (
    <div className="notice">
      <p>There is no page at this address.</p>
      <Link to="/">Go to your library</Link>
    </div>
  ),
});

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: Library,
});

const readerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/read/$sourceId',
  component: function ReaderPage() {
    const { sourceId } = readerRoute.useParams();
    // A chave recomeça a tela quando a pessoa troca de livro.
    return <Reader key={sourceId} sourceId={sourceId} />;
  },
});

const routeTree = rootRoute.addChildren([libraryRoute, readerRoute]);

/** Um roteador novo a cada chamada, para os testes não dividirem estado. */
export const createAppRouter = () =>
  createRouter({ routeTree, scrollRestoration: false });

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
