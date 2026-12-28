import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { extractText } from './extract.ts';
import type { UnreadableFileError } from './types.ts';

interface Book {
  chapters: string[];
  /** Itens da lista do sumário, com links para `0.xhtml`, `1.xhtml`... */
  toc?: string;
  extra?: Record<string, Uint8Array>;
  /** Quantas vezes a ordem de leitura lista cada capítulo. */
  repeat?: number;
}

/** Um EPUB pequeno, com os arquivos numa subpasta, como nos livros reais. */
function epub({ chapters, toc = '', extra = {}, repeat = 1 }: Book) {
  const items = chapters.map(
    (_, i) =>
      `<item id="c${i}" href="${i}.xhtml" media-type="application/xhtml+xml"/>`,
  );
  const files: Record<string, string> = {
    'META-INF/container.xml':
      '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
    'OPS/book.opf': `<package xmlns:dc="http://purl.org/dc/elements/1.1/">
      <metadata><dc:title>O livro &amp; o tempo</dc:title><dc:creator>Ana</dc:creator><dc:language>pt</dc:language></metadata>
      <manifest>${items.join('')}<item id="nav" href="nav.xhtml" properties="nav"/></manifest>
      <spine>${chapters
        .map((_, i) => `<itemref idref="c${i}"/>`)
        .join('')
        .repeat(repeat)}</spine></package>`,
    'OPS/nav.xhtml': `<nav epub:type="toc"><ol>${toc}</ol></nav>`,
  };
  chapters.forEach((body, i) => {
    files[`OPS/${i}.xhtml`] =
      `<html><head><title>x</title></head><body>${body}</body></html>`;
  });
  const zip: Record<string, Uint8Array> = { ...extra };
  for (const [name, text] of Object.entries(files)) zip[name] = strToU8(text);
  return zipSync(zip);
}

const read = (book: Book) => extractText(epub(book), 'epub');
const blocksOf = async (body: string) =>
  (await read({ chapters: [body] })).sections.flatMap((s) => s.blocks);
const reasonOf = (result: Promise<unknown>) =>
  result.then(
    () => 'não falhou',
    (error: UnreadableFileError) => error.reason,
  );

describe('EPUB', () => {
  it('lê título, autor e língua', async () => {
    expect(await read({ chapters: ['<p>a</p>'] })).toMatchObject({
      title: 'O livro & o tempo',
      author: 'Ana',
      language: 'pt',
    });
  });

  it('o sumário define as seções, mesmo várias no mesmo arquivo', async () => {
    const { sections } = await read({
      toc: `<li><a href="0.xhtml#um">Um</a><ol><li><a href="0.xhtml#dois">Dois</a></li></ol></li>
            <li><a href="1.xhtml">Três</a></li>`,
      chapters: [
        '<p>capa</p><h1 id="um">Um</h1><p>a</p><h2><a id="dois"/>Dois</h2><p>b</p>',
        '<p>c</p>',
      ],
    });
    expect(
      sections.map((s) => [s.title, s.level, s.blocks.map((b) => b.text)]),
    ).toEqual([
      [null, 1, ['capa']],
      ['Um', 1, ['Um', 'a']],
      ['Dois', 2, ['Dois', 'b']],
      ['Três', 1, ['c']],
    ]);
  });

  it('sem sumário, cada arquivo é uma seção', async () => {
    const { sections } = await read({
      chapters: ['<h1>Um</h1><p>a</p>', '<p>b</p>'],
    });
    expect(sections.map((s) => s.title)).toEqual(['Um', null]);
  });

  it('separa os tipos de bloco e junta o que está na mesma linha', async () => {
    expect(
      await blocksOf(`<h2>Título</h2><p>Um  <em>trieb</em>\n forte.<script>x()</script></p>
        <blockquote><p>verso um<br/>verso dois</p></blockquote>
        <div class="footnote"><p>nota</p></div><p>fim</p>`),
    ).toMatchObject([
      { kind: 'heading', text: 'Título' },
      { kind: 'paragraph', text: 'Um trieb forte.' },
      { kind: 'quote', text: 'verso um\nverso dois' },
      { kind: 'footnote', text: 'nota' },
      { kind: 'paragraph', text: 'fim' },
    ]);
  });

  /** Só o que está em cada estilo, para ler o teste sem contar letras. */
  const styled = async (book: Book) =>
    (await read(book)).sections
      .flatMap((s) => s.blocks)
      .map(({ text, styles }) =>
        styles.map((s) => [s.style, text.slice(s.start, s.end)]),
      );

  it('guarda o itálico e o negrito sem mudar o texto', async () => {
    const body = `<p>  O <i> trieb </i>\n <b>não\u00ad  é <em>só</em></b> instinto<i> </i>.</p>
      <p><i>linha um<br/>linha dois</i></p><i><p>tudo</p></i><p>nada</p>`;
    expect((await blocksOf(body)).map((b) => b.text)).toEqual([
      'O trieb não é só instinto .',
      'linha um\nlinha dois',
      'tudo',
      'nada',
    ]);
    expect(await styled({ chapters: [body] })).toEqual([
      [
        ['italic', 'trieb'],
        ['bold', 'não é só'],
        ['italic', 'só'],
      ],
      [['italic', 'linha um\nlinha dois']],
      [['italic', 'tudo']],
      [],
    ]);
  });

  it('entende a ênfase que está só no CSS', async () => {
    const css = `/* x */ .T6 { font-style: italic } p.x, span.forte{FONT-WEIGHT:700}
      @media all { .gesperrt { letter-spacing: 0.2em; } }
      em.gesperrt { font-style: normal } .leve { letter-spacing: 0.02em }
      div .longe { font-style: italic }`;
    const body = `<p><span class="a T6">um</span> <span class="forte">dois</span>
      <em class="gesperrt">três</em> <span class="gesperrt">quatro</span>
      <span class="leve">cinco</span> <span class="longe">seis</span>
      <span style="font-style: italic">sete</span></p>`;
    expect(
      await styled({ chapters: [body], extra: { 'OPS/a.css': strToU8(css) } }),
    ).toEqual([
      [
        ['italic', 'um'],
        ['bold', 'dois'],
        ['italic', 'três quatro'],
        ['italic', 'sete'],
      ],
    ]);
  });

  it('um parágrafo com estilos demais fica sem nenhum', async () => {
    const body = `<p>${'<i>a</i>b'.repeat(1001)}</p>`;
    expect(await styled({ chapters: [body] })).toEqual([[]]);
  });

  it('guarda a página onde o bloco começa e tira o número do texto', async () => {
    const blocks =
      await blocksOf(`<p>antes</p><span id="page012">[pg 012]</span>
      <p>doze<span epub:type="pagebreak" title="13"></span> e treze</p>
      <p><a id="Page_xiv"></a>catorze</p>`);
    expect(blocks.map((b) => [b.text, b.page])).toEqual([
      ['antes', null],
      ['doze e treze', '12'],
      ['catorze', 'xiv'],
    ]);
  });

  it('lê uma vez só um capítulo repetido na ordem de leitura', async () => {
    const book = { chapters: ['<p>a</p>'], repeat: 3 };
    expect((await read(book)).sections.flatMap((s) => s.blocks)).toHaveLength(
      1,
    );
  });

  it('ignora uma marca de página perdida num texto longo', async () => {
    const blocks = await blocksOf(
      `<p><a id="Page40"></a>a</p><p>${'b '.repeat(6000)}</p>`,
    );
    expect(blocks.map((b) => b.page)).toEqual([null, null]);
  });

  it('separa o prefácio do tradutor, mas não o do autor', async () => {
    const { sections } = await read({
      toc: `<li><a href="0.xhtml">Translator's Preface</a><ol><li><a href="1.xhtml">I</a></li></ol></li>
            <li><a href="2.xhtml">Preface</a></li>`,
      chapters: ['<p>a</p>', '<p>b</p>', '<p>c</p>'],
    });
    expect(sections.map((s) => s.byAuthor)).toEqual([false, false, true]);
  });

  it.each<[string, () => Uint8Array, string]>([
    ['não é um ZIP', () => strToU8('oi'), 'invalid'],
    ['ZIP sem livro', () => zipSync({ 'a.txt': strToU8('a') }), 'invalid'],
    ['livro sem texto', () => epub({ chapters: ['<img/>'] }), 'empty'],
    [
      'ZIP que cresce demais ao abrir',
      () =>
        epub({
          chapters: ['<p>a</p>'],
          extra: { 'OPS/bomba.html': new Uint8Array(21 * 1024 * 1024) },
        }),
      'too_large',
    ],
    [
      'capítulo cifrado',
      () =>
        epub({
          chapters: ['<p>a</p>'],
          extra: {
            'META-INF/encryption.xml': strToU8(
              '<e:CipherReference URI="OPS/0.xhtml"/>',
            ),
          },
        }),
      'protected',
    ],
    [
      'HTML aninhado demais',
      () => epub({ chapters: ['<div>'.repeat(200_000)] }),
      'invalid',
    ],
  ])('recusa: %s', async (_, bytes, reason) => {
    expect(await reasonOf(extractText(bytes(), 'epub'))).toBe(reason);
  });
});

describe('texto puro', () => {
  const plain = async (text: string) =>
    (await extractText(strToU8(text), 'text')).sections;

  it('separa parágrafos e capítulos', async () => {
    const sections = await plain(
      'início\r\n\r\nChapter 1\r\n\r\numa\r\nlinha\n\nfim',
    );
    expect(sections.map((s) => [s.title, s.blocks.map((b) => b.text)])).toEqual(
      [
        [null, ['início']],
        ['Chapter 1', ['Chapter 1', 'uma linha', 'fim']],
      ],
    );
  });

  it('tira o aviso do Project Gutenberg', async () => {
    const [section] = await plain(
      'aviso\n\n*** START OF THE BOOK ***\n\ntexto\n\n*** END OF THE BOOK ***\n\nlicença',
    );
    expect(section?.blocks.map((b) => b.text)).toEqual(['texto']);
  });

  it('lê arquivos antigos do Windows', async () => {
    const { sections } = await extractText(
      Uint8Array.from([112, 117, 108, 115, 227, 111]),
      'text',
    );
    expect(sections[0]?.blocks[0]?.text).toBe('pulsão');
  });

  it('recusa um arquivo vazio', async () => {
    expect(await reasonOf(plain(' \n\n '))).toBe('empty');
  });
});
