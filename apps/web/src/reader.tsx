import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { memo, useEffect, useRef, useState } from 'react';

import {
  ApiError,
  type Block,
  type Book,
  getBook,
  type Section,
  setByAuthor,
} from './api.ts';

export function Reader({ sourceId }: { sourceId: string }) {
  const book = useQuery({
    queryKey: ['book', sourceId],
    queryFn: () => getBook(sourceId),
    // O texto não muda depois do envio.
    staleTime: Infinity,
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 2,
  });

  if (book.isPending) {
    return (
      <div className="notice">
        <p role="status">Opening the book…</p>
      </div>
    );
  }
  if (book.isError) {
    const missing = book.error instanceof ApiError && book.error.status === 404;
    return (
      <div className="notice">
        <p role="alert">
          {missing
            ? 'This book isn’t in your library. It may have been removed, or is no longer shared.'
            : 'The book didn’t load.'}
        </p>
        {!missing && (
          <button onClick={() => void book.refetch()}>Try again</button>
        )}
        <Link to="/">Go to your library</Link>
      </div>
    );
  }
  return <OpenBook book={book.data} />;
}

type Drawer = 'contents' | 'study' | null;

function OpenBook({ book }: { book: Book }) {
  const [currentId, setCurrentId] = useState(book.sections[0]?.id);
  // Em telas estreitas, os painéis abrem por cima do texto, um de cada vez.
  const [drawer, setDrawer] = useState<Drawer>(null);
  const toggle = (name: Drawer) =>
    setDrawer((open) => (open === name ? null : name));
  const current = book.sections.find((s) => s.id === currentId);
  useCurrentSection(setCurrentId);

  useEffect(() => {
    const previous = document.title;
    document.title = `${book.title} · Atlas`;
    return () => {
      document.title = previous;
    };
  }, [book.title]);

  useEffect(() => {
    if (!drawer) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawer(null);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [drawer]);

  const goTo = (id: string) => {
    const section = document.getElementById(id);
    section?.scrollIntoView();
    // Quem usa teclado ou leitor de tela continua a partir do capítulo escolhido.
    section?.focus({ preventScroll: true });
    setDrawer(null);
  };

  return (
    <div className="reader" data-drawer={drawer}>
      <header>
        <Link to="/">Library</Link>
        <h1>
          {book.title}
          {book.author && <span> {book.author}</span>}
        </h1>
        <button
          className="only-narrow"
          aria-expanded={drawer === 'contents'}
          onClick={() => toggle('contents')}
        >
          Contents
        </button>
        <button
          className="only-medium"
          aria-expanded={drawer === 'study'}
          onClick={() => toggle('study')}
        >
          Study
        </button>
      </header>
      <Contents
        sections={book.sections}
        currentId={currentId}
        onChoose={goTo}
      />
      <main lang={book.language ?? undefined}>
        <Text sections={book.sections} author={book.author} />
      </main>
      <Study book={book} current={current} />
      {drawer && (
        <button
          className="backdrop"
          aria-label="Close panel"
          onClick={() => setDrawer(null)}
        />
      )}
    </div>
  );
}

// Logo abaixo de onde uma seção para quando é escolhida no sumário (`scroll-margin-top`).
const READING_LINE = 110;

/** A seção atual é a última que já passou do alto da tela. */
function useCurrentSection(onChange: (id: string) => void) {
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current: Element | undefined;
      for (const section of document.querySelectorAll('.reader main section')) {
        if (current && section.getBoundingClientRect().top > READING_LINE)
          break;
        current = section;
      }
      if (current) onChange(current.id);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, [onChange]);
}

interface ContentsProps {
  sections: Section[];
  currentId: string | undefined;
  onChoose: (id: string) => void;
}

function Contents({ sections, currentId, onChoose }: ContentsProps) {
  const currentItem = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // jsdom não implementa a rolagem.
    currentItem.current?.scrollIntoView?.({ block: 'nearest' });
  }, [currentId]);

  return (
    <nav className="contents" aria-label="Contents">
      <ol>
        {sections.map((section) => (
          <li key={section.id} data-level={Math.min(section.level, 4)}>
            <button
              ref={section.id === currentId ? currentItem : undefined}
              aria-current={section.id === currentId ? 'location' : undefined}
              data-other-author={!section.byAuthor || undefined}
              onClick={() => onChoose(section.id)}
            >
              {section.title ?? 'Opening pages'}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// O texto é a parte pesada da tela e não muda enquanto a pessoa rola ou abre painéis.
const Text = memo(function Text({
  sections,
  author,
}: {
  sections: Section[];
  author: string | null;
}) {
  const pages = newPages(sections);
  return sections.map((section, index) => (
    <section
      key={section.id}
      id={section.id}
      tabIndex={-1}
      aria-label={section.title ?? 'Opening pages'}
    >
      {/* Só no começo do trecho de outra pessoa, para não repetir em cada subseção. */}
      {!section.byAuthor && sections[index - 1]?.byAuthor !== false && (
        <p className="other-author" lang="en">
          Not written by {author ?? 'the author'}
        </p>
      )}
      {section.blocks.map((block) => (
        <TextBlock
          key={block.id}
          block={block}
          level={section.level}
          page={pages.get(block.id)}
        />
      ))}
    </section>
  ));
});

/** O número aparece só no primeiro bloco de cada página, como na margem de um livro. */
function newPages(sections: Section[]): Map<string, string> {
  const pages = new Map<string, string>();
  let last: string | null = null;
  for (const block of sections.flatMap((s) => s.blocks)) {
    if (block.page && block.page !== last) pages.set(block.id, block.page);
    last = block.page ?? last;
  }
  return pages;
}

interface TextBlockProps {
  block: Block;
  level: number;
  page: string | undefined;
}

function TextBlock({ block, level, page }: TextBlockProps) {
  const Tag =
    block.kind === 'heading'
      ? level === 1
        ? 'h2'
        : 'h3'
      : block.kind === 'quote'
        ? 'blockquote'
        : 'p';
  return (
    <div className={`block ${block.kind}`}>
      {page && (
        <span className="page" lang="en">
          <span className="visually-hidden">Page </span>
          {page}
        </span>
      )}
      {/* O endereço de um trecho conta caracteres daqui: só o texto do bloco entra. */}
      <Tag data-block={block.id}>{block.text}</Tag>
    </div>
  );
}

const TABS = ['Notes', 'Reading', 'Links'] as const;
type Tab = (typeof TABS)[number];

function Study({
  book,
  current,
}: {
  book: Book;
  current: Section | undefined;
}) {
  const [tab, setTab] = useState<Tab>('Reading');
  return (
    <aside className="study" aria-label="Study">
      <div role="tablist" aria-label="Study panel">
        {TABS.map((name) => (
          <button
            key={name}
            role="tab"
            id={`tab-${name}`}
            aria-selected={tab === name}
            aria-controls="tab-panel"
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'Notes' && (
          <p>
            Your notes on this book will live here. They come in a later step.
          </p>
        )}
        {tab === 'Links' && (
          <p>
            Related passages from other authors, and from your own notes, will
            appear here. They come in a later step.
          </p>
        )}
        {tab === 'Reading' && current && (
          <ReadingNow book={book} section={current} />
        )}
      </div>
    </aside>
  );
}

function ReadingNow({ book, section }: { book: Book; section: Section }) {
  const queryClient = useQueryClient();
  const mark = useMutation({
    mutationFn: (byAuthor: boolean) =>
      setByAuthor(book.id, section.id, byAuthor),
    onSuccess: ({ byAuthor, sectionIds }) => {
      const changed = new Set(sectionIds);
      queryClient.setQueryData<Book>(
        ['book', book.id],
        (old) =>
          old && {
            ...old,
            sections: old.sections.map((s) =>
              changed.has(s.id) ? { ...s, byAuthor } : s,
            ),
          },
      );
    },
  });

  return (
    <>
      <p className="now" lang={book.language ?? undefined}>
        {section.title ?? 'Opening pages'}
      </p>
      {book.mine ? (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={section.byAuthor}
              disabled={mark.isPending}
              onChange={(event) => mark.mutate(event.target.checked)}
            />
            Written by {book.author ?? 'the author'}
          </label>
          <p className="hint">
            Uncheck it for a translator’s or editor’s introduction. It also
            applies to the parts inside this one.
          </p>
          {mark.isError && <p role="alert">That wasn’t saved. Try again.</p>}
        </>
      ) : (
        !section.byAuthor && <p>Not written by {book.author ?? 'the author'}</p>
      )}
    </>
  );
}
