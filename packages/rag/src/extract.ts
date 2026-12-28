import { extractEpub } from './epub.ts';
import { extractPlainText } from './plain-text.ts';
import {
  type ExtractedText,
  type TextFormat,
  UnreadableFileError,
} from './types.ts';

/**
 * Separa um arquivo em seções e blocos de texto puro.
 * O arquivo não é confiável: qualquer falha vira `UnreadableFileError`.
 */
export function extractText(
  bytes: Uint8Array,
  format: TextFormat,
): ExtractedText {
  let text: ExtractedText;
  try {
    text = format === 'epub' ? extractEpub(bytes) : extractPlainText(bytes);
  } catch (error) {
    if (error instanceof UnreadableFileError) throw error;
    throw new UnreadableFileError('invalid', { cause: error });
  }
  const sections = text.sections.filter((section) => section.blocks.length > 0);
  if (sections.length === 0) throw new UnreadableFileError('empty');
  return { ...text, sections };
}
