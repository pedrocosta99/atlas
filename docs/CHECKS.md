# CHECKS

Objetivos que podem ser verificados de novo a qualquer hora, por você ou por um agente. Cada check tem um comando (ou um passo manual) e o resultado esperado. O "Pronto quando" de cada marco vira check aqui.

Como rodar: peça "rode os checks do marco atual" ou use `/session-start`. Checks marcados com 💸 gastam dinheiro ou cota: só rode quando pedir.

Estado: ✅ passou · ❌ falhou · ⏳ ainda não se aplica

## Sempre (todo marco)

| # | Check | Como verificar | Esperado | Última vez |
| --- | --- | --- | --- | --- |
| G1 | Nenhum segredo commitado | `git grep -n -e sk-ant- -e AIza -e sk-lf- -e npg_ -- ":!docs/CHECKS.md"` | sem resultado | ✅ 2026-12-24 |
| G2 | Nenhum id de modelo no código | `git grep -n -e claude-haiku -e claude-sonnet -e claude-opus -e gemini- -- apps packages ':!*.md'` | sem resultado (só no `.env`) | ⏳ |
| G3 | Orçamento GCP com alertas | `gcloud billing budgets list --billing-account=$BILLING_ACCOUNT --billing-project=atlas-dev-qhc7` (ID da conta em `gcloud billing accounts list` ou `~/dev/docs/accounts.md`) | "Atlas (todos os ambientes)", R$ 110, filtro com todos os projetos do Atlas, alertas em 50/90/100% | ✅ 2026-12-24 |
| G4 | Cloud Run com teto | `gcloud run services describe atlas-api --format="value(spec.template.metadata.annotations)"` | max-instances=2, min=0 | ⏳ |
| G5 | Docs do fluxo atualizados | `NOW.md` e `HANDOFF.md` com a data da última sessão | data de hoje ou da última sessão | ⏳ |

## Marco 0 · Fundação no ar

| # | Check | Como verificar | Esperado | Última vez |
| --- | --- | --- | --- | --- |
| M0.1 | Monorepo instala e testa | `pnpm install && pnpm lint && pnpm test` | exit 0 | ✅ 2026-12-24 |
| M0.2 | Postgres local com pgvector | `docker compose -f infra/docker-compose.yml up -d` e `pnpm db:migrate` | sem erro | ✅ 2026-12-24 |
| M0.3 | Health no ar | `curl -s -o /dev/null -w "%{http_code}" $ATLAS_URL/health` | 200 | ⏳ |
| M0.4 | Login funciona em produção | manual: abrir `$ATLAS_URL`, logar | entra na tela inicial | ⏳ |
| M0.5 | CI bloqueia PR quebrado | PR de teste com um teste falhando | check vermelho, merge bloqueado | ➖ dispensado pelo usuário em 2026-12-24: o CI avisa, sem bloquear |
| M0.6 | Deploy sem chave JSON | `gcloud iam service-accounts keys list --iam-account=<deployer>` | só chaves gerenciadas pelo Google | ⏳ |

## Marco 1 · Primeira chamada de LLM

| # | Check | Como verificar | Esperado | Última vez |
| --- | --- | --- | --- | --- |
| M1.1 | Chat em stream no ar | manual: mandar mensagem em `$ATLAS_URL` | resposta aparece token a token | ⏳ |
| M1.2 | Trace de toda mensagem | Langfuse > Traces, última mensagem | trace com `userId` e versão do prompt | ⏳ |
| M1.3 | Uso gravado | `psql $DATABASE_URL -c "select count(*) from usage where created_at > now() - interval '1 day'"` | > 0 | ⏳ |
| M1.4 | 💸 Eval roda | `pnpm eval` | suíte passa, com relatório | ⏳ |

<!-- Adicione as seções dos marcos 2 a 8 ao começar cada um, a partir do "Pronto quando" do guide. -->
