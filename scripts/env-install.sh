#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# pnpm via corepack (Node is on the base image / snapshot)
corepack enable
corepack prepare pnpm@10.33.4 --activate

# System Postgres for local agent VMs (idempotent)
if ! command -v psql >/dev/null 2>&1; then
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql postgresql-contrib
fi

if ! pg_isready -h localhost -p 5432 >/dev/null 2>&1; then
  sudo pg_ctlcluster 16 main start 2>/dev/null || sudo pg_ctlcluster "$(ls /etc/postgresql | head -1)" main start
fi

sudo -u postgres psql -v ON_ERROR_STOP=1 <<'SQL' >/dev/null
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'projecty') THEN
    CREATE ROLE projecty LOGIN PASSWORD 'projecty';
  END IF;
END $$;
SELECT 'CREATE DATABASE projecty OWNER projecty'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'projecty')\gexec
GRANT ALL PRIVILEGES ON DATABASE projecty TO projecty;
SQL

pnpm install --frozen-lockfile

if [ ! -f .env ]; then
  cp .env.example .env
fi

export DATABASE_URL="${DATABASE_URL:-postgres://projecty:projecty@localhost:5432/projecty}"
export SEED_DEMO="${SEED_DEMO:-true}"
pnpm db:migrate
