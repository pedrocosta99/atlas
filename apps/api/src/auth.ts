import { type Db, schema } from '@atlas/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import type { AuthConfig } from './config.ts';

export type Auth = ReturnType<typeof createAuth>;

/** Preenchido pela API em `app.ts`, nunca aceito de fora. */
export const CLIENT_IP_HEADER = 'x-atlas-client-ip';

export function createAuth(db: Db, config: AuthConfig) {
  return betterAuth({
    appName: 'Atlas',
    baseURL: config.baseUrl,
    secret: config.secret,
    telemetry: { enabled: false },
    advanced: { ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] } },
    database: drizzleAdapter(db, { provider: 'pg', schema, usePlural: true }),
    socialProviders: {
      google: {
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
        prompt: 'select_account',
      },
    },
    user: {
      // Roda ao criar a conta e a cada login. Se lançar erro, o login é recusado.
      validateUserInfo: ({ user }) => {
        const allowed =
          user.emailVerified === true &&
          isAllowed(config.allowedEmails, user.email);
        return allowed ? undefined : { error: 'email_not_allowed' };
      },
    },
    account: { updateAccountOnSignIn: false },
    databaseHooks: {
      account: {
        create: {
          // O login só precisa saber quem é a pessoa: não guarda os tokens do Google.
          before: (account) =>
            Promise.resolve({
              data: {
                ...account,
                accessToken: null,
                refreshToken: null,
                idToken: null,
              },
            }),
        },
      },
    },
  });
}

export function isAllowed(
  allowedEmails: ReadonlySet<string>,
  email: string | null | undefined,
): boolean {
  return !!email && allowedEmails.has(email.toLowerCase());
}
