# SKILLS

Quais skills usar no Atlas, em que marco e o que cada uma ensina. O objetivo é duplo: **construir** o Atlas e **aprender fluxos de trabalho** com agentes. A referência geral fica em [~/dev/docs/ai-best-practices.md](../../docs/ai-best-practices.md).

## Regras de uso

1. **Uma skill nova por vez.** O `NOW.md` sugere no máximo uma skill que você ainda não usou por sessão (🧰). Depois de usar, anote no diário abaixo.
2. **Um dono por assunto.** Misturar autores é ok; duas skills sobre o mesmo assunto não (o Claude carrega as duas e recebe instruções contraditórias). Hoje: `mattpocock` cuida de especificar (`grill-with-docs`), aprender (`teach`) e glossário/ADRs (`domain-modeling`); Addy cuida de CI (`ci-cd-and-automation`); as nativas, de review, segurança, API e skills. Antes de instalar uma skill nova, diga qual assunto ela ocupa e confira que ele não tem dono. Não instalar `documentation-and-adrs` nem `context-engineering` do Addy (brigam com `domain-modeling` e com o fluxo de sessão). Por volta do marco 5, experimente o `obra/superpowers` numa feature isolada e compare.
3. **Leia antes de instalar.** Abra o `SKILL.md` e os scripts. Ler uma skill boa também ensina a escrever as suas.
4. **Dois modos.** 🎓 aprender: você escreve o código, e o Claude explica, questiona e revisa. 🔨 construir: o Claude escreve, você revisa e precisa conseguir explicar o resultado. Alterne: faça a primeira vez de cada conceito novo em modo 🎓.
5. **Repetiu 3 vezes, vira skill.** Ao perceber um prompt repetido, anote em "Skills que vou escrever".

## O núcleo (as que mais importam para você)

| Skill | Origem | Por que importa para um AI engineer |
| --- | --- | --- |
| `grill-with-docs` (+ `grilling`, `domain-modeling`, que ela chama) | mattpocock | Corrige a falha nº 1 dos agentes, construir a coisa errada. Treina você a especificar |
| `teach` | mattpocock | Aprender um conceito (embeddings, RRF, viés do juiz) antes de pedir o código |
| `to-spec` → `to-tickets` | mattpocock | Quebrar um marco em tarefas pequenas, o mesmo que um tech lead faz |
| `tdd` | mattpocock | Evals são testes: o mesmo hábito de escrever o teste antes |
| `claude-api` | built-in | Preços, caching, tools, batch e modelos atualizados. Nunca confie em memória para isso |
| `code-review` + `security-review` | built-in | Você é dono do código que o agente escreve |
| `mcp-builder` | anthropics/skills | O servidor MCP do marco 6 |
| `skill-creator` | built-in | Transformar o seu fluxo em skills testadas com evals. É a mesma disciplina de eval do Atlas, aplicada ao agente |

## Mapa por marco

Na coluna Leitura, só a `ci-cd-and-automation` está instalada; as outras são para ler no GitHub, sem instalar.

| Marco | Skills | Leitura (Addy, `addyosmani/agent-skills`) | Exercício didático |
| --- | --- | --- | --- |
| 0 · Fundação | `grill-with-docs`, `to-spec`/`to-tickets`, `code-review`, `security-review` (WIF) | `ci-cd-and-automation` | Deixar o Claude te questionar sobre o Marco 0 antes de qualquer código |
| 1 · Ler textos | `domain-modeling` (schema), `frontend-design`, `webapp-testing` ou `/run`, `security-review` (CASL) | `security-and-hardening` | Desenhar o schema de fontes e trechos (🎓) antes de pedir o código |
| 2 · Trechos relacionados | `teach` (embeddings, HNSW, RRF, evals), `claude-api`, `tdd`, `diagnosing-bugs` | `observability-and-instrumentation` | Escrever o gabarito você mesmo (🎓), sem o Claude |
| 3 · Notas e conceitos | `domain-modeling`, `frontend-design`, `schedule`/`loop` (acompanhar CI) | `context-engineering` | Transformar a rotina semanal (seção 6) na sua skill `/triage` com `skill-creator` |
| 4 · Chat com citações | `claude-api` (preços), `security-review` (prompt injection) | `documentation-and-adrs` | Rotular 20 respostas à mão antes de confiar no juiz |
| 5 · Artefatos | `claude-api` (tools) | superpowers `dispatching-parallel-agents` (só ler) | Comparar `mattpocock` e `superpowers` numa feature |
| 6 · Web, compartilhar e MCP | `mcp-builder`, `security-review` | | Tentar enganar o Atlas com uma página maliciosa sua |
| 7 · Custo e rollout | `claude-api` (caching, batch), `dataviz` (painel) | `shipping-and-launch` | Medir antes e depois de cada otimização em `experiments.md` |
| 8 · Portfólio | `handoff`, `writing-for-agents` (README), `skill-creator` | | Revisar as skills que você escreveu, com evals |

Sempre: `/session-start`, `/session-end`, `/code-review` antes de cada PR, `/simplify` depois que uma feature funciona.

## Skills que vou escrever

| Ideia | Quando | Estado |
| --- | --- | --- |
| `/triage`: a rotina semanal da seção 6 (Langfuse → categorizar → dataset → hipótese) | Marco 3 | ❌ |
| `/experiment`: registrar a hipótese, rodar `pnpm eval` antes e depois, preencher `experiments.md` | Marco 2 ou 3 | ❌ |
| Melhorar `/session-end` com `skill-creator` (evals da própria skill) | Depois de cerca de 5 sessões | ❌ |

## Diário de skills

Uma linha por skill usada pela primeira vez (ou quando você mudar de opinião sobre ela).

| Data | Skill | Para quê | O que funcionou | O que não funcionou | Volto a usar? |
| --- | --- | --- | --- | --- | --- |
| | | | | | |
