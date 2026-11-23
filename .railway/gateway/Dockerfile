FROM oven/bun:1.4.4-slim AS site-config
WORKDIR /config
COPY packages/shared/src/site.ts site.ts
RUN bun -e 'import { site } from "./site.ts"; console.log(`KIPIVO_SITE_ORIGIN=${site.origin}\nKIPIVO_SITE_ALIAS_HOST=${site.aliasHost}`)' > site.env

FROM caddy:2.11.7-alpine@sha256:eb4d35b7452d1ab6171fbdbe8d9275b2301dad6dad92115d91e19fb9b24d510f
COPY .railway/gateway/Caddyfile /etc/caddy/Caddyfile
COPY --from=site-config /config/site.env /etc/caddy/site.env
ENV PORT=8080
EXPOSE 8080
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile", "--envfile", "/etc/caddy/site.env"]
