# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS dependencies
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /source
RUN npm install --global pnpm@10.18.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/database/package.json packages/database/package.json
RUN --mount=type=cache,id=electro-pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY . .

FROM dependencies AS api-build
RUN --mount=type=cache,id=electro-pnpm,target=/pnpm/store \
    pnpm --filter @electro/api build && \
    pnpm --filter @electro/database build && \
    pnpm --filter @electro/api deploy --prod /out/api && \
    pnpm --filter @electro/database deploy --prod /out/database

FROM node:24-bookworm-slim AS api
ENV NODE_ENV=production
WORKDIR /app/api
COPY --from=api-build --chown=node:node /out/api/ ./
COPY --from=api-build --chown=node:node /out/database/ /app/database/
COPY --chown=node:node apps/shared/migrations/ /app/migrations/
COPY --chown=node:node infrastructure/production/runtime.mjs /app/runtime.mjs
COPY --chown=node:node infrastructure/production/create-admin.mjs /app/create-admin.mjs
RUN mkdir -p /app/media && chown node:node /app/media
USER node
EXPOSE 4000
CMD ["node", "/app/runtime.mjs", "api"]

FROM dependencies AS web-build
# Relative URLs keep browser traffic same-origin; no backend secret enters a build.
ENV NEXT_PUBLIC_API_BASE_URL=/api/v1
ENV NEXT_PUBLIC_PERFORMANCE_MONITORING=false
ENV API_INTERNAL_BASE_URL=http://127.0.0.1:4000/api/v1
ENV NODE_OPTIONS=--max-old-space-size=2048
RUN mkdir -p apps/web/public && pnpm --filter @electro/web build

FROM node:24-bookworm-slim AS web
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
WORKDIR /app
COPY --from=web-build --chown=node:node /source/apps/web/.next/standalone/ ./
COPY --from=web-build --chown=node:node /source/apps/web/.next/static/ ./apps/web/.next/static/
COPY --from=web-build --chown=node:node /source/apps/web/public/ ./apps/web/public/
# The existing local-images route reads ../../public relative to apps/web.
COPY --from=web-build --chown=node:node /source/public/ ./public/
WORKDIR /app/apps/web
USER node
EXPOSE 3000
CMD ["node", "server.js"]
