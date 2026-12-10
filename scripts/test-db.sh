#!/usr/bin/env bash
# Avvia un PostgreSQL temporaneo, applica la migrazione e lancia i test di permessi e isolamento.
# Uso: scripts/test-db.sh            (cluster locale temporaneo)
#      DATABASE_URL=... scripts/test-db.sh   (database già esistente e vuoto, es. in CI)
set -euo pipefail
cd "$(dirname "$0")/.."
run() { psql -v ON_ERROR_STOP=1 -q -t -A -o /dev/null "$@"; }
if [ -z "${DATABASE_URL:-}" ]; then
  BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
  [ -n "$BIN" ] || { echo "PostgreSQL non trovato"; exit 1; }
  DIR=$(mktemp -d)
  trap '"$BIN/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
  if [ "$(id -u)" = 0 ]; then chown -R postgres "$DIR"; AS="runuser -u postgres --"; else AS=""; fi
  $AS "$BIN/initdb" -D "$DIR/data" -U postgres -A trust >/dev/null
  $AS "$BIN/pg_ctl" -D "$DIR/data" -o "-k $DIR -p 54329 -c listen_addresses=''" -l "$DIR/log" start -w >/dev/null
  DATABASE_URL="postgresql://postgres@/postgres?host=$DIR&port=54329"
fi
run "$DATABASE_URL" -f test/db/00_supabase_mock.sql
for f in supabase/migrations/*.sql; do run "$DATABASE_URL" -f "$f"; done
run "$DATABASE_URL" -f test/db/rls_test.sql
