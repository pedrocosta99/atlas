import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useEffectEvent,
  useState,
} from 'react';

import type { Passage } from './api.ts';
import { MAX_QUOTE_LENGTH, selectedPassage } from './passage.ts';

interface Point {
  x: number;
  y: number;
}
type Target =
  | { kind: 'selection'; passage: Passage; at: Point }
  | {
      kind: 'highlight';
      id: string;
      noteId: string | undefined;
      at: Point;
    };

interface Props {
  text: RefObject<HTMLElement | null>;
  busy: boolean;
  failed: boolean;
  onAdd: (passage: Passage, done: () => void) => void;
  onRemove: (id: string, done: () => void) => void;
  canMap: (passage: Passage) => boolean;
  onMap: (passage: Passage) => void;
  onNote: (passage: Passage) => void;
  onOpenNote: (id: string) => void;
}

/** Os botões que aparecem junto do texto selecionado, ou de um destaque clicado. */
export function Highlighter({
  text,
  busy,
  failed,
  onAdd,
  onRemove,
  canMap,
  onMap,
  onNote,
  onOpenNote,
}: Props) {
  const [target, setTarget] = useState<Target | null>(null);
  const close = () => setTarget(null);
  const openNote = useEffectEvent(onOpenNote);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const passage = text.current && selectedPassage(text.current);
      const selection = document.getSelection();
      if (passage && selection) {
        const at = below(selection.getRangeAt(0));
        setTarget({ kind: 'selection', passage, at });
      } else {
        // Um clique num destaque também desfaz a seleção, e não deve fechar o botão dele.
        setTarget((old) => (old?.kind === 'selection' ? null : old));
      }
    };
    // A seleção muda a cada letra enquanto a pessoa arrasta.
    const onSelection = () => {
      clearTimeout(timer);
      timer = setTimeout(update, 150);
    };
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('.highlighter')) return;
      const mark = event.target.closest<HTMLElement>(
        '[data-highlight], [data-note]',
      );
      const { highlight: id, note: noteId } = mark?.dataset ?? {};
      if (mark && id && document.getSelection()?.isCollapsed) {
        setTarget({ kind: 'highlight', id, noteId, at: below(mark) });
      } else {
        if (noteId && document.getSelection()?.isCollapsed) openNote(noteId);
        setTarget((old) => (old?.kind === 'highlight' ? null : old));
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTarget(null);
    };
    document.addEventListener('selectionchange', onSelection);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelection);
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [text]);

  if (!target) return null;
  const unselect = () => {
    document.getSelection()?.removeAllRanges();
    close();
  };
  const position = {
    '--x': `${target.at.x}px`,
    '--y': `${target.at.y}px`,
  } as CSSProperties;
  const tooLong =
    target.kind === 'selection' &&
    target.passage.quote.length > MAX_QUOTE_LENGTH;

  return (
    <div className="highlighter" style={position}>
      {tooLong ? (
        <p>This passage is too long. Choose a shorter one.</p>
      ) : (
        <button
          className="primary"
          disabled={busy}
          // Sem isto, apertar o botão desfaz a seleção antes do clique.
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            if (target.kind === 'highlight') onRemove(target.id, close);
            else {
              onAdd(target.passage, unselect);
            }
          }}
        >
          {target.kind === 'highlight' ? 'Remove highlight' : 'Highlight'}
        </button>
      )}
      {target.kind === 'highlight' && target.noteId && (
        <button
          onClick={() => {
            onOpenNote(target.noteId!);
            close();
          }}
        >
          Open note
        </button>
      )}
      {!tooLong && target.kind === 'selection' && (
        <button
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            onNote(target.passage);
            unselect();
          }}
        >
          Add note
        </button>
      )}
      {!tooLong &&
        target.kind === 'selection' &&
        canMap(target.passage) &&
        (target.passage.startBlockId === target.passage.endBlockId ? (
          <button
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              onMap(target.passage);
              unselect();
            }}
          >
            Add to map
          </button>
        ) : (
          <p>To add to the map, select within one paragraph.</p>
        ))}
      {failed && <p role="alert">That wasn’t saved. Try again.</p>}
    </div>
  );
}

/** Logo abaixo do fim do trecho, em posição da página: rola junto com o texto. */
function below(target: Range | Element): Point {
  const rects = [...target.getClientRects()];
  const last = rects.at(-1) ?? target.getBoundingClientRect();
  return {
    x: last.left + last.width / 2 + window.scrollX,
    y: last.bottom + window.scrollY,
  };
}
