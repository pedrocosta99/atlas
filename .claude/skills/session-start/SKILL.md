---
name: session-start
description: Abre uma sessão de trabalho no Atlas (repo ai-engineer). Lê NOW.md e HANDOFF.md, roda os checks baratos do marco atual e mostra um briefing curto com a próxima ação. Use quando o usuário disser "começar", "bora", "onde paramos", "o que faço agora" ou /session-start, ou no início de uma sessão no ai-engineer antes de qualquer outra tarefa.
---

# Início de sessão do Atlas

Não edite nenhum arquivo nesta skill: ela só lê e informa.

1. Leia `docs/NOW.md` e `docs/HANDOFF.md`. Pegue o marco atual no NOW.
2. Leia em `docs/CHECKS.md` a seção "Sempre" e a do marco atual. Rode só os checks que:
   - não têm 💸,
   - são comandos locais de leitura (grep, curl em /health, `pnpm test`),
   - já se aplicam (pule os que dependem de algo ainda não construído).
   Não rode passos manuais nem comandos que alteram estado.
3. Rode `git status --short` e `git log --oneline -5`, se houver repositório git.
4. Responda com este briefing, no máximo 12 linhas:

```
**Marco N · nome** · última sessão: <data do HANDOFF>
**Onde parei:** <1 linha>
**Pendências / atenção:** <só se houver>
**Checks:** ✅ x · ❌ y (<quais falharam, em 1 linha>)
**Próxima ação:** <item 1 do NOW> · 🎓/🔨 · 🧰 <skill, se houver>
```

5. Se um check falhou e não está explicado no HANDOFF, sugira resolver isso antes do NOW.
6. Pergunte por qual item do NOW o usuário quer começar. Se ele está em modo 🎓, lembre que é ele quem escreve o código e você explica e revisa.
