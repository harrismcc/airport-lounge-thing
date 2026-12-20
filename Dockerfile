FROM --platform=$BUILDPLATFORM oven/bun:1.4.4-slim AS dashboard
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json vite.config.ts ./
COPY src ./src
RUN bun --bun run build

# Debian-based (glibc) image: DuckDB's prebuilt bindings are built for glibc.
FROM oven/bun:1.4.4-slim
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY --from=dashboard /app/dist ./dist
COPY index.ts server.ts proxies.txt ./
COPY lib ./lib

# The database lives on a volume so it survives container restarts and rebuilds.
RUN mkdir /data && chown bun:bun /data
VOLUME /data
ENV DB_PATH=/data/lounges.duckdb

USER bun
EXPOSE 3000
CMD ["bun", "index.ts", "--dashboard"]
