import type { Element } from 'domhandler';

import type { TextStyle } from './types.ts';

type Style = TextStyle['style'];
export type ClassStyles = ReadonlyMap<string, ReadonlySet<Style>>;

const TAG_STYLES: Record<string, Style> = {
  i: 'italic',
  em: 'italic',
  cite: 'italic',
  dfn: 'italic',
  var: 'italic',
  b: 'bold',
  strong: 'bold',
};
const MIN_SPACING_EM = 0.1;

/**
 * Muitos livros marcam a ênfase só no CSS. Lê as regras de uma classe só, como
 * `.T6` ou `span.T6`: não é um leitor de CSS completo, e o que ele não entende
 * vira texto comum.
 */
export function readClassStyles(sheets: string[]): ClassStyles {
  const classes = new Map<string, Set<Style>>();
  for (const sheet of sheets) {
    for (const rule of withoutComments(sheet).split('}')) {
      // Dentro de um `@media`, a regra é o último par.
      const [selectors, declarations] = rule.split('{').slice(-2);
      if (!selectors || !declarations) continue;
      const styles = stylesIn(declarations);
      if (styles.length === 0) continue;
      for (const selector of selectors.split(',')) {
        const name = /^\s*(?:\*|[a-z][a-z\d]*)?\.([\w-]+)\s*$/i.exec(
          selector.slice(-200),
        )?.[1];
        if (!name) continue;
        const known = classes.get(name) ?? new Set();
        for (const style of styles) known.add(style);
        classes.set(name, known);
      }
    }
  }
  return classes;
}

const withoutComments = (css: string) =>
  css
    .split('*/')
    .map((part) => part.split('/*', 1)[0])
    .join(' ');

/** Os estilos que um elemento dá ao texto dentro dele. */
export function stylesOf(node: Element, classes: ClassStyles): Style[] {
  const tag = TAG_STYLES[node.name];
  const names = (node.attribs.class ?? '').split(/\s+/);
  return [
    ...(tag ? [tag] : []),
    ...(node.attribs.style ? stylesIn(node.attribs.style) : []),
    ...names.flatMap((name) => [...(classes.get(name) ?? [])]),
  ];
}

function stylesIn(declarations: string): Style[] {
  const styles: Style[] = [];
  for (const declaration of declarations.split(';')) {
    const [property = '', value = ''] = declaration
      .toLowerCase()
      .split(':')
      .map((part) => part.trim());
    if (property === 'font-style' && /^(italic|oblique)/.test(value)) {
      styles.push('italic');
    }
    if (property === 'font-weight' && /^(bold|[6-9]00)/.test(value)) {
      styles.push('bold');
    }
    // O alemão antigo dava ênfase espaçando as letras (Sperrschrift).
    if (
      property === 'letter-spacing' &&
      value.endsWith('em') &&
      parseFloat(value) >= MIN_SPACING_EM
    ) {
      styles.push('italic');
    }
  }
  return styles;
}

/** Tudo que a limpeza do texto pode juntar ou tirar. */
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\s\u0000-\u001f\u007f\u00ad]/g;

/**
 * Onde começa e acaba cada estilo de um bloco. Conta só as letras visíveis,
 * porque a limpeza muda os espaços, mas nunca as letras nem a ordem delas.
 */
export class StyleRuns {
  #visible = 0;
  #runs: TextStyle[] = [];

  add(text: string, styles: ReadonlySet<Style>) {
    const start = this.#visible;
    this.#visible += text.replace(INVISIBLE, '').length;
    if (start === this.#visible) return;
    for (const style of styles) {
      const last = this.#runs.findLast((run) => run.style === style);
      if (last?.end === start) last.end = this.#visible;
      else this.#runs.push({ style, start, end: this.#visible });
    }
  }

  /** Troca as letras contadas por posições no texto limpo, e recomeça do zero. */
  finish(clean: string): TextStyle[] {
    const runs = this.#runs;
    this.#runs = [];
    this.#visible = 0;
    // Nenhum parágrafo real chega perto disso; um arquivo malicioso travaria a tela.
    if (runs.length === 0 || runs.length > MAX_RUNS) return [];

    const positions: number[] = [];
    for (let i = 0; i < clean.length; i += 1) {
      if (clean[i]?.replace(INVISIBLE, '')) positions.push(i);
    }
    return runs.map(({ style, start, end }) => ({
      style,
      start: positions[start] ?? 0,
      end: (positions[end - 1] ?? 0) + 1,
    }));
  }
}

const MAX_RUNS = 1000;
