# syntax=docker/dockerfile:1

# =============================================================================
# apps/api — multi-stage build
#   deps    : dependency produksi + dev (butuh schema untuk `prisma generate`)
#   build   : generate Prisma Client + compile NestJS, lalu buang devDeps
#   runtime : artefak build + dependency runtime + Prisma CLI untuk migrasi
# =============================================================================

FROM docker.io/library/node:24-bookworm-slim AS deps
WORKDIR /app
ENV npm_config_update_notifier=false
# Schema, migrasi, dan config Prisma perlu ada SEBELUM `npm ci` karena script
# postinstall menjalankan `prisma generate`. Tanpa ini, `npm ci` gagal di image
# build. Seluruh folder `prisma/` disalin (bukan hanya schema) supaya
# `prisma migrate deploy` di runtime benar-benar menemukan migrasi — kalau
# hanya schema yang ada, perintah itu melaporkan "No migration found" dan
# database produksi tetap kosong tanpa error.
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# prisma.config.ts membaca DATABASE_URL; nilai dummy cukup untuk generate.
ENV DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder?schema=public"
RUN npm ci

FROM deps AS build
WORKDIR /app
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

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

# `prisma` ada di dependencies agar `migrate deploy` bisa jalan di runtime.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
