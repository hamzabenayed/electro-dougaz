#!/usr/bin/env bash
# Hash infrastructure and migration-engine files, not ordinary reviewed migrations.
# Run from the repository root on both GitHub and the VPS. Never includes .env.
set -euo pipefail
export LC_ALL=C
git ls-files -z -- Dockerfile docker-compose.production.yml \
  apps/shared/migrations/_ledger.sql packages/database/src packages/database/package.json \
  infrastructure/nginx/production.conf \
  infrastructure/production/Caddyfile infrastructure/production/runtime.mjs \
  infrastructure/production/init-app-role.sh infrastructure/production/create-admin.mjs \
  infrastructure/production/auto-deploy |
  while IFS= read -r -d '' file; do
    printf '%s\0' "$file"
    sha256sum -- "$file"
  done | sha256sum | cut -d ' ' -f 1
