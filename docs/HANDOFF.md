# HANDOFF

Estado no fim da última sessão. **Sobrescrito** a cada `/session-end`: o histórico fica em `LOG.md`.

**Última sessão:** 2026-12-23
**Marco:** 0 (não iniciado)
**Branch:** nenhuma (o repositório ainda não usa git)

## Onde parei
- Criei a estrutura de docs do fluxo de trabalho (NOW, HANDOFF, CHECKS, TOOLS, SKILLS, LOG, experiments), as skills `/session-start` e `/session-end` e um hook `SessionStart` que injeta NOW e HANDOFF no contexto.
- Ainda não há código.

## Pela metade
- Nada.

## Decisões pendentes
- Framework de workflow: `mattpocock/skills` (recomendado em `SKILLS.md`) ou `obra/superpowers`. Não instalar os dois.
- Node 22 LTS (o que o guide pede) ou o Node 24 já instalado.
- Login: Better Auth ou magic link.

## Dúvidas abertas
- Nenhuma.

## Quebrado / atenção
- O token do `gh` está inválido: rode `gh auth login` antes de criar o repositório.
- O `ant` CLI não está instalado.
