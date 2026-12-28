/**
 * Faz o mapa do mesmo capítulo com vários modelos e confere o que dá para conferir
 * sem uma pessoa. Uso, dentro de packages/ai:
 *
 *   pnpm eval:book-map <livro.epub> <começo do título> <modelo> [<modelo>...]
 *
 * Só com livros em domínio público: o nível gratuito do Gemini aprende com o que
 * recebe. Os resultados ficam em .data/, fora do Git.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';

import { extractText } from '@atlas/rag';

import { type Chapter, mapChapter } from '../src/book-map.ts';
import {
  connect,
  costInMicros,
  isModelId,
  KEY_NAMES,
  type ModelId,
  modelInfo,
} from '../src/models.ts';

const [file, title, ...names] = process.argv.slice(2);
if (!file || !title || names.length === 0) {
  throw new Error('Uso: <livro.epub> <começo do título> <modelo>...');
}
const models = names.map((name) => {
  if (!isModelId(name)) throw new Error(`Modelo desconhecido: ${name}`);
  return name;
});

const book = await extractText(new Uint8Array(await readFile(file)), 'epub');
const chapter = findChapter(title);
const letters = chapter.paragraphs.reduce((sum, p) => sum + p.text.length, 0);
console.log(`${chapter.book} · ${chapter.title} · ${letters} letras`);

const folder = new URL('../../../.data/evals/', import.meta.url);
await mkdir(folder, { recursive: true });
const slug = `${basename(file, extname(file))}-${title}`.replace(/\W+/g, '-');
console.table(await Promise.all(models.map(run)));

function findChapter(start: string): Chapter {
  const from = book.sections.findIndex((s) => s.title?.startsWith(start));
  const first = book.sections[from];
  if (!first) {
    const titles = book.sections.map((s) => s.title).join('\n');
    throw new Error(`Capítulo não encontrado. Os títulos são:\n${titles}`);
  }
  const after = book.sections
    .slice(from + 1)
    .findIndex((s) => s.level <= first.level);
  const to = after === -1 ? undefined : from + 1 + after;
  return {
    book: book.title ?? basename(file!),
    author: book.author ?? null,
    title: first.title ?? null,
    paragraphs: book.sections
      .slice(from, to)
      .flatMap((s) => s.blocks)
      .map(({ text }, i) => ({ id: String(i), text })),
  };
}

async function run(id: ModelId) {
  const info = modelInfo(id);
  const apiKey = process.env[KEY_NAMES[info.provider]];
  if (!apiKey)
    return { model: id, result: `falta ${KEY_NAMES[info.provider]}` };
  const start = performance.now();
  try {
    const map = await mapChapter(connect(id, apiKey), chapter);
    await writeFile(
      new URL(`${slug}.${id}.json`, folder),
      JSON.stringify({ model: id, chapter, ...map }, null, 2),
    );
    return {
      model: id,
      result: 'ok',
      points: map.points.length,
      dropped: map.dropped,
      seconds: Math.round((performance.now() - start) / 1000),
      usd: costInMicros(info, map.usage) / 1e6,
    };
  } catch (error) {
    const cause = error instanceof Error ? (error.cause ?? error) : error;
    return {
      model: id,
      result: cause instanceof Error ? cause.message.slice(0, 120) : cause,
    };
  }
}
