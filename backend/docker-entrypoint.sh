#!/bin/sh
set -e

# RUN_MIGRATIONS=true: apply data migrations and create indexes before starting.
# Production runs with MONGO_AUTO_INDEX=false, so this is how indexes get created.
if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  node dist/cli/migrate.js
  node dist/cli/sync-indexes.js
fi

exec "$@"
