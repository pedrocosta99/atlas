import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// As duas linhas ficam logo abaixo de onde o texto para ao rolar até um ponto
// (`scroll-margin-top`, no CSS): a barra do alto mais uma folga, 76 px.
const PLACE_LINE = 80;
const SECTION_LINE = 110;
const SAVE_DELAY_MS = 1000;

interface Options {
  /** Onde a pessoa parou da última vez. */
  startAt: string | null;
  firstSectionId: string | undefined;
  onSave: (blockId: string) => void;
}

/** Volta ao ponto onde a pessoa parou, acompanha a leitura e guarda o ponto novo. */
export function useReadingPlace({ startAt, firstSectionId, onSave }: Options) {
  const [sectionId, setSectionId] = useState(firstSectionId);
  const [progress, setProgress] = useState(0);
  const initial = useRef(startAt);
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  });

  useLayoutEffect(() => {
    const goToStart = () => {
      const block = initial.current && findBlock(initial.current);
      if (block) block.scrollIntoView();
      else window.scrollTo(0, 0);
    };
    goToStart();
    // A fonte do livro pode chegar depois e mudar a altura de tudo.
    const restoredAt = window.scrollY;
    let active = true;
    void document.fonts?.ready.then(() => {
      if (active && window.scrollY === restoredAt) goToStart();
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const sections = [...document.querySelectorAll('.reader main section')];
    const blocks = [
      ...document.querySelectorAll<HTMLElement>('.reader main [data-block]'),
    ];
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let place = initial.current ?? blocks[0]?.dataset.block;
    let saved = place;

    const saveNow = () => {
      clearTimeout(timer);
      if (!place || place === saved) return;
      saved = place;
      save.current(place);
    };
    const update = () => {
      frame = 0;
      const current = sections.findLast(
        (section) => section.getBoundingClientRect().top <= SECTION_LINE,
      );
      setSectionId((current ?? sections[0])?.id);

      const index = firstVisible(blocks);
      place = blocks[index]?.dataset.block;
      setProgress(index / Math.max(blocks.length - 1, 1));
      clearTimeout(timer);
      timer = setTimeout(saveNow, SAVE_DELAY_MS);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    // Fechar a aba ou trocar de aplicativo não espera o próximo segundo.
    const onHide = () => {
      if (document.visibilityState === 'hidden') saveNow();
    };

    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('visibilitychange', onHide);
      cancelAnimationFrame(frame);
      saveNow();
    };
  }, []);

  return { sectionId, progress };
}

export const findBlock = (id: string) =>
  document.querySelector(`[data-block="${CSS.escape(id)}"]`)?.closest('.block');

/** Busca binária: medir a posição de mil parágrafos a cada rolagem seria lento. */
function firstVisible(blocks: Element[]): number {
  let low = 0;
  let high = blocks.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const bottom = blocks[middle]?.getBoundingClientRect().bottom ?? 0;
    if (bottom > PLACE_LINE) high = middle;
    else low = middle + 1;
  }
  return Math.max(low, 0);
}
