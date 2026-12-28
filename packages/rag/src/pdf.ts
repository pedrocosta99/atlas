import { getDocumentProxy } from 'unpdf';

import { cleanText, isByAuthor } from './clean.ts';
import { LineJoiner } from './line-joiner.ts';
import {
  type Line,
  mostCommon,
  type Page,
  type PdfDocument,
  readLines,
  removeFurniture,
  tally,
} from './pdf-lines.ts';
import { HEADING, NUMERAL } from './plain-text.ts';
import {
  type ExtractedBlock,
  type ExtractedSection,
  type ExtractedText,
  UnreadableFileError,
} from './types.ts';

const MAX_PAGES = 3000;
const MAX_CHARACTERS = 20 * 1024 * 1024;
/** Abaixo disso, em média por página, o PDF é uma digitalização sem texto. */
const MIN_CHARACTERS_PER_PAGE = 20;
const TIME_LIMIT_MS = 30_000;

/** Um PDF só diz onde cada linha fica na página. Parágrafos e capítulos são deduzidos. */
export async function extractPdf(bytes: Uint8Array): Promise<ExtractedText> {
  const pdf = await open(bytes);
  try {
    if (pdf.numPages > MAX_PAGES) throw new UnreadableFileError('too_large');
    const deadline = Date.now() + TIME_LIMIT_MS;
    const raw: Line[][] = [];
    let characters = 0;
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const lines = await readLines(page);
      page.cleanup();
      raw.push(lines);
      characters += lines.reduce((sum, line) => sum + line.text.length, 0);
      if (characters > MAX_CHARACTERS || Date.now() > deadline) {
        throw new UnreadableFileError('too_large');
      }
    }
    if (characters < pdf.numPages * MIN_CHARACTERS_PER_PAGE) {
      throw new UnreadableFileError('empty');
    }

    const pages = removeFurniture(raw);
    const outline = await readOutline(pdf);
    const { info } = await pdf.getMetadata();
    const { Title, Author, Language } = info as Record<string, unknown>;
    return {
      title: metadata(Title),
      author: metadata(Author),
      language: metadata(Language),
      sections: new PdfReader(pages, outline).read(),
    };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

async function open(bytes: Uint8Array): Promise<PdfDocument> {
  try {
    // A biblioteca toma posse da memória que recebe: sem a cópia, o original
    // seria guardado vazio.
    return await getDocumentProxy(bytes.slice(), {
      verbosity: 0,
    });
  } catch (error) {
    const locked = (error as Error).name === 'PasswordException';
    throw new UnreadableFileError(locked ? 'protected' : 'invalid', {
      cause: error,
    });
  }
}

/** Muitos programas escrevem o nome do arquivo no lugar do título. */
function metadata(value: unknown): string | null {
  const text = typeof value === 'string' ? cleanText(value) : '';
  const junk =
    /^(microsoft word|untitled)|\.(docx?|tex|dvi|pdf|indd|qxd|rtf)$/i;
  return text && !junk.test(text) ? text : null;
}

// ---- Sumário do PDF ----

interface OutlineEntry {
  title: string;
  level: number;
  byAuthor: boolean;
  page: number;
  /** Altura do destino na página; nulo é o alto dela. */
  top: number | null;
}
type OutlineNode = Awaited<ReturnType<PdfDocument['getOutline']>>[number];

const MAX_ENTRIES = 5000;

async function readOutline(pdf: PdfDocument): Promise<OutlineEntry[]> {
  const entries: OutlineEntry[] = [];
  const visit = async (nodes: OutlineNode[], level: number, own: boolean) => {
    for (const node of nodes) {
      if (entries.length >= MAX_ENTRIES) return;
      const title = cleanText(node.title);
      const byAuthor = own && isByAuthor(title);
      const target = title ? await destination(pdf, node.dest) : undefined;
      if (target) entries.push({ title, level, byAuthor, ...target });
      await visit(node.items as OutlineNode[], level + 1, byAuthor);
    }
  };
  // Um sumário quebrado não impede a leitura: os títulos vêm do tamanho da letra.
  const nodes = await pdf.getOutline().catch(() => null);
  await visit(nodes ?? [], 1, true);
  return entries;
}

async function destination(pdf: PdfDocument, dest: OutlineNode['dest']) {
  try {
    const target =
      typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
    if (!Array.isArray(target)) return undefined;
    const [ref, fit, ...at] = target as [
      unknown,
      { name?: string }?,
      ...unknown[],
    ];
    const page =
      typeof ref === 'number'
        ? ref
        : await pdf.getPageIndex(
            ref as Parameters<PdfDocument['getPageIndex']>[0],
          );
    const top =
      fit?.name === 'XYZ' ? at[1] : fit?.name === 'FitH' ? at[0] : null;
    return { page, top: typeof top === 'number' ? top : null };
  } catch {
    return undefined;
  }
}

// ---- Parágrafos ----

interface Paragraph {
  lines: Line[];
  size: number;
  left: number;
  page: string | null;
}

const NOTE_MARK = /^[[(]?(?:\d{1,3}\b|[*†‡§])/;
const SENTENCE_END = /[.!?…:][—–]?["'”’»«)\]]*\d{0,3}$/;

class PdfReader {
  readonly #pages: Page[];
  readonly #outline: Map<Line, OutlineEntry[]>;
  readonly #body: number;
  readonly #leading: number;
  /** O recuo que abre parágrafos neste livro; zero se eles vêm separados por espaço. */
  readonly #indent: number;
  readonly #margins: Margins[];
  readonly #joiner: LineJoiner;
  readonly #headingLevels: Map<number, number>;
  readonly #sections: ExtractedSection[] = [];
  #open: Paragraph | undefined;
  /** A margem direita da página onde está a última linha lida. */
  #right = 0;
  #notes: Paragraph[] = [];

  constructor(pages: Page[], outline: OutlineEntry[]) {
    this.#pages = pages;
    const lines = pages.flatMap((page) => page.lines);
    this.#body =
      mostCommon(tally(lines, sizeOf, (line) => line.text.length)) ?? 1;
    this.#leading = usualLeading(pages, this.#body);
    this.#indent = usualIndent(pages, this.#body);
    this.#margins = marginsOf(pages, this.#body, this.#indent);
    this.#joiner = new LineJoiner(lines);
    this.#outline = placeOutline(pages, outline);
    this.#headingLevels = headingLevels(lines, this.#body);
  }

  read(): ExtractedSection[] {
    this.#sections.push(newSection(null, 1));
    this.#pages.forEach((page, i) => this.#readPage(page, this.#margins[i]!));
    this.#close();
    return this.#outline.size > 0
      ? this.#sections
      : withoutContents(this.#sections);
  }

  #readPage({ lines, label }: Page, { left, right }: Margins) {
    const { body, notes } = this.#splitNotes(lines);
    let previous: Line | undefined;
    for (const line of body) {
      const entries = this.#outline.get(line);
      if (entries) {
        this.#close();
        for (const entry of entries) {
          this.#sections.push({
            ...newSection(entry.title, entry.level),
            byAuthor: entry.byAuthor,
          });
        }
      }
      if (this.#startsParagraph(line, previous, left, right)) this.#close();
      this.#open ??= { lines: [], size: line.size, left, page: label };
      this.#open.lines.push(line);
      previous = line;
    }
    this.#right = right;
    this.#readNotes(notes, label);
  }

  /** As linhas miúdas no fim da página são notas: o parágrafo de cima continua na próxima. */
  #splitNotes(lines: Line[]) {
    let end = lines.length;
    while (end > 0 && lines[end - 1]!.size < 0.93 * this.#body) end -= 1;
    const notes = lines.slice(end);
    // Sem marca de nota nem texto acima, é só uma página em letra menor.
    const isNotes =
      end > 0 &&
      (this.#notes.length > 0 || notes.some((n) => NOTE_MARK.test(n.text)));
    return isNotes
      ? { body: lines.slice(0, end), notes }
      : { body: lines, notes: [] };
  }

  #readNotes(notes: Line[], label: string | null) {
    for (const line of notes) {
      const last = this.#notes.at(-1);
      if (last && !NOTE_MARK.test(line.text)) last.lines.push(line);
      else {
        this.#notes.push({
          lines: [line],
          size: line.size,
          left: line.x,
          page: label,
        });
      }
    }
  }

  #startsParagraph(
    line: Line,
    previous: Line | undefined,
    left: number,
    right: number,
  ): boolean {
    const open = this.#open;
    const last = open?.lines.at(-1);
    if (!open || !last) return false;
    if (Math.abs(line.size - open.size) > 0.08 * open.size) return true;
    const em = line.size;
    const indent = line.x - left;
    // Uma linha cheia no meio da frase continua embaixo, mesmo com outro recuo.
    const ended = SENTENCE_END.test(last.text);
    const full = last.right > (previous ? right : this.#right) - 2 * em;
    const goesOn = full && !ended;

    if (!previous) {
      // Página nova: não há espaço para medir, só o recuo e como a frase acabou.
      const quote = open.lines.every((l) => l.x - open.left > em);
      if (indent > 0.7 * em && !quote && !this.#hangs(open)) return !goesOn;
      return ended && !full;
    }
    const drop = previous.y - line.y;
    const leading = (this.#leading * em) / this.#body;
    if (drop > 1.3 * Math.max(leading, 1.05 * em)) return true;
    // Voltou para cima: outra coluna, que continua o texto.
    if (drop < 0) return false;
    if (line.x - previous.x > 0.7 * em) return !goesOn;
    if (indent > 0.7 * em && Math.abs(line.x - previous.x) < 1) {
      // Duas linhas recuadas seguidas: parágrafos de uma linha, ou uma citação recuada.
      const opens = Math.abs(indent - (this.#indent * em) / this.#body) < 1.5;
      return opens && !this.#hangs(open) ? !goesOn : ended && !full;
    }
    return (
      ended &&
      previous.right - left < 0.7 * (right - left) &&
      /^["'“„»«(]?[\p{Lu}\d]/u.test(line.text)
    );
  }

  /** Só a primeira linha encosta na margem, como nos verbetes de um dicionário. */
  #hangs({ lines, size }: Paragraph): boolean {
    const [first, second] = lines;
    return !!first && !!second && second.x - first.x > 0.7 * size;
  }

  #close() {
    const open = this.#open;
    this.#open = undefined;
    if (open) this.#add(open);
    for (const note of this.#notes) this.#push(note, 'footnote');
    this.#notes = [];
  }

  #add(paragraph: Paragraph) {
    const text = this.#textOf(paragraph);
    const current = this.#sections.at(-1)!;
    const level = this.#headingLevels.get(sizeOf(paragraph)) ?? 0;
    const repeatsTitle =
      current.blocks.length === 0 && letters(text) === letters(current.title);
    const isHeading =
      text.length < 200 &&
      (level > 0 ||
        repeatsTitle ||
        (paragraph.lines.length === 1 &&
          (HEADING.test(text) || NUMERAL.test(text)) &&
          !/\d$/.test(text)));
    if (!isHeading) {
      const { lines, left, size } = paragraph;
      const quoted = lines.length > 1 && lines.every((l) => l.x - left > size);
      this.#push(paragraph, quoted ? 'quote' : 'paragraph', text);
      return;
    }
    if (this.#outline.size === 0) {
      // "Capítulo 1" e o nome dele, um embaixo do outro, são um título só.
      const joins =
        current.title !== null &&
        current.blocks.every((block) => block.kind === 'heading') &&
        current.title.length + text.length < 200;
      if (joins) current.title = `${current.title} ${text}`;
      else this.#sections.push(newSection(text, level || 1));
    }
    this.#push(paragraph, 'heading', text);
  }

  #push(
    paragraph: Paragraph,
    kind: ExtractedBlock['kind'],
    text = this.#textOf(paragraph),
  ) {
    if (!text) return;
    this.#sections
      .at(-1)!
      .blocks.push({ kind, text, styles: [], page: paragraph.page });
  }

  #textOf({ lines }: Paragraph): string {
    let text = '';
    for (const line of lines) text = this.#join(text, line.text);
    return cleanText(text);
  }

  #join(before: string, after: string): string {
    return before ? this.#joiner.join(before, after) : after;
  }
}

const newSection = (title: string | null, level: number): ExtractedSection => ({
  title,
  level,
  byAuthor: isByAuthor(title),
  blocks: [],
});

/** Sem sumário no arquivo, a página de sumário parece uma fila de capítulos vazios. */
function withoutContents(sections: ExtractedSection[]): ExtractedSection[] {
  const names = sections.map(({ title }) =>
    (title ?? '').toLowerCase().replace(/[.:]+$/, ''),
  );
  const kept: ExtractedSection[] = [];
  sections.forEach((section, i) => {
    const name = names[i]!;
    const before = kept.at(-1);
    const comesLater =
      name !== '' &&
      section.blocks.length < 4 &&
      names.slice(i + 1).some((n) => n === name || n.startsWith(`${name} `));
    if (comesLater && before) before.blocks.push(...section.blocks);
    else kept.push(section);
  });
  return kept;
}

const sizeOf = ({ size }: { size: number }) => Math.round(size * 2) / 2;
const letters = (text: string | null) =>
  (text ?? '').toLowerCase().replace(/[^\p{L}\d]/gu, '');

/** A distância mais comum entre duas linhas de texto. */
function usualLeading(pages: Page[], body: number): number {
  const drops = pages.flatMap(({ lines }) =>
    lines
      .slice(1)
      .map((line, i) => lines[i]!.y - line.y)
      .filter((drop) => drop > 0.8 * body && drop < 3 * body),
  );
  return mostCommon(tally(drops, Math.round)) ?? 1.2 * body;
}

/** O avanço mais comum de uma linha em relação à de cima, se for hábito no livro. */
function usualIndent(pages: Page[], body: number): number {
  const steps = pages.flatMap(({ lines }) =>
    lines.slice(1).map((line, i) => line.x - lines[i]!.x),
  );
  const indents = steps.filter((step) => step > 0.7 * body && step < 4 * body);
  if (indents.length < 0.01 * steps.length) return 0;
  return mostCommon(tally(indents, Math.round)) ?? 0;
}

interface Margins {
  left: number;
  right: number;
}

/** Uma página só de linhas curtas, como um índice, usa as margens das outras. */
function marginsOf(pages: Page[], body: number, indent: number): Margins[] {
  const own = pages.map(({ lines }) => ({
    left: leftMargin(lines, body),
    right: rightMargin(lines),
  }));
  // Num livro impresso, as páginas pares e ímpares têm margens diferentes.
  const usual = [0, 1].map((side) => {
    const same = own.filter((_, i) => i % 2 === side);
    return {
      left: mostCommon(tally(same, (m) => Math.round(m.left))) ?? 0,
      right: mostCommon(tally(same, (m) => Math.round(m.right))) ?? 0,
    };
  });
  return own.map(({ left, right }, i) => {
    const { left: usualLeft, right: usualRight } = usual[i % 2]!;
    const allIndented = indent > 0 && Math.abs(left - usualLeft - indent) < 1.5;
    return {
      left: allIndented ? usualLeft : left,
      right: Math.max(right, usualRight),
    };
  });
}

/** Onde começa a maioria das linhas: muda entre páginas pares e ímpares. */
function leftMargin(lines: Line[], body: number): number {
  const main = lines.filter((line) => Math.abs(line.size - body) < 0.08 * body);
  const starts = tally(main.length > 0 ? main : lines, (line) =>
    Math.round(line.x),
  );
  const common = mostCommon(starts) ?? 0;
  // Numa página só de parágrafos curtos, o recuo ganha: vale a margem que se repete.
  const candidates = [...starts].filter(([, n]) => n >= 0.2 * lines.length);
  return Math.min(common, ...candidates.map(([x]) => x));
}

function rightMargin(lines: Line[]): number {
  const rights = lines.map((line) => line.right).sort((a, b) => a - b);
  return rights[Math.floor(rights.length * 0.8)] ?? 0;
}

/** Letras maiores que o texto são títulos; quanto maior, mais alto o nível. */
function headingLevels(lines: Line[], body: number): Map<number, number> {
  const sizes = new Set(
    lines.map(sizeOf).filter((size) => size >= 1.12 * body),
  );
  return new Map(
    [...sizes]
      .sort((a, b) => b - a)
      .map((size, i) => [size, Math.min(i + 1, 6)]),
  );
}

/** Liga cada entrada do sumário à linha onde a seção começa. */
function placeOutline(pages: Page[], outline: OutlineEntry[]) {
  const placed = new Map<Line, OutlineEntry[]>();
  for (const entry of outline) {
    const lines = pages[entry.page]?.lines ?? [];
    const title = letters(entry.title);
    const line =
      lines.find((l) => {
        const text = letters(l.text);
        return text.length > 1 && (title.startsWith(text) || text === title);
      }) ??
      lines.find((l) => entry.top === null || l.y < entry.top) ??
      lines.at(-1);
    if (line) placed.set(line, [...(placed.get(line) ?? []), entry]);
  }
  return placed;
}
