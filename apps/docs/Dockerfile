FROM oven/bun:1.4.5-slim AS bun
WORKDIR /app

FROM node:22.23.5-bookworm-slim AS node

FROM bun AS manifests
COPY . .
RUN bun scripts/internal/docker-manifests.ts /manifests

FROM bun AS build
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=manifests /manifests/ ./
RUN bun install --frozen-lockfile --ignore-scripts --filter . --filter kpdev --filter docs
COPY . .
RUN bun run build --filter=docs

FROM bun AS runtime
ENV NODE_ENV=production HOST=:: PORT=4321
COPY --from=build --chown=bun:bun /app/apps/docs/.output/ ./.output/
USER bun
EXPOSE 4321
CMD ["bun", "./.output/server/index.mjs"]
