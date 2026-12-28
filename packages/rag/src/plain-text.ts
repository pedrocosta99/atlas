import { cleanText, isByAuthor } from './clean.ts';
import type { ExtractedSection, ExtractedText } from './types.ts';

export const HEADING =
  /^(chapter|book|part|section|essay|lecture|preface|introduction|kapitel|buch|teil|vorwort|einleitung|chapitre|livre|partie|préface|capítulo|livro|parte|prefácio|introdução)\b.{0,80}$/i;
export const NUMERAL = /^[IVXLC]+\.?$/;

/** Texto puro não diz o que é título: linhas curtas e típicas de capítulo abrem uma seção. */
export function extractPlainText(bytes: Uint8Array): ExtractedText {
  const text = withoutGutenbergNotice(decode(bytes));
  let current: ExtractedSection = newSection(null);
  const sections = [current];

  for (const paragraph of text.split(/\r?\n[ \t]*(?:\r?\n[ \t]*)+/)) {
    const clean = cleanText(paragraph);
    if (!clean) continue;
    const isHeading = HEADING.test(clean) || NUMERAL.test(clean);
    if (isHeading) {
      current = newSection(clean);
      sections.push(current);
    }
    current.blocks.push({
      kind: isHeading ? 'heading' : 'paragraph',
      text: clean,
      styles: [],
      page: null,
    });
  }
  return { title: null, author: null, language: null, sections };
}

const newSection = (title: string | null): ExtractedSection => ({
  title,
  level: 1,
  byAuthor: isByAuthor(title),
  blocks: [],
});

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Arquivos antigos do Windows, comuns em textos em português.
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** O aviso legal do Project Gutenberg não é parte do livro. O original o mantém. */
function withoutGutenbergNotice(text: string): string {
  const start = /^\*\*\* ?START OF .*$/m.exec(text);
  const body = start ? text.slice(start.index + start[0].length) : text;
  const end = /^\*\*\* ?END OF .*$/m.exec(body);
  return end ? body.slice(0, end.index) : body;
}
