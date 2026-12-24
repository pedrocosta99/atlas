---
name: session-end
description: Fecha uma sessão de trabalho no Atlas (repo ai-engineer). Reescreve HANDOFF.md e NOW.md, adiciona uma linha no LOG.md, marca os checkboxes do guide e atualiza CHECKS, TOOLS, SKILLS e experiments quando algo mudou. Use quando o usuário disser "encerrar", "vou parar", "fim de sessão", "salva o contexto" ou /session-end, ou antes de um /clear no ai-engineer.
---

# Fim de sessão do Atlas

Objetivo: a próxima sessão começa em 2 minutos, só lendo NOW e HANDOFF. Nunca escreva segredos (chaves, tokens, senhas) em nenhum arquivo.

## 1. Juntar o que aconteceu
Revise a conversa e rode `git status --short` e `git log --oneline` desde a última data do HANDOFF. Liste para você: o que foi feito, o que ficou pela metade, as decisões tomadas, o que quebrou, as skills usadas e os experimentos medidos.

## 2. Atualizar os arquivos (em `docs/`)

| Arquivo | Ação |
| --- | --- |
| `HANDOFF.md` | **Sobrescreva** mantendo as seções: data, marco, branch, Onde parei, Pela metade, Decisões pendentes, Dúvidas abertas, Quebrado / atenção. Seja específico: arquivo, comando, erro exato |
| `NOW.md` | **Reescreva** com 1 a 3 itens começáveis em 5 minutos, cada um com 🎓 ou 🔨. Sugira no máximo uma skill nova (🧰), escolhida pelo marco atual em `SKILLS.md`, de preferência uma ainda fora do diário. Termine com "Depois disso: ..." apontando o passo seguinte do guide |
| `LOG.md` | Adicione **no topo** uma linha `- AAAA-MM-DD: <feito>. Aprendido: <1 lição>` |
| `guide.md` | Marque `[x]` nos itens do roteiro concluídos nesta sessão. Não mude mais nada no guide |
| `CHECKS.md` | Atualize "Última vez" dos checks rodados. Ao começar um marco novo, crie a seção dele a partir do "Pronto quando" |
| `TOOLS.md` | Atualize o estado de toda ferramenta, conta ou MCP que mudou, e a data de revisão |
| `SKILLS.md` | Uma linha no diário para cada skill usada pela primeira vez. Se um prompt se repetiu 3 vezes, adicione em "Skills que vou escrever" |
| `experiments.md` | Uma linha para cada mudança medida |

Se algo foi notável (marco concluído, deploy, decisão grande), adicione também uma linha no topo do log de `~/dev/docs/README.md`.

## 3. Fechar
- Se há mudanças sem commit, pergunte se o usuário quer commitar. Não commite sem ele pedir.
- Responda com no máximo 6 linhas: o que mudou nos docs, a próxima ação e a pergunta de reflexão: "O que você faria diferente no fluxo desta sessão?". Se ele responder, registre a resposta no LOG.
