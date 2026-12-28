import { schema } from '@atlas/db';
import { createTestDb } from '@atlas/db/testing';
import { asc, eq } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import type { FileStore } from './files.ts';
import { MAX_FILE_BYTES, sourceRoutes } from './sources.ts';

const { blocks, sections, sources, users } = schema;

let db: Awaited<ReturnType<typeof createTestDb>>;
const stored = new Map<string, Uint8Array>();
const files: FileStore = {
  save: (key, bytes) => Promise.resolve(void stored.set(key, bytes)),
  delete: (key) => Promise.resolve(void stored.delete(key)),
};

beforeAll(async () => {
  db = await createTestDb();
  await db.insert(users).values([
    { id: 'ana', name: 'Ana', email: 'ana@example.com' },
    { id: 'bia', name: 'Bia', email: 'bia@example.com' },
  ]);
});
afterAll(() => db.$client.close());
beforeEach(async () => {
  await db.delete(sources);
  stored.clear();
});

/** As rotas com a pessoa já logada; o login é testado em app.test.ts. */
function as(id: string) {
  const app = new Hono<{ Variables: { user: { id: string } } }>();
  app.use(async (c, next) => {
    c.set('user', { id });
    await next();
  });
  return app.route('/', sourceRoutes(db, files));
}

type Content = string | Uint8Array<ArrayBuffer>;
const TEXT = 'Chapter 1\n\num\n\ndois';

function upload(id: string, content: Content = TEXT, name = 'Freud.txt') {
  const body = new FormData();
  body.set('file', new File([content], name));
  return as(id).request('/', { method: 'POST', body });
}

const send = (id: string, method: string, path: string, body?: unknown) =>
  as(id).request(path, { method, body: JSON.stringify(body) });

async function uploaded(id = 'ana') {
  const res = await upload(id);
  return ((await res.json()) as { id: string }).id;
}

const library = async (id: string) =>
  (await as(id).request('/')).json() as Promise<
    { title: string; mine: boolean }[]
  >;

it('guarda o original e o texto em ordem', async () => {
  const res = await upload('ana');
  expect(res.status).toBe(201);
  expect(await res.json()).toMatchObject({
    title: 'Freud',
    format: 'text',
    status: 'ready',
    visibility: 'private',
    mine: true,
  });

  const [original] = stored.values();
  expect(new TextDecoder().decode(original)).toBe(TEXT);
  const rows = await db.select().from(blocks).orderBy(asc(blocks.position));
  expect(rows.map((b) => [b.position, b.kind, b.text])).toEqual([
    [0, 'heading', 'Chapter 1'],
    [1, 'paragraph', 'um'],
    [2, 'paragraph', 'dois'],
  ]);
  expect(await db.$count(sections)).toBe(1);
});

it('a resposta não mostra o endereço do arquivo nem o dono', async () => {
  await upload('ana');
  const [source] = await library('ana');
  expect(source).not.toHaveProperty('fileKey');
  expect(source).not.toHaveProperty('ownerId');
});

it('aceita um livro com mais parágrafos do que cabe em um comando', async () => {
  await upload('ana', 'parágrafo\n\n'.repeat(12_000));
  expect(await db.$count(blocks)).toBe(12_000);
}, 20_000);

it.each<[string, Content, string, number, string]>([
  ['formato desconhecido', 'x', 'livro.docx', 415, 'unsupported_format'],
  ['EPUB quebrado', 'x', 'livro.epub', 422, 'invalid'],
  ['arquivo vazio', '', 'livro.txt', 422, 'empty'],
  [
    'arquivo grande demais',
    new Uint8Array(MAX_FILE_BYTES + 1),
    'livro.txt',
    413,
    'too_large',
  ],
])('recusa %s sem guardar nada', async (_, content, name, status, error) => {
  const res = await upload('ana', content, name);
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual({ error });
  expect(stored.size).toBe(0);
  expect(await db.$count(sources)).toBe(0);
});

it('se o banco falhar, o arquivo não fica perdido', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect((await upload('desconhecida')).status).toBe(500);
  expect(stored.size).toBe(0);
});

it('a convidada só vê o livro depois de compartilhado', async () => {
  const id = await uploaded();
  expect(await library('bia')).toEqual([]);
  await db
    .update(sources)
    .set({ visibility: 'shared' })
    .where(eq(sources.id, id));
  expect(await library('bia')).toMatchObject([{ title: 'Freud', mine: false }]);
});

interface Book {
  sections: {
    id: string;
    title: string;
    byAuthor: boolean;
    blocks: object[];
  }[];
}

it('entrega o livro inteiro, em ordem, só a quem pode ler', async () => {
  const id = await uploaded();
  const res = await as('ana').request(`/${id}`);
  expect(await res.json()).toMatchObject({
    title: 'Freud',
    mine: true,
    sections: [
      {
        title: 'Chapter 1',
        byAuthor: true,
        blocks: [
          { kind: 'heading', text: 'Chapter 1', page: null },
          { kind: 'paragraph', text: 'um' },
          { kind: 'paragraph', text: 'dois' },
        ],
      },
    ],
  });
  expect((await as('bia').request(`/${id}`)).status).toBe(404);
  expect((await as('ana').request('/nao-e-um-id')).status).toBe(404);

  await db.update(sources).set({ visibility: 'shared' });
  expect(await (await as('bia').request(`/${id}`)).json()).toMatchObject({
    mine: false,
    sections: [{ title: 'Chapter 1' }],
  });
});

it('guarda o PDF original inteiro, junto com o texto', async () => {
  const text =
    'BT /F1 10 Tf 40 300 Td (um texto com mais de vinte letras) Tj ET';
  const pdf = strToU8(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Count 1/Kids[4 0 R]>>endobj
3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Courier>>endobj
4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Resources<</Font<</F1 3 0 R>>>>/Contents 5 0 R>>endobj
5 0 obj<</Length ${text.length}>>stream\n${text}\nendstream endobj
trailer<</Root 1 0 R>>`);
  const size = pdf.length;
  const res = await upload('ana', pdf, 'livro.PDF');
  expect(await res.json()).toMatchObject({ title: 'livro', format: 'pdf' });
  expect([...stored.values()].map((bytes) => bytes.length)).toEqual([size]);
  expect(await db.$count(blocks)).toBe(1);
});

it('o itálico de um EPUB chega até quem lê', async () => {
  const book = zipSync({
    'META-INF/container.xml': strToU8('<rootfile full-path="b.opf"/>'),
    'b.opf': strToU8(
      `<package><manifest><item id="a" href="a.html"/></manifest>
        <spine><itemref idref="a"/></spine></package>`,
    ),
    'a.html': strToU8('<p>um <i>trieb</i></p><p>dois</p>'),
  });
  const res = await upload('ana', book, 'livro.epub');
  const { id } = (await res.json()) as { id: string };
  expect(await (await as('ana').request(`/${id}`)).json()).toMatchObject({
    sections: [
      {
        blocks: [
          {
            text: 'um trieb',
            styles: [{ style: 'italic', start: 3, end: 8 }],
          },
          { text: 'dois', styles: [] },
        ],
      },
    ],
  });
});

it('marcar uma seção como de outra pessoa vale para as subseções dela', async () => {
  const text = ['1', '2', '3', '4']
    .map((n) => `Chapter ${n}\n\nx`)
    .join('\n\n');
  const res = await upload('ana', text);
  const { id } = (await res.json()) as { id: string };
  // 1 > (2 > 3), 4
  for (const [title, level] of [
    ['Chapter 2', 2],
    ['Chapter 3', 3],
  ] as const) {
    await db.update(sections).set({ level }).where(eq(sections.title, title));
  }
  const book = async () =>
    (await (await as('ana').request(`/${id}`)).json()) as Book;
  const authors = async () => (await book()).sections.map((s) => s.byAuthor);
  const mark = async (who: string, index: number, byAuthor: unknown) => {
    const section = (await book()).sections[index];
    const path = `/${id}/sections/${section?.id}`;
    return (await send(who, 'PATCH', path, { byAuthor })).status;
  };

  expect(await mark('ana', 1, false)).toBe(200);
  expect(await authors()).toEqual([true, false, false, true]);
  expect(await mark('ana', 0, false)).toBe(200);
  expect(await authors()).toEqual([false, false, false, true]);
  expect(await mark('ana', 3, false)).toBe(200);
  expect(await mark('ana', 0, true)).toBe(200);
  expect(await authors()).toEqual([true, true, true, false]);

  expect(await mark('ana', 0, 'x')).toBe(400);
  await db.update(sources).set({ visibility: 'shared' });
  expect(await mark('bia', 0, false)).toBe(404);
  expect(await authors()).toEqual([true, true, true, false]);
});

it('corrige os dados do livro', async () => {
  const id = await uploaded();
  const changes = { title: ' Além ', author: 'Freud', language: 'DE' };
  const res = await send('ana', 'PATCH', `/${id}`, changes);
  expect(await res.json()).toMatchObject({
    title: 'Além',
    author: 'Freud',
    language: 'de',
  });
});

it.each([
  { title: ' ' },
  { title: 1 },
  { language: '??' },
  { ownerId: 'bia' },
  { visibility: 'public' },
  {},
  null,
])('recusa a mudança %j', async (body) => {
  const id = await uploaded();
  expect((await send('ana', 'PATCH', `/${id}`, body)).status).toBe(400);
});

it('compartilha um livro e volta a deixá-lo privado', async () => {
  const id = await uploaded();
  const change = async (who: string, visibility: string) =>
    (await send(who, 'PATCH', `/${id}`, { visibility })).status;

  expect(await change('bia', 'shared')).toBe(404);
  expect(await library('bia')).toEqual([]);

  expect(await change('ana', 'shared')).toBe(200);
  expect(await library('bia')).toMatchObject([
    { title: 'Freud', visibility: 'shared', mine: false },
  ]);
  expect(await change('bia', 'private')).toBe(404);

  expect(await change('ana', 'private')).toBe(200);
  expect(await library('bia')).toEqual([]);
  expect((await as('bia').request(`/${id}`)).status).toBe(404);
});

it('apaga o livro, o texto e o arquivo', async () => {
  const id = await uploaded();
  expect((await send('ana', 'DELETE', `/${id}`)).status).toBe(204);
  expect(stored.size).toBe(0);
  expect(await db.$count(blocks)).toBe(0);
});

it('ninguém muda nem apaga um livro dos outros, mesmo compartilhado', async () => {
  const id = await uploaded();
  await db.update(sources).set({ visibility: 'shared' });
  expect((await send('bia', 'PATCH', `/${id}`, { title: 'x' })).status).toBe(
    404,
  );
  expect((await send('bia', 'DELETE', `/${id}`)).status).toBe(404);
  expect((await send('bia', 'DELETE', '/nao-e-um-id')).status).toBe(404);
  expect(await library('ana')).toMatchObject([{ title: 'Freud' }]);
  expect(stored.size).toBe(1);
});
