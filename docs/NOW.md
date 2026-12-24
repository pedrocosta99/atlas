# NOW

Próxima ação. Reescrito no fim de cada sessão (`/session-end`). Máximo de 3 itens, cada um começável em 5 minutos.

Legenda: 🎓 aprender (você faz, Claude explica e revisa) · 🔨 construir (Claude faz, você revisa e entende) · 🧰 skill sugerida

**Marco atual:** 0 · Fundação no ar

1. 🎓 Fechar a proteção da `main` no GitHub: exigir PR e o check `quality`, ligar secret scanning, push protection e Dependabot security updates. Pronto quando o check M0.5 passar.
2. 🔨 API em Hono com `/health` em `apps/api`, depois do merge da branch `claude/postgres-local`. Pronto quando `curl localhost:8080/health` responder 200.
3. 🎓 Tetos de custo: criar a chave do Gemini num projeto separado sem faturamento (a antiga já foi apagada) e pôr o limite de US$ 10/mês no Anthropic Console, antes de criar a `ANTHROPIC_API_KEY`.

Depois disso: Hono com `/health` e login (ADR 0002), Dockerfile, e deploy no Cloud Run com scripts parametrizados (ADR 0001).
