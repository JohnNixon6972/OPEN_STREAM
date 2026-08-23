#!/bin/sh
set -e

# Apply any pending migrations before serving.
#
# `migrate deploy` is the production-safe command: it applies committed migrations and
# never generates, resets or prompts. It is idempotent, so a restart or a second replica
# racing to start is harmless — PostgreSQL's advisory lock inside Prisma serialises them.
echo "[entrypoint] applying database migrations..."
prisma migrate deploy --schema packages/database/prisma/schema.prisma

echo "[entrypoint] starting GameRoom on port ${PORT:-3000}"
exec "$@"
