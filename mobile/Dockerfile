ARG NPM_REGISTRY=https://registry.npmjs.org

# --- Build stage ---
FROM node:20-alpine AS builder

WORKDIR /app

# Cypress во время установки делает отдельную загрузку своего бинарника. 
# В Docker это часто висит/падает, особенно на VPS.
ENV CYPRESS_INSTALL_BINARY=0
ARG NPM_REGISTRY

COPY package.json package-lock.json .npmrc ./

RUN npm ci --registry="$NPM_REGISTRY" --include=dev --bin-links=true --no-audit --no-fund \
  --fetch-retries=5 \
  --fetch-retry-mintimeout=20000 \
  --fetch-retry-maxtimeout=120000 \
  --fetch-timeout=300000 && \
  ./node_modules/.bin/tsc --version && \
  ./node_modules/.bin/vite --version

COPY . .
RUN npm run build

# --- Serve stage ---
FROM nginx:alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /app/dist
EXPOSE 3001
