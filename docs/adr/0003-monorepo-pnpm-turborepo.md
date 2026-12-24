# Monorepo pnpm + Turborepo, com packages internos em TypeScript puro

Os apps e os packages do Atlas vivem num monorepo com pnpm workspaces e Turborepo. Os packages são privados e exportam o código TypeScript direto (`exports` aponta para `src/`), sem etapa de build. Apps importam packages; ninguém importa um app, e o ESLint verifica isso. Cada app ou package só é criado quando tem código: o Marco 0 começa com `apps/api` e `packages/db`.

## Considered Options

- Nx: mais recursos, mas conceitos demais para um projeto deste tamanho.
- Só pnpm: bastaria hoje, mas sem cache nem ordem de tarefas no CI.
- Packages compilados para `dist/`: exige build ou watch a cada mudança, sem ganho enquanto nada é publicado no npm.

## Consequences

- A API precisa de bundle para produção (entra com o Dockerfile).
- TypeScript fica em 6.0 até o `typescript-eslint` aceitar o 7.
- Os imports relativos usam a extensão `.ts` e só sintaxe apagável, para o Node 24 rodar o código sem compilar.
