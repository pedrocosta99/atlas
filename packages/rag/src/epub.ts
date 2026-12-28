import {
  type AnyNode,
  type Document,
  Element,
  isTag,
  isText,
} from 'domhandler';
import { findOne, getElementsByTagName, textContent } from 'domutils';
import { unzipSync } from 'fflate';
import { DomHandler, Parser, type ParserOptions } from 'htmlparser2';

import { cleanText, isByAuthor, LINE_BREAK } from './clean.ts';
import {
  type ClassStyles,
  readClassStyles,
  StyleRuns,
  stylesOf,
} from './emphasis.ts';
import {
  type ExtractedBlock,
  type ExtractedSection,
  type ExtractedText,
  type TextStyle,
  UnreadableFileError,
} from './types.ts';

/** Um ZIP pequeno pode virar gigabytes ao abrir. Um livro longo tem 2 MB de texto. */
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;

/** Livros reais têm menos de 30 níveis. Com milhares, o leitor de HTML trava. */
const MAX_DEPTH = 200;

interface TocEntry {
  title: string;
  level: number;
  byAuthor: boolean;
}

/** Um EPUB é um ZIP: o OPF lista os arquivos na ordem de leitura e onde está o sumário. */
export function extractEpub(bytes: Uint8Array): ExtractedText {
  const files = unzipTexts(bytes);
  const container = readXml(files, 'META-INF/container.xml');
  const opfPath = attribute(first(container, 'rootfile'), 'full-path');
  if (!opfPath) throw new UnreadableFileError('invalid');
  const opf = readXml(files, opfPath);

  const manifest = new Map<string, Element>();
  for (const item of getElementsByTagName(byName('item'), opf)) {
    manifest.set(attribute(item, 'id'), item);
  }
  const pathOf = (item: Element | undefined) =>
    item && resolve(opfPath, attribute(item, 'href'));

  // Sem repetições: um capítulo listado mil vezes viraria um livro gigante.
  const spine = [
    ...new Set(
      getElementsByTagName(byName('itemref'), opf)
        .map((ref) => pathOf(manifest.get(attribute(ref, 'idref'))))
        .filter((path) => path !== undefined),
    ),
  ];
  refuseProtected(files, spine);

  const items = [...manifest.values()];
  const navPath = pathOf(
    items.find((i) => attribute(i, 'properties').split(' ').includes('nav')),
  );
  const ncxPath = pathOf(
    items.find(
      (i) => attribute(i, 'media-type') === 'application/x-dtbncx+xml',
    ),
  );
  let toc = navPath ? readNav(files, navPath) : new Map<string, TocEntry>();
  if (toc.size === 0 && ncxPath) toc = readNcx(files, ncxPath);

  const sheets = [...files]
    .filter(([name]) => /\.css$/i.test(name))
    .map(([, content]) => content);
  const reader = new BookReader(toc, readClassStyles(sheets));
  for (const path of spine) {
    const content = files.get(path);
    if (content !== undefined && path !== navPath) reader.read(path, content);
  }

  const meta = (name: string) =>
    cleanText(textContent(first(opf, name) ?? [])) || null;
  return {
    title: meta('title'),
    author: meta('creator'),
    language: meta('language'),
    sections: reader.finish(),
  };
}

// Tipos que quebram o parágrafo. Os outros (em, a, span...) continuam na mesma linha.
const BLOCK_TAGS = new Set(
  'address article aside blockquote body caption center dd details div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main ol p pre section table tr ul'.split(
    ' ',
  ),
);
const SKIPPED_TAGS = new Set([
  'head',
  'nav',
  'script',
  'style',
  'svg',
  'template',
]);
const PAGE_ID = /^(?:page|pg)[_-]?0*(\d+|[ivxlc]+)$/i;
const PAGE_TEXT = /^\W*(?:pg|page|p|s|seite)?\W*0*(\d+|[ivxlc]+)\W*$/i;

/** Lê os capítulos em ordem, mantendo a seção e a página de um arquivo para o outro. */
class BookReader {
  readonly #toc: ReadonlyMap<string, TocEntry>;
  readonly #classStyles: ClassStyles;
  readonly #sections: ExtractedSection[] = [];
  readonly #runs = new StyleRuns();
  #styles: ReadonlySet<TextStyle['style']> = new Set();
  #kind: ExtractedBlock['kind'] = 'paragraph';
  #buffer = '';
  #hasText = false;
  #page: string | null = null;
  #blockPage: string | null = null;
  #pageMarks = 0;
  #pending: TocEntry | undefined;

  constructor(toc: ReadonlyMap<string, TocEntry>, classStyles: ClassStyles) {
    this.#toc = toc;
    this.#classStyles = classStyles;
  }

  read(path: string, content: string) {
    if (this.#toc.size === 0) this.#sections.push(untitled());
    this.#open(this.#toc.get(path));
    this.#walk(parseHtml(content), path);
    this.#flush();
  }

  finish(): ExtractedSection[] {
    const sections = this.#sections;
    if (this.#toc.size === 0) {
      for (const section of sections) {
        const heading = section.blocks.find((b) => b.kind === 'heading');
        section.title = heading?.text ?? null;
        section.byAuthor = isByAuthor(section.title);
      }
    }
    // Poucas marcas soltas não são numeração: melhor sem página que com a página errada.
    const length = sections
      .flatMap((s) => s.blocks)
      .reduce((sum, b) => sum + b.text.length, 0);
    if (length > this.#pageMarks * 10_000) {
      for (const block of sections.flatMap((s) => s.blocks)) block.page = null;
    }
    return sections;
  }

  #walk(node: AnyNode, path: string) {
    if (isText(node)) return this.#write(node.data);
    if (!isTag(node)) {
      if ('children' in node) this.#walkAll(node.children, path);
      return;
    }
    if (SKIPPED_TAGS.has(node.name) || isGutenbergNotice(node)) return;
    if (node.name === 'br') return this.#write(LINE_BREAK);
    if (node.name === 'td' || node.name === 'th') this.#write(' ');

    const isBlock = BLOCK_TAGS.has(node.name);
    if (isBlock) this.#flush();
    if (node.attribs.id)
      this.#open(this.#toc.get(`${path}#${node.attribs.id}`));
    if (this.#turnPage(node)) return;

    const outerKind = this.#kind;
    this.#kind = kindOf(node) ?? outerKind;
    const outerStyles = this.#styles;
    const styles = stylesOf(node, this.#classStyles);
    if (styles.length > 0) this.#styles = new Set([...outerStyles, ...styles]);
    this.#walkAll(node.children, path);
    if (isBlock) this.#flush();
    this.#kind = outerKind;
    this.#styles = outerStyles;
  }

  #walkAll(nodes: AnyNode[], path: string) {
    for (const child of nodes) this.#walk(child, path);
  }

  /** Anota a página. Devolve `true` se o elemento só tem o número, que não é texto do livro. */
  #turnPage(node: Element): boolean {
    const { id = '', title = '', role } = node.attribs;
    const isBreak =
      node.attribs['epub:type'] === 'pagebreak' || role === 'doc-pagebreak';
    const idLabel = PAGE_ID.exec(id)?.[1];
    if (!isBreak && !idLabel) return false;

    const text = textContent(node).trim();
    const label = isBreak
      ? PAGE_TEXT.exec(title || node.attribs['aria-label'] || text)?.[1]
      : idLabel;
    if (label) {
      this.#page = label;
      this.#pageMarks += 1;
    }
    return (isBreak || label !== undefined) && (!text || PAGE_TEXT.test(text));
  }

  #write(text: string) {
    if (!this.#hasText && text.trim()) {
      this.#hasText = true;
      this.#blockPage = this.#page;
    }
    this.#buffer += text;
    this.#runs.add(text, this.#styles);
  }

  /** Uma entrada do sumário abre uma seção; no meio de um parágrafo, espera ele acabar. */
  #open(entry: TocEntry | undefined) {
    if (!entry) return;
    if (this.#hasText) this.#pending = entry;
    else this.#sections.push({ ...entry, blocks: [] });
  }

  #flush() {
    const text = cleanText(this.#buffer);
    const styles = this.#runs.finish(text);
    this.#buffer = '';
    this.#hasText = false;
    if (text) {
      if (this.#sections.length === 0) this.#sections.push(untitled());
      this.#sections.at(-1)?.blocks.push({
        kind: this.#kind,
        text,
        styles,
        page: this.#blockPage,
      });
    }
    const pending = this.#pending;
    this.#pending = undefined;
    this.#open(pending);
  }
}

const untitled = (): ExtractedSection => ({
  title: null,
  level: 1,
  byAuthor: true,
  blocks: [],
});

function kindOf(node: Element): ExtractedBlock['kind'] | undefined {
  if (/^h[1-6]$/.test(node.name)) return 'heading';
  const hints = `${node.attribs.class ?? ''} ${node.attribs['epub:type'] ?? ''} ${node.attribs.role ?? ''}`;
  if (
    /(^|[ -])(footnotes?|endnotes?|rearnotes?|tei-notetext)( |$)/.test(hints)
  ) {
    return 'footnote';
  }
  return node.name === 'blockquote' ? 'quote' : undefined;
}

/** O aviso legal do Project Gutenberg não é parte do livro. O original o mantém. */
const isGutenbergNotice = (node: Element) =>
  (node.attribs.class ?? '').split(' ').includes('pg-boilerplate');

// ---- Sumário ----

function readNav(files: Files, path: string) {
  const toc = new Map<string, TocEntry>();
  const nav = getElementsByTagName(
    'nav',
    parseHtml(files.get(path) ?? ''),
  ).find((n) => (n.attribs['epub:type'] ?? '').split(' ').includes('toc'));
  const visit = (nodes: AnyNode[], level: number, byAuthor: boolean) => {
    for (const item of nodes.filter(isTag)) {
      if (item.name !== 'li') {
        // A lista dentro de um item é um nível abaixo.
        visit(item.children, item.name === 'ol' ? level + 1 : level, byAuthor);
        continue;
      }
      const link = item.children.filter(isTag).find((n) => n.name === 'a');
      const own = add(toc, path, link?.attribs.href, link, level, byAuthor);
      visit(item.children, level, own);
    }
  };
  if (nav) visit(nav.children, 0, true);
  return toc;
}

/** O sumário dos EPUBs mais antigos. */
function readNcx(files: Files, path: string) {
  const toc = new Map<string, TocEntry>();
  const visit = (nodes: AnyNode[], level: number, byAuthor: boolean) => {
    for (const point of nodes.filter(isTag)) {
      if (localName(point) !== 'navpoint') {
        visit(point.children, level, byAuthor);
        continue;
      }
      const child = (name: string) =>
        point.children.filter(isTag).find((n) => localName(n) === name);
      const src = child('content')?.attribs.src;
      const own = add(toc, path, src, child('navlabel'), level, byAuthor);
      visit(
        point.children.filter((n) => isTag(n) && localName(n) === 'navpoint'),
        level + 1,
        own,
      );
    }
  };
  visit(readXml(files, path).children, 1, true);
  return toc;
}

/** Guarda a entrada e diz se o que está dentro dela é do autor. */
function add(
  toc: Map<string, TocEntry>,
  tocPath: string,
  href: string | undefined,
  label: Element | undefined,
  level: number,
  parentByAuthor: boolean,
): boolean {
  const title = cleanText(textContent(label ?? []));
  const byAuthor = parentByAuthor && isByAuthor(title);
  const target = href && resolve(tocPath, href);
  if (target && title && !toc.has(target)) {
    toc.set(target, { title, level, byAuthor });
  }
  return byAuthor;
}

// ---- ZIP e XML ----

type Files = ReadonlyMap<string, string>;

/** Abre só os arquivos de texto. Imagens, fontes e scripts nunca saem do ZIP. */
function unzipTexts(bytes: Uint8Array): Files {
  let total = 0;
  const entries = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      if (!/\.(xml|opf|ncx|css|x?html?)$/i.test(name)) return false;
      total += originalSize;
      if (total > MAX_UNPACKED_BYTES)
        throw new UnreadableFileError('too_large');
      return true;
    },
  });
  const decoder = new TextDecoder();
  return new Map(
    Object.entries(entries).map(([name, data]) => [name, decoder.decode(data)]),
  );
}

/** Livros com DRM vêm com os capítulos cifrados. Só fontes cifradas não atrapalham. */
function refuseProtected(files: Files, spine: string[]) {
  const encryption = files.get('META-INF/encryption.xml');
  if (!encryption) return;
  const encrypted = getElementsByTagName(
    byName('cipherreference'),
    parseXml(encryption),
  ).map((node) => resolve('', attribute(node, 'uri')));
  if (encrypted.some((path) => spine.includes(path))) {
    throw new UnreadableFileError('protected');
  }
}

/** Para no meio da leitura, antes de o aninhamento custar caro. */
class ShallowHandler extends DomHandler {
  #depth = 0;
  override onopentag(name: string, attribs: Record<string, string>) {
    this.#depth += 1;
    if (this.#depth > MAX_DEPTH) throw new UnreadableFileError('invalid');
    super.onopentag(name, attribs);
  }
  override onclosetag() {
    this.#depth -= 1;
    super.onclosetag();
  }
}

function parse(content: string, options: ParserOptions): Document {
  const handler = new ShallowHandler();
  new Parser(handler, options).end(content);
  return handler.root;
}
const parseXml = (content: string) => parse(content, { xmlMode: true });
const parseHtml = (content: string) =>
  parse(content, { recognizeSelfClosing: true });

function readXml(files: Files, path: string): Document {
  const content = files.get(path);
  if (content === undefined) throw new UnreadableFileError('invalid');
  return parseXml(content);
}

/** Nome sem o prefixo: "dc:title" e "title" são a mesma coisa. */
const localName = (node: Element) =>
  node.name.slice(node.name.indexOf(':') + 1).toLowerCase();
const byName = (name: string) => (tag: string) =>
  tag.slice(tag.indexOf(':') + 1).toLowerCase() === name;
const first = (doc: Document, name: string) =>
  findOne((node) => localName(node) === name, doc.children);

function attribute(node: Element | null, name: string): string {
  const found = Object.entries(node?.attribs ?? {}).find(
    ([key]) => key.toLowerCase() === name,
  );
  return found?.[1] ?? '';
}

/** Caminho dentro do ZIP a partir de outro arquivo, mantendo o `#trecho`. */
function resolve(from: string, href: string): string {
  const url = new URL(href, new URL(encodeURI(from), 'zip://book/'));
  return decodeURIComponent(url.pathname.slice(1) + url.hash);
}
