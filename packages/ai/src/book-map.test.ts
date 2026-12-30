import { createHash } from 'node:crypto';

import { APICallError } from 'ai';
import { describe, expect, it } from 'vitest';

import {
  type Answer,
  BookMapError,
  bookMapPrompt,
  type Chapter,
  checkPoints,
  mapChapter,
  PROMPT_VERSION,
} from './book-map.ts';
import { costInMicros, modelInfo } from './models.ts';
import { findQuote } from './quote.ts';
import { fakeModel } from './testing.ts';

const chapter: Chapter = {
  book: 'Das Unheimliche',
  author: 'Sigmund Freud',
  title: 'I',
  paragraphs: [
    { id: 'a', text: 'Das Unheimliche ist jene Art des Schreckhaften.' },
    {
      id: 'b',
      text: 'Es geht auf das „Altbekannte“ zurück — längst Vertraute.',
    },
    {
      id: 'c',
      text: 'Wer sagt, es sei nur das Neue? Wer sagt, es sei nur das Neue?',
    },
  ],
};

const point = (
  change: Partial<Answer['points'][number]> = {},
): Answer['points'][number] => ({
  kind: 'argument',
  term: '',
  text: 'A point.',
  paragraph: 1,
  quote: 'jene Art des Schreckhaften',
  ...change,
});

const check = (...points: Answer['points']) =>
  checkPoints({ points }, chapter.paragraphs);

describe('citação', () => {
  it('perdoa aspas, traços e espaços, e devolve as palavras do livro', () => {
    const { points } = check(
      point({ paragraph: 2, quote: '"das "Altbekannte"  zurück - längst..."' }),
    );
    expect(points[0]).toMatchObject({
      paragraphId: 'b',
      quote: 'das „Altbekannte“ zurück — längst',
    });
    const { start, end, quote } = points[0]!;
    expect(chapter.paragraphs[1]!.text.slice(start, end)).toBe(quote);
  });

  it.each([
    ['palavra trocada', 'jene Art des Schönen im Leben'],
    ['traduzida', 'that species of the frightening'],
    ['duas partes emendadas', 'Das Unheimliche ... des Schreckhaften'],
    ['curta demais', 'ist jene'],
    ['vazia', ''],
  ])('recusa: %s', (_, quote) => {
    expect(check(point({ quote }))).toEqual({ points: [], dropped: 1 });
  });

  it('acha a citação no parágrafo certo quando o número está errado', () => {
    for (const paragraph of [3, 0, 99, 1.5]) {
      expect(check(point({ paragraph })).points[0]?.paragraphId).toBe('a');
    }
  });

  it('atravessa um hífen invisível sem perder o endereço', () => {
    const text = 'die Wahr\u00adnehmung des Lebens';
    const found = findQuote(text, 'Wahrnehmung des Lebens');
    expect(text.slice(found?.start, found?.end)).toBe(
      'Wahr\u00adnehmung des Lebens',
    );
  });
});

describe('mapa', () => {
  it('fica com uma tese só, e com o termo só nos conceitos', () => {
    const map = check(
      point({ kind: 'claim', term: 'x' }),
      point({ kind: 'claim' }),
      point({ kind: 'concept', term: ' das Unheimliche ' }),
      point({ text: ' ' }),
    );
    expect(map.points.map((p) => [p.kind, p.term])).toEqual([
      ['claim', ''],
      ['concept', 'das Unheimliche'],
    ]);
    expect(map.dropped).toBe(2);
  });

  it('manda os parágrafos numerados e devolve o que foi gasto', async () => {
    const model = fakeModel({ points: [point()] });
    const map = await mapChapter(model, chapter);
    expect(map).toMatchObject({
      dropped: 0,
      usage: { inputTokens: 1000, outputTokens: 500 },
    });
    const sent = JSON.stringify(model.doGenerateCalls[0]?.prompt);
    expect(sent).toContain('[2] Es geht auf das');
    expect(sent).toContain('Sigmund Freud');
    expect(bookMapPrompt(chapter).instructions).not.toContain('Freud');
  });

  it.each([
    [
      'fora do formato',
      '{"points": "oi"}',
      { inputTokens: 1000, outputTokens: 500 },
    ],
    [
      'só citações falsas',
      { points: [point({ quote: 'words that are not there' })] },
      { inputTokens: 1000, outputTokens: 500 },
    ],
    [
      'recusado pelo provedor',
      new APICallError({
        message: 'x',
        url: 'x',
        requestBodyValues: {},
        statusCode: 400,
        isRetryable: false,
      }),
      { inputTokens: 0, outputTokens: 0 },
    ],
    ['a conexão caiu', new Error('x'), null],
  ])('falha e diz o que foi gasto: %s', async (_, reply, usage) => {
    const error = await mapChapter(fakeModel(reply), chapter).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(BookMapError);
    expect((error as BookMapError).usage).toEqual(usage);
  });
});

it('calcula o custo, com o preço maior para pedidos longos', () => {
  const haiku = modelInfo('claude-haiku-5-5');
  const cost = (inputTokens: number, outputTokens: number) =>
    costInMicros(haiku, { inputTokens, outputTokens });
  expect(cost(100_000, 1000)).toBe(10_500);
  expect(cost(100_001, 1000)).toBe(52_501);
  expect(cost(1, 0)).toBe(1);
});

it('instruções novas pedem um número de versão novo', () => {
  const text = bookMapPrompt(chapter).instructions;
  const hash = createHash('sha256').update(text).digest('hex').slice(0, 12);
  // Mudou as instruções? Aumente PROMPT_VERSION e troque os dois valores aqui.
  expect([PROMPT_VERSION, hash]).toEqual([1, '04d21a9e4118']);
});
