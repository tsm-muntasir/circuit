# syntax=docker/dockerfile:1
# Simple first version: build, prune dev dependencies, run as a non-root user.
# Image size and layer caching are tuned in Phase 9.
FROM node:24-slim AS build
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/circuit-engine/package.json packages/circuit-engine/
COPY packages/calculators/package.json packages/calculators/
COPY packages/content/package.json packages/content/
COPY packages/lab-core/package.json packages/lab-core/
COPY packages/schemas/package.json packages/schemas/
COPY apps/api/prisma apps/api/prisma
COPY .env.example .env.example
RUN pnpm install --frozen-lockfile
COPY apps/api apps/api
COPY packages packages
RUN pnpm --filter @eee/api build

FROM node:24-slim AS runtime
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 4000
WORKDIR /app/apps/api
# Run migrations as a separate release step: `pnpm --filter @eee/api prisma:deploy`.
CMD ["node", "dist/server.js"]
