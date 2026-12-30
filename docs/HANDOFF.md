# HANDOFF

Estado no fim da última sessão. **Sobrescrito** a cada `/session-end`: o histórico fica em `LOG.md`.

**Última sessão:** 2026-12-28
**Marco:** 1 · Ler textos no Atlas (em andamento; do Marco 0 faltam os tetos de custo)
**Branch:** `main` em `github.com/pedrocosta99/atlas` (público)

## Onde parei
- Rodei `/grill-with-docs` sobre o Marco 0 e todas as decisões abaixo foram fechadas.
- Pasta renomeada de `~/dev/ai-engineer` para `~/dev/atlas`. Repositório `atlas` criado no GitHub e enviado.
- Projeto GCP `atlas-dev-qhc7` ("Atlas dev") criado. **Sem conta de faturamento vinculada** (visto pelo usuário no console em 2026-12-24; antes constava como ligado). Config `gcloud` `atlas-dev` criada (não ativada por padrão). Orçamento "Atlas (todos os ambientes)" de R$ 110 com alertas em 50/90/100%.
- Esqueleto do monorepo criado (`apps/api`, `packages/db`), check M0.1 passando. Ver [ADR 0003](adr/0003-monorepo-pnpm-turborepo.md). Na `main` pelo PR #1.
- CI (`.github/workflows/ci.yml`) e Dependabot mensal criados. A regra da `main` já bloqueia force push e exclusão. O usuário decidiu ficar só com isso (2026-12-24): o CI avisa, mas não bloqueia o merge. Confira se o `quality` está verde antes de cada merge.
- `infra/docker-compose.yml` escrito (branch `claude/postgres-local`), executado pelo usuário com sucesso. Primeira migration Drizzle (`0000_enable-pgvector`) criada e aplicada pelo usuário no Postgres local (M0.2 passou).
- API em Hono com `/health` na `main` (PR #3). O `/health` não consulta o banco, para não acordar o Neon.
- Tela de login em `apps/web` (branch `claude/web-login`), sem cuidado visual por enquanto. Em dev, o Vite fica na 8080 e repassa `/api` para a API na 8081; em produção, a API serve o build pela variável `WEB_DIR`, com uma CSP que só aceita scripts do próprio Atlas.
- `Dockerfile` multi-stage na mesma branch: bundle da API com esbuild, imagem final distroless sem shell e sem administrador. O usuário construiu e rodou a imagem no computador. O job `image` do CI constrói e testa a imagem em todo PR.
- **Atlas no ar desde 2026-12-28:** https://atlas-api-10563433943.us-central1.run.app (PR #6). O setup rodou no computador do usuário; o job `deploy` publicou, aplicou as migrations no Neon e o `/health` respondeu. O usuário confirmou o login online. Passos e rollback em [infra/cloudrun/README.md](../infra/cloudrun/README.md).
- O limite de tentativas de login usa o endereço escrito pelo Cloud Run (`app.ts`), e a API não cai mais quando o Neon fecha conexões paradas.
- Produto definido em 2026-12-28: ver [product.md](product.md), [GLOSSARY.md](../GLOSSARY.md) e [ADR 0004](adr/0004-ligacoes-antes-do-chat.md). Os marcos do guide foram reordenados. Em 2026-12-28 entraram o Book Map (Marco 2) e o Explain It Back (Marco 4); o arquivo original e o texto completo são sempre guardados. O desenho do Marco 1 está em [milestone-1.md](milestone-1.md), aprovado. **Passo 1 pronto:** tabelas da biblioteca (migration `0002_library`) e regras de privacidade em `packages/db/src/access.ts` (CASL vira filtro do `where`). Toda rota nova usa `accessFor(db, userId)`. Ao criar um destaque ou posição, a rota ainda precisa conferir se a pessoa pode ler o livro.
- **Passo 2 pronto:** `packages/rag` separa EPUB e texto puro em seções e blocos, e `/api/sources` lista, envia, corrige e apaga (até 20 MB). Conferido com os nove livros de [texts.md](texts.md): o texto bate com uma leitura independente. O original vai para o bucket `atlas-dev-qhc7-atlas-files`, que o `setup.sh` cria. **Em 2026-12-28 ele ainda não existia** (o Google respondia 404), e o primeiro envio online falhou por isso; o usuário o criou em seguida e confirmou que o envio funciona; o `deploy.sh` agora confere antes de publicar.
- **Passo 3 pronto, e os três no ar desde 2026-12-28 (PR #7).** O que foi feito: biblioteca e leitura em `apps/web` (TanStack Router, fonte Literata servida pelo próprio Atlas), em inglês. Testado no navegador com os nove livros, no computador, no celular e no modo escuro.
- **Passo 4 pronto e no ar (PR #8):** destaques, seções lidas e volta ao parágrafo onde a pessoa parou, em qualquer aparelho (`apps/api/src/reading.ts`; na tela, `highlighter.tsx`, `passage.ts`, `study.tsx` e `use-reading-place.ts`). A tela manda o endereço do trecho e as palavras; a API recorta o trecho do banco e recusa se não forem iguais. Marcar uma seção marca também as subseções. A biblioteca mostra o progresso. Não precisa de migration nova. Testado no navegador; seleção com o dedo num celular de verdade ainda não.
- **Itálico e negrito prontos (PR #9)**, com a migration `0004_block_styles`: ficam em `blocks.styles`, separados do texto, então o endereço de um destaque não muda. A extração (`packages/rag/src/emphasis.ts`) entende as tags, o `style` do elemento e regras de CSS de uma classe só; o espaçamento de letras do alemão antigo (Sperrschrift) vira itálico. **Livros enviados antes disso ficam sem itálico** até serem enviados de novo.
- **Compartilhar um livro pronto e no ar (PR #10):** a opção fica nos dados do livro e vale para todos os convidados. Só o dono muda. Veio antes do Marco 6 porque as regras de privacidade já existiam. Compartilhar notas e conceitos continua no Marco 6.
- **Página de métricas pronta** na branch, ainda sem deploy (`apps/api/src/metrics.ts`, `apps/web/src/metrics.tsx`, endereço `/metrics`). Só abre para quem está em `ADMIN_EMAILS` e entre os convidados; para os outros, a API responde 404. **Antes do merge, o segredo `atlas-admin-emails` precisa existir no Secret Manager**, senão o deploy falha (a versão antiga continua no ar). O `setup.sh` já cria. É a única consulta que soma dados de todas as pessoas, e só devolve contagens.
- **Avaliação do mapa pronta** na branch, ainda sem deploy (`apps/web/src/map-review.tsx`, migration `0008_map_reviews`). `map_runs` tem uma linha por pedido ao modelo e `map_run_points` guarda cada ponto como a IA escreveu, com o mesmo id do ponto que a pessoa edita. As duas sobrevivem a refazer ou apagar o mapa: são a fonte da página de métricas. Ao mudar as instruções do mapa, aumente `PROMPT_VERSION` em `packages/ai/src/book-map.ts` (um teste cobra).
- **Notas na leitura prontas e no ar** desde o PR #11 (`apps/api/src/notes.ts`, `apps/web/src/notes.tsx`, migration `0007_notes`). Plano aprovado em [notes-and-links.md](notes-and-links.md). A nota salva sozinha: a tela escolhe o id e repete o mesmo `PUT`, então tentar de novo não cria outra. Apagar o livro mantém as notas com uma cópia das palavras, menos as de outra pessoa num livro que já não era compartilhado. **Falta a página Notes**, então as notas de um livro apagado ainda não aparecem em lugar nenhum.
- **Book Map, passo 1 pronto e no ar** desde o PR #11, mas desligado por falta da chave (`packages/ai`, `apps/api/src/book-map.ts`, `apps/web/src/chapter-map.tsx`, migration `0005_book_maps`). O modelo devolve pontos com uma citação cada; o código só guarda os que citam palavras que existem no capítulo. Isso prova que a citação é real, **não** que ela sustenta o ponto: isso só uma pessoa julga (teste cego). Cada chamada separa antes o custo máximo e depois registra o real em `ai_usage`; o teto é por pessoa e por mês (`AI_MONTHLY_LIMIT_USD`, padrão US$ 3). Sem `AI_MODEL`, a aba Map avisa que está desligada; para ligar no ar falta a chave da Anthropic no Secret Manager e no `deploy.sh`. O Gemini gratuito só entra pelo `pnpm eval:book-map`, com livros em domínio público: a API recusa subir com ele. **A pessoa edita o mapa** (migration `0006_map_edits`): corrige, apaga ou escreve pontos, estes sempre a partir de um trecho selecionado num parágrafo do capítulo, que a API confere. Esses pontos ficam com `yours` e continuam lá quando o mapa é refeito. Diferente do plano, um capítulo longo não é dividido: vai inteiro, até 250 mil letras. **Prévia, fora do teste cego:** Haiku, Sonnet e Opus mapearam o capítulo II de *Jenseits des Lustprinzips* como ajudantes do Claude Code; 56 pontos, nenhuma citação falsa. Depois, o capítulo *Habit* da *Philosophy of Mind* de Hegel: 47 pontos, nenhuma citação falsa. Capítulos reservados para o teste cego, que não podem servir para ajustar as instruções: um da *Genealogy* e um de *Das Unheimliche*. Testar com um capítulo curto por vez, nunca livros inteiros.
- **Passo 5 pronto e no ar: PDF (PR #10)** (`packages/rag/src/pdf.ts`, `pdf-lines.ts`, `line-joiner.ts`, `pdf-glyphs.ts`; biblioteca `unpdf`, MIT). O PDF só diz onde cada linha fica; parágrafos, capítulos, notas e páginas são deduzidos. Medido com os nove livros impressos em PDF, em dois desenhos: 97,1% dos parágrafos idênticos (o pior caso, 92,9%). Conferido à mão em dois PDFs reais do Project Gutenberg: o *Tractatus* (5740) e *The Laws of Thought* (15114). Limites conhecidos: fórmulas viram parágrafos soltos; colunas, tabelas e itálico não são tratados; uma letra desconhecida aparece como "�". **Um PDF feito para isso (300 MB comprimidos em 0,3 MB) pode esgotar a memória e reiniciar a API**: aceito por enquanto, porque só convidados enviam arquivos.
- "Introduction" e "Preface" ficam como texto do autor, porque às vezes são dele (Nietzsche, Kant). Só "Translator's preface" e parecidos são separados sozinhos. A aba Reading deixa a dona do livro corrigir (as introduções de Jowett e Wallace são o caso real).
- Neon criado (2026-12-25): Postgres 18, Ohio, pgvector 0.8.7 disponível, migrations aplicadas pelo deploy. O Neon Auth foi desligado; as tabelas vazias dele ficaram no schema `neon_auth`. O usuário considera o e-mail da conta resolvido (2026-12-28).
- Login com Better Auth + Google: testes automáticos com um Google falso, e o usuário entrou com o Google de verdade no computador. Credenciais do cliente `atlas-local` já estão no `.env` do computador.
  - A allowlist é conferida ao criar a conta, a cada login e a cada requisição em `/api`. Rotas novas em `/api` já nascem exigindo login.
  - Os tokens do Google não são guardados.

## Decisões do Marco 0 (grill de 2026-12-23/24)
- **Node 24 LTS**, não o 22 do guide (o 22 está em maintenance até abr/2027).
- **Um projeto GCP de dev agora**, prod replicado depois por scripts `gcloud` parametrizados por `PROJECT_ID`/`REGION` em `infra/cloudrun/`. OpenTofu só quando o prod entrar. Ver [ADR 0001](adr/0001-um-projeto-gcp-dev-replicavel.md).
- **Nomes:** repositório e pasta `atlas`; recursos `atlas-*` (`atlas-api`, `atlas-worker`, projeto Neon `atlas-dev`, Langfuse `atlas`). Prod futuro: `atlas-prd-…`.
- **Região:** `us-central1` no GCP (a mais barata, com free tier do Cloud Storage); Neon em `aws-us-east-2`. Latência não importa.
- **Auth:** Better Auth + Google OAuth + allowlist em `AUTH_ALLOWED_EMAILS` (Secret Manager). Quem vê as métricas fica em `ADMIN_EMAILS`, guardado do mesmo jeito. Consentimento *External*, *In production*, escopos básicos. Allowlist vira tabela no Marco 3 (primeiros convidados). Ver [ADR 0002](adr/0002-auth-google-oauth-allowlist.md).
- **Orçamento:** US$ 20/mês filtrado pelos projetos do Atlas. Como a conta de faturamento é em BRL, ficou R$ 110. Ao criar o prod, adicione-o ao filtro.
- **Chave do Gemini:** em um projeto separado, sem faturamento, só para o free tier. Assim o pior caso é um 429, não uma cobrança. Só documentos públicos ou fictícios. A chave antiga, do `atlas-dev-qhc7`, foi apagada pelo usuário. Falta confirmar que a nova existe no projeto separado.
- **Limite da Anthropic:** US$ 10/mês. O usuário vai aplicar depois; lembrar antes de criar a `ANTHROPIC_API_KEY`.

## Pela metade
- Nada.

## Decisões pendentes
- Nenhuma.

## Dúvidas abertas
- Nenhuma.

## Quebrado / atenção
- O `ant` CLI não está instalado.
- O usuário disse que o `atlas-dev-qhc7` está no free trial do Google Cloud (2026-12-28); o setup confere o faturamento. Confira se o orçamento (G3) inclui o projeto. Quando o trial acaba, o Google desliga os serviços se a conta não for ativada.
- Os alertas do orçamento não cortam o gasto: os tetos reais são `max-instances=2` no Cloud Run e os limites de gasto do Gemini e da Anthropic.
- Para as skills do projeto aparecerem como comandos, abra o Claude Code em `~/dev/atlas`.
