import { useMutation, useQueryClient } from '@tanstack/react-query';

import { authClient, type User, useSession } from './session.ts';

export function App() {
  const session = useSession();
  // O Better Auth volta para cá com ?error=... quando recusa o login.
  const loginError = new URLSearchParams(window.location.search).get('error');

  return (
    <main>
      <h1>Atlas</h1>
      {session.isPending ? (
        <p role="status">Carregando…</p>
      ) : session.isError ? (
        <>
          <p role="alert">Não foi possível falar com o servidor.</p>
          <button onClick={() => void session.refetch()}>Tentar de novo</button>
        </>
      ) : session.data.status === 'signed-in' ? (
        <Home user={session.data.user} />
      ) : session.data.status === 'not-allowed' ? (
        <NotAllowed />
      ) : (
        <Login error={loginError} />
      )}
    </main>
  );
}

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
        <p role="alert">Este e-mail não está na lista de convidados.</p>
      ) : error || signIn.isError ? (
        <p role="alert">O login não funcionou. Tente de novo.</p>
      ) : (
        <p>Entre com a conta Google que foi convidada.</p>
      )}
      <button disabled={signIn.isPending} onClick={() => signIn.mutate()}>
        Entrar com Google
      </button>
    </>
  );
}

function NotAllowed() {
  return (
    <>
      <p role="alert">Seu e-mail não está mais na lista de convidados.</p>
      <SignOut />
    </>
  );
}

function Home({ user }: { user: User }) {
  return (
    <>
      <p>
        Olá, {user.name} ({user.email}).
      </p>
      <SignOut />
    </>
  );
}

function SignOut() {
  const queryClient = useQueryClient();
  const signOut = useMutation({
    mutationFn: () => authClient.signOut({ fetchOptions: { throw: true } }),
    // Limpa a URL e esquece tudo o que foi carregado para a pessoa que saiu.
    onSuccess: async () => {
      window.history.replaceState(null, '', '/');
      await queryClient.resetQueries();
    },
  });

  return (
    <>
      {signOut.isError && <p role="alert">Não foi possível sair.</p>}
      <button disabled={signOut.isPending} onClick={() => signOut.mutate()}>
        Sair
      </button>
    </>
  );
}
