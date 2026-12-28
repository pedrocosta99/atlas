# Deploy no Cloud Run

## Primeira vez

No seu computador, com `gcloud` e `gh` conectados:

```
PROJECT_ID=atlas-dev-qhc7 REGION=us-central1 GITHUB_REPO=pedrocosta99/atlas infra/cloudrun/setup.sh
```

O script pede os segredos e os guarda no Secret Manager. Pode rodar de novo: o que já existe é mantido.

## Depois disso

Cada merge na `main` passa pelos testes, constrói a imagem, aplica as migrations no Neon e publica. Se uma etapa falhar, a versão anterior continua no ar.

## Voltar para a versão anterior

```
gcloud run revisions list --service=atlas-api --region=us-central1 --project=atlas-dev-qhc7
gcloud run services update-traffic atlas-api --region=us-central1 --project=atlas-dev-qhc7 --to-revisions=NOME_DA_REVISAO=100
```

Isso não desfaz migrations. Por isso, toda migration precisa funcionar também com a versão anterior do código.

## Trocar um segredo

```
printf %s 'novo valor' | gcloud secrets versions add NOME --data-file=- --project=atlas-dev-qhc7
```

O valor novo passa a valer no próximo deploy. Desative a versão antiga depois: o free tier cobre 6 versões ativas, e usamos 4.
