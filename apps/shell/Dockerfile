# Every request of Tower's web enters here (ADR 0020).
# Build from the repository root: docker build -f apps/shell/Dockerfile .
FROM oven/bun:1.5.0 AS build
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
RUN bun install --frozen-lockfile --ignore-scripts --filter @tower/shell
COPY packages/observability packages/observability
COPY apps/shell apps/shell
# A single executable, like the API (ADR 0016).
RUN cd apps/shell && bun run build

FROM oven/bun:1.5.0-slim
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=build /repo/apps/shell/dist/tower-shell ./
USER bun
EXPOSE 3000
CMD ["./tower-shell"]
