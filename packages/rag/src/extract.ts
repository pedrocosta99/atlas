import { extractEpub } from './epub.ts';
import { extractPdf } from './pdf.ts';
import { extractPlainText } from './plain-text.ts';
import {
  type ExtractedText,
  type TextFormat,
  UnreadableFileError,
} from './types.ts';

const EXTRACTORS: Record<
  TextFormat,
  (bytes: Uint8Array) => ExtractedText | Promise<ExtractedText>
> = { epub: extractEpub, text: extractPlainText, pdf: extractPdf };

/**
 * Separa um arquivo em seções e blocos de texto puro.
 * O arquivo não é confiável: qualquer falha vira `UnreadableFileError`.
 */
export async function extractText(
  bytes: Uint8Array,
  format: TextFormat,
): Promise<ExtractedText> {
  let text: ExtractedText;
  try {
    text = await EXTRACTORS[format](bytes);
  } catch (error) {
    if (error instanceof UnreadableFileError) throw error;
    throw new UnreadableFileError('invalid', { cause: error });
  }
  const sections = text.sections.filter((section) => section.blocks.length > 0);
  if (sections.length === 0) throw new UnreadableFileError('empty');
  return { ...text, sections };
}
