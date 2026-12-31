import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  Block,
  Book,
  LibrarySource,
  Note,
  Reading,
  Source,
} from './api.ts';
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

describe('métricas', () => {
  const VERSION = {
    model: 'Claude Sonnet 5.6',
    promptVersion: 1,
    maps: 2,
    failures: 0,
    dropped: 1,
    good: 1,
    mixed: 0,
    poor: 0,
    points: 9,
    supported: 3,
    partly: 0,
    unsupported: 0,
    edited: 1,
    removed: 0,
    mapsCostUsd: 0.4,
    monthCostUsd: 0.4,
  };
  const BUSY = {
    ...VERSION,
    promptVersion: 2,
    points: 100,
    supported: 92,
    unsupported: 8,
  };
  const openAs = (admin: boolean, metrics: () => Response, url = '/metrics') =>
    open(
      {
        '/api/me': () => Response.json({ ...ANA, admin }),
        '/api/sources': () => Response.json([]),
        '/api/admin/metrics': metrics,
      },
      url,
    );

  it('mostra quantas avaliações há por trás de cada número', async () => {
    openAs(
      true,
      () =>
        Response.json({
          monthCostUsd: 0.8,
          versions: [BUSY, VERSION],
          comments: [
            {
              id: 'c1',
              about: 'point',
              model: VERSION.model,
              promptVersion: 1,
              rating: 'partly',
              text: 'AI text.',
              comment: 'Too strong.',
            },
          ],
        }),
      '/',
    );
    fireEvent.click(await screen.findByRole('link', { name: 'Metrics' }));
    const row = await screen.findByRole('row', { name: /^Supported/ });
    expect(row.textContent).toBe('Supported92% 92 of 100100% 3 of 3');
    expect(screen.getAllByText('Too few to compare')).toHaveLength(1);
    expect(screen.getAllByText('$0.20')).toHaveLength(2);
    expect(screen.getByText('Too strong.')).toBeTruthy();
    expect(screen.getByText(/On a point rated Partly/)).toBeTruthy();
  });

  it('para os outros, a página não existe', async () => {
    const metrics = vi.fn(() => failure(404, 'not_found'));
    openAs(false, metrics);
    expect(await screen.findByText(/no page at this address/)).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Go to your library' }));
    expect(await screen.findByText('Ana')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Metrics' })).toBeNull();
    expect(metrics).not.toHaveBeenCalled();
  });
});

const FREUD: LibrarySource = {
  id: 'freud',
  title: 'Jenseits des Lustprinzips',
  author: 'Sigmund Freud',
  language: 'de',
  format: 'epub',
  visibility: 'private',
  mine: true,
  progress: null,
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
    const shelf: LibrarySource[] = [];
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
      visibility: 'private',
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

  it('não culpa o arquivo quando a falha é do Atlas', async () => {
    open({
      ...signedIn,
      '/api/sources': () => Response.json([]),
      'POST /api/sources': () => new Response(null, { status: 500 }),
    });
    await addFiles('bom.epub');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('the problem is in Atlas');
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

  it('compartilha um livro, e a lista mostra', async () => {
    const shelf = [FREUD];
    open({
      ...signedIn,
      '/api/sources': () => Response.json(shelf),
      'PATCH /api/sources/freud': (init) => {
        const { visibility } = JSON.parse(init?.body as string) as Source;
        shelf[0] = { ...FREUD, visibility };
        return Response.json(shelf[0]);
      },
    });
    fireEvent.click(await button(`Edit details of ${FREUD.title}`));
    fireEvent.click(await screen.findByLabelText(/^Shared with everyone/));
    fireEvent.click(await button('Save'));
    expect(await screen.findByText('Shared')).toBeTruthy();

    // Apagar um livro compartilhado também tira os destaques dos outros.
    fireEvent.click(await button(`Edit details of ${FREUD.title}`));
    fireEvent.click(await button('Remove…'));
    expect(await screen.findByText(/for everyone/)).toBeTruthy();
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
  const block = (id: string, text: string, page: string | null): Block => ({
    id,
    kind: 'paragraph',
    text,
    styles: [],
    page,
  });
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
  const UNREAD: Reading = { highlights: [], readSectionIds: [], blockId: null };
  const PASSAGE = {
    startBlockId: 'b2',
    startOffset: 0,
    endBlockId: 'b2',
    endOffset: 4,
    quote: 'dois',
  };
  const scrolled = vi.fn();

  // O jsdom não desenha a página: não tem rolagem nem posição do texto.
  beforeEach(() => {
    scrolled.mockClear();
    vi.stubGlobal('CSS', { escape: (text: string) => text });
    vi.stubGlobal('scrollTo', () => undefined);
    Element.prototype.scrollIntoView = function () {
      scrolled(this.id || this.textContent);
    };
    // O segundo capítulo fica abaixo da tela: o atual é o primeiro.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        return new DOMRect(0, this.closest('#s2') ? 2000 : 90, 100, 20);
      },
    );
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
  });

  const openBook = (book: Book, routes = {}) =>
    open(
      {
        ...signedIn,
        '/api/sources/freud': () => Response.json(book),
        '/api/sources/freud/reading': () => Response.json(UNREAD),
        'PUT /api/sources/freud/position': () =>
          new Response(null, { status: 204 }),
        '/api/sources/freud/maps': () => Response.json([]),
        '/api/notes': () => Response.json([]),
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

  it('mostra itálico e negrito', async () => {
    const styled = {
      ...block('b1', 'um dois três', null),
      styles: [
        { style: 'italic' as const, start: 3, end: 7 },
        { style: 'bold' as const, start: 8, end: 12 },
      ],
    };
    openBook({ ...BOOK, sections: [section('s1', 'I.', [styled])] });
    expect((await screen.findByText('dois')).tagName).toBe('EM');
    expect(screen.getByText('três').tagName).toBe('STRONG');
    const paragraph = document.querySelector('[data-block="b1"]');
    expect(paragraph?.textContent).toBe('um dois três');
  });

  it('o sumário leva ao capítulo', async () => {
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
    const author = await screen.findByLabelText<HTMLInputElement>(
      'Written by Sigmund Freud',
    );
    fireEvent.click(author);
    await vi.waitFor(() => expect(author.checked).toBe(false));
  });

  it('abre no parágrafo onde a pessoa parou', async () => {
    openBook(BOOK, {
      '/api/sources/freud/reading': () =>
        Response.json({ ...UNREAD, blockId: 'b3' }),
    });
    await screen.findByText('três');
    expect(scrolled).toHaveBeenCalledWith(expect.stringContaining('três'));
  });

  it('destaca o texto selecionado e depois remove', async () => {
    const saved: unknown[] = [];
    openBook(BOOK, {
      '/api/sources/freud/reading': () =>
        Response.json({
          ...UNREAD,
          highlights: saved.map(() => ({ ...PASSAGE, id: 'h1' })),
        }),
      'POST /api/sources/freud/highlights': (init: RequestInit) => {
        saved.push(JSON.parse(init.body as string));
        return Response.json({ ...PASSAGE, id: 'h1' }, { status: 201 });
      },
      'DELETE /api/sources/freud/highlights/h1': () => {
        saved.pop();
        return new Response(null, { status: 204 });
      },
    });
    const text = (await screen.findByText('dois')).firstChild!;
    document.getSelection()?.setBaseAndExtent(text, 0, text, 4);
    fireEvent.click(await button('Highlight'));
    await button('Remove highlight: dois');
    expect(saved).toEqual([PASSAGE]);
    expect(document.querySelector('mark')?.textContent).toBe('dois');

    fireEvent.click(await button('Remove highlight: dois'));
    await screen.findByText(/Select a passage/);
    expect(document.querySelector('mark')).toBeNull();
  });

  it('avisa quando o destaque não foi salvo, e deixa tentar de novo', async () => {
    openBook(BOOK, {
      'POST /api/sources/freud/highlights': () => failure(500, 'unknown'),
    });
    const text = (await screen.findByText('dois')).firstChild!;
    document.getSelection()?.setBaseAndExtent(text, 0, text, 4);
    fireEvent.click(await button('Highlight'));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'wasn’t saved',
    );
    expect(await button('Highlight')).toBeTruthy();
  });

  describe('notas', () => {
    const IN_FREUD = {
      ...PASSAGE,
      id: 'x1',
      sourceId: 'freud',
      sourceTitle: FREUD.title,
      language: 'de',
    };
    const NOTE: Note = {
      id: 'n1',
      text: 'Old words.',
      sourceId: 'freud',
      sourceTitle: FREUD.title,
      passages: [IN_FREUD],
    };
    const ELSEWHERE: Note = {
      ...NOTE,
      id: 'n2',
      text: 'Sobre o hábito.',
      sourceId: 'hegel',
      sourceTitle: 'Philosophy of Mind',
      passages: [
        {
          ...IN_FREUD,
          id: 'x2',
          sourceId: 'hegel',
          sourceTitle: 'Philosophy of Mind',
          startBlockId: 'h1',
          endBlockId: 'h1',
          quote: 'second nature',
        },
      ],
    };
    const GONE: Note = {
      ...NOTE,
      id: 'n3',
      text: 'Lost book.',
      sourceId: null,
      sourceTitle: 'Symposium',
      passages: [
        {
          ...IN_FREUD,
          id: 'x3',
          sourceId: null,
          sourceTitle: 'Symposium',
          startBlockId: null,
          endBlockId: null,
          quote: 'love of wisdom',
        },
      ],
    };
    const url = '/api/notes';
    const openNotes = (notes: Note[], routes = {}) =>
      open(
        { ...signedIn, [url]: () => Response.json(notes), ...routes },
        '/notes',
      );

    it('escreve sobre um trecho, salva sozinha e abre pelo texto', async () => {
      const saved: { text: string; passage: unknown }[] = [];
      vi.spyOn(crypto, 'randomUUID').mockReturnValue('0-0-0-0-1');
      openBook(BOOK, {
        [`PUT ${url}/0-0-0-0-1`]: (init?: RequestInit) => {
          saved.push(JSON.parse(init?.body as string) as (typeof saved)[0]);
          return new Response(null, { status: 201 });
        },
      });
      const text = (await screen.findByText('dois')).firstChild!;
      document.getSelection()?.setBaseAndExtent(text, 0, text, 4);
      fireEvent.click(await button('Add note'));
      const field = await screen.findByLabelText('Note on: dois');
      expect(document.activeElement).toBe(field);
      fireEvent.change(field, { target: { value: 'One' } });
      fireEvent.change(field, { target: { value: 'One two' } });
      expect(
        await screen.findByText('Saved', {}, { timeout: 2000 }),
      ).toBeTruthy();
      expect(saved).toMatchObject([
        { text: 'One two', sourceId: 'freud', passage: PASSAGE },
      ]);

      // Sair da aba na mesma hora não perde as últimas palavras.
      fireEvent.change(field, { target: { value: 'One two three' } });
      fireEvent.click(screen.getByRole('tab', { name: 'Reading' }));
      await vi.waitFor(() => expect(saved.at(-1)?.text).toBe('One two three'));
      fireEvent.click(document.querySelector('[data-note="0-0-0-0-1"]')!);
      const again =
        await screen.findByLabelText<HTMLTextAreaElement>('Note on: dois');
      expect(again.value).toBe('One two three');
    });

    it('avisa quando não salvou, sem perder o texto', async () => {
      let works = false;
      openBook(BOOK, {
        [url]: () => Response.json([NOTE]),
        [`PUT ${url}/n1`]: () =>
          works
            ? new Response(null, { status: 204 })
            : failure(409, 'text_mismatch'),
      });
      fireEvent.click(await screen.findByRole('tab', { name: 'Notes' }));
      const field =
        await screen.findByLabelText<HTMLTextAreaElement>('Note on: dois');
      fireEvent.change(field, { target: { value: 'New words.' } });
      fireEvent.blur(field);
      expect((await screen.findByRole('alert')).textContent).toContain(
        'isn’t saved',
      );
      expect(field.value).toBe('New words.');
      works = true;
      fireEvent.click(await button('Try again'));
      expect(await screen.findByText('Saved')).toBeTruthy();
    });

    it('só apaga depois de confirmar', async () => {
      let removed = 0;
      openBook(BOOK, {
        [url]: () => Response.json([NOTE]),
        [`DELETE ${url}/n1`]: () => {
          removed++;
          return new Response(null, { status: 204 });
        },
      });
      fireEvent.click(await screen.findByRole('tab', { name: 'Notes' }));
      fireEvent.click(await button('Remove'));
      expect(removed).toBe(0);
      fireEvent.click(await button('Remove note'));
      expect(await screen.findByText(/Write about this book/)).toBeTruthy();
      expect(removed).toBe(1);
      expect(document.querySelector('[data-note]')).toBeNull();

      // Uma nota que ainda não tem texto some sem perguntar.
      fireEvent.click(await button('New note'));
      fireEvent.click(await button('Remove'));
      expect(screen.queryByLabelText('Note')).toBeNull();
    });

    it('no livro, mostra só as notas dele, na ordem do texto', async () => {
      const later = {
        ...NOTE,
        id: 'n4',
        text: 'Later.',
        passages: [{ ...IN_FREUD, startBlockId: 'b3', endBlockId: 'b3' }],
      };
      openBook(BOOK, {
        [url]: () => Response.json([later, ELSEWHERE, NOTE]),
      });
      fireEvent.click(await screen.findByRole('tab', { name: 'Notes' }));
      const fields =
        await screen.findAllByLabelText<HTMLTextAreaElement>(/^Note on/);
      expect(fields.map((f) => f.value)).toEqual(['Old words.', 'Later.']);
    });

    it('junta um trecho a uma nota de outro livro', async () => {
      const added: unknown[] = [];
      let works = false;
      vi.spyOn(crypto, 'randomUUID').mockReturnValue('0-0-0-0-1');
      openBook(BOOK, {
        [url]: () => Response.json([ELSEWHERE, GONE]),
        [`PUT ${url}/n2/passages/0-0-0-0-1`]: (init?: RequestInit) => {
          if (!works) return failure(500, 'unknown');
          added.push(JSON.parse(init?.body as string));
          return new Response(null, { status: 204 });
        },
      });
      const text = (await screen.findByText('dois')).firstChild!;
      document.getSelection()?.setBaseAndExtent(text, 0, text, 4);
      fireEvent.click(await button('Add note'));
      fireEvent.click(await button('Add this passage to an existing note'));
      const search = screen.getByLabelText('Search your notes');
      fireEvent.change(search, { target: { value: 'HABITO' } });
      expect(screen.queryByText('Lost book.')).toBeNull();
      const choice = await screen.findByRole('button', { name: /hábito/ });
      fireEvent.click(choice);
      expect((await screen.findByRole('alert')).textContent).toContain(
        'wasn’t added',
      );
      works = true;
      fireEvent.click(choice);

      // A nota abre com os dois trechos, e o do outro livro leva até ele.
      const field = await screen.findByLabelText<HTMLTextAreaElement>(
        'Note on: second nature',
      );
      expect(document.activeElement).toBe(field);
      expect(field.selectionStart).toBe(ELSEWHERE.text.length);
      expect(added).toMatchObject([{ ...PASSAGE, sourceId: 'freud' }]);
      expect(document.querySelector('[data-note="n2"]')).toBeTruthy();
      const link = screen.getByRole('link', { name: 'Philosophy of Mind' });
      expect(link.getAttribute('href')).toBe('/read/hegel?at=h1');
    });

    it('a página reúne as notas de todos os livros, com busca', async () => {
      const saved: string[] = [];
      openNotes([NOTE, ELSEWHERE, GONE], {
        [`PUT ${url}/n2`]: (init?: RequestInit) => {
          saved.push((JSON.parse(init?.body as string) as Note).text);
          return new Response(null, { status: 204 });
        },
      });
      expect(await screen.findByText('3 notes')).toBeTruthy();
      expect(
        screen.getByText('Symposium, no longer in your library'),
      ).toBeTruthy();

      const search = screen.getByLabelText('Search your notes');
      fireEvent.change(search, { target: { value: 'nature habito' } });
      expect(await screen.findByText('1 of 3 notes')).toBeTruthy();
      // Editar a nota não a tira da tela, mesmo sem as palavras da busca.
      const field = screen.getByLabelText('Note on: second nature');
      fireEvent.change(field, { target: { value: 'Outra coisa.' } });
      fireEvent.blur(field);
      expect(await screen.findByText('Saved')).toBeTruthy();
      expect(saved).toEqual(['Outra coisa.']);
      expect(field.isConnected).toBe(true);

      fireEvent.change(search, { target: { value: 'nothing like this' } });
      expect(await screen.findByText(/No note has all/)).toBeTruthy();
    });

    it('tira um trecho da nota depois de confirmar', async () => {
      const both = {
        ...NOTE,
        passages: [IN_FREUD, ...ELSEWHERE.passages],
      };
      openNotes([both], {
        [`DELETE ${url}/n1/passages/x2`]: () =>
          new Response(null, { status: 204 }),
      });
      fireEvent.click(await button('Remove passage: second nature'));
      fireEvent.click(await button('Take it out'));
      await vi.waitFor(() =>
        expect(screen.queryByText('second nature')).toBeNull(),
      );
      // Com um trecho só, não há o que tirar.
      expect(screen.queryByRole('button', { name: /passage/ })).toBeNull();
    });

    it('quem sai do livro ainda escrevendo encontra o texto novo', async () => {
      let text = NOTE.text;
      let finish = () => {};
      openBook(BOOK, {
        [url]: () => Response.json([{ ...NOTE, text }]),
        [`PUT ${url}/n1`]: async (init?: RequestInit) => {
          await new Promise<void>((resolve) => (finish = resolve));
          text = (JSON.parse(init?.body as string) as Note).text;
          return new Response(null, { status: 204 });
        },
      });
      fireEvent.click(await screen.findByRole('tab', { name: 'Notes' }));
      const field = await screen.findByLabelText('Note on: dois');
      fireEvent.change(field, { target: { value: 'Newest.' } });
      // Pela biblioteca, a lista de notas é buscada de novo.
      fireEvent.click(screen.getByRole('link', { name: 'Library' }));
      fireEvent.click(await screen.findByRole('link', { name: 'Notes' }));
      expect(await screen.findByText('Opening your notes…')).toBeTruthy();
      await vi.waitFor(() => {
        finish();
        expect(screen.getByDisplayValue('Newest.')).toBeTruthy();
      });
    });

    it('um texto que não foi salvo continua lá na outra tela', async () => {
      openBook(BOOK, {
        [url]: () => Response.json([NOTE]),
        [`PUT ${url}/n1`]: () => failure(409, 'text_mismatch'),
      });
      fireEvent.click(await screen.findByRole('tab', { name: 'Notes' }));
      const field = await screen.findByLabelText('Note on: dois');
      fireEvent.change(field, { target: { value: 'Unsaved.' } });
      fireEvent.click(screen.getByRole('link', { name: 'Library' }));
      fireEvent.click(await screen.findByRole('link', { name: 'Notes' }));
      expect(await screen.findByDisplayValue('Unsaved.')).toBeTruthy();
      expect((await screen.findByRole('alert')).textContent).toContain(
        'isn’t saved',
      );
    });
  });

  it('marca um capítulo como lido, e o sumário mostra', async () => {
    openBook(BOOK, {
      'PUT /api/sources/freud/sections/s1/read': () =>
        Response.json({ read: true, sectionIds: ['s1'] }),
    });
    fireEvent.click(await screen.findByLabelText('I’ve read this'));
    expect(await screen.findByRole('img', { name: 'Read' })).toBeTruthy();
  });

  describe('mapa do capítulo', () => {
    const OFFER = { model: 'Claude', costUsd: 0.031 };
    const POINT = {
      id: 'p1',
      kind: 'concept',
      term: 'das Unheimliche',
      text: 'What was once familiar.',
      blockId: 'b2',
      quote: 'dois',
      yours: false,
      ai: {
        kind: 'concept',
        term: 'das Unheimliche',
        text: 'What was once familiar.',
        rating: null as string | null,
        comment: '',
      },
    };
    const REVIEW = { rating: null as string | null, missing: '' };
    const MAPPED = {
      map: { dropped: 1, points: [POINT], review: REVIEW },
      offer: OFFER,
      obstacle: null,
    };
    const url = '/api/sources/freud/sections/s1/map';
    const openMap = async (book: Book, routes: typeof api.routes) => {
      openBook(book, routes);
      fireEvent.click(await screen.findByRole('tab', { name: 'Map' }));
    };

    it('mostra o custo antes, faz o mapa e leva ao trecho', async () => {
      let made = false;
      let finish = () => {};
      await openMap(BOOK, {
        '/api/sources/freud/maps': () => Response.json(made ? ['s1'] : []),
        [url]: () =>
          Response.json(
            made ? MAPPED : { map: null, offer: OFFER, obstacle: null },
          ),
        [`POST ${url}`]: async () => {
          await new Promise<void>((resolve) => (finish = resolve));
          made = true;
          return Response.json(MAPPED, { status: 201 });
        },
      });
      expect(await screen.findByText(/for about \$0\.03/)).toBeTruthy();
      fireEvent.click(await button('Map this chapter'));
      expect(await screen.findByText(/Reading the chapter/)).toBeTruthy();

      // Sair da aba e voltar não oferece pagar de novo.
      fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
      fireEvent.click(screen.getByRole('tab', { name: 'Map' }));
      expect(await screen.findByText(/Reading the chapter/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /map/i })).toBeNull();

      finish();
      expect(await screen.findByText(/1 point was left out/)).toBeTruthy();
      scrolled.mockClear();
      fireEvent.click(await button('dois'));
      expect(scrolled).toHaveBeenCalledOnce();
    });

    it('numa subseção, continua com o mapa do capítulo em volta', async () => {
      const [first, second] = BOOK.sections;
      await openMap(
        {
          ...BOOK,
          sections: [
            { ...second!, id: 's0', title: 'Capítulo', blocks: [] },
            { ...first!, level: 2 },
          ],
        },
        {
          '/api/sources/freud/maps': () => Response.json(['s0']),
          '/api/sources/freud/sections/s0/map': () => Response.json(MAPPED),
        },
      );
      expect(await screen.findByText('das Unheimliche')).toBeTruthy();
    });

    it('corrige um ponto, e avisa se não salvou', async () => {
      let point = POINT;
      let works = false;
      await openMap(BOOK, {
        '/api/sources/freud/maps': () => Response.json(['s1']),
        [url]: () =>
          Response.json({ ...MAPPED, map: { dropped: 0, points: [point] } }),
        'PATCH /api/sources/freud/map-points/p1': (init?: RequestInit) => {
          if (!works) return failure(500, 'unknown');
          const change = JSON.parse(init?.body as string) as typeof POINT;
          point = { ...point, ...change, yours: true };
          return Response.json({ id: 'p1' });
        },
      });
      fireEvent.click(await button('Edit: das Unheimliche'));
      const kind = await screen.findByLabelText('Kind');
      fireEvent.change(kind, { target: { value: 'argument' } });
      expect(screen.queryByLabelText(/Concept, in/)).toBeNull();
      const text = screen.getByLabelText('What the passage says');
      fireEvent.change(text, { target: { value: ' My words. ' } });
      fireEvent.click(await button('Save'));
      expect((await screen.findByRole('alert')).textContent).toContain(
        'wasn’t saved',
      );
      works = true;
      fireEvent.click(await button('Save'));
      expect(await screen.findByText('Yours')).toBeTruthy();
      expect(point).toMatchObject({
        kind: 'argument',
        term: '',
        text: 'My words.',
      });
      expect(screen.getByRole('heading', { name: 'Arguments' })).toBeTruthy();
    });

    it('um trecho selecionado vira um ponto do mapa', async () => {
      const sent: unknown[] = [];
      openBook(BOOK, {
        '/api/sources/freud/maps': () => Response.json(['s1']),
        [url]: () =>
          Response.json({
            ...MAPPED,
            map: {
              dropped: 0,
              points: sent.map(() => ({ ...POINT, text: 'Mine.' })),
            },
          }),
        [`POST ${url}/points`]: (init: RequestInit) => {
          sent.push(JSON.parse(init.body as string));
          return Response.json({ id: 'p1' }, { status: 201 });
        },
      });
      const select = async (from: string, to: string) => {
        const start = (await screen.findByText(from)).firstChild!;
        const end = (await screen.findByText(to)).firstChild!;
        document.getSelection()?.setBaseAndExtent(start, 0, end, 4);
      };
      await select('dois', 'dois');
      fireEvent.click(await button('Add to map'));
      const text = await screen.findByLabelText('What the passage says');
      fireEvent.change(text, { target: { value: 'Mine.' } });
      fireEvent.click(await button('Save'));
      expect(await screen.findByText(/Mine\./)).toBeTruthy();
      expect(screen.queryByRole('form', { name: 'New point' })).toBeNull();
      expect(sent).toEqual([
        {
          kind: 'argument',
          term: '',
          text: 'Mine.',
          blockId: 'b2',
          startOffset: 0,
          endOffset: 4,
          quote: 'dois',
        },
      ]);

      // O segundo capítulo não tem mapa.
      await select('três', 'três');
      await button('Highlight');
      expect(screen.queryByRole('button', { name: 'Add to map' })).toBeNull();
    });

    it('avalia cada ponto com um toque, e o mapa inteiro', async () => {
      let ai = POINT.ai;
      let review = REVIEW;
      let works = false;
      await openMap(BOOK, {
        '/api/sources/freud/maps': () => Response.json(['s1']),
        [url]: () =>
          Response.json({
            ...MAPPED,
            map: {
              dropped: 0,
              points: [
                { ...POINT, text: 'My version.', yours: true, ai },
                { ...POINT, id: 'p2', text: 'Mine.', yours: true, ai: null },
              ],
              review,
            },
          }),
        'PUT /api/sources/freud/map-points/p1/review': (init?: RequestInit) => {
          if (!works) return failure(500, 'unknown');
          ai = { ...ai, ...(JSON.parse(init?.body as string) as typeof ai) };
          return new Response(null, { status: 204 });
        },
        [`PUT ${url}/review`]: (init?: RequestInit) => {
          review = JSON.parse(init?.body as string) as typeof REVIEW;
          return new Response(null, { status: 204 });
        },
      });
      expect(screen.queryByRole('button', { name: 'Partly' })).toBeNull();
      fireEvent.click(await button('Evaluate this map'));
      // Só o ponto da IA se avalia, pelo que ela escreveu.
      expect(screen.getByText(/The AI wrote:.*once familiar/)).toBeTruthy();
      expect(screen.getByText('0 of 1 points rated')).toBeTruthy();

      const pressed = async (name: string) =>
        (await button(name)).getAttribute('aria-pressed');
      fireEvent.click(await button('Partly'));
      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(await pressed('Partly')).toBe('false');
      works = true;
      fireEvent.click(await button('Partly'));
      expect(await screen.findByText('1 of 1 points rated')).toBeTruthy();
      expect(await pressed('Partly')).toBe('true');

      fireEvent.click(await button('Add a comment'));
      const comment = screen.getByLabelText('Comment');
      fireEvent.change(comment, { target: { value: 'Too strong.' } });
      fireEvent.click(await button('Save'));
      expect(await screen.findByText(/Your comment: Too strong/)).toBeTruthy();
      expect(ai).toMatchObject({ rating: 'partly', comment: 'Too strong.' });

      fireEvent.click(await button('Mixed'));
      await vi.waitFor(() => expect(review.rating).toBe('mixed'));
      const missing = screen.getByLabelText('What is missing?');
      fireEvent.change(missing, { target: { value: 'The condition.' } });
      fireEvent.click(await button('Save'));
      await vi.waitFor(() =>
        expect(review).toEqual({ rating: 'mixed', missing: 'The condition.' }),
      );
    });

    it('só remove o mapa depois de confirmar', async () => {
      let removed = false;
      await openMap(BOOK, {
        '/api/sources/freud/maps': () => Response.json(removed ? [] : ['s1']),
        [url]: () =>
          Response.json(
            removed
              ? { ...MAPPED, map: null }
              : {
                  ...MAPPED,
                  map: { dropped: 0, points: [{ ...POINT, yours: true }] },
                },
          ),
        [`DELETE ${url}`]: () => {
          removed = true;
          return new Response(null, { status: 204 });
        },
      });
      fireEvent.click(await button('Remove map…'));
      expect(screen.getByText(/the points you wrote or edited\?/)).toBeTruthy();
      expect(removed).toBe(false);
      fireEvent.click(await button('Remove map'));
      expect(await button('Map this chapter')).toBeTruthy();
    });

    it('explica quando não dá e quando falha', async () => {
      let obstacle: string | null = null;
      await openMap(BOOK, {
        '/api/sources/freud/maps': () => Response.json([]),
        [url]: () =>
          Response.json({
            map: null,
            offer: obstacle ? null : OFFER,
            obstacle,
          }),
        [`POST ${url}`]: () => {
          obstacle = 'limit_reached';
          return Response.json({ error: 'model_failed' }, { status: 502 });
        },
      });
      fireEvent.click(await button('Map this chapter'));
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('didn’t work');
      expect(await screen.findByText(/this month’s limit/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /map/i })).toBeNull();
    });
  });

  it('avisa quando o livro não existe ou não é mais compartilhado', async () => {
    open(
      {
        ...signedIn,
        '/api/sources/freud': () => failure(404, 'not_found'),
        '/api/sources/freud/reading': () => failure(404, 'not_found'),
      },
      '/read/freud',
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      'isn’t in your library',
    );
  });
});
