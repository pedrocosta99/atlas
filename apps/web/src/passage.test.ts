import { afterEach, expect, it } from 'vitest';

import type { Block, Highlight, Section } from './api.ts';
import { marksByBlock, selectedPassage, splitText } from './passage.ts';

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

/** Dois parágrafos, o primeiro já com um destaque no meio. */
function page() {
  document.body.innerHTML =
    '<main><span id="page">21</span>' +
    '<p data-block="a">um <mark>dois</mark> três</p>' +
    '<p data-block="b">quatro cinco</p></main>';
  return document.querySelector('main')!;
}

function select(start: [Node, number], end: [Node, number]) {
  document.getSelection()?.setBaseAndExtent(...start, ...end);
}

it('conta os caracteres mesmo com um destaque no meio, sem espaços nas pontas', () => {
  const root = page();
  const [a, b] = root.querySelectorAll('p');
  // De " três" até "quatro ".
  select([a!.lastChild!, 0], [b!.firstChild!, 7]);
  expect(selectedPassage(root)).toEqual({
    startBlockId: 'a',
    startOffset: 8,
    endBlockId: 'b',
    endOffset: 6,
    quote: 'três\nquatro',
  });
});

it('três cliques num parágrafo não levam o seguinte', () => {
  const root = page();
  const [a, b] = root.querySelectorAll('p');
  select([a!.firstChild!, 0], [b!, 0]);
  expect(selectedPassage(root)).toMatchObject({
    startOffset: 0,
    endBlockId: 'a',
    endOffset: 12,
    quote: 'um dois três',
  });
});

it('ignora o número da página e uma seleção fora do texto', () => {
  const root = page();
  const number = root.querySelector('#page')!.firstChild!;
  select([number, 0], [root.querySelector('p')!.firstChild!, 2]);
  expect(selectedPassage(root)).toMatchObject({ startOffset: 0, quote: 'um' });
  select([number, 0], [number, 2]);
  expect(selectedPassage(root)).toBeNull();
});

it('divide um destaque pelos parágrafos que ele atravessa', () => {
  const block = (id: string, text: string): Block => ({
    id,
    kind: 'paragraph',
    text,
    styles: [],
    page: null,
  });
  const base = { title: null, level: 1, byAuthor: true };
  const sections: Section[] = [
    { ...base, id: 's1', blocks: [block('a', 'um dois'), block('b', 'três')] },
    { ...base, id: 's2', blocks: [block('c', 'quatro')] },
  ];
  const highlight: Highlight = {
    id: 'h',
    startBlockId: 'a',
    startOffset: 3,
    endBlockId: 'c',
    endOffset: 2,
    quote: 'dois\ntrês\nqu',
  };
  expect([...marksByBlock(sections, [highlight])]).toEqual([
    ['a', [{ id: 'h', start: 3, end: 7 }]],
    ['b', [{ id: 'h', start: 0, end: 4 }]],
    ['c', [{ id: 'h', start: 0, end: 2 }]],
  ]);
});

it('destaques que se cruzam não repetem nem perdem texto', () => {
  const parts = splitText(
    'abcdef',
    [
      { id: 'x', start: 1, end: 4 },
      { id: 'y', start: 3, end: 6 },
    ],
    [],
  );
  expect(parts.map((p) => [p.text, p.highlightId])).toEqual([
    ['a', undefined],
    ['bc', 'x'],
    ['d', 'y'],
    ['ef', 'y'],
  ]);
});

it('um destaque que começa no meio de um itálico mantém os dois', () => {
  const parts = splitText(
    'abcd',
    [{ id: 'x', start: 1, end: 3 }],
    [
      { style: 'italic', start: 0, end: 2 },
      { style: 'bold', start: 3, end: 4 },
    ],
  );
  expect(parts.map((p) => [p.text, p.highlightId, p.italic, p.bold])).toEqual([
    ['a', undefined, true, false],
    ['b', 'x', true, false],
    ['c', 'x', false, false],
    ['d', undefined, false, true],
  ]);
});
