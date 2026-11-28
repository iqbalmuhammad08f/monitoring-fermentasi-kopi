# Frontend dashboard — build statis, disajikan Nginx.
# Satu origin dengan API: nginx mem-proxy /api dan /ws ke service `api:3000`,
# sehingga browser tidak pernah memakai CORS (SETUP §7.3).

FROM docker.io/library/node:24-alpine AS build
WORKDIR /app

# Lockfile ikut disalin agar build reproducible.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM docker.io/library/nginx:1.29-alpine

# Nama/port service API. Bisa ditimpa lewat environment bila topologi berbeda.
# Entrypoint resmi Nginx menjalankan envsubst pada template ini saat start.
ENV API_UPSTREAM=api:3000

COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
