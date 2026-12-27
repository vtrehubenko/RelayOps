FROM node:24.14.1-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

FROM base AS workspace
ENV CI=true NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/

FROM workspace AS build
RUN --mount=type=cache,target=/pnpm/store pnpm install --store-dir=/pnpm/store --frozen-lockfile
COPY packages/shared packages/shared
RUN pnpm --filter @relayops/shared build

FROM build AS build-api
COPY apps/api apps/api
RUN pnpm --filter @relayops/api build

FROM workspace AS api-deps
RUN --mount=type=cache,target=/pnpm/store pnpm --filter @relayops/api... install --store-dir=/pnpm/store --prod --frozen-lockfile
COPY apps/api/prisma apps/api/prisma
RUN pnpm --filter @relayops/api db:generate

FROM base AS api
ENV NODE_ENV=production PORT=3001
COPY --from=api-deps /app /app
COPY --from=build-api /app/packages/shared/dist packages/shared/dist
COPY --from=build-api /app/apps/api/dist apps/api/dist
WORKDIR /app/apps/api
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]

FROM build AS build-web
ENV API_URL=http://api:3001 RELAYOPS_STANDALONE=true
COPY apps/web apps/web
RUN pnpm --filter @relayops/web build

FROM base AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 API_URL=http://api:3001
COPY --from=build-web --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build-web --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
