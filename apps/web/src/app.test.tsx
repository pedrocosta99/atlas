import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Book, Source } from './api.ts';
import { createQueryClient } from './query-client.ts';
import { createAppRouter } from './router.tsx';

// O cliente do Better Auth guarda o fetch ao ser importado, então a API falsa
// precisa existir antes dos imports.
const api = vi.hoisted(() => {
  type Route = (init?: RequestInit) => Response | Promise<Response>;
  const fake: { routes: Record<string, Route> } = { routes: {} };
  globalThis.fetch = async (input, init) => {
    const href = input instanceof Request ? input.url : String(input);
    const { pathname } = new URL(href, window.location.origin);
    const method = init?.method ?? 'GET';
    const route = fake.routes[`${method} ${pathname}`] ?? fake.routes[pathname];
    if (!route) throw new Error(`fetch inesperado: ${method} ${pathname}`);
    return route(init);
  };
  return fake;
});

const ANA = { name: 'Ana', email: 'ana@example.com' };
const unauthorized = () => new Response(null, { status: 401 });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

/** Abre a tela com respostas falsas para cada rota da API. */
function open(routes: typeof api.routes, url = '/') {
  window.history.replaceState(null, '', url);
  api.routes = routes;
  render(
    <QueryClientProvider
      client={createQueryClient({
        defaultOptions: { queries: { retryDelay: 0 } },
      })}
    >
      <RouterProvider router={createAppRouter()} />
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.findByRole('button', { name });

it('sem sessão, mostra o botão de login', async () => {
  open({ '/api/me': unauthorized });
  expect(await button('Sign in with Google')).toBeTruthy();
});

it('explica quando o e-mail não foi convidado', async () => {
  open({ '/api/me': unauthorized }, '/?error=email_not_allowed');
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('not on the guest list');
});

it('nunca mostra na tela um texto vindo da URL', async () => {
  open({ '/api/me': unauthorized }, '/?error=Ligue+para+0800');
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('Sign-in didn’t work. Try again.');
});

it('avisa quando o login não começa', async () => {
  open({
    '/api/me': unauthorized,
    '/api/auth/sign-in/social': () => new Response(null, { status: 500 }),
  });
  fireEvent.click(await button('Sign in with Google'));
  expect(await screen.findByRole('alert')).toBeTruthy();
});

it('com sessão, mostra quem entrou e deixa sair', async () => {
  let signedIn = true;
  open({
    '/api/me': () => (signedIn ? Response.json(ANA) : unauthorized()),
    '/api/sources': () => Response.json([]),
    '/api/auth/sign-out': () => {
      signedIn = false;
      return Response.json({ success: true });
    },
  });
  expect(await screen.findByText('Ana')).toBeTruthy();
  fireEvent.click(await button('Sign out'));
  expect(await button('Sign in with Google')).toBeTruthy();
});

it('quem saiu da lista vê o aviso e pode sair', async () => {
  open({ '/api/me': () => new Response(null, { status: 403 }) });
  expect((await screen.findByRole('alert')).textContent).toContain('no longer');
  expect(await button('Sign out')).toBeTruthy();
});

it('mostra erro quando a API falha', async () => {
  open({ '/api/me': () => new Response(null, { status: 500 }) });
  expect(await button('Try again')).toBeTruthy();
});

const FREUD: Source = {
  id: 'freud',
  title: 'Jenseits des Lustprinzips',
  author: 'Sigmund Freud',
  language: 'de',
  format: 'epub',
  visibility: 'private',
  mine: true,
};
const signedIn = { '/api/me': () => Response.json(ANA) };
const failure = (status: number, error: string) =>
  Response.json({ error }, { status });

describe('biblioteca', () => {
  const addFiles = async (...names: string[]) => {
    fireEvent.change(await screen.findByLabelText('Add books'), {
      target: { files: names.map((name) => new File(['x'], name)) },
    });
  };

  it('vazia, diz como começar', async () => {
    open({ ...signedIn, '/api/sources': () => Response.json([]) });
    expect(await screen.findByText(/Nothing here yet/)).toBeTruthy();
  });

  it('depois de um envio, abre os dados do livro para conferir', async () => {
    const shelf: Source[] = [];
    let saved: unknown;
    open({
      ...signedIn,
      '/api/sources': () => Response.json(shelf),
      'POST /api/sources': () => {
        shelf.push({ ...FREUD, title: 'jenseits_v2' });
        return Response.json(shelf[0], { status: 201 });
      },
      'PATCH /api/sources/freud': (init) => {
        saved = JSON.parse(init?.body as string);
        shelf[0] = FREUD;
        return Response.json(FREUD);
      },
    });
    await addFiles('jenseits_v2.epub');
    fireEvent.change(await screen.findByLabelText('Title'), {
      target: { value: FREUD.title },
    });
    fireEvent.click(await button('Save'));
    const link = await screen.findByRole('link', { name: /Lustprinzips/ });
    expect(link.getAttribute('href')).toBe('/read/freud');
    expect(saved).toEqual({
      title: FREUD.title,
      author: 'Sigmund Freud',
      language: 'de',
    });
  });

  it('um arquivo ruim não impede os outros, e o motivo aparece', async () => {
    const answers = [
      () => failure(422, 'protected'),
      () => Response.json(FREUD, { status: 201 }),
    ];
    open({
      ...signedIn,
      '/api/sources': () => Response.json(answers.length ? [] : [FREUD]),
      'POST /api/sources': () => answers.shift()!(),
    });
    await addFiles('drm.epub', 'bom.epub');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('drm.epub This book is copy-protected');
    expect(answers).toEqual([]);
  });

  it('só apaga depois de confirmar', async () => {
    const shelf = [FREUD];
    open({
      ...signedIn,
      '/api/sources': () => Response.json(shelf),
      'DELETE /api/sources/freud': () => {
        shelf.pop();
        return new Response(null, { status: 204 });
      },
    });
    fireEvent.click(await button(`Edit details of ${FREUD.title}`));
    fireEvent.click(await button('Remove…'));
    expect(shelf).toHaveLength(1);
    fireEvent.click(await button('Remove book'));
    expect(await screen.findByText(/Nothing here yet/)).toBeTruthy();
  });

  it('não deixa editar o livro de outra pessoa', async () => {
    open({
      ...signedIn,
      '/api/sources': () => Response.json([{ ...FREUD, mine: false }]),
    });
    await screen.findByRole('link', { name: /Lustprinzips/ });
    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull();
  });

  it('volta ao login se a sessão vencer', async () => {
    let expired = false;
    open({
      '/api/me': () => (expired ? unauthorized() : Response.json(ANA)),
      '/api/sources': () => {
        expired = true;
        return failure(401, 'unauthorized');
      },
    });
    expect(await button('Sign in with Google')).toBeTruthy();
  });
});

describe('leitura', () => {
  const block = (id: string, text: string, page: string | null) =>
    ({ id, kind: 'paragraph', text, page }) as const;
  const section = (
    id: string,
    title: string,
    blocks: Book['sections'][0]['blocks'],
  ) => ({
    id,
    title,
    level: 1,
    byAuthor: true,
    blocks,
  });
  const BOOK: Book = {
    ...FREUD,
    sections: [
      section('s1', 'I.', [
        block('b1', '<img src=x onerror=alert(1)>', '3'),
        block('b2', 'dois', '3'),
      ]),
      section('s2', 'II.', [block('b3', 'três', '4')]),
    ],
  };
  const openBook = (book: Book, routes = {}) =>
    open(
      {
        ...signedIn,
        '/api/sources/freud': () => Response.json(book),
        ...routes,
      },
      '/read/freud',
    );

  it('mostra o texto como texto, na língua dele, com a página uma vez só', async () => {
    openBook(BOOK);
    const first = await screen.findByText('<img src=x onerror=alert(1)>');
    expect(first.closest('main')?.lang).toBe('de');
    expect(first.dataset.block).toBe('b1');
    const pages = [...document.querySelectorAll('.page')];
    expect(pages.map((p) => p.textContent)).toEqual(['Page 3', 'Page 4']);
  });

  it('o sumário leva ao capítulo', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function () {
      scrolled(this.id);
    };
    openBook(BOOK);
    fireEvent.click(await button('II.'));
    expect(scrolled).toHaveBeenCalledWith('s2');
    expect(document.activeElement?.id).toBe('s2');
  });

  it('marca uma seção como escrita por outra pessoa', async () => {
    openBook(BOOK, {
      'PATCH /api/sources/freud/sections/s1': () =>
        Response.json({ byAuthor: false, sectionIds: ['s1'] }),
    });
    fireEvent.click(await screen.findByLabelText('Written by Sigmund Freud'));
    expect(
      await screen.findByText('Not written by Sigmund Freud'),
    ).toBeTruthy();
  });

  it('avisa quando o livro não existe ou não é mais compartilhado', async () => {
    open(
      {
        ...signedIn,
        '/api/sources/freud': () => failure(404, 'not_found'),
      },
      '/read/freud',
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      'isn’t in your library',
    );
  });
});
