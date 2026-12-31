export interface Source {
  id: string;
  title: string;
  author: string | null;
  language: string | null;
  format: 'epub' | 'text' | 'pdf';
  visibility: 'private' | 'shared';
  mine: boolean;
}

/** Na lista, cada livro traz também o progresso de quem está lendo. */
export interface LibrarySource extends Source {
  /** De 0 a 1, ou nulo se a pessoa ainda não começou. */
  progress: number | null;
}

export interface Block {
  id: string;
  kind: 'paragraph' | 'heading' | 'quote' | 'footnote';
  text: string;
  styles: { style: 'italic' | 'bold'; start: number; end: number }[];
  page: string | null;
}

export interface Section {
  id: string;
  title: string | null;
  level: number;
  byAuthor: boolean;
  blocks: Block[];
}

export interface Book extends Source {
  sections: Section[];
}

/** O endereço de um trecho, com uma cópia das palavras para conferir. */
export interface Passage {
  startBlockId: string;
  startOffset: number;
  endBlockId: string;
  endOffset: number;
  quote: string;
}

export interface Highlight extends Passage {
  id: string;
}

export interface Reading {
  highlights: Highlight[];
  readSectionIds: string[];
  /** O parágrafo onde a pessoa parou. */
  blockId: string | null;
}

export type SourceDetails = Pick<
  Source,
  'title' | 'author' | 'language' | 'visibility'
>;

/** `code` é o motivo que a API informou, como "too_large". */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(status: number, code?: string) {
    super(`A API respondeu ${status}${code ? ` (${code})` : ''}`);
    this.status = status;
    this.code = code;
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(path, init);
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as {
    error?: string;
  } | null;
  throw new ApiError(res.status, body?.error);
}

const json = async <T>(path: string, init?: RequestInit) =>
  (await (await request(path, init)).json()) as T;

const withBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const listSources = () => json<LibrarySource[]>('/api/sources');

export const getBook = (id: string) => json<Book>(`/api/sources/${id}`);

export function uploadSource(file: File) {
  const body = new FormData();
  body.set('file', file);
  return json<Source>('/api/sources', { method: 'POST', body });
}

export const updateSource = (id: string, details: SourceDetails) =>
  json<Source>(
    `/api/sources/${id}`,
    withBody('PATCH', {
      title: details.title,
      author: details.author ?? '',
      language: details.language ?? '',
      visibility: details.visibility,
    }),
  );

export const deleteSource = (id: string) =>
  request(`/api/sources/${id}`, { method: 'DELETE' });

export const setByAuthor = (
  sourceId: string,
  sectionId: string,
  byAuthor: boolean,
) =>
  json<{ byAuthor: boolean; sectionIds: string[] }>(
    `/api/sources/${sourceId}/sections/${sectionId}`,
    withBody('PATCH', { byAuthor }),
  );

export const getReading = (sourceId: string) =>
  json<Reading>(`/api/sources/${sourceId}/reading`);

export const addHighlight = (sourceId: string, passage: Passage) =>
  json<Highlight>(
    `/api/sources/${sourceId}/highlights`,
    withBody('POST', passage),
  );

export const removeHighlight = (sourceId: string, id: string) =>
  request(`/api/sources/${sourceId}/highlights/${id}`, { method: 'DELETE' });

export const setSectionRead = (
  sourceId: string,
  sectionId: string,
  read: boolean,
) =>
  json<{ read: boolean; sectionIds: string[] }>(
    `/api/sources/${sourceId}/sections/${sectionId}/read`,
    withBody('PUT', { read }),
  );

export const savePosition = (sourceId: string, blockId: string) =>
  request(`/api/sources/${sourceId}/position`, {
    ...withBody('PUT', { blockId }),
    // O pedido termina mesmo se a pessoa fechar a aba.
    keepalive: true,
  });

export interface NotePassage extends Omit<
  Passage,
  'startBlockId' | 'endBlockId'
> {
  id: string;
  /** Nulo se o livro foi apagado ou deixou de ser compartilhado. */
  sourceId: string | null;
  sourceTitle: string;
  language: string | null;
  startBlockId: string | null;
  endBlockId: string | null;
}

export interface Note {
  id: string;
  text: string;
  /** O livro em que a nota começou. Nulo nos mesmos casos do trecho. */
  sourceId: string | null;
  sourceTitle: string;
  passages: NotePassage[];
}

export const listNotes = () => json<Note[]>('/api/notes');

/** Cria a nota ou troca o texto dela. O livro e o trecho só contam na criação. */
export const saveNote = ({ id, text, sourceId, passages }: Note) =>
  request(`/api/notes/${id}`, {
    ...withBody('PUT', {
      text,
      sourceId,
      passage: passages[0]?.startBlockId ? passages[0] : null,
    }),
    // O pedido termina mesmo se a pessoa fechar a aba.
    keepalive: true,
  });

export const deleteNote = (id: string) =>
  request(`/api/notes/${id}`, { method: 'DELETE' });

export const addNotePassage = (noteId: string, passage: NotePassage) =>
  request(
    `/api/notes/${noteId}/passages/${passage.id}`,
    withBody('PUT', passage),
  );

export const removeNotePassage = (noteId: string, id: string) =>
  request(`/api/notes/${noteId}/passages/${id}`, { method: 'DELETE' });

export interface MapPoint {
  id: string;
  kind: 'claim' | 'argument' | 'concept' | 'objection';
  /** O nome do conceito, na língua do livro. Vazio nos outros pontos. */
  term: string;
  text: string;
  blockId: string;
  quote: string;
  /** A pessoa escreveu ou corrigiu este ponto. */
  yours: boolean;
  /** O ponto como a IA escreveu. Nulo se a pessoa o criou. */
  ai: (Pick<MapPoint, 'kind' | 'term' | 'text'> & PointReview) | null;
}

export interface PointReview {
  rating: 'supported' | 'partly' | 'unsupported' | null;
  comment: string;
}

export interface MapReview {
  rating: 'good' | 'mixed' | 'poor' | null;
  missing: string;
}

/** O que a pessoa escreve num ponto. */
export type PointDraft = Pick<MapPoint, 'kind' | 'term' | 'text'>;

export interface BookMap {
  createdAt: string;
  /** Pontos descartados porque a citação não estava no texto. */
  dropped: number;
  points: MapPoint[];
  review: MapReview | null;
}

export interface ChapterMap {
  map: BookMap | null;
  /** O que custaria fazer o mapa agora, ou nulo se não der. */
  offer: { model: string; costUsd: number } | null;
  obstacle:
    | 'not_configured'
    | 'not_by_author'
    | 'too_short'
    | 'too_long'
    | 'limit_reached'
    | null;
}

const mapPath = (sourceId: string, sectionId: string) =>
  `/api/sources/${sourceId}/sections/${sectionId}/map`;

/** As seções do livro que já têm mapa. */
export const listMaps = (sourceId: string) =>
  json<string[]>(`/api/sources/${sourceId}/maps`);

export const getChapterMap = (sourceId: string, sectionId: string) =>
  json<ChapterMap>(mapPath(sourceId, sectionId));

export const makeChapterMap = (sourceId: string, sectionId: string) =>
  json<Pick<ChapterMap, 'map'>>(mapPath(sourceId, sectionId), {
    method: 'POST',
  });

/** O trecho tem de caber num parágrafo. */
export const addMapPoint = (
  sourceId: string,
  sectionId: string,
  draft: PointDraft,
  { startBlockId, startOffset, endOffset, quote }: Passage,
) =>
  request(
    `${mapPath(sourceId, sectionId)}/points`,
    withBody('POST', {
      ...draft,
      blockId: startBlockId,
      startOffset,
      endOffset,
      quote,
    }),
  );

export const updateMapPoint = (
  sourceId: string,
  id: string,
  draft: PointDraft,
) =>
  request(
    `/api/sources/${sourceId}/map-points/${id}`,
    withBody('PATCH', draft),
  );

export const deleteMapPoint = (sourceId: string, id: string) =>
  request(`/api/sources/${sourceId}/map-points/${id}`, { method: 'DELETE' });

export const reviewMapPoint = (
  sourceId: string,
  id: string,
  review: PointReview,
) =>
  request(
    `/api/sources/${sourceId}/map-points/${id}/review`,
    withBody('PUT', review),
  );

export const reviewMap = (
  sourceId: string,
  sectionId: string,
  review: MapReview,
) => request(`${mapPath(sourceId, sectionId)}/review`, withBody('PUT', review));

export const deleteChapterMap = (sourceId: string, sectionId: string) =>
  request(mapPath(sourceId, sectionId), { method: 'DELETE' });

/** Um modelo com uma versão das instruções. São contagens dos mapas de todo mundo. */
export interface VersionMetrics {
  model: string;
  promptVersion: number;
  maps: number;
  failures: number;
  dropped: number;
  good: number;
  mixed: number;
  poor: number;
  points: number;
  supported: number;
  partly: number;
  unsupported: number;
  edited: number;
  removed: number;
  mapsCostUsd: number;
  monthCostUsd: number;
}

export interface Metrics {
  monthCostUsd: number;
  versions: VersionMetrics[];
  comments: {
    id: string;
    about: 'point' | 'map';
    model: string;
    promptVersion: number;
    rating: string | null;
    text: string;
    comment: string;
  }[];
}

export const getMetrics = () => json<Metrics>('/api/admin/metrics');
