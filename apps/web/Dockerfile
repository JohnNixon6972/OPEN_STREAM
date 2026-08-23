# syntax=docker/dockerfile:1
#
# GameRoom application image.
#
# Build context is the REPOSITORY ROOT, not apps/web — this is an npm-workspaces monorepo
# and the build needs the lockfile plus every workspace manifest:
#
#   docker build -f apps/web/Dockerfile .
#   docker compose --profile app up -d --build
#
# Next.js `output: 'standalone'` traces the exact files the server needs, so the final
# image carries a few hundred megabytes less than a naive `COPY node_modules`.

# ---------------------------------------------------------------------------- base
# bookworm-slim rather than alpine: Prisma's query engine links against glibc, and the
# musl build is a recurring source of "works locally, segfaults in Docker".
FROM node:22-bookworm-slim AS base
# openssl is a hard runtime requirement of the Prisma engine.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1

# ---------------------------------------------------------------------------- deps
# Only manifests are copied here, so this layer is cached until a dependency actually
# changes — editing application code does not trigger a reinstall.
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/
COPY packages/config/package.json ./packages/config/
COPY packages/database/package.json ./packages/database/
RUN npm ci --no-audit --fund=false

# ------------------------------------------------------------------------- builder
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The Prisma client must exist before the Next build type-checks anything importing it.
RUN npx prisma generate --schema packages/database/prisma/schema.prisma
RUN npm run build --workspace=@gameroom/web

# -------------------------------------------------------------------------- runner
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# The Prisma CLI is needed at START-UP, not build time: the entrypoint applies pending
# migrations so `docker compose --profile app up` is genuinely one command. Installed
# globally to keep it out of the traced standalone tree.
RUN npm install -g prisma@6.19.3 && npm cache clean --force

RUN groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nodejs nextjs

# Standalone output is rooted at the repo (see outputFileTracingRoot in next.config.ts),
# so it already carries the apps/web/... path structure and its own node_modules.
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public

# Migrations are applied at start-up, so the schema has to ship with the image.
COPY --from=builder --chown=nextjs:nodejs /app/packages/database/prisma ./packages/database/prisma
COPY --chown=nextjs:nodejs apps/web/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

USER nextjs
EXPOSE 3000

# Compose has no way to know the app is ready otherwise, and an unhealthy app should not
# receive traffic from a reverse proxy.
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "apps/web/server.js"]
