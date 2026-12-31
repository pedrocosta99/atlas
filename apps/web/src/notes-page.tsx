import { Link } from '@tanstack/react-router';
import { useState } from 'react';

import type { Note } from './api.ts';
import { NoteEditor } from './note-editor.tsx';
import { searchNotes, useNotes } from './note-list.ts';

/** As notas de todos os livros, até dos que já não existem. */
export function NotesPage() {
  const notes = useNotes();
  return (
    <div className="library">
      <header>
        <h1>Atlas</h1>
        <Link to="/">Library</Link>
      </header>
      <main>
        <div className="shelf-head">
          <h2>Notes</h2>
        </div>
        {notes.isPending ? (
          <p role="status">Opening your notes…</p>
        ) : notes.isError ? (
          <div className="notice">
            <p role="alert">Your notes didn’t load.</p>
            <button onClick={() => void notes.refetch()}>Try again</button>
          </div>
        ) : notes.data.length === 0 ? (
          <p className="empty">
            Nothing here yet. Open a book, select a passage and choose Add note.
          </p>
        ) : (
          <AllNotes notes={notes.data} />
        )}
      </main>
    </div>
  );
}

function AllNotes({ notes }: { notes: Note[] }) {
  // Quem casa com a busca é decidido quando a pessoa busca, e não a cada letra
  // escrita numa nota: editar a nota não pode fazê-la sumir da tela.
  const [search, setSearch] = useState<{ query: string; ids: Set<string> }>();
  const found = search?.query.trim()
    ? notes.filter(({ id }) => search.ids.has(id))
    : notes;
  const total = `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`;
  return (
    <div className="notes">
      <input
        type="search"
        aria-label="Search your notes"
        placeholder="Search notes, passages, books"
        value={search?.query ?? ''}
        onChange={({ target: { value: query } }) =>
          setSearch({
            query,
            ids: new Set(searchNotes(notes, query).map(({ id }) => id)),
          })
        }
      />
      <p className="hint" role="status">
        {found.length === notes.length
          ? total
          : found.length === 0
            ? 'No note has all these words.'
            : `${found.length} of ${total}`}
      </p>
      <ul>
        {found.map((note) => (
          <li key={note.id}>
            <NoteEditor note={note} />
          </li>
        ))}
      </ul>
    </div>
  );
}
