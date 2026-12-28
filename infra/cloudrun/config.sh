# Nomes usados pelo setup e pelo deploy. PROJECT_ID, PROJECT_NUMBER e REGION vêm de fora (ADR 0001).
SERVICE=atlas-api
REPOSITORY=atlas
FILES_BUCKET="${PROJECT_ID}-atlas-files"
RUNTIME_SA="atlas-api@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOYER_SA="atlas-deployer@${PROJECT_ID}.iam.gserviceaccount.com"
# O Cloud Run dá este endereço antes mesmo do primeiro deploy.
SERVICE_URL="https://${SERVICE}-${PROJECT_NUMBER}.${REGION}.run.app"
