/** Marca uma quebra de linha de verdade, como a de um verso, até a limpeza final. */
export const LINE_BREAK = '\u2028';

/** Junta os espaços e tira os caracteres de controle, que o Postgres recusa. */
export function cleanText(raw: string): string {
  return (
    raw
      .replace(/[ \t\r\n\f]+/g, ' ')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f\ufeff\u00ad]/g, '')
      .replace(/ *\u2028[ \u2028]*/g, '\n')
      .trim()
  );
}

const WHO =
  /translator|editor|publisher|transcriber|übersetzer|herausgeber|verleger|traduct|tradut|éditeur|editor/i;
const WHAT =
  /preface|foreword|introduct|note|vorwort|einleitung|einführung|anmerkung|préface|avant-propos|prefácio|introdução|nota/i;

/**
 * Só "Translator's preface" e parecidos. "Preface" sozinho muitas vezes é do autor
 * (Nietzsche, Kant), então fica com ele até a pessoa dizer o contrário.
 */
export function isByAuthor(title: string | null): boolean {
  return !(title && WHO.test(title) && WHAT.test(title));
}
