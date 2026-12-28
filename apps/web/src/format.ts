const names = new Intl.DisplayNames(['en'], { type: 'language' });

/** As línguas mais prováveis nos textos do Atlas. */
const COMMON = ['de', 'en', 'es', 'fr', 'grc', 'it', 'la', 'pt'];

export function languageName(code: string): string {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** Inclui a língua atual do livro, mesmo que não esteja entre as comuns. */
export const languageOptions = (current: string | null) =>
  [...new Set([...COMMON, ...(current ? [current] : [])])]
    .map((code) => ({ code, name: languageName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));

const percentages = new Intl.NumberFormat('en', { style: 'percent' });
export const percent = (value: number) => percentages.format(value);

/** Um valor em dólares. Abaixo de um centavo, não finge precisão. */
export const dollars = (value: number) =>
  value < 0.01 ? 'less than $0.01' : `$${value.toFixed(2)}`;
