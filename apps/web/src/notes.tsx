import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';

import {
  addNotePassage,
  ApiError,
  type Book,
  type Note,
  type NotePassage,
} from './api.ts';
import { NoteEditor } from './note-editor.tsx';
import {
  newDraft,
  passagesIn,
  searchNotes,
  updateNotes,
  useNotes,
} from './note-list.ts';

interface Props {
  book: Book;
  draft: Note | null;
  onDraft: (draft: Note | null) => void;
  /** A nota aberta por um clique no texto. Um objeto novo a cada clique. */
  opened: { id: string } | null;
  onOpen: (id: string) => void;
  onGoToBlock: (blockId: string) => void;
}

/** As notas do livro aberto: as que começaram nele e as que citam um trecho dele. */
export function Notes({
  book,
  draft,
  onDraft,
  opened,
  onOpen,
  onGoToBlock,
}: Props) {
  const notes = useNotes();
  const [choosingFor, setChoosingFor] = useState<Note | null>(null);
  const here = useMemo(
    () => inBookOrder(notes.data ?? [], book),
    [notes.data, book],
  );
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
  const passage = draft?.passages[0];
  if (draft && passage && choosingFor === draft) {
    return (
      <ChooseNote
        notes={notes.data}
        passage={passage}
        onAdded={(id) => {
          setChoosingFor(null);
          onDraft(null);
          onOpen(id);
        }}
        onCancel={() => setChoosingFor(null)}
      />
    );
  }

  const started = notes.data.find((note) => note.id === draft?.id);
  // A nota nova fica no topo enquanto a pessoa escreve, sem pular de lugar.
  const shown = [
    ...(draft ? [started ?? draft] : []),
    ...here.filter((note) => note.id !== draft?.id),
  ];
  return (
    <div className="notes">
      <div className="notes-head">
        <button onClick={() => onDraft(newDraft(book, null))}>New note</button>
        <Link to="/notes">All your notes</Link>
      </div>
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
                note={note}
                bookId={book.id}
                isNew={note.id === draft?.id}
                opened={opened?.id === note.id ? opened : null}
                onGoToPassage={onGoToBlock}
                onRemoved={() => {
                  if (note.id === draft?.id) onDraft(null);
                }}
              >
                {passage && notes.data.length > 0 && (
                  <button
                    className="quiet"
                    onClick={() => setChoosingFor(draft)}
                  >
                    Add this passage to an existing note
                  </button>
                )}
              </NoteEditor>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Pelo primeiro trecho de cada nota neste livro. As sem trecho ficam no fim. */
function inBookOrder(notes: Note[], book: Book): Note[] {
  const order = new Map(
    book.sections
      .flatMap((section) => section.blocks)
      .map((block, index) => [block.id, index]),
  );
  return notes
    .flatMap((note) => {
      const places = passagesIn(note, book.id).map((p) => ({
        block: order.get(p.startBlockId) ?? Infinity,
        offset: p.startOffset,
      }));
      if (places.length === 0 && note.sourceId !== book.id) return [];
      const [first] = places.sort(compare);
      return [{ note, ...(first ?? { block: Infinity, offset: 0 }) }];
    })
    .sort(compare)
    .map(({ note }) => note);
}

interface Place {
  block: number;
  offset: number;
}
const compare = (a: Place, b: Place) =>
  a.block === b.block ? a.offset - b.offset : a.block < b.block ? -1 : 1;

/** Junta o trecho a uma nota que já existe, deste ou de outro livro. */
function ChooseNote({
  notes,
  passage,
  onAdded,
  onCancel,
}: {
  notes: Note[];
  passage: NotePassage;
  onAdded: (noteId: string) => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState('');
  const found = searchNotes(notes, query);
  return (
    <div className="notes">
      <h2>Which note?</h2>
      <blockquote className="quote" lang={passage.language ?? undefined}>
        <span>{passage.quote}</span>
      </blockquote>
      <input
        type="search"
        aria-label="Search your notes"
        placeholder="Search your notes"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {found.length === 0 && <p role="status">No note has all these words.</p>}
      <ul className="choices">
        {found.map((note) => (
          <li key={note.id}>
            <Choice
              note={note}
              passage={passage}
              onAdded={() => onAdded(note.id)}
            />
          </li>
        ))}
      </ul>
      <button onClick={onCancel}>Write a new note instead</button>
    </div>
  );
}

function Choice({
  note,
  passage,
  onAdded,
}: {
  note: Note;
  passage: NotePassage;
  onAdded: () => void;
}) {
  const queryClient = useQueryClient();
  const add = useMutation({
    // Espera a nota terminar de salvar.
    scope: { id: `note:${note.id}` },
    mutationFn: () => addNotePassage(note.id, passage),
    onSuccess: () => {
      updateNotes(queryClient, (old) =>
        old.map((n) =>
          n.id === note.id ? { ...n, passages: [...n.passages, passage] } : n,
        ),
      );
      onAdded();
    },
  });
  const full =
    add.error instanceof ApiError && add.error.code === 'too_many_passages';
  return (
    <>
      <button disabled={add.isPending} onClick={() => add.mutate()}>
        <span className="choice-text">{note.text}</span>
        <small>{note.sourceTitle}</small>
      </button>
      {add.isError && (
        <p role="alert">
          {full
            ? 'This note already has 50 passages, the most it can hold.'
            : 'The passage wasn’t added. Try again.'}
        </p>
      )}
    </>
  );
}
