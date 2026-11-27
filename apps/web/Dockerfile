FROM oven/bun:1.4.5-slim AS bun
WORKDIR /app

FROM node:22.23.5-bookworm-slim AS node

FROM bun AS manifests
COPY . .
RUN bun scripts/internal/docker-manifests.ts /manifests

FROM bun AS build
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=manifests /manifests/ ./
RUN bun install --frozen-lockfile --ignore-scripts --filter . --filter kpdev --filter web
COPY . .
ARG VITE_CLOUDFLARE_ANALYTICS_TOKEN
ARG VITE_UMAMI_WEBSITE_ID
ARG VITE_STATUS_URL
RUN bun run build --filter=web

FROM bun AS runtime
ENV NODE_ENV=production HOST=0.0.0.0
COPY --from=build --chown=bun:bun /app/apps/web/.output/ ./.output/
USER bun
EXPOSE 3000
CMD ["bun", "./.output/server/index.mjs"]
