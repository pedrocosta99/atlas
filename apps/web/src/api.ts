export interface Source {
  id: string;
  title: string;
  author: string | null;
  language: string | null;
  format: 'epub' | 'text' | 'pdf';
  visibility: 'private' | 'shared';
  mine: boolean;
}

export interface Block {
  id: string;
  kind: 'paragraph' | 'heading' | 'quote' | 'footnote';
  text: string;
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

export type SourceDetails = Pick<Source, 'title' | 'author' | 'language'>;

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

const patch = (body: unknown): RequestInit => ({
  method: 'PATCH',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const listSources = () => json<Source[]>('/api/sources');

export const getBook = (id: string) => json<Book>(`/api/sources/${id}`);

export function uploadSource(file: File) {
  const body = new FormData();
  body.set('file', file);
  return json<Source>('/api/sources', { method: 'POST', body });
}

export const updateSource = (id: string, details: SourceDetails) =>
  json<Source>(
    `/api/sources/${id}`,
    patch({
      title: details.title,
      author: details.author ?? '',
      language: details.language ?? '',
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
    patch({ byAuthor }),
  );
