import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';

import { extractText } from './extract.ts';
import { LineJoiner } from './line-joiner.ts';
import { readableText } from './pdf-glyphs.ts';
import type { UnreadableFileError } from './types.ts';

type PrintedLine = [text: string, x: number, y: number, size?: number];

/** Um PDF mínimo, com cada linha no lugar pedido. O leitor refaz o índice que falta. */
function pdf(pages: PrintedLine[][], { catalog = '', objects = '' } = {}) {
  const kids = pages.map((_, i) => `${10 + 2 * i} 0 R`).join(' ');
  const body = pages.map((lines, i) => {
    const text = lines
      .map(
        ([t, x, y, size = 10]) =>
          `BT /F1 ${size} Tf ${x} ${y} Td (${t.replace(/[()\\]/g, '\\$&')}) Tj ET`,
      )
      .join('\n');
    return `${10 + 2 * i} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Resources<</Font<</F1 3 0 R>>>>/Contents ${11 + 2 * i} 0 R>>endobj
${11 + 2 * i} 0 obj<</Length ${text.length}>>stream\n${text}\nendstream endobj`;
  });
  return strToU8(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R${catalog}>>endobj
2 0 obj<</Type/Pages/Count ${pages.length}/Kids[${kids}]>>endobj
3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Courier>>endobj
${body.join('\n')}
${objects}
trailer<</Root 1 0 R>>`);
}

// Em Courier, cada letra tem 6 pontos: 35 letras vão da margem 40 até 250.
const FULL = 'uma linha cheia de texto vai ate aqui'.slice(0, 35);
const read = (...args: Parameters<typeof pdf>) =>
  extractText(pdf(...args), 'pdf');
const textsOf = async (...args: Parameters<typeof pdf>) =>
  (await read(...args)).sections.flatMap((s) => s.blocks).map((b) => b.text);

describe('PDF', () => {
  it('junta as linhas de um parágrafo e separa pelo recuo', async () => {
    expect(
      await textsOf([
        [
          [FULL, 40, 300],
          ['fim do primeiro.', 40, 288],
          ['Segundo paragrafo com linha che', 55, 276],
          [FULL, 40, 264],
          ['fim.', 40, 252],
          ['Terceiro.', 55, 240],
          ['Quarto.', 55, 228],
        ],
      ]),
    ).toEqual([
      `${FULL} fim do primeiro.`,
      `Segundo paragrafo com linha che ${FULL} fim.`,
      'Terceiro.',
      'Quarto.',
    ]);
  });

  it('separa pelo espaço quando não há recuo', async () => {
    expect(
      await textsOf([
        [
          [FULL, 40, 300],
          [FULL, 40, 288],
          [FULL, 40, 266],
          [FULL, 40, 254],
        ],
      ]),
    ).toEqual([`${FULL} ${FULL}`, `${FULL} ${FULL}`]);
  });

  it('tira cabeçalho e número da página, e continua o parágrafo na seguinte', async () => {
    const words = ['alfa', 'beta', 'gama', 'zeta', 'teta', 'iota'];
    const line = (n: number) => `${words[n]} ${FULL.slice(5)}`;
    const page = (n: number): PrintedLine[] => [
      [`O livro ${n + 21}`, 100, 380],
      [line(2 * n), 40, 340],
      [line(2 * n + 1), 40, 328],
    ];
    const { sections } = await read([page(0), page(1), page(2)]);
    const blocks = sections.flatMap((s) => s.blocks);
    expect(blocks.map((b) => [b.text, b.page])).toEqual([
      [[0, 1, 2, 3, 4, 5].map(line).join(' '), '21'],
    ]);
  });

  it('a nota do pé da página não corta o parágrafo', async () => {
    const { sections } = await read([
      [
        [FULL, 40, 300],
        [FULL, 40, 288],
        ['1 Uma nota.', 40, 100, 7],
      ],
      [
        [FULL, 40, 300],
        ['e acaba.', 40, 288],
      ],
    ]);
    expect(
      sections.flatMap((s) => s.blocks).map((b) => [b.kind, b.text]),
    ).toEqual([
      ['paragraph', `${FULL} ${FULL} ${FULL} e acaba.`],
      ['footnote', '1 Uma nota.'],
    ]);
  });

  it('sem sumário, letras maiores abrem capítulos', async () => {
    const chapter = (n: number): PrintedLine[] => [
      [`Chapter ${n}`, 40, 340, 18],
      ['O nome dele', 40, 310, 18],
      [FULL, 40, 270],
      [FULL, 40, 258],
    ];
    const { sections } = await read([
      [
        ['Chapter 1', 40, 300],
        ['Chapter 2', 40, 270],
        [FULL, 40, 240],
      ],
      chapter(1),
      chapter(2),
    ]);
    expect(sections.map((s) => [s.title, s.level])).toContainEqual([
      'Chapter 1 O nome dele',
      1,
    ]);
    expect(sections.at(-1)).toMatchObject({
      title: 'Chapter 2 O nome dele',
      blocks: [
        { kind: 'heading' },
        { kind: 'heading' },
        { kind: 'paragraph', text: `${FULL} ${FULL}` },
      ],
    });
  });

  it('usa o sumário do arquivo, com os níveis dele', async () => {
    const { sections } = await read(
      [
        [
          ['Um', 40, 340],
          [FULL, 40, 310],
          ['Dois', 40, 280],
          [FULL, 40, 250],
        ],
      ],
      {
        catalog: '/Outlines 5 0 R',
        objects: `5 0 obj<</First 6 0 R/Last 6 0 R/Count 2>>endobj
6 0 obj<</Title(Um)/Parent 5 0 R/Dest[10 0 R/XYZ 0 355 0]/First 7 0 R/Last 7 0 R/Count 1>>endobj
7 0 obj<</Title(Dois)/Parent 6 0 R/Dest[10 0 R/XYZ 0 292 0]>>endobj`,
      },
    );
    expect(
      sections.map((s) => [s.title, s.level, s.blocks.map((b) => b.text)]),
    ).toEqual([
      ['Um', 1, ['Um', FULL]],
      ['Dois', 2, ['Dois', FULL]],
    ]);
  });

  it('não estraga o original, que ainda será guardado', async () => {
    const bytes = pdf([[[FULL, 40, 300]]]);
    const size = bytes.byteLength;
    await extractText(bytes, 'pdf');
    expect(bytes.byteLength).toBe(size);
  });

  it.each<[string, Uint8Array, string]>([
    ['não é um PDF', strToU8('oi'), 'invalid'],
    ['digitalização sem texto', pdf([[], []]), 'empty'],
    ['só o número em cada página', pdf([[['1', 40, 40]]]), 'empty'],
    [
      'páginas demais',
      pdf(Array.from({ length: 3001 }, () => [])),
      'too_large',
    ],
  ])('recusa: %s', async (_, bytes, reason) => {
    const error = await extractText(bytes, 'pdf').catch((e: unknown) => e);
    expect((error as UnreadableFileError).reason).toBe(reason);
  });
});

describe('letras de fontes antigas', () => {
  it('recupera as letras ligadas e mostra o que não reconhece', () => {
    expect(readableText('signi\u001ccant \u0010di\u001berent\u0011')).toBe(
      'significant “different”',
    );
    expect(readableText('\ufb01m')).toBe('fim');
    expect(readableText('pala\u0002ra')).toBe('pala\ufffdra');
    // Um pedaço de fórmula, sem letra nenhuma.
    expect(readableText('\u0012')).toBe('');
  });
});

describe('fim de linha', () => {
  const joiner = (...texts: string[]) =>
    new LineJoiner(texts.map((text) => ({ text })));

  it('tira o hífen da quebra e mantém o da palavra', () => {
    const lines = joiner(
      'die Wahrnehmung und das Leben',
      'eine Wahrneh-',
      'mung, ein old-fashioned self-made man',
      'wish-fulfillment, fulfillment',
    );
    expect(lines.join('Wahrneh-', 'mung')).toBe('Wahrnehmung');
    expect(lines.join('old-', 'fashioned')).toBe('old-fashioned');
    expect(lines.join('self-', 'fulfillment')).toBe('self-fulfillment');
    expect(lines.join('unbe-', 'kannt')).toBe('unbekannt');
    expect(lines.join('Lust-', 'und Unlust')).toBe('Lust- und Unlust');
    expect(lines.join('Anglo-', 'Saxon')).toBe('Anglo-Saxon');
  });

  it('num livro que nunca parte palavras, todo hífen é da palavra', () => {
    expect(joiner('um texto').join('free-', 'choosing')).toBe('free-choosing');
  });

  it('segue o jeito do livro de escrever travessões', () => {
    expect(joiner('sim—não').join('isto—', 'aquilo')).toBe('isto—aquilo');
    expect(joiner('sim — não').join('isto —', 'aquilo')).toBe('isto — aquilo');
  });
});
