/**
 * Fontes antigas do TeX numeram as letras ligadas, as aspas e os travessões do
 * jeito delas (codificações T1 e OT1), sem dizer ao PDF que letra é cada uma.
 */
const TEX: Record<number, string> = {
  0x0b: 'ff',
  0x0c: 'fi',
  0x0d: 'fl',
  0x0e: 'ffi',
  0x0f: 'ffl',
  0x10: '“',
  0x11: '”',
  0x12: '„',
  0x13: '«',
  0x14: '»',
  0x15: '–',
  0x16: '—',
  0x1b: 'ff',
  0x1c: 'fi',
  0x1d: 'fl',
  0x1e: 'ffi',
  0x1f: 'ffl',
};

// eslint-disable-next-line no-control-regex
const UNKNOWN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\ue000-\uf8ff]/g;

/**
 * Troca o que dá para reconhecer. O resto vira "�" dentro de uma palavra: uma
 * falha à vista é melhor que uma citação errada sem ninguém perceber.
 */
export function readableText(raw: string): string {
  const text = raw.replace(/[\ufb00-\ufb06]/g, (c) => c.normalize('NFKC'));
  // Símbolos soltos vêm de fórmulas, onde os mesmos números são outra coisa.
  if (!/\p{L}/u.test(text)) return text.replace(UNKNOWN, '');
  return text.replace(UNKNOWN, (c) => TEX[c.charCodeAt(0)] ?? '\ufffd');
}
