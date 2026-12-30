import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import type { MapPoint, MapReview, PointReview } from './api.ts';

const POINT_RATINGS = [
  ['supported', 'Supported'],
  ['partly', 'Partly'],
  ['unsupported', 'Not supported'],
] as const;

const MAP_RATINGS = [
  ['good', 'Good'],
  ['mixed', 'Mixed'],
  ['poor', 'Poor'],
] as const;

function Ratings<T extends string>({
  label,
  options,
  value,
  onChoose,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T | null;
  /** Tocar de novo na mesma opção desfaz. */
  onChoose: (value: T | null) => void;
}) {
  return (
    <div className="ratings" role="group" aria-label={label}>
      {options.map(([option, name]) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChoose(value === option ? null : option)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

const NOT_SAVED = <p role="alert">That wasn’t saved. Try again.</p>;

/** Avalia o que a IA escreveu num ponto, mesmo que a pessoa já o tenha corrigido. */
export function PointReviewer({
  ai,
  edited,
  onSave,
}: {
  ai: NonNullable<MapPoint['ai']>;
  edited: boolean;
  /** Só termina quando a tela já mostra a mudança. */
  onSave: (review: PointReview) => Promise<void>;
}) {
  const [writing, setWriting] = useState(false);
  const [comment, setComment] = useState(ai.comment);
  const save = useMutation({ mutationFn: onSave });
  // A escolha aparece na hora do toque; se falhar, volta ao que estava.
  const rating = save.isPending ? save.variables.rating : ai.rating;

  return (
    <div className="review">
      {edited && (
        <p className="hint">
          The AI wrote: {ai.term && `${ai.term}: `}
          {ai.text}
        </p>
      )}
      <Ratings
        label={`Does the quote support this? ${ai.text.slice(0, 60)}`}
        options={POINT_RATINGS}
        value={rating}
        onChoose={(next) => save.mutate({ rating: next, comment: ai.comment })}
      />
      {writing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(
              { rating, comment },
              { onSuccess: () => setWriting(false) },
            );
          }}
        >
          <textarea
            aria-label="Comment"
            placeholder="What is wrong, or right?"
            rows={3}
            maxLength={2000}
            value={comment}
            autoFocus
            onChange={(event) => setComment(event.target.value)}
          />
          <div className="actions">
            <button className="primary" disabled={save.isPending}>
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setComment(ai.comment);
                setWriting(false);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          {ai.comment && <p className="hint">Your comment: {ai.comment}</p>}
          <button className="quiet" onClick={() => setWriting(true)}>
            {ai.comment ? 'Edit comment' : 'Add a comment'}
          </button>
        </>
      )}
      {save.isError && NOT_SAVED}
    </div>
  );
}

export function MapReviewer({
  review,
  points,
  onSave,
}: {
  review: MapReview;
  points: MapPoint[];
  onSave: (review: MapReview) => Promise<void>;
}) {
  const [missing, setMissing] = useState(review.missing);
  const save = useMutation({ mutationFn: onSave });
  const rating = save.isPending ? save.variables.rating : review.rating;
  const byAi = points.filter((point) => point.ai);
  const rated = byAi.filter((point) => point.ai?.rating).length;

  return (
    <section className="review" aria-labelledby="map-review">
      <h3 id="map-review">The whole map</h3>
      <p className="hint">
        {rated} of {byAi.length} points rated
      </p>
      <Ratings
        label="How good is this map?"
        options={MAP_RATINGS}
        value={rating}
        onChoose={(next) =>
          save.mutate({ rating: next, missing: review.missing })
        }
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate({ rating, missing });
        }}
      >
        <label>
          What is missing?
          <textarea
            rows={3}
            maxLength={2000}
            value={missing}
            onChange={(event) => setMissing(event.target.value)}
          />
        </label>
        {missing.trim() !== review.missing && (
          <button className="primary" disabled={save.isPending}>
            Save
          </button>
        )}
      </form>
      {save.isError && NOT_SAVED}
    </section>
  );
}
