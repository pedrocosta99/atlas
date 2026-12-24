# NOW

Próxima ação. Reescrito no fim de cada sessão (`/session-end`). Máximo de 3 itens, cada um começável em 5 minutos.

Legenda: 🎓 aprender (você faz, Claude explica e revisa) · 🔨 construir (Claude faz, você revisa e entende) · 🧰 skill sugerida

**Marco atual:** 0 · Fundação no ar

1. 🎓 Construir e rodar a imagem Docker no computador (branch `claude/web-login`).
2. 🔨 Deploy no Cloud Run com scripts parametrizados (ADR 0001): vincular o faturamento, criar o banco no Neon, segredos no Secret Manager e deploy pelo GitHub com WIF. 🧰 `security-review`
3. 🎓 Tetos de custo: criar a chave do Gemini num projeto separado sem faturamento (a antiga já foi apagada) e pôr o limite de US$ 10/mês no Anthropic Console, antes de criar a `ANTHROPIC_API_KEY`.

Depois disso: design e lista de features, antes da tela de chat do Marco 1.
