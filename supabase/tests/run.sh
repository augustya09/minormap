#!/usr/bin/env bash
# Builds a throwaway database from the migrations and runs the community tests in it.
# Uses the PG* environment variables, e.g. PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres
set -euo pipefail
cd "$(dirname "$0")/.."
db="mm_test_$$"
createdb "$db"
trap 'dropdb --if-exists "$db"; psql -qd postgres -c "drop role if exists anon" -c "drop role if exists authenticated" >/dev/null 2>&1 || true' EXIT
psql -qv ON_ERROR_STOP=1 -d "$db" -f tests/local_stub.sql
for f in migrations/*.sql; do psql -qv ON_ERROR_STOP=1 -d "$db" -f "$f" >/dev/null; done
# The test always ends in an error that carries its results, so that nothing it did is kept.
out=$(psql -d "$db" -f tests/community_test.sql 2>&1 || true)
line=$(grep -o 'RESULTS .*' <<<"$out" || true)
if [ -z "$line" ]; then echo "$out"; exit 1; fi
echo "$line"
grep -q '"failed": \[\]' <<<"$line"
