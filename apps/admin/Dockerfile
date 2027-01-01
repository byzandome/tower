# The `admin` zone; people reach it through the shell (ADR 0020).
# Build from the repository root: docker build -f apps/admin/Dockerfile .
FROM oven/bun:1.5.0 AS dependencies
WORKDIR /repo
COPY package.json bun.lock bunfig.toml tsconfig.base.json ./
COPY apps/admin/package.json apps/admin/
COPY apps/api/package.json apps/api/
COPY apps/shell/package.json apps/shell/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/design-tokens/package.json packages/design-tokens/
COPY packages/i18n/package.json packages/i18n/
COPY packages/observability/package.json packages/observability/
COPY packages/zone/package.json packages/zone/
RUN bun install --frozen-lockfile --ignore-scripts --filter @tower/admin

# Next.js supports Node.js, not Bun, as its server.
FROM node:26-slim AS build
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=dependencies /repo ./
COPY packages packages
COPY apps/admin apps/admin
RUN cd apps/admin && node node_modules/next/dist/bin/next build
RUN node packages/observability/scripts/collect-source-maps.ts apps/admin/.next /source-maps

# Alpine and the small heap keep the server near 50 MB instead of 180 MB. Raise the heap if a page
# ever needs more: Node.js ends with "heap out of memory".
FROM node:26-alpine
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
ENV NODE_OPTIONS="--max-old-space-size=96 --max-semi-space-size=1"
WORKDIR /app
COPY --from=build /repo/apps/admin/.next/standalone ./
COPY --from=build /repo/apps/admin/.next/static ./apps/admin/.next/static
# Nothing serves this folder: it is where Temps looks for the source maps of an image.
COPY --from=build /source-maps ./dist
USER node
EXPOSE 3000
CMD ["node", "apps/admin/server.js"]
