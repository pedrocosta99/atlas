# NOW

Próxima ação. Reescrito no fim de cada sessão (`/session-end`). Máximo de 3 itens, cada um começável em 5 minutos.

Legenda: 🎓 aprender (você faz, Claude explica e revisa) · 🔨 construir (Claude faz, você revisa e entende) · 🧰 skill sugerida

**Marco atual:** 0 · Fundação no ar

1. 🎓 Testar a tela de login no computador (branch `claude/web-login`): `pnpm install`, `pnpm dev`, abrir `http://localhost:8080`. Depois, revisar e fazer o merge.
2. 🔨 Dockerfile multi-stage: bundle da API, build do React e imagem final só com o necessário.
3. 🎓 Tetos de custo: criar a chave do Gemini num projeto separado sem faturamento (a antiga já foi apagada) e pôr o limite de US$ 10/mês no Anthropic Console, antes de criar a `ANTHROPIC_API_KEY`.

Depois disso: deploy no Cloud Run com scripts parametrizados (ADR 0001).
