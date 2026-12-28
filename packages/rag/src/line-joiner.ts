const WORD = /[\p{L}\p{M}]+(?:[-\u2010][\p{L}\p{M}]+)*/gu;
const BROKEN = /([\p{L}\p{M}]+)([-\u00ad\u2010])$/u;
/** "Lust- und Unlust": o hífen vale pela palavra que falta. */
const CONJUNCTION = /^(?:und|oder|bzw|and|or|to|et|ou|e)$/;

/**
 * Junta duas linhas impressas e desfaz a hifenização. O hífen no fim da linha
 * pode ser só da quebra ("Wahrnehmun-gen") ou da palavra ("old-fashioned"): quem
 * decide é como o resto do livro escreve.
 */
export class LineJoiner {
  readonly #words = new Set<string>();
  /** O que o livro usa antes de um hífen: "self-", "wish-". */
  readonly #prefixes = new Set<string>();
  readonly #tightDashes: boolean;
  readonly #splitsWords: boolean;

  constructor(lines: { text: string }[]) {
    let tight = 0;
    let loose = 0;
    let afterBreak = false;
    for (const { text } of lines) {
      const words = text.toLowerCase().match(WORD) ?? [];
      const broken = BROKEN.test(text);
      // Os pedaços de uma palavra partida não são palavras.
      const whole = words.slice(afterBreak ? 1 : 0, broken ? -1 : undefined);
      for (const word of whole) {
        const parts = word.split(/[-\u2010]/);
        this.#words.add(parts.join('-'));
        for (const part of parts) this.#words.add(part);
        for (const part of parts.slice(0, -1)) this.#prefixes.add(part);
      }
      afterBreak = broken;
      tight += text.match(/\S—\S/g)?.length ?? 0;
      loose += text.match(/\s—\s/g)?.length ?? 0;
    }
    this.#tightDashes = tight > loose;

    let split = 0;
    let kept = 0;
    lines.slice(1).forEach((line, i) => {
      const head = BROKEN.exec(lines[i]!.text)?.[1];
      const tail = /^\p{Ll}[\p{L}\p{M}]*/u.exec(line.text)?.[0];
      if (!head || !tail) return;
      if (this.#knows(head + tail)) split += 1;
      else if (this.#knows(`${head}-${tail}`)) kept += 1;
    });
    this.#splitsWords = split > kept;
  }

  join(before: string, after: string): string {
    const start = BROKEN.exec(before);
    const tail = /^[\p{L}\p{M}]+/u.exec(after)?.[0];
    if (!start || !tail) {
      const dash = /[—]["'”’»]?$/.test(before) || after.startsWith('—');
      const glued =
        (dash && this.#tightDashes && !/\s—$/.test(before)) ||
        /[^\s\p{L}][-–]$/u.test(before) ||
        /^\[\d+\]/.test(after);
      return glued ? before + after : `${before} ${after}`;
    }
    const [, head = '', hyphen] = start;
    const whole = before.slice(0, -1) + after;
    if (hyphen === '\u00ad') return whole;
    if (CONJUNCTION.test(tail) && !this.#knows(`${head}-${tail}`)) {
      return `${before} ${after}`;
    }
    // "Anglo-Saxon": depois do hífen, maiúscula não é meio de palavra.
    if (/^\p{Lu}/u.test(tail) && /\p{Ll}$/u.test(head)) return before + after;
    return this.#isOneWord(head, tail) ? whole : before + after;
  }

  #isOneWord(head: string, tail: string): boolean {
    if (this.#knows(head + tail)) return true;
    if (this.#knows(`${head}-${tail}`)) return false;
    // Sem prova direta: num livro que parte palavras, quase todo hífen é da quebra.
    if (!this.#splitsWords) return false;
    const prefix = head.length > 2 && this.#prefixes.has(head.toLowerCase());
    return !(prefix && this.#knows(tail));
  }

  #knows(word: string): boolean {
    return this.#words.has(word.toLowerCase());
  }
}
