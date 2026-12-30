import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useState } from 'react';

import {
  addMapPoint,
  ApiError,
  type Book,
  type BookMap,
  type ChapterMap,
  deleteChapterMap,
  deleteMapPoint,
  getChapterMap,
  listMaps,
  makeChapterMap,
  type MapPoint,
  type Passage,
  type PointDraft,
  type PointReview,
  reviewMap,
  reviewMapPoint,
  type Section,
  updateMapPoint,
} from './api.ts';
import { dollars } from './format.ts';
import { MapPointForm } from './map-point-form.tsx';
import { MapReviewer, PointReviewer } from './map-review.tsx';

interface Props {
  book: Book;
  section: Section;
  onGoToBlock: (blockId: string) => void;
  /** O trecho escolhido no texto para um ponto novo. */
  passage: Passage | null;
  onPassageDone: () => void;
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
export function ChapterMapPanel({ book, section, ...props }: Props) {
  const maps = useMappedSections(book.id);
  // Se a lista falhar, a própria seção ainda responde.
  if (maps.isPending) return <p role="status">Looking for a map…</p>;
  // Rolar o texto com um ponto novo aberto não pode levar a outro mapa.
  const from = (props.passage && sectionOf(book, props.passage)) ?? section;
  const mapped = mappedSection(book, from, maps.data) ?? section;
  return <SectionMap key={mapped.id} book={book} section={mapped} {...props} />;
}

export const useMappedSections = (sourceId: string) =>
  useQuery({
    queryKey: ['maps', sourceId],
    queryFn: () => listMaps(sourceId),
  });

const sectionOf = (book: Book, { startBlockId }: Passage) =>
  book.sections.find(({ blocks }) => blocks.some((b) => b.id === startBlockId));

const mappedSection = (
  book: Book,
  section: Section,
  mapIds: string[] | undefined,
) => enclosing(book.sections, section).find(({ id }) => mapIds?.includes(id));

/** O mapa só recebe palavras do autor, de um capítulo que já tem mapa. */
export function canAddToMap(
  book: Book,
  passage: Passage,
  mapIds: string[] | undefined,
): boolean {
  const section = sectionOf(book, passage);
  return !!section?.byAuthor && !!mappedSection(book, section, mapIds);
}

/** A seção e as que a contêm, de dentro para fora. */
function enclosing(sections: Section[], section: Section): Section[] {
  const chain = [section];
  for (const before of sections.slice(0, sections.indexOf(section)).reverse()) {
    if (before.level < chain.at(-1)!.level) chain.push(before);
  }
  return chain;
}

function SectionMap({
  book,
  section,
  onGoToBlock,
  passage,
  onPassageDone,
}: Props) {
  const [removing, setRemoving] = useState(false);
  const [reviewing, setReviewing] = useState(false);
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
    onSuccess: () => {
      setRemoving(false);
      onPassageDone();
    },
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
      {map && passage && (
        <MapPointForm
          // Outro trecho começa outro ponto.
          key={`${passage.startBlockId}:${passage.startOffset}:${passage.endOffset}`}
          label="New point"
          quote={passage.quote}
          language={book.language}
          onSave={async (draft) => {
            await addMapPoint(book.id, section.id, draft, passage);
            await refresh();
          }}
          onClose={onPassageDone}
        />
      )}
      {map?.review && (
        <button
          className="review-toggle"
          aria-pressed={reviewing}
          onClick={() => setReviewing(!reviewing)}
        >
          {reviewing ? 'Finish evaluating' : 'Evaluate this map'}
        </button>
      )}
      {map && reviewing && (
        <p className="hint">
          For each point, does its quote support what the AI wrote? Rate the
          good ones too. Your ratings save as you tap, and stay if you make a
          new map.
        </p>
      )}
      {map ? (
        <Points
          map={map}
          reviewing={reviewing}
          onReview={async (id, review) => {
            await reviewMapPoint(book.id, id, review);
            await refresh();
          }}
          language={book.language}
          onGoToBlock={onGoToBlock}
          onUpdate={async (id, draft) => {
            await updateMapPoint(book.id, id, draft);
            await refresh();
          }}
          onRemove={async (id) => {
            await deleteMapPoint(book.id, id);
            await refresh();
          }}
        />
      ) : (
        !obstacle && (
          <p>
            See what this chapter argues: its main claim, the steps behind it,
            the key concepts and the objections it answers. Every point quotes
            the book.
          </p>
        )
      )}
      {map?.review && reviewing && (
        <MapReviewer
          // Um mapa refeito começa outra avaliação.
          key={map.createdAt}
          review={map.review}
          points={map.points}
          onSave={async (review) => {
            await reviewMap(book.id, section.id, review);
            await refresh();
          }}
        />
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
            {map && removing ? (
              <>
                <p>
                  Remove this map
                  {map.points.some((point) => point.yours) &&
                    ', with the points you wrote or edited'}
                  ?
                </p>
                <button
                  className="danger"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate()}
                >
                  Remove map
                </button>
                <button onClick={() => setRemoving(false)}>Keep it</button>
              </>
            ) : (
              <>
                {offer && (
                  <button onClick={() => make.mutate()}>
                    {map ? 'Make a new map' : 'Map this chapter'}
                  </button>
                )}
                {map && (
                  <button className="quiet" onClick={() => setRemoving(true)}>
                    Remove map…
                  </button>
                )}
              </>
            )}
          </div>
          {offer && !removing && (
            <p className="hint">
              {map &&
                'A new map replaces the AI’s points and keeps the ones you wrote or edited. '}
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
  reviewing,
  onReview,
  onGoToBlock,
  onUpdate,
  onRemove,
}: {
  map: BookMap;
  reviewing: boolean;
  onReview: (id: string, review: PointReview) => Promise<void>;
  language: string | null;
  onGoToBlock: Props['onGoToBlock'];
  onUpdate: (id: string, draft: PointDraft) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  return (
    <>
      <p className="hint">
        Made by AI, except the points marked “Yours”. The quotes are the book’s
        own words, but check that each one supports its point. To add a point,
        select a passage in the text.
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
                <PointItem
                  key={point.id}
                  point={point}
                  language={language}
                  reviewing={reviewing}
                  onReview={(review) => onReview(point.id, review)}
                  onGoToBlock={onGoToBlock}
                  onUpdate={(draft) => onUpdate(point.id, draft)}
                  onRemove={() => onRemove(point.id)}
                />
              ))}
            </ol>
          </section>
        );
      })}
    </>
  );
}

function PointItem({
  point,
  language,
  reviewing,
  onReview,
  onGoToBlock,
  onUpdate,
  onRemove,
}: {
  point: MapPoint;
  reviewing: boolean;
  onReview: (review: PointReview) => Promise<void>;
  language: string | null;
  onGoToBlock: Props['onGoToBlock'];
  onUpdate: (draft: PointDraft) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li>
        <MapPointForm
          label="Edit point"
          point={point}
          quote={point.quote}
          language={language}
          onSave={onUpdate}
          onRemove={onRemove}
          onClose={() => setEditing(false)}
        />
      </li>
    );
  }
  return (
    <li>
      <p>
        {point.term && (
          <>
            <strong lang={language ?? undefined}>{point.term}</strong>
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
      {reviewing && point.ai && (
        <PointReviewer ai={point.ai} edited={point.yours} onSave={onReview} />
      )}
      <div className="point-actions">
        {point.yours && <span className="hint">Yours</span>}
        <button
          className="quiet"
          aria-label={`Edit: ${(point.term || point.text).slice(0, 60)}`}
          onClick={() => setEditing(true)}
        >
          Edit
        </button>
      </div>
    </li>
  );
}
