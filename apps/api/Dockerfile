FROM oven/bun:1.4.5-slim AS bun
WORKDIR /app

FROM node:22.23.5-bookworm-slim AS node

FROM bun AS manifests
COPY . .
RUN bun scripts/internal/docker-manifests.ts /manifests

FROM bun AS build
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=manifests /manifests/ ./
RUN bun install --frozen-lockfile --ignore-scripts --filter . --filter kpdev --filter api
COPY . .
RUN bun run build --filter=api

FROM bun AS runtime
ENV NODE_ENV=production HOST=0.0.0.0
COPY --from=build --chown=bun:bun /app/apps/api/.output/ ./.output/
USER bun
EXPOSE 3001
ENTRYPOINT ["bun", "/app/.output/server/index.mjs"]
CMD []
