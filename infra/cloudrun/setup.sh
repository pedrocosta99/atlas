#!/usr/bin/env bash
# Prepara o projeto do Google Cloud para o deploy. Roda uma vez, no seu computador.
# Pode rodar de novo: o que já existe é mantido.
# Uso: PROJECT_ID=... REGION=us-central1 GITHUB_REPO=dono/nome infra/cloudrun/setup.sh
set -euo pipefail
: "${PROJECT_ID:?Defina PROJECT_ID}" "${REGION:?Defina REGION}" "${GITHUB_REPO:?Defina GITHUB_REPO}"
here=$(cd "$(dirname "$0")" && pwd)

# Vale para todo gcloud daqui para baixo, sem mudar a sua configuração.
export CLOUDSDK_CORE_PROJECT=$PROJECT_ID

step() { printf '\n==> %s\n' "$1"; }

# Contas recém-criadas levam alguns segundos para valer em todo o Google Cloud.
retry() {
  local i
  for i in 1 2 3 4 5 6; do
    if "$@" >/dev/null; then return 0; fi
    echo "    tentando de novo em 10s ($i/6)..."
    sleep 10
  done
  return 1
}

step 'Conferindo acesso e faturamento'
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
REPO_ID=$(gh api "repos/$GITHUB_REPO" --jq .id)
if [ "$(gcloud billing projects describe "$PROJECT_ID" --format='value(billingEnabled)')" != True ]; then
  echo "O projeto $PROJECT_ID está sem faturamento: https://console.cloud.google.com/billing/projects" >&2
  exit 1
fi
# shellcheck source=infra/cloudrun/config.sh
source "$here/config.sh"

step 'Ligando os serviços do Google'
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com iam.googleapis.com iamcredentials.googleapis.com \
  sts.googleapis.com cloudresourcemanager.googleapis.com storage.googleapis.com

step 'Repositório de imagens (guarda as 5 mais recentes)'
gcloud artifacts repositories describe "$REPOSITORY" --location="$REGION" >/dev/null 2>&1 ||
  gcloud artifacts repositories create "$REPOSITORY" --location="$REGION" --repository-format=docker
gcloud artifacts repositories set-cleanup-policies "$REPOSITORY" --location="$REGION" \
  --policy="$here/cleanup-policy.json" --no-dry-run >/dev/null

step 'Contas de serviço: uma para rodar o Atlas, outra para publicar'
for name in atlas-api atlas-deployer; do
  gcloud iam service-accounts describe "$name@$PROJECT_ID.iam.gserviceaccount.com" >/dev/null 2>&1 ||
    gcloud iam service-accounts create "$name" --display-name="$name"
done

step 'Segredos (o que você digita não aparece na tela)'
has_secret() { [ -n "$(gcloud secrets versions list "$1" --filter=state:ENABLED --limit=1 --format='value(name)' 2>/dev/null)" ]; }
save_secret() { # nome, valor
  gcloud secrets describe "$1" >/dev/null 2>&1 ||
    gcloud secrets create "$1" --replication-policy=automatic
  printf %s "$2" | gcloud secrets versions add "$1" --data-file=- >/dev/null
  echo "    $1 guardado"
}
ask_secret() { # nome, pergunta, começo esperado
  local value=
  if has_secret "$1"; then
    echo "    $1 já existe, mantido"
    return
  fi
  while [ -z "$value" ] || [[ "$value" != $3* ]]; do
    read -rsp "    $2: " value
    echo
  done
  save_secret "$1" "$value"
}

ask_secret atlas-database-url 'Endereço do banco no Neon (postgresql://...)' postgres
has_secret atlas-auth-secret || save_secret atlas-auth-secret "$(openssl rand -base64 32)"

cat <<TEXT

    Agora crie o login do Google para este endereço:
      1. Abra https://console.cloud.google.com/auth/clients?project=$PROJECT_ID
      2. Create client > Web application > nome: atlas-online
      3. Authorized JavaScript origins:  $SERVICE_URL
      4. Authorized redirect URIs:       $SERVICE_URL/api/auth/callback/google

TEXT
GOOGLE_CLIENT_ID=$(gh variable get GOOGLE_CLIENT_ID --repo "$GITHUB_REPO" 2>/dev/null || true)
while [[ "$GOOGLE_CLIENT_ID" != *.apps.googleusercontent.com ]]; do
  read -rp '    Client ID (termina em .apps.googleusercontent.com): ' GOOGLE_CLIENT_ID
done
ask_secret atlas-google-client-secret 'Client secret' ''
ask_secret atlas-allowed-emails 'E-mails que podem entrar, separados por vírgula' ''
ask_secret atlas-admin-emails 'E-mail de quem vê as métricas (também precisa estar na lista acima)' ''

step 'Permissões: cada conta recebe só o que usa'
for secret in atlas-database-url atlas-auth-secret atlas-google-client-secret \
  atlas-allowed-emails atlas-admin-emails; do
  retry gcloud secrets add-iam-policy-binding "$secret" \
    --member="serviceAccount:$RUNTIME_SA" --role=roles/secretmanager.secretAccessor
done
# Quem publica lê só o endereço do banco, para rodar as migrations.
retry gcloud secrets add-iam-policy-binding atlas-database-url \
  --member="serviceAccount:$DEPLOYER_SA" --role=roles/secretmanager.secretAccessor
retry gcloud artifacts repositories add-iam-policy-binding "$REPOSITORY" --location="$REGION" \
  --member="serviceAccount:$DEPLOYER_SA" --role=roles/artifactregistry.writer
retry gcloud projects add-iam-policy-binding "$PROJECT_ID" --condition=None \
  --member="serviceAccount:$DEPLOYER_SA" --role=roles/run.developer
retry gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" \
  --member="serviceAccount:$DEPLOYER_SA" --role=roles/iam.serviceAccountUser

step 'Bucket privado para os arquivos dos livros'
gcloud storage buckets describe "gs://$FILES_BUCKET" >/dev/null 2>&1 ||
  gcloud storage buckets create "gs://$FILES_BUCKET" --location="$REGION" \
    --uniform-bucket-level-access --public-access-prevention
retry gcloud storage buckets add-iam-policy-binding "gs://$FILES_BUCKET" \
  --member="serviceAccount:$RUNTIME_SA" --role=roles/storage.objectUser

step 'Entrada do GitHub sem chave: só este repositório, só a branch main'
gcloud iam workload-identity-pools describe github --location=global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create github --location=global --display-name=GitHub
condition="assertion.repository_id == '$REPO_ID' && assertion.ref == 'refs/heads/main'"
mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id'
action=create-oidc
gcloud iam workload-identity-pools providers describe atlas --location=global \
  --workload-identity-pool=github >/dev/null 2>&1 && action=update-oidc
retry gcloud iam workload-identity-pools providers "$action" atlas --location=global \
  --workload-identity-pool=github --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="$mapping" --attribute-condition="$condition"
retry gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER_SA" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"

step 'Serviço no Cloud Run, com uma página de exemplo até o primeiro deploy'
# Só você pode abrir o serviço à internet; a conta que publica não tem essa permissão.
gcloud run services describe "$SERVICE" --region="$REGION" >/dev/null 2>&1 ||
  gcloud run deploy "$SERVICE" --quiet --region="$REGION" --allow-unauthenticated \
    --image=us-docker.pkg.dev/cloudrun/container/hello \
    --service-account="$RUNTIME_SA" --min-instances=0 --max-instances=2

step 'Configuração do deploy no GitHub (nada aqui é segredo)'
gh variable set GOOGLE_CLIENT_ID --repo "$GITHUB_REPO" --body "$GOOGLE_CLIENT_ID"
gh variable set GCP_PROJECT_NUMBER --repo "$GITHUB_REPO" --body "$PROJECT_NUMBER"
gh variable set GCP_REGION --repo "$GITHUB_REPO" --body "$REGION"
# Por último: é esta variável que liga o deploy.
gh variable set GCP_PROJECT_ID --repo "$GITHUB_REPO" --body "$PROJECT_ID"

printf '\nPronto. O próximo merge na main publica o Atlas em:\n  %s\n' "$SERVICE_URL"
