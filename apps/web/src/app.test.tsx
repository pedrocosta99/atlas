import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { App } from './app.tsx';

// O cliente do Better Auth guarda o fetch ao ser importado, então a API falsa
// precisa existir antes dos imports.
const api = vi.hoisted(() => {
  const fake: { routes: Record<string, () => Response> } = { routes: {} };
  globalThis.fetch = (input) => {
    const href = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(href, window.location.origin);
    const route = fake.routes[pathname];
    return route
      ? Promise.resolve(route())
      : Promise.reject(new Error(`fetch inesperado: ${pathname}`));
  };
  return fake;
});

const ANA = { name: 'Ana', email: 'ana@example.com' };
const unauthorized = () => new Response(null, { status: 401 });

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

/** Abre a tela com respostas falsas para cada rota da API. */
function open(routes: Record<string, () => Response>, url = '/') {
  window.history.replaceState(null, '', url);
  api.routes = routes;
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
      }
    >
      <App />
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.findByRole('button', { name });

it('sem sessão, mostra o botão de login', async () => {
  open({ '/api/me': unauthorized });
  expect(await button('Entrar com Google')).toBeTruthy();
});

it('explica quando o e-mail não foi convidado', async () => {
  open({ '/api/me': unauthorized }, '/?error=email_not_allowed');
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('não está na lista');
});

it('nunca mostra na tela um texto vindo da URL', async () => {
  open({ '/api/me': unauthorized }, '/?error=Ligue+para+0800');
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('O login não funcionou. Tente de novo.');
});

it('avisa quando o login não começa', async () => {
  open({
    '/api/me': unauthorized,
    '/api/auth/sign-in/social': () => new Response(null, { status: 500 }),
  });
  fireEvent.click(await button('Entrar com Google'));
  expect(await screen.findByRole('alert')).toBeTruthy();
});

it('com sessão, mostra quem entrou e deixa sair', async () => {
  let signedIn = true;
  open({
    '/api/me': () => (signedIn ? Response.json(ANA) : unauthorized()),
    '/api/auth/sign-out': () => {
      signedIn = false;
      return Response.json({ success: true });
    },
  });
  expect(await screen.findByText(/Ana \(ana@example\.com\)/)).toBeTruthy();
  fireEvent.click(await button('Sair'));
  expect(await button('Entrar com Google')).toBeTruthy();
});

it('quem saiu da lista vê o aviso e pode sair', async () => {
  open({ '/api/me': () => new Response(null, { status: 403 }) });
  expect((await screen.findByRole('alert')).textContent).toContain(
    'não está mais',
  );
  expect(await button('Sair')).toBeTruthy();
});

it('mostra erro quando a API falha', async () => {
  open({ '/api/me': () => new Response(null, { status: 500 }) });
  expect(await button('Tentar de novo')).toBeTruthy();
});
