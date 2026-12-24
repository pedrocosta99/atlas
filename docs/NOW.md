# NOW

Próxima ação. Reescrito no fim de cada sessão (`/session-end`). Máximo de 3 itens, cada um começável em 5 minutos.

Legenda: 🎓 aprender (você faz, Claude explica e revisa) · 🔨 construir (Claude faz, você revisa e entende) · 🧰 skill sugerida

**Marco atual:** 0 · Fundação no ar

1. 🎓 Revisar o esqueleto do monorepo (branch `claude/monorepo-skeleton`) e fazer o merge na `main`. 🧰 `/code-review`
2. 🎓 `infra/docker-compose.yml` com `pgvector/pgvector` e a primeira migration Drizzle. Pronto quando o check M0.2 passar.
3. 🎓 Tetos de custo: criar a chave do Gemini num projeto separado sem faturamento (a antiga já foi apagada) e pôr o limite de US$ 10/mês no Anthropic Console, antes de criar a `ANTHROPIC_API_KEY`.

Depois disso: Hono com `/health` e login (ADR 0002), Dockerfile, e deploy no Cloud Run com scripts parametrizados (ADR 0001).
