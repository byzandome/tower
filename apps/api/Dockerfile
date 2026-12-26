# Build from the repository root: docker build -f apps/api/Dockerfile .
FROM oven/bun:1.5.0 AS build
WORKDIR /repo
COPY package.json bun.lock bunfig.toml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/design-tokens/package.json packages/design-tokens/
COPY packages/i18n/package.json packages/i18n/
RUN bun install --frozen-lockfile --filter @tower/api
COPY packages/i18n packages/i18n
COPY apps/api apps/api
# Ahead-of-time compiled executables (ADR 0016): the API and the migration script, each a single file.
# `build` generates the Prisma client first.
RUN cd apps/api && bun run build

# The executables embed Bun and every dependency; they only need the same libc as the build image.
FROM oven/bun:1.5.0-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/api/dist/tower-api /repo/apps/api/dist/tower-migrate ./
COPY --from=build /repo/apps/api/prisma/migrations ./migrations
ENV MIGRATIONS_DIR=/app/migrations
USER bun
EXPOSE 3000
# Run `./tower-migrate` before the first start of a release; the server never migrates by itself.
# A compiled executable does not read `.env`: pass the variables through the environment.
CMD ["./tower-api"]
