# ---- Etapa 1: a cozinha. Tem pnpm, código-fonte e ferramentas; nada daqui é publicado. ----
FROM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS build
WORKDIR /repo

# Baixa as dependências antes de copiar o código: enquanto o lockfile não mudar,
# o Docker reaproveita estas camadas e o build fica rápido.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")" && pnpm fetch

COPY . .
RUN pnpm install --frozen-lockfile --offline && pnpm build

# ---- Etapa 2: o prato. Só o Node e o resultado, sem shell, npm nem código-fonte. ----
# "nonroot": se alguém invadir a API, não é administrador dentro do container.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
WORKDIR /app
ENV NODE_ENV=production WEB_DIR=/app/web

COPY --from=build /repo/apps/api/dist ./
COPY --from=build /repo/apps/web/dist ./web

# Nenhum segredo entra na imagem: eles chegam como variáveis quando o container inicia.
EXPOSE 8080
CMD ["--enable-source-maps", "server.js"]
