# syntax=docker/dockerfile:1
# Builds the static web app and serves it with nginx, proxying /api to the API container.
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY packages/circuit-engine/package.json packages/circuit-engine/
COPY packages/calculators/package.json packages/calculators/
COPY packages/content/package.json packages/content/
COPY packages/lab-core/package.json packages/lab-core/
COPY packages/lab-experiments/package.json packages/lab-experiments/
COPY packages/schemas/package.json packages/schemas/
# The API's postinstall runs `prisma generate`, which needs the schema and the env example.
COPY apps/api/prisma apps/api/prisma
COPY .env.example .env.example
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
COPY packages packages
# Set to true to build with source maps, so a CPU profile taken in the browser can be read. Not for production.
ARG SOURCEMAP=false
RUN SOURCEMAP=$SOURCEMAP pnpm --filter @eee/web build

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
