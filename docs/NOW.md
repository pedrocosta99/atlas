# NOW

Próxima ação. Reescrito no fim de cada sessão (`/session-end`). Máximo de 3 itens, cada um começável em 5 minutos.

Legenda: 🎓 aprender (você faz, Claude explica e revisa) · 🔨 construir (Claude faz, você revisa e entende) · 🧰 skill sugerida

**Marco atual:** 0 · Fundação no ar

1. 🎓 Criar a chave do Gemini no AI Studio, em um projeto separado sem faturamento (decidido, ver HANDOFF), apagar a atual (do `atlas-dev-qhc7`) e pôr o limite de US$ 10/mês no Anthropic Console. São os tetos de custo que faltam da seção 2 do guide. 🧰 `grilling`, se quiser ser questionado
2. 🔨 Esqueleto do monorepo: pnpm workspaces, Turborepo, ESLint, Prettier, Vitest, `.nvmrc` com Node 24. Pronto quando o check M0.1 passar. 🧰 `/code-review` no PR
3. 🎓 `infra/docker-compose.yml` com `pgvector/pgvector` e a primeira migration Drizzle. Pronto quando o check M0.2 passar.

Depois disso: Hono com `/health` e login (ADR 0002), Dockerfile, e deploy no Cloud Run com scripts parametrizados (ADR 0001).
