import { useMutation, useQueryClient } from '@tanstack/react-query';

import {
  type Book,
  type Highlight,
  type Note,
  type Passage,
  type Reading,
  type Section,
  setByAuthor,
  setSectionRead,
} from './api.ts';
import { ChapterMapPanel } from './chapter-map.tsx';
import { Notes } from './notes.tsx';

const TABS = ['Notes', 'Reading', 'Map', 'Links'] as const;
export type Tab = (typeof TABS)[number];

interface Props {
  tab: Tab;
  onTab: (tab: Tab) => void;
  book: Book;
  reading: Reading;
  section: Section | undefined;
  onGoTo: (highlight: Highlight) => void;
  onRemove: (id: string) => void;
  onGoToBlock: (blockId: string) => void;
  passage: Passage | null;
  onPassageDone: () => void;
  noteDraft: Note | null;
  onNoteDraft: (draft: Note | null) => void;
  openedNote: { id: string } | null;
  onOpenNote: (id: string) => void;
}

export function Study({
  tab,
  onTab,
  book,
  reading,
  section,
  onGoTo,
  onRemove,
  onGoToBlock,
  passage,
  onPassageDone,
  noteDraft,
  onNoteDraft,
  openedNote,
  onOpenNote,
}: Props) {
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
            onClick={() => onTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'Notes' && (
          <Notes
            book={book}
            draft={noteDraft}
            onDraft={onNoteDraft}
            opened={openedNote}
            onOpen={onOpenNote}
            onGoToBlock={onGoToBlock}
          />
        )}
        {tab === 'Links' && (
          <p>
            Related passages from other authors, and from your own notes, will
            appear here. They come in a later step.
          </p>
        )}
        {tab === 'Map' && section && (
          <ChapterMapPanel
            book={book}
            section={section}
            onGoToBlock={onGoToBlock}
            passage={passage}
            onPassageDone={onPassageDone}
          />
        )}
        {tab === 'Reading' && (
          <>
            {section && (
              <ReadingNow book={book} reading={reading} section={section} />
            )}
            <Highlights
              book={book}
              highlights={reading.highlights}
              onGoTo={onGoTo}
              onRemove={onRemove}
            />
          </>
        )}
      </div>
    </aside>
  );
}

function ReadingNow({
  book,
  reading,
  section,
}: Pick<Props, 'book' | 'reading'> & { section: Section }) {
  const queryClient = useQueryClient();
  const markRead = useMutation({
    mutationFn: (read: boolean) => setSectionRead(book.id, section.id, read),
    onSuccess: ({ read, sectionIds }) =>
      queryClient.setQueryData<Reading>(
        ['reading', book.id],
        (old) =>
          old && {
            ...old,
            readSectionIds: [
              ...old.readSectionIds.filter((id) => !sectionIds.includes(id)),
              ...(read ? sectionIds : []),
            ],
          },
      ),
  });
  const markAuthor = useMutation({
    mutationFn: (byAuthor: boolean) =>
      setByAuthor(book.id, section.id, byAuthor),
    onSuccess: ({ byAuthor, sectionIds }) =>
      queryClient.setQueryData<Book>(
        ['book', book.id],
        (old) =>
          old && {
            ...old,
            sections: old.sections.map((s) =>
              sectionIds.includes(s.id) ? { ...s, byAuthor } : s,
            ),
          },
      ),
  });
  const index = book.sections.indexOf(section);
  const hasParts = (book.sections[index + 1]?.level ?? 0) > section.level;

  return (
    <section className="now">
      <h2 lang={book.language ?? undefined}>
        {section.title ?? 'Opening pages'}
      </h2>
      <label className="check">
        <input
          type="checkbox"
          checked={reading.readSectionIds.includes(section.id)}
          disabled={markRead.isPending}
          onChange={(event) => markRead.mutate(event.target.checked)}
        />
        I’ve read this
      </label>
      {book.mine ? (
        <label className="check">
          <input
            type="checkbox"
            checked={section.byAuthor}
            disabled={markAuthor.isPending}
            onChange={(event) => markAuthor.mutate(event.target.checked)}
          />
          Written by {book.author ?? 'the author'}
        </label>
      ) : (
        !section.byAuthor && <p>Not written by {book.author ?? 'the author'}</p>
      )}
      <p className="hint">
        {book.mine && 'Uncheck the author for a translator’s introduction. '}
        {hasParts && 'Changes here also apply to the parts inside.'}
      </p>
      {(markRead.isError || markAuthor.isError) && (
        <p role="alert">That wasn’t saved. Try again.</p>
      )}
    </section>
  );
}

function Highlights({
  book,
  highlights,
  onGoTo,
  onRemove,
}: Pick<Props, 'book' | 'onGoTo' | 'onRemove'> & { highlights: Highlight[] }) {
  return (
    <section className="highlights" aria-labelledby="highlights-title">
      <h2 id="highlights-title">Highlights</h2>
      {highlights.length === 0 ? (
        <p className="hint">Select a passage in the text to highlight it.</p>
      ) : (
        <ul>
          {highlights.map((highlight) => (
            <li key={highlight.id}>
              <button
                className="quote"
                lang={book.language ?? undefined}
                onClick={() => onGoTo(highlight)}
              >
                <span>{highlight.quote}</span>
              </button>
              <button
                className="quiet"
                aria-label={`Remove highlight: ${highlight.quote.slice(0, 60)}`}
                onClick={() => onRemove(highlight.id)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
