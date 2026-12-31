import { type QueryClient, useQuery } from '@tanstack/react-query';

import { type Book, listNotes, type Note, type Passage } from './api.ts';

/** Todas as notas da pessoa. A leitura e a página Notes usam a mesma lista. */
const NOTES = ['notes'];
/** Cada nota salva num pedido com esta chave e o id dela. */
export const saveKeyOf = (id: string) => ['note', id];

export const useNotes = () =>
  useQuery({
    queryKey: NOTES,
    queryFn: async ({ client }) => {
      await savesDone(client);
      return withUnsaved(client, await listNotes());
    },
    // Busca a cada abertura de tela. Depois, a tela é que sabe o texto mais novo:
    // buscar de novo poderia trocar o que a pessoa acabou de escrever.
    gcTime: 0,
    staleTime: Infinity,
  });

export const updateNotes = (
  client: QueryClient,
  change: (old: Note[]) => Note[],
) => client.setQueryData<Note[]>(NOTES, (old) => old && change(old));

/** Quem sai do livro logo depois de escrever não pode encontrar o texto antigo. */
const savesDone = (client: QueryClient) =>
  new Promise<void>((resolve) => {
    const saving = () => client.isMutating({ mutationKey: ['note'] }) > 0;
    if (!saving()) return resolve();
    const stop = client.getMutationCache().subscribe(() => {
      if (saving()) return;
      stop();
      resolve();
    });
  });

/** O que não foi salvo continua na tela, para a pessoa tentar de novo. */
function withUnsaved(client: QueryClient, saved: Note[]): Note[] {
  const last = new Map(
    client
      .getMutationCache()
      .findAll({ mutationKey: ['note'] })
      .map(({ state }) => [(state.variables as Note).id, state]),
  );
  const unsaved = [...last.values()]
    .filter(({ status }) => status === 'error')
    .map(({ variables }) => variables as Note);
  const texts = new Map(unsaved.map(({ id, text }) => [id, text]));
  const known = new Set(saved.map(({ id }) => id));
  return [
    ...unsaved.filter(({ id }) => !known.has(id)),
    ...saved.map((note) => ({
      ...note,
      text: texts.get(note.id) ?? note.text,
    })),
  ];
}

/** Uma nota que a pessoa abriu e que ainda não tem texto. */
export const newDraft = (book: Book, passage: Passage | null): Note => ({
  id: crypto.randomUUID(),
  text: '',
  sourceId: book.id,
  sourceTitle: book.title,
  passages: passage ? [passageIn(book, passage)] : [],
});

export const passageIn = (book: Book, passage: Passage) => ({
  ...passage,
  id: crypto.randomUUID(),
  sourceId: book.id,
  sourceTitle: book.title,
  language: book.language,
});

/** Os trechos da nota que estão neste livro, com o endereço completo. */
export const passagesIn = (note: Note, bookId: string) =>
  note.passages.filter(
    (p): p is typeof p & Passage =>
      p.sourceId === bookId && !!p.startBlockId && !!p.endBlockId,
  );

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Todas as palavras precisam aparecer, sem ligar para acentos nem maiúsculas. */
export function searchNotes(notes: Note[], query: string): Note[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return notes.filter((note) => {
    const content = plain(
      [
        note.text,
        note.sourceTitle,
        ...note.passages.flatMap((p) => [p.quote, p.sourceTitle]),
      ].join('\n'),
    );
    return words.every((word) => content.includes(word));
  });
}
