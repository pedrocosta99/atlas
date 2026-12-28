import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Outlet } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';

import { authClient, useSession } from './session.ts';

/** Só mostra as telas a quem entrou e está na lista de convidados. */
export function App() {
  const session = useSession();
  // O Better Auth volta para cá com ?error=... quando recusa o login.
  const [loginError] = useState(() =>
    new URLSearchParams(window.location.search).get('error'),
  );

  if (session.data?.status === 'signed-in') return <Outlet />;
  return (
    <Gate>
      {session.isPending ? (
        <p role="status">Opening Atlas…</p>
      ) : session.isError ? (
        <>
          <p role="alert">Atlas can’t reach the server right now.</p>
          <button className="primary" onClick={() => void session.refetch()}>
            Try again
          </button>
        </>
      ) : session.data.status === 'not-allowed' ? (
        <>
          <p role="alert">Your email is no longer on the guest list.</p>
          <SignOut />
        </>
      ) : (
        <Login error={loginError} />
      )}
    </Gate>
  );
}

const Gate = ({ children }: { children: ReactNode }) => (
  <main className="gate">
    <h1>Atlas</h1>
    {children}
  </main>
);

function Login({ error }: { error: string | null }) {
  const signIn = useMutation({
    mutationFn: () =>
      authClient.signIn.social({
        provider: 'google',
        callbackURL: '/',
        errorCallbackURL: '/',
        fetchOptions: { throw: true },
      }),
  });

  return (
    <>
      {error === 'email_not_allowed' ? (
        <p role="alert">This email is not on the guest list.</p>
      ) : error || signIn.isError ? (
        <p role="alert">Sign-in didn’t work. Try again.</p>
      ) : (
        <p>Sign in with the Google account that was invited.</p>
      )}
      <button
        className="primary"
        disabled={signIn.isPending}
        onClick={() => signIn.mutate()}
      >
        Sign in with Google
      </button>
    </>
  );
}

export function SignOut() {
  const queryClient = useQueryClient();
  const signOut = useMutation({
    mutationFn: () => authClient.signOut({ fetchOptions: { throw: true } }),
    // Limpa a URL e esquece tudo o que foi carregado para a pessoa que saiu.
    onSuccess: async () => {
      window.history.replaceState(null, '', '/');
      queryClient.removeQueries({
        predicate: (q) => q.queryKey[0] !== 'session',
      });
      await queryClient.resetQueries();
    },
  });

  return (
    <>
      {signOut.isError && <p role="alert">Signing out didn’t work.</p>}
      <button disabled={signOut.isPending} onClick={() => signOut.mutate()}>
        Sign out
      </button>
    </>
  );
}
