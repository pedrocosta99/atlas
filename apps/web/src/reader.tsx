import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  memo,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  addHighlight,
  ApiError,
  type Block,
  type Book,
  getBook,
  getReading,
  type Highlight,
  type Note,
  type Passage,
  type Reading,
  removeHighlight,
  savePosition,
  type Section,
} from './api.ts';
import { canAddToMap, useMappedSections } from './chapter-map.tsx';
import { percent } from './format.ts';
import { Highlighter } from './highlighter.tsx';
import { newDraft, passagesIn, useNotes } from './note-list.ts';
import {
  type Mark,
  marksByBlock,
  splitText,
  type TextPart,
} from './passage.ts';
import { Study, type Tab } from './study.tsx';
import { findBlock, useReadingPlace } from './use-reading-place.ts';

/** Tentar de novo não ajuda quando a resposta é "não pode" ou "não existe". */
const retry = (count: number, error: Error) =>
  !(error instanceof ApiError && error.status < 500) && count < 2;

interface ReaderProps {
  sourceId: string;
  /** O parágrafo de um trecho, quando a pessoa vem de uma nota. */
  at?: string | undefined;
}

export function Reader({ sourceId, at }: ReaderProps) {
  const book = useQuery({
    queryKey: ['book', sourceId],
    queryFn: () => getBook(sourceId),
    // O texto não muda depois do envio.
    staleTime: Infinity,
    retry,
  });
  const reading = useQuery({
    queryKey: ['reading', sourceId],
    queryFn: () => getReading(sourceId),
    // Busca de novo a cada abertura: a pessoa pode ter lido em outro aparelho.
    gcTime: 0,
    retry,
  });

  if (book.data && reading.data) {
    return <OpenBook book={book.data} reading={reading.data} at={at} />;
  }
  const error = book.error ?? reading.error;
  if (!error) {
    return (
      <div className="notice">
        <p role="status">Opening the book…</p>
      </div>
    );
  }
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <div className="notice">
      <p role="alert">
        {missing
          ? 'This book isn’t in your library. It may have been removed, or is no longer shared.'
          : 'The book didn’t load.'}
      </p>
      {!missing && (
        <button
          onClick={() => {
            if (book.isError) void book.refetch();
            if (reading.isError) void reading.refetch();
          }}
        >
          Try again
        </button>
      )}
      <Link to="/">Go to your library</Link>
    </div>
  );
}

type Drawer = 'contents' | 'study' | null;

function OpenBook({
  book,
  reading,
  at,
}: {
  book: Book;
  reading: Reading;
  at: string | undefined;
}) {
  const text = useRef<HTMLElement>(null);
  const highlights = useHighlights(book.id);
  const queryClient = useQueryClient();
  const place = useMutation({
    mutationFn: (blockId: string) => savePosition(book.id, blockId),
    // A biblioteca mostra o progresso.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sources'] }),
  });
  const { sectionId: currentId, progress } = useReadingPlace({
    startAt: at ?? reading.blockId,
    firstSectionId: book.sections[0]?.id,
    onSave: place.mutate,
  });
  const notes = useNotes();
  const [noteDraft, setNoteDraft] = useState<Note | null>(null);
  const [openedNote, setOpenedNote] = useState<{ id: string } | null>(null);
  const marks = useMemo(
    () =>
      marksByBlock(book.sections, [
        ...reading.highlights.map((h) => ({
          ...h,
          kind: 'highlight' as const,
        })),
        ...(notes.data ?? []).flatMap((note) =>
          passagesIn(note, book.id).map((passage) => ({
            ...passage,
            id: note.id,
            kind: 'note' as const,
          })),
        ),
      ]),
    [book.id, book.sections, reading.highlights, notes.data],
  );
  // Em telas estreitas, os painéis abrem por cima do texto, um de cada vez.
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [tab, setTab] = useState<Tab>(at ? 'Notes' : 'Reading');
  const maps = useMappedSections(book.id);
  const [forMap, setForMap] = useState<Passage | null>(null);
  const toggle = (name: Drawer) =>
    setDrawer((open) => (open === name ? null : name));
  const current = book.sections.find((s) => s.id === currentId);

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

  const goToHighlight = ({ id, startBlockId }: Highlight) => {
    const mark = document.querySelector(`[data-highlight="${CSS.escape(id)}"]`);
    // Um destaque mais novo pode cobrir este por inteiro.
    if (mark) mark.scrollIntoView({ block: 'center' });
    else findBlock(startBlockId)?.scrollIntoView();
    setDrawer(null);
  };

  const goToBlock = (blockId: string) => {
    const block = findBlock(blockId);
    block?.scrollIntoView({ block: 'center' });
    // Mostra por um instante qual parágrafo sustenta o ponto do mapa.
    block?.animate?.(
      { backgroundColor: ['var(--mark)', 'transparent'] },
      { duration: 2000, easing: 'ease-in' },
    );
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
        <span className="progress">
          <span className="visually-hidden">Reading progress: </span>
          {percent(progress)}
        </span>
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
        readIds={reading.readSectionIds}
        currentId={currentId}
        onChoose={goTo}
      />
      <main ref={text} lang={book.language ?? undefined}>
        <Text sections={book.sections} author={book.author} marks={marks} />
      </main>
      <Highlighter
        text={text}
        busy={highlights.busy}
        failed={highlights.failed}
        onAdd={highlights.add}
        onRemove={highlights.remove}
        canMap={(passage) => canAddToMap(book, passage, maps.data)}
        onMap={(passage) => {
          setForMap(passage);
          setTab('Map');
          setDrawer('study');
        }}
        onNote={(passage) => {
          setNoteDraft(newDraft(book, passage));
          setTab('Notes');
          setDrawer('study');
        }}
        onOpenNote={(id) => {
          setOpenedNote({ id });
          setTab('Notes');
          setDrawer('study');
        }}
      />
      <Study
        tab={tab}
        onTab={setTab}
        book={book}
        reading={reading}
        section={current}
        onGoTo={goToHighlight}
        onRemove={highlights.remove}
        onGoToBlock={goToBlock}
        passage={forMap}
        onPassageDone={() => setForMap(null)}
        noteDraft={noteDraft}
        onNoteDraft={setNoteDraft}
        openedNote={openedNote}
        onOpenNote={(id) => setOpenedNote({ id })}
      />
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

function useHighlights(sourceId: string) {
  const queryClient = useQueryClient();
  const update = (change: (old: Highlight[]) => Highlight[]) =>
    queryClient.setQueryData<Reading>(
      ['reading', sourceId],
      (old) => old && { ...old, highlights: change(old.highlights) },
    );
  const add = useMutation({
    mutationFn: (passage: Passage) => addHighlight(sourceId, passage),
    onSuccess: async (highlight) => {
      update((old) => [...old, highlight]);
      // A API devolve a lista na ordem do texto.
      await queryClient.invalidateQueries({ queryKey: ['reading', sourceId] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeHighlight(sourceId, id),
    onSuccess: (_, id) => update((old) => old.filter((h) => h.id !== id)),
  });
  return {
    busy: add.isPending || remove.isPending,
    failed: add.isError || remove.isError,
    add: (passage: Passage, done: () => void) =>
      add.mutate(passage, { onSuccess: done }),
    remove: (id: string, done?: () => void) =>
      remove.mutate(id, { onSuccess: () => done?.() }),
  };
}

interface ContentsProps {
  sections: Section[];
  readIds: string[];
  currentId: string | undefined;
  onChoose: (id: string) => void;
}

function Contents({ sections, readIds, currentId, onChoose }: ContentsProps) {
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
              <span>{section.title ?? 'Opening pages'}</span>
              {readIds.includes(section.id) && (
                <span className="done" role="img" aria-label="Read">
                  ✓
                </span>
              )}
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
  marks,
}: {
  sections: Section[];
  author: string | null;
  marks: Map<string, Mark[]>;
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
          marks={marks.get(block.id)}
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
  marks: Mark[] | undefined;
}

const TextBlock = memo(function TextBlock({
  block,
  level,
  page,
  marks,
}: TextBlockProps) {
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
      <Tag data-block={block.id}>
        {marks || block.styles.length > 0
          ? splitText(block.text, marks ?? [], block.styles).map((part) => (
              <StyledPart key={part.start} part={part} />
            ))
          : block.text}
      </Tag>
    </div>
  );
});

function StyledPart({ part }: { part: TextPart }) {
  let content: ReactNode = part.text;
  if (part.bold) content = <strong>{content}</strong>;
  if (part.italic) content = <em>{content}</em>;
  if (!part.highlightId && !part.noteId) return content;
  const Tag = part.highlightId ? 'mark' : 'span';
  return (
    <Tag data-highlight={part.highlightId} data-note={part.noteId}>
      {content}
    </Tag>
  );
}
