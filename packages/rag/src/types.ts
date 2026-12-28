export type TextFormat = 'epub' | 'text' | 'pdf';

/** Um pedaço do texto em itálico ou negrito: de `start` até `end`, sem incluir o último. */
export interface TextStyle {
  style: 'italic' | 'bold';
  start: number;
  end: number;
}

export interface ExtractedBlock {
  kind: 'paragraph' | 'heading' | 'quote' | 'footnote';
  text: string;
  styles: TextStyle[];
  /** Página impressa onde o bloco começa, só quando o arquivo informa. */
  page: string | null;
}

export interface ExtractedSection {
  title: string | null;
  /** 1 para capítulo, 2 para subcapítulo, e assim por diante. */
  level: number;
  /** `false` para prefácio e notas de tradutor ou editor. */
  byAuthor: boolean;
  blocks: ExtractedBlock[];
}

export interface ExtractedText {
  title: string | null;
  author: string | null;
  language: string | null;
  sections: ExtractedSection[];
}

type Reason = 'invalid' | 'too_large' | 'protected' | 'empty';

/** O arquivo não pode virar texto. `reason` diz à tela qual aviso mostrar. */
export class UnreadableFileError extends Error {
  readonly reason: Reason;
  constructor(reason: Reason, options?: ErrorOptions) {
    super(`Arquivo não pode ser lido: ${reason}`, options);
    this.name = 'UnreadableFileError';
    this.reason = reason;
  }
}
