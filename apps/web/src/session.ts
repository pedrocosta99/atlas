import { useQuery } from '@tanstack/react-query';
import { createAuthClient } from 'better-auth/client';

export const authClient = createAuthClient();

export interface User {
  name: string;
  email: string;
  admin?: boolean;
}

export type Session =
  | { status: 'signed-in'; user: User }
  | { status: 'signed-out' }
  | { status: 'not-allowed' };

/** Usa /api/me, e não a sessão do Better Auth, porque só ela confere a allowlist. */
async function fetchSession(): Promise<Session> {
  const res = await fetch('/api/me');
  if (res.status === 401) return { status: 'signed-out' };
  if (res.status === 403) return { status: 'not-allowed' };
  if (!res.ok) throw new Error(`/api/me respondeu ${res.status}`);
  return { status: 'signed-in', user: (await res.json()) as User };
}

export const useSession = () =>
  useQuery({ queryKey: ['session'], queryFn: fetchSession, retry: 1 });
