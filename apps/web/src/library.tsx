import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { type ChangeEvent, type FormEvent, useState } from 'react';

import {
  ApiError,
  deleteSource,
  listSources,
  type LibrarySource,
  type Source,
  updateSource,
  uploadSource,
} from './api.ts';
import { field } from './form.ts';
import { SignOut } from './app.tsx';
import { languageName, languageOptions, percent } from './format.ts';
import { useSession } from './session.ts';

const LIBRARY = ['sources'];

export function Library() {
  const session = useSession();
  const library = useQuery({ queryKey: LIBRARY, queryFn: listSources });
  // Um livro por vez com o formulário aberto. Depois do envio, é o que acabou de chegar.
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="library">
      <header>
        <h1>Atlas</h1>
        <div className="account">
          <Link to="/notes">Notes</Link>
          {session.data?.status === 'signed-in' && (
            <>
              {session.data.user.admin && <Link to="/metrics">Metrics</Link>}
              <span>{session.data.user.name}</span>
            </>
          )}
          <SignOut />
        </div>
      </header>
      <main>
        <div className="shelf-head">
          <h2>Library</h2>
          <AddBooks onAdded={setEditing} />
        </div>
        {library.isPending ? (
          <p role="status">Opening your library…</p>
        ) : library.isError ? (
          <div className="notice">
            <p role="alert">Your library didn’t load.</p>
            <button onClick={() => void library.refetch()}>Try again</button>
          </div>
        ) : library.data.length === 0 ? (
          <p className="empty">
            Nothing here yet. Add an EPUB, a PDF or a plain text file, and Atlas
            will split it into chapters you can read.
          </p>
        ) : (
          <ul className="shelf">
            {library.data.map((source) => (
              <li key={source.id}>
                {editing === source.id ? (
                  <Details source={source} onClose={() => setEditing(null)} />
                ) : (
                  <Entry source={source} onEdit={() => setEditing(source.id)} />
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

const PROBLEMS: Record<string, string> = {
  unsupported_format: 'Atlas reads EPUB, PDF and plain text (.txt) files.',
  too_large: 'This file is too large for Atlas. The limit is 20 MB.',
  protected: 'This book is copy-protected, so Atlas can’t open it.',
  empty:
    'There is no text in this file. If it’s a scanned PDF, Atlas can’t read it yet.',
  invalid: 'The file looks damaged. Try downloading it again.',
};

const problemOf = (error: unknown) =>
  (error instanceof ApiError && error.code && PROBLEMS[error.code]) ||
  (error instanceof ApiError && error.status >= 500
    ? 'Atlas couldn’t save this file. The file is fine: the problem is in Atlas.'
    : 'The upload didn’t finish. Try again.');

function AddBooks({ onAdded }: { onAdded: (id: string | null) => void }) {
  const queryClient = useQueryClient();
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const added: Source[] = [];
      const failed: { name: string; problem: string }[] = [];
      // Um de cada vez: um arquivo ruim não impede os outros.
      for (const file of files) {
        try {
          added.push(await uploadSource(file));
        } catch (error) {
          // Sem login, os próximos também falhariam.
          if (error instanceof ApiError && error.status === 401) throw error;
          failed.push({ name: file.name, problem: problemOf(error) });
        }
      }
      return { added, failed };
    },
    onSuccess: async ({ added }) => {
      await queryClient.invalidateQueries({ queryKey: LIBRARY });
      const [only, another] = added;
      onAdded(only && !another ? only.id : null);
    },
  });

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    // Permite escolher o mesmo arquivo de novo depois de um erro.
    event.target.value = '';
    if (files.length > 0) upload.mutate(files);
  };

  const failed = upload.data?.failed ?? [];
  return (
    <>
      <label className="file-button primary" aria-disabled={upload.isPending}>
        {upload.isPending ? 'Adding…' : 'Add books'}
        <input
          type="file"
          accept=".epub,.txt,.pdf"
          multiple
          disabled={upload.isPending}
          onChange={choose}
        />
      </label>
      {(failed.length > 0 || upload.isError) && (
        <ul className="problems" role="alert">
          {upload.isError && <li>{problemOf(upload.error)}</li>}
          {failed.map(({ name, problem }) => (
            <li key={name}>
              <strong>{name}</strong> {problem}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

interface EntryProps {
  source: LibrarySource;
  onEdit: () => void;
}

function Entry({ source, onEdit }: EntryProps) {
  return (
    <div className="entry">
      <Link to="/read/$sourceId" params={{ sourceId: source.id }}>
        <span className="title">{source.title}</span>
        <span className="author">{source.author ?? 'Unknown author'}</span>
      </Link>
      <span className="facts">
        <span>{source.language && languageName(source.language)}</span>
        {source.visibility === 'shared' && (
          <span>{source.mine ? 'Shared' : 'Shared with you'}</span>
        )}
        {source.progress !== null && (
          <span>
            <span className="visually-hidden">Reading progress: </span>
            {percent(source.progress)}
          </span>
        )}
      </span>
      {source.mine && (
        <button
          className="quiet"
          aria-label={`Edit details of ${source.title}`}
          onClick={onEdit}
        >
          Edit
        </button>
      )}
    </div>
  );
}

function Details({ source, onClose }: { source: Source; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState(false);
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: LIBRARY });
    onClose();
  };
  const save = useMutation({
    mutationFn: (form: FormData) =>
      updateSource(source.id, {
        title: field(form, 'title'),
        author: field(form, 'author'),
        language: field(form, 'language'),
        visibility: form.has('shared') ? 'shared' : 'private',
      }),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['book', source.id] });
      await done();
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteSource(source.id),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['book', source.id] });
      await done();
    },
  });
  const busy = save.isPending || remove.isPending;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    save.mutate(new FormData(event.currentTarget));
  };

  return (
    <form
      className="details"
      aria-label={`Details of ${source.title}`}
      onSubmit={submit}
    >
      <p>Files often get these wrong. Fix anything that looks off.</p>
      <label>
        Title
        <input
          name="title"
          defaultValue={source.title}
          maxLength={500}
          required
          autoFocus
        />
      </label>
      <label>
        Author
        <input
          name="author"
          defaultValue={source.author ?? ''}
          maxLength={500}
        />
      </label>
      <label>
        Language of the text
        <select name="language" defaultValue={source.language ?? ''}>
          <option value="">Not sure</option>
          {languageOptions(source.language).map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div>
        <label className="check">
          <input
            type="checkbox"
            name="shared"
            defaultChecked={source.visibility === 'shared'}
          />
          Shared with everyone invited to Atlas
        </label>
        <p className="hint">
          They can read the book. Your highlights and progress stay private.
          Share only what you have the right to share.
        </p>
      </div>
      {(save.isError || remove.isError) && (
        <p role="alert">
          {save.isError
            ? 'The changes were not saved.'
            : 'The book is still here.'}{' '}
          Try again.
        </p>
      )}
      {removing ? (
        <div className="actions">
          <p>
            {source.visibility === 'shared'
              ? 'Remove this book for everyone, with its file and all their highlights? Notes on it are kept.'
              : 'Remove this book, with its file and highlights? Your notes on it are kept.'}
          </p>
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => remove.mutate()}
          >
            Remove book
          </button>
          <button type="button" onClick={() => setRemoving(false)}>
            Keep it
          </button>
        </div>
      ) : (
        <div className="actions">
          <button className="primary" disabled={busy}>
            Save
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="quiet push"
            onClick={() => setRemoving(true)}
          >
            Remove…
          </button>
        </div>
      )}
    </form>
  );
}
