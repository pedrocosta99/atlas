# NOW

Próxima ação. Reescrito no fim de cada sessão (`/session-end`). Máximo de 3 itens, cada um começável em 5 minutos.

Legenda: 🎓 aprender (você faz, Claude explica e revisa) · 🔨 construir (Claude faz, você revisa e entende) · 🧰 skill sugerida

**Marco atual:** 0 · Fundação no ar

1. 🎓 Revisar e fazer o merge do PR #2 (banco) e depois da branch `claude/api-health` (API em Hono com `/health`; `pnpm dev` e abrir `http://localhost:8080/health`).
2. 🎓 Login com Better Auth + Google OAuth e allowlist (ADR 0002), com as primeiras tabelas no Drizzle.
3. 🎓 Tetos de custo: criar a chave do Gemini num projeto separado sem faturamento (a antiga já foi apagada) e pôr o limite de US$ 10/mês no Anthropic Console, antes de criar a `ANTHROPIC_API_KEY`.

Depois disso: Hono com `/health` e login (ADR 0002), Dockerfile, e deploy no Cloud Run com scripts parametrizados (ADR 0001).
