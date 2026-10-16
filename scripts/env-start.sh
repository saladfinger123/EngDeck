#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if ! pg_isready -h localhost -p 5432 >/dev/null 2>&1; then
  sudo pg_ctlcluster 16 main start 2>/dev/null || sudo pg_ctlcluster "$(ls /etc/postgresql | head -1)" main start || true
fi

export DATABASE_URL="${DATABASE_URL:-postgres://projecty:projecty@localhost:5432/projecty}"
export SEED_DEMO="${SEED_DEMO:-true}"
export NEXT_TELEMETRY_DISABLED=1

# Prefer production start when .next exists; otherwise fall back to next build then start.
if [ ! -d .next ]; then
  pnpm build
fi
exec pnpm next start -p 4317 -H 0.0.0.0
