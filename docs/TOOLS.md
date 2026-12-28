# TOOLS

Ferramentas, contas, MCPs e skills: o estado de cada um. **Nunca escreva um segredo aqui**, só onde ele está guardado. As contas pessoais ficam em [~/dev/docs/accounts.md](../../docs/accounts.md); aqui fica o que é específico do Atlas.

Estado: ✅ funcionando · ⚠️ instalado ou criado, mas não testado · ❌ falta · 🔍 avaliar se vale

Última revisão: 2026-12-24

## CLIs locais

| Ferramenta | Estado | Versão | Nota |
| --- | --- | --- | --- |
| Node.js | ✅ | 24.4.1 | Decidido: Node 24 LTS (`.nvmrc` e `engines` entram com o monorepo) |
| pnpm | ✅ | 10.34.7 | |
| Docker | ⚠️ | 28.3.2 | Conferir se o Docker Desktop está rodando |
| gcloud | ✅ | 594.0.0 | Config `atlas-dev` criada (projeto `atlas-dev-qhc7`, região `us-central1`), não ativada por padrão: use `--configuration=atlas-dev` ou `gcloud config configurations activate atlas-dev` |
| gh | ✅ | 2.76.0 | Logado como `pedrocosta99` (keyring) |
| Claude Code | ✅ | 2.1.354 | |
| ant (Anthropic CLI) | ❌ | - | Instalar para login no Console pelo navegador |

## Contas e chaves

| Serviço | Estado | Credencial guardada em | Limite / custo | Painel de gasto |
| --- | --- | --- | --- | --- |
| GCP projeto `atlas-dev-qhc7` | ⚠️ | config `gcloud` `atlas-dev` | Orçamento "Atlas (todos os ambientes)" R$ 110 (~US$ 20), alertas 50/90/100% | Billing > Reports |
| Gemini API (AI Studio) | ❌ | `.env` local + Secret Manager | Free tier, em projeto separado sem faturamento (só 429) | AI Studio > Usage |
| Anthropic Console | ❌ | `.env` local + Secret Manager | Limite mensal de US$ 10 | Console > Usage |
| Neon (projeto `Atlas-dev`, branch `production`) | ⚠️ | `.env` local + Secret Manager | Free: 1 GB, 100 CU-h | Neon > Usage |
| Langfuse Cloud Hobby | ❌ | `.env` local + Secret Manager | 50 mil unidades por mês | Langfuse > Usage |
| PostHog | ❌ | `.env` local | Free tier | PostHog > Billing |
| GitHub repo `pedrocosta99/atlas` (público) | ✅ | gh keyring; deploy via WIF (sem chave) | Actions grátis em repo público | Settings > Billing |

## MCPs (servidores que o Claude Code usa durante o desenvolvimento)

| MCP | Estado | Para que | Nota |
| --- | --- | --- | --- |
| Neon MCP (conector do claude.ai) | ✅ | Criar branches do banco e rodar SQL pelo Claude | Útil no marco 2 (branches para experimentos) |
| GitHub MCP | 🔍 | PRs, issues, Actions | O `gh` CLI talvez já baste |
| Langfuse MCP | 🔍 | Ler traces e prompts na triagem semanal | Útil a partir do marco 2 (rotina da seção 6) |
| Playwright MCP | 🔍 | Testar a UI no navegador | Alternativa à skill `webapp-testing` |
| Atlas MCP (o seu) | ❌ | Expor `buscarDocs` | Você constrói isso no marco 6 |

Ao adicionar um MCP, registre aqui o escopo (`claude mcp add --scope project` fica no `.mcp.json` do repositório) e quais permissões ele tem.

## Skills e plugins

Ver [SKILLS.md](SKILLS.md) para quais usar em cada marco.

| Skill / plugin | Estado | Origem |
| --- | --- | --- |
| `session-start`, `session-end` | ✅ | Deste repositório (`.claude/skills/`) |
| Built-in: `claude-api`, `code-review`, `simplify`, `security-review`, `run`, `skill-creator`, `dataviz`, `schedule`, `loop` | ✅ | Claude Code |
| `grill-with-docs`, `grilling`, `domain-modeling`, `teach` | ⚠️ | `mattpocock/skills` @ `688f28b`, copiadas para `.claude/skills/` (23 dez 2026). Sem o plugin: ele traria um `code-review` que esconde o nativo. `grilling` e `domain-modeling` são ativadas automaticamente |
| `ci-cd-and-automation` | ⚠️ | `addyosmani/agent-skills` @ `702dac3`, copiada para `.claude/skills/` (23 dez 2026). Ativada automaticamente |
| `handoff` (mattpocock) | 🔍 | Fica para o marco 8: compete com `/session-end` |
| `mcp-builder`, `frontend-design`, `webapp-testing` | ❌ | anthropics/skills (instalar perto do marco em que entram) |
