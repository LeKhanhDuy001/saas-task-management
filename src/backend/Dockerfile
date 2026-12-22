# Dependencies stage
FROM node:24-bookworm-slim AS base

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

FROM base AS dependencies

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci

# Dedicated database migration stage
FROM dependencies AS migration

ENV NODE_ENV=production

COPY --chown=node:node prisma ./prisma
COPY --chown=node:node prisma7.config.ts ./prisma7.config.ts

USER node

CMD ["sh", "-c", ": \"${DIRECT_URL:?DIRECT_URL is required for database migration}\"; ./node_modules/.bin/prisma migrate deploy --config prisma7.config.ts && exec ./node_modules/.bin/prisma db execute --config prisma7.config.ts --file prisma/cloud-reference-data.sql"]

# Build stage
FROM dependencies AS build

COPY . .

RUN npm run build

RUN npm prune --omit=dev

# Runtime stage
FROM base AS runtime

WORKDIR /app

ENV NODE_ENV=production

COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist

USER node

EXPOSE 3000

CMD ["node", "dist/main.js"]
