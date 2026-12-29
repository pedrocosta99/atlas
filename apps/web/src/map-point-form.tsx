import { useMutation } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';

import type { MapPoint, PointDraft } from './api.ts';
import { field } from './form.ts';

const KINDS: [MapPoint['kind'], string][] = [
  ['claim', 'Main claim'],
  ['argument', 'Argument'],
  ['concept', 'Key concept'],
  ['objection', 'Objection answered'],
];

interface Props {
  label: string;
  /** O ponto a corrigir, ou nada para escrever um novo. */
  point?: MapPoint;
  quote: string;
  language: string | null;
  /** Só termina quando o mapa na tela já mostra a mudança. */
  onSave: (draft: PointDraft) => Promise<unknown>;
  onRemove?: () => Promise<unknown>;
  onClose: () => void;
}

export function MapPointForm({
  label,
  point,
  quote,
  language,
  onSave,
  onRemove,
  onClose,
}: Props) {
  const [kind, setKind] = useState(point?.kind ?? 'argument');
  const save = useMutation({ mutationFn: onSave, onSuccess: onClose });
  const remove = useMutation({
    mutationFn: async () => onRemove?.(),
    onSuccess: onClose,
  });
  const busy = save.isPending || remove.isPending;

  let problem: ReactNode;
  if (save.isError) problem = 'The point wasn’t saved. Try again.';
  if (remove.isError) problem = 'The point wasn’t removed. Try again.';

  return (
    <form
      className="point-form"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        save.mutate({
          kind,
          term: field(form, 'term'),
          text: field(form, 'text'),
        });
      }}
    >
      <blockquote lang={language ?? undefined}>{quote}</blockquote>
      <label>
        Kind
        <select
          value={kind}
          onChange={(event) => setKind(event.target.value as MapPoint['kind'])}
        >
          {KINDS.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {kind === 'concept' && (
        <label>
          Concept, in the book’s language
          <input
            name="term"
            defaultValue={point?.term}
            maxLength={200}
            pattern=".*\S.*"
            required
          />
        </label>
      )}
      <label>
        What the passage says
        <textarea
          name="text"
          rows={5}
          defaultValue={point?.text}
          maxLength={2000}
          required
          autoFocus
        />
      </label>
      {problem && <p role="alert">{problem}</p>}
      <div className="actions">
        <button className="primary" disabled={busy}>
          Save
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        {onRemove && (
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => remove.mutate()}
          >
            Remove point
          </button>
        )}
      </div>
    </form>
  );
}
