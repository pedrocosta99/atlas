/** Lê e valida `DATABASE_URL`. As mensagens de erro nunca incluem o valor, que contém a senha. */
export function readDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const value = env.DATABASE_URL;
  if (!value) throw new Error('DATABASE_URL não está definida');

  const protocol = URL.parse(value)?.protocol;
  if (protocol !== 'postgres:' && protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL precisa ser uma URL postgres://');
  }
  return value;
}
