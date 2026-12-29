/** Um pedaço curto demais existe em qualquer página e não prova nada. */
const MIN_LENGTH = 12;

export interface Found {
  start: number;
  end: number;
}

/** O mesmo texto com aspas, traços e espaços iguais, e de onde veio cada letra. */
function fold(text: string): { folded: string; origin: number[] } {
  let folded = '';
  const origin: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let char = text[i]!;
    if (char === '\u00ad') continue;
    if (/\s/.test(char)) {
      if (folded.endsWith(' ')) continue;
      char = ' ';
    } else if (/[‘’‚‛`´′]/.test(char)) char = "'";
    else if (/[“”„‟«»″]/.test(char)) char = '"';
    else if (/[‐‑‒–—―]/.test(char)) char = '-';
    folded += char;
    origin.push(i);
  }
  return { folded, origin };
}

/**
 * Procura uma citação num parágrafo e devolve onde ela está.
 * Só perdoa a forma das aspas, dos traços e dos espaços: as palavras têm de ser iguais.
 */
export function findQuote(text: string, quote: string): Found | undefined {
  // Modelos costumam pôr a citação entre aspas ou terminar com reticências.
  const wanted = fold(quote).folded.replace(/^[\s"'.…]+|[\s"'.…]+$/g, '');
  if (wanted.length < MIN_LENGTH) return undefined;
  const { folded, origin } = fold(text);
  const at = folded.indexOf(wanted);
  if (at === -1) return undefined;
  return { start: origin[at]!, end: origin[at + wanted.length - 1]! + 1 };
}
