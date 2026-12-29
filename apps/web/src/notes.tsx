import {
  type QueryClient,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import {
  ApiError,
  type Book,
  deleteNote,
  listNotes,
  type Note,
  type Passage,
  saveNote,
} from './api.ts';

/** O mesmo limite da API. */
const MAX_NOTE_LENGTH = 20_000;
const SAVE_AFTER_MS = 800;

/** Uma nota que a pessoa abriu e que talvez ainda não tenha texto. */
export type NoteDraft = Pick<Note, 'id' | 'passage'>;

export const newDraft = (passage: Passage | null): NoteDraft => ({
  id: crypto.randomUUID(),
  passage,
});

const keyOf = (sourceId: string) => ['notes', sourceId];

export const useNotes = (sourceId: string) =>
  useQuery({
    queryKey: keyOf(sourceId),
    queryFn: () => listNotes(sourceId),
    // Busca a cada abertura do livro. Depois, a tela é que sabe o texto mais novo:
    // buscar de novo poderia trocar o que a pessoa acabou de escrever.
    gcTime: 0,
    staleTime: Infinity,
  });

const update = (
  queryClient: QueryClient,
  sourceId: string,
  change: (old: Note[]) => Note[],
) =>
  queryClient.setQueryData<Note[]>(
    keyOf(sourceId),
    (old) => old && change(old),
  );

interface Props {
  book: Book;
  draft: NoteDraft | null;
  onDraft: (draft: NoteDraft | null) => void;
  /** A nota aberta por um clique no texto. Um objeto novo a cada clique. */
  opened: { id: string } | null;
  onGoToPassage: (passage: Passage) => void;
}

export function Notes({ book, draft, onDraft, opened, onGoToPassage }: Props) {
  const notes = useNotes(book.id);
  if (!notes.data) {
    return notes.isError ? (
      <>
        <p role="alert">Your notes didn’t load.</p>
        <button onClick={() => void notes.refetch()}>Try again</button>
      </>
    ) : (
      <p role="status">Opening your notes…</p>
    );
  }
  const others = notes.data.filter((note) => note.id !== draft?.id);
  const started = notes.data.find((note) => note.id === draft?.id);
  // A nota nova fica no topo enquanto a pessoa escreve, sem pular de lugar.
  const shown = [
    ...(draft ? [started ?? { ...draft, text: '' }] : []),
    ...others,
  ];
  return (
    <div className="notes">
      <button onClick={() => onDraft(newDraft(null))}>New note</button>
      {shown.length === 0 && (
        <p className="hint">
          Write about this book, or select a passage in the text to write about
          it. Only you can see your notes.
        </p>
      )}
      {shown.length > 0 && (
        <ul>
          {shown.map((note) => (
            <li key={note.id}>
              <NoteEditor
                book={book}
                note={note}
                isNew={note.id === draft?.id}
                opened={opened?.id === note.id ? opened : null}
                onGoToPassage={onGoToPassage}
                onRemoved={() => {
                  if (note.id === draft?.id) onDraft(null);
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NoteEditor({
  book,
  note,
  isNew,
  opened,
  onGoToPassage,
  onRemoved,
}: {
  book: Book;
  note: Note;
  isNew: boolean;
  opened: Props['opened'];
  onGoToPassage: Props['onGoToPassage'];
  onRemoved: () => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState(note.text);
  const [removing, setRemoving] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** O último texto que foi para a API. */
  const [sent, setSent] = useState(note.text);
  const saveKey = ['note', note.id];

  const save = useMutation({
    mutationKey: saveKey,
    // Um pedido por vez: um texto antigo não pode chegar depois do novo.
    scope: { id: `note:${note.id}` },
    mutationFn: (next: Note) => saveNote(book.id, next),
    // Uma falha de rede passa sozinha; uma recusa da API, não.
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 2,
    // Quem troca de aba e volta encontra o que escreveu, mesmo antes da resposta.
    onMutate: (next) =>
      update(queryClient, book.id, (old) =>
        old.some(({ id }) => id === next.id)
          ? old.map((n) => (n.id === next.id ? next : n))
          : [...old, next],
      ),
  });
  const remove = useMutation({
    scope: { id: `note:${note.id}` },
    mutationFn: async () => {
      try {
        await deleteNote(book.id, note.id);
      } catch (error) {
        // Já não existe: apagada em outra aba, ou nunca chegou a ser salva.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => {
      onRemoved();
      update(queryClient, book.id, (old) =>
        old.filter(({ id }) => id !== note.id),
      );
    },
  });
  // O pedido continua se a pessoa muda de aba, e o estado dele também.
  const last = useMutationState({
    filters: { mutationKey: saveKey, exact: true },
    select: ({ state }) => state.status,
  }).at(-1);

  const flush = () => {
    clearTimeout(timer.current);
    if (remove.isPending || remove.isSuccess) return;
    if (!text.trim() || text === sent) return;
    setSent(text);
    save.mutate({ ...note, text });
  };
  const onFlush = useEffectEvent(flush);

  useEffect(() => {
    timer.current = setTimeout(() => onFlush(), SAVE_AFTER_MS);
    return () => clearTimeout(timer.current);
  }, [text]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') onFlush();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      // A pessoa trocou de aba ou de livro antes de o texto ser salvo.
      onFlush();
    };
  }, []);

  useEffect(() => {
    if (!opened) return;
    // jsdom não implementa a rolagem.
    field.current?.scrollIntoView?.({ block: 'center' });
    field.current?.focus({ preventScroll: true });
  }, [opened]);

  const language = book.language ?? undefined;
  const written = last !== undefined || note.text !== '';
  let status = '';
  if (text !== sent || last === 'pending') status = 'Saving…';
  else if (last === 'success') status = 'Saved';
  if (!text.trim()) status = written ? 'An empty note isn’t saved.' : '';

  return (
    <article className="note">
      {note.passage && (
        <button
          className="quote"
          lang={language}
          onClick={() => onGoToPassage(note.passage!)}
        >
          <span>{note.passage.quote}</span>
        </button>
      )}
      <textarea
        ref={field}
        aria-label={
          note.passage ? `Note on: ${note.passage.quote.slice(0, 60)}` : 'Note'
        }
        placeholder="What do you think?"
        rows={3}
        value={text}
        maxLength={MAX_NOTE_LENGTH}
        autoFocus={isNew}
        onChange={(event) => setText(event.target.value)}
        onBlur={flush}
      />
      {removing ? (
        <div className="actions">
          <p>Remove this note?</p>
          <button
            className="danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Remove note
          </button>
          <button onClick={() => setRemoving(false)}>Keep it</button>
        </div>
      ) : (
        <div className="point-actions">
          <span className="hint" role="status">
            {last === 'error' ? '' : status}
          </span>
          <button
            className="quiet"
            onClick={() => {
              if (written || text.trim()) setRemoving(true);
              else onRemoved();
            }}
          >
            Remove
          </button>
        </div>
      )}
      {last === 'error' && (
        <p role="alert">
          This note isn’t saved.{' '}
          <button onClick={() => save.mutate({ ...note, text })}>
            Try again
          </button>
        </p>
      )}
      {remove.isError && (
        <p role="alert">The note wasn’t removed. Try again.</p>
      )}
    </article>
  );
}
