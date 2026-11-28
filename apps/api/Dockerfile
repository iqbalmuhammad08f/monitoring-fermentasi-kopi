# syntax=docker/dockerfile:1

# =============================================================================
# apps/api — multi-stage build
#   stage deps    : install semua dependency (termasuk dev, untuk build & migrate)
#   stage build   : generate Prisma Client + compile NestJS
#   stage runtime : hanya artefak hasil build + dependency runtime
# =============================================================================

FROM docker.io/library/node:24-bookworm-slim AS deps
WORKDIR /app
ENV npm_config_update_notifier=false
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
WORKDIR /app
COPY prisma ./prisma
COPY prisma.config.ts tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
# Prisma 7 membutuhkan DATABASE_URL saat generate? Tidak — hanya schema.
# Nilai dummy dipakai agar prisma.config.ts tidak melempar error saat load.
ENV DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder?schema=public"
RUN npx prisma generate && npm run build && npm prune --omit=dev

FROM docker.io/library/node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV APP_PORT=3000
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/prisma.config.ts ./prisma.config.ts
COPY --from=build /app/package.json ./package.json

# Jalankan migrasi yang sudah ada lalu start. `migrate deploy` idempoten.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
