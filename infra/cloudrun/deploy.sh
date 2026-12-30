#!/usr/bin/env bash
# Publica uma imagem no Cloud Run. Roda no GitHub Actions a cada merge na main.
# Uso: PROJECT_ID=... PROJECT_NUMBER=... REGION=... GOOGLE_CLIENT_ID=... deploy.sh <imagem>
set -euo pipefail
image=${1:?Informe a imagem}
: "${PROJECT_ID:?}" "${PROJECT_NUMBER:?}" "${REGION:?}" "${GOOGLE_CLIENT_ID:?}"
# shellcheck source=infra/cloudrun/config.sh
source "$(dirname "$0")/config.sh"

# Sem o bucket, tudo parece no ar e só o envio de livros falha. Sem login, o Google
# responde 401 para um bucket privado que existe e 404 para um que não existe.
bucket_status=$(curl --silent --show-error --retry 3 --output /dev/null --write-out '%{http_code}' \
  "https://storage.googleapis.com/storage/v1/b/$FILES_BUCKET")
if [ "$bucket_status" = 404 ]; then
  echo "O bucket $FILES_BUCKET não existe. Rode infra/cloudrun/setup.sh." >&2
  exit 1
fi

# min 0: sem uso, não paga. max 2: teto de gasto, mesmo com muito tráfego.
gcloud run deploy "$SERVICE" --quiet \
  --project="$PROJECT_ID" --region="$REGION" --image="$image" \
  --service-account="$RUNTIME_SA" \
  --min-instances=0 --max-instances=2 --cpu=1 --memory=512Mi --port=8080 \
  --set-env-vars="BETTER_AUTH_URL=${SERVICE_URL},GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID},FILES_BUCKET=${FILES_BUCKET}" \
  --set-secrets="DATABASE_URL=atlas-database-url:latest,BETTER_AUTH_SECRET=atlas-auth-secret:latest,GOOGLE_CLIENT_SECRET=atlas-google-client-secret:latest,AUTH_ALLOWED_EMAILS=atlas-allowed-emails:latest,ADMIN_EMAILS=atlas-admin-emails:latest"

# Depois de um rollback o tráfego fica preso na versão antiga; um deploy novo o traz de volta.
gcloud run services update-traffic "$SERVICE" --quiet \
  --project="$PROJECT_ID" --region="$REGION" --to-latest

curl --fail --silent --show-error --retry 5 --retry-delay 2 --retry-all-errors "$SERVICE_URL/health"
curl --fail --silent --show-error "$SERVICE_URL/" | grep --quiet '<div id="root">'
echo
echo "No ar: $SERVICE_URL"
