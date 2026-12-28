import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  ApiError,
  type Book,
  type BookMap,
  type ChapterMap,
  deleteChapterMap,
  getChapterMap,
  listMaps,
  makeChapterMap,
  type Section,
} from './api.ts';
import { dollars } from './format.ts';

interface Props {
  book: Book;
  section: Section;
  onGoToBlock: (blockId: string) => void;
}

const OBSTACLES: Record<NonNullable<ChapterMap['obstacle']>, string> = {
  not_configured: 'Maps aren’t switched on yet.',
  not_by_author:
    'This part isn’t marked as the author’s own words, so there is no argument of theirs to map.',
  too_short: 'This part is too short to map. Choose a longer chapter.',
  too_long: 'This part is too long to map at once. Choose a chapter inside it.',
  limit_reached: 'You’ve reached this month’s limit for making maps.',
};

/**
 * O mapa da seção onde a pessoa está ou, se ela não tiver um, do capítulo em volta.
 * Assim, seguir uma citação até uma subseção não troca o mapa.
 */
export function ChapterMapPanel({ book, section, onGoToBlock }: Props) {
  const maps = useQuery({
    queryKey: ['maps', book.id],
    queryFn: () => listMaps(book.id),
  });
  // Se a lista falhar, a própria seção ainda responde.
  if (maps.isPending) return <p role="status">Looking for a map…</p>;
  const mapped =
    enclosing(book.sections, section).find((s) => maps.data?.includes(s.id)) ??
    section;
  return (
    <SectionMap
      key={mapped.id}
      book={book}
      section={mapped}
      onGoToBlock={onGoToBlock}
    />
  );
}

/** A seção e as que a contêm, de dentro para fora. */
function enclosing(sections: Section[], section: Section): Section[] {
  const chain = [section];
  for (const before of sections.slice(0, sections.indexOf(section)).reverse()) {
    if (before.level < chain.at(-1)!.level) chain.push(before);
  }
  return chain;
}

function SectionMap({ book, section, onGoToBlock }: Props) {
  const queryClient = useQueryClient();
  const key = ['map', book.id, section.id];
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: key }),
      queryClient.invalidateQueries({ queryKey: ['maps', book.id] }),
    ]);
  const chapter = useQuery({
    queryKey: key,
    queryFn: () => getChapterMap(book.id, section.id),
  });
  // Sem nova tentativa automática: cada pedido custa dinheiro.
  const make = useMutation({
    mutationKey: key,
    mutationFn: () => makeChapterMap(book.id, section.id),
    retry: false,
    onSettled: refresh,
  });
  // A pessoa pode ir a outro capítulo e voltar: o pedido continua, e outro clique
  // pagaria duas vezes.
  const last = useMutationState({
    filters: { mutationKey: key },
    select: ({ state }) => state,
  }).at(-1);
  const remove = useMutation({
    mutationFn: () => deleteChapterMap(book.id, section.id),
    onSettled: refresh,
  });

  const title = (
    <h2 lang={book.language ?? undefined}>
      {section.title ?? 'Opening pages'}
    </h2>
  );
  if (!chapter.data) {
    return (
      <div className="map">
        {title}
        {chapter.isError ? (
          <>
            <p role="alert">The map didn’t load.</p>
            <button onClick={() => void chapter.refetch()}>Try again</button>
          </>
        ) : (
          <p role="status">Looking for a map…</p>
        )}
      </div>
    );
  }

  const { map, offer, obstacle } = chapter.data;
  return (
    <div className="map">
      {title}
      {map ? (
        <Points map={map} language={book.language} onGoToBlock={onGoToBlock} />
      ) : (
        !obstacle && (
          <p>
            See what this chapter argues: its main claim, the steps behind it,
            the key concepts and the objections it answers. Every point quotes
            the book.
          </p>
        )
      )}
      {last?.status === 'pending' ? (
        <p role="status">
          Reading the chapter. This can take a few minutes, and you can keep
          reading.
        </p>
      ) : (
        <>
          {last?.error && <p role="alert">{failure(last.error)}</p>}
          {remove.isError && (
            <p role="alert">The map wasn’t removed. Try again.</p>
          )}
          {obstacle && !(map && obstacle === 'not_configured') && (
            <p className="hint">{OBSTACLES[obstacle]}</p>
          )}
          <div className="actions">
            {offer && (
              <button onClick={() => make.mutate()}>
                {map ? 'Make a new map' : 'Map this chapter'}
              </button>
            )}
            {map && (
              <button
                className="quiet"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Remove map
              </button>
            )}
          </div>
          {offer && (
            <p className="hint">
              {map && 'A new map replaces this one. '}
              {offer.model} will read this chapter, for about{' '}
              {dollars(offer.costUsd)}.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function failure(error: Error): string {
  if (error instanceof ApiError && error.code === 'limit_reached') {
    return OBSTACLES.limit_reached;
  }
  return 'The map didn’t work this time. Nothing was changed.';
}

const GROUPS = [
  ['claim', 'Main claim'],
  ['argument', 'Arguments'],
  ['concept', 'Key concepts'],
  ['objection', 'Objections answered'],
] as const;

function Points({
  map,
  language,
  onGoToBlock,
}: {
  map: BookMap;
  language: string | null;
  onGoToBlock: Props['onGoToBlock'];
}) {
  return (
    <>
      <p className="hint">
        Made by AI. The quotes are the book’s own words, but check that each one
        supports its point.
        {map.dropped > 0 &&
          ` ${map.dropped} ${map.dropped === 1 ? 'point was' : 'points were'} left out because the quote wasn’t in the text.`}
      </p>
      {GROUPS.map(([kind, name]) => {
        const points = map.points.filter((point) => point.kind === kind);
        if (points.length === 0) return null;
        return (
          <section key={kind} aria-labelledby={`map-${kind}`}>
            <h3 id={`map-${kind}`}>{name}</h3>
            <ol>
              {points.map((point) => (
                <li key={point.id}>
                  <p>
                    {point.term && (
                      <>
                        <strong lang={language ?? undefined}>
                          {point.term}
                        </strong>
                        {': '}
                      </>
                    )}
                    {point.text}
                  </p>
                  <button
                    className="quote"
                    lang={language ?? undefined}
                    onClick={() => onGoToBlock(point.blockId)}
                  >
                    {point.quote}
                  </button>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </>
  );
}
