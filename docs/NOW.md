# NOW

Próxima ação. Reescrito no fim de cada sessão (`/session-end`). Máximo de 3 itens, cada um começável em 5 minutos.

Legenda: 🎓 aprender (você faz, Claude explica e revisa) · 🔨 construir (Claude faz, você revisa e entende) · 🧰 skill sugerida

**Marco atual:** 0 · Fundação no ar

1. 🎓 Testar o login no computador (branch `claude/google-login`): `pnpm install`, `pnpm db:migrate`, `pnpm dev`, abrir `http://localhost:8080/login`. Depois, revisar e fazer o merge.
2. 🔨 `apps/web`: React com a tela de login, servido pela API. Substitui a rota provisória `/login`.
3. 🎓 Tetos de custo: criar a chave do Gemini num projeto separado sem faturamento (a antiga já foi apagada) e pôr o limite de US$ 10/mês no Anthropic Console, antes de criar a `ANTHROPIC_API_KEY`.

Depois disso: Dockerfile e deploy no Cloud Run com scripts parametrizados (ADR 0001).
