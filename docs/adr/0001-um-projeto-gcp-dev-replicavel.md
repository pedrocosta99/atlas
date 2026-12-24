# Um projeto GCP de dev agora, prod replicado depois por scripts

O Atlas começa com um único projeto GCP (`atlas-dev-qhc7`), que faz o papel de "produção do playground"; o dev do dia a dia roda local no Docker. Não criamos `atlas-prd` agora para não dobrar o setup (WIF, Secret Manager, orçamento) num projeto de estudo, mas o prod é provável no futuro: por isso toda a infra é criada por scripts `gcloud` idempotentes em `infra/cloudrun/`, que leem `PROJECT_ID` e `REGION` e nunca têm o ID escrito.

## Considered Options

- Dois projetos (`atlas-dev` e `atlas-prd`) desde o início, como no Consultorio: setup em dobro sem usuário real para justificar.
- OpenTofu/Terraform desde o Marco 0: o jeito "certo" de replicar, mas uma ferramenta inteira a mais na semana 1. Fica como tarefa explícita no dia em que o prod entrar.

## Consequences

- O Neon segue o mesmo corte: um projeto `atlas-dev` (branch `main` usada pelo Cloud Run); o prod ganha um projeto Neon próprio.
- O orçamento "Atlas (todos os ambientes)" filtra por projeto: ao criar o prod, adicione-o ao filtro.
