import {
  useMutation,
  useMutationState,
  useQueryClient,
} from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';

import {
  ApiError,
  deleteNote,
  type Note,
  type NotePassage,
  removeNotePassage,
  saveNote,
} from './api.ts';
import { saveKeyOf, updateNotes } from './note-list.ts';

/** O mesmo limite da API. */
const MAX_NOTE_LENGTH = 20_000;
const SAVE_AFTER_MS = 800;

/** Uma nota que salva sozinha enquanto a pessoa escreve. */
export function NoteEditor({
  note,
  isNew = false,
  opened = null,
  bookId,
  onGoToPassage,
  onRemoved,
  children,
}: {
  note: Note;
  isNew?: boolean;
  /** A nota aberta por um clique no texto. Um objeto novo a cada clique. */
  opened?: { id: string } | null;
  /** O livro aberto. Os trechos dele não levam a outra página. */
  bookId?: string | undefined;
  onGoToPassage?: ((blockId: string) => void) | undefined;
  onRemoved?: () => void;
  /** Aparece só enquanto uma nota nova está vazia. */
  children?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState(note.text);
  const [removing, setRemoving] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** O último texto que foi para a API. */
  const [sent, setSent] = useState(note.text);
  const saveKey = saveKeyOf(note.id);

  const save = useMutation({
    mutationKey: saveKey,
    // Um pedido por vez: um texto antigo não pode chegar depois do novo.
    scope: { id: `note:${note.id}` },
    mutationFn: (next: Note) => saveNote(next),
    // Uma falha de rede passa sozinha; uma recusa da API, não.
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 2,
    // Quem troca de aba e volta encontra o que escreveu, mesmo antes da resposta.
    onMutate: (next) =>
      updateNotes(queryClient, (old) =>
        old.some(({ id }) => id === next.id)
          ? old.map((n) => (n.id === next.id ? { ...n, text: next.text } : n))
          : [...old, next],
      ),
  });
  const remove = useMutation({
    scope: { id: `note:${note.id}` },
    mutationFn: async () => {
      try {
        await deleteNote(note.id);
      } catch (error) {
        // Já não existe: apagada em outra aba, ou nunca chegou a ser salva.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => {
      onRemoved?.();
      updateNotes(queryClient, (old) => old.filter(({ id }) => id !== note.id));
      // Um texto que não tinha sido salvo não pode trazer a nota de volta.
      const saves = queryClient.getMutationCache();
      for (const old of saves.findAll({ mutationKey: saveKey })) {
        saves.remove(old);
      }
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
    // No fim, para a pessoa continuar de onde parou.
    const end = field.current?.value.length ?? 0;
    field.current?.setSelectionRange(end, end);
  }, [opened]);

  const quote = note.passages[0]?.quote;
  const written = last !== undefined || note.text !== '';
  let status = '';
  if (text !== sent || last === 'pending') status = 'Saving…';
  else if (last === 'success') status = 'Saved';
  if (!text.trim()) status = written ? 'An empty note isn’t saved.' : '';

  return (
    <article className="note">
      <Passages note={note} bookId={bookId} onGoToPassage={onGoToPassage} />
      <textarea
        ref={field}
        aria-label={quote ? `Note on: ${quote.slice(0, 60)}` : 'Note'}
        placeholder="What do you think?"
        rows={3}
        value={text}
        maxLength={MAX_NOTE_LENGTH}
        autoFocus={isNew}
        onChange={(event) => setText(event.target.value)}
        onBlur={flush}
      />
      {isNew && !written && !text.trim() && children}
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
              else onRemoved?.();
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

type PlaceProps = Pick<
  Parameters<typeof NoteEditor>[0],
  'note' | 'bookId' | 'onGoToPassage'
>;

/** As palavras de cada trecho e, fora do livro dele, de onde ele veio. */
function Passages({ note, bookId, onGoToPassage }: PlaceProps) {
  // Uma nota livre ainda diz sobre qual livro ela é.
  const showBook =
    note.sourceId !== bookId &&
    !note.passages.some((p) => p.sourceTitle === note.sourceTitle);
  return (
    <>
      {showBook && (
        <p className="hint">
          About{' '}
          {note.sourceId ? (
            <Link to="/read/$sourceId" params={{ sourceId: note.sourceId }}>
              {note.sourceTitle}
            </Link>
          ) : (
            `${note.sourceTitle}, no longer in your library`
          )}
        </p>
      )}
      {note.passages.map((passage) => (
        <div key={passage.id} className="note-passage">
          {passage.sourceId && passage.sourceId === bookId ? (
            <button
              className="quote"
              lang={passage.language ?? undefined}
              onClick={() => onGoToPassage?.(passage.startBlockId!)}
            >
              <span>{passage.quote}</span>
            </button>
          ) : (
            <Elsewhere passage={passage} />
          )}
          {/* Com um trecho só, a pessoa apaga a nota. */}
          {note.passages.length > 1 && (
            <RemovePassage noteId={note.id} passage={passage} />
          )}
        </div>
      ))}
    </>
  );
}

function Elsewhere({ passage }: { passage: NotePassage }) {
  const { sourceId, sourceTitle, startBlockId, quote, language } = passage;
  return (
    <>
      {quote ? (
        <blockquote className="quote" lang={language ?? undefined}>
          <span>{quote}</span>
        </blockquote>
      ) : (
        <p className="hint">This passage is no longer shared with you.</p>
      )}
      <p className="hint">
        {sourceId ? (
          <Link
            to="/read/$sourceId"
            params={{ sourceId }}
            search={startBlockId ? { at: startBlockId } : {}}
          >
            {sourceTitle}
          </Link>
        ) : (
          `${sourceTitle}, no longer in your library`
        )}
      </p>
    </>
  );
}

function RemovePassage({
  noteId,
  passage,
}: {
  noteId: string;
  passage: NotePassage;
}) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    scope: { id: `note:${noteId}` },
    mutationFn: async () => {
      try {
        await removeNotePassage(noteId, passage.id);
      } catch (error) {
        // Já saiu da nota em outra aba.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: () =>
      updateNotes(queryClient, (old) =>
        old.map((note) =>
          note.id === noteId
            ? {
                ...note,
                passages: note.passages.filter(({ id }) => id !== passage.id),
              }
            : note,
        ),
      ),
  });
  if (!asking) {
    return (
      <button
        className="quiet"
        aria-label={`Remove passage: ${passage.quote.slice(0, 60)}`}
        onClick={() => setAsking(true)}
      >
        Remove passage
      </button>
    );
  }
  return (
    <div className="actions">
      <p>Take this passage out of the note?</p>
      <button
        className="danger"
        disabled={remove.isPending}
        onClick={() => remove.mutate()}
      >
        Take it out
      </button>
      <button onClick={() => setAsking(false)}>Keep it</button>
      {remove.isError && (
        <p role="alert">The passage wasn’t removed. Try again.</p>
      )}
    </div>
  );
}
