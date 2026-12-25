#!/bin/sh
# Backs up the database and moves it to a new one. Needs only Docker. See docs/DEPLOY.md.
#
#   DB_URL='postgresql://...old external url...' scripts/move-db.sh backup
#   scripts/move-db.sh check   backups/<file>.dump        (restores it into a throwaway local database)
#   DB_URL='postgresql://...new external url...' scripts/move-db.sh restore backups/<file>.dump
#
# The app must be stopped during backup, or balls bowled after it would be lost.
# Every table gets a fingerprint (row count and a hash of all rows) at backup time, and
# restore fails unless the new database has exactly the same ones.
set -eu
IMAGE=postgres:17-alpine
cd "$(dirname "$0")/.."

# DB_URL is passed through the environment, so it never shows up in a process list.
client() { docker run --rm -i ${NETWORK:+--network "$NETWORK"} -e DB_URL -e PGOPTIONS="${PGOPTIONS:-}" -v "$PWD/backups:/backups" "$IMAGE" sh -euc "$1"; }

FINGERPRINT='
set timezone = '"'UTC'"';
select format($$select %L || $x$ $x$ || count(*) || $x$ $x$ || coalesce(sum(hashtextextended(t::text, 0)::numeric), 0) from public.%I t$$, tablename, tablename)
from pg_tables where schemaname = $$public$$ order by tablename \gexec'
fingerprint() { printf '%s\n' "$FINGERPRINT" | client 'psql "$DB_URL" -v ON_ERROR_STOP=1 -qAt'; }

# Loads a dump without ever needing much memory. pg_restore alone fills the tables and then
# builds the indexes, which made a Postgres with 256 MB run out of memory and crash. So:
# create the indexes on empty tables, then add the rows in batches of 50,000, users and
# matches first because the other tables refer to them.
LOAD='
restore="pg_restore --no-owner --no-acl"
run() { psql "$DB_URL" -v ON_ERROR_STOP=1 -qAt >/dev/null; }
$restore --section=pre-data  -f - "$FILE" | run
$restore --section=post-data -f - "$FILE" | run
$restore -l "$FILE" | grep -E "TABLE DATA|SEQUENCE SET" > /tmp/all
{ grep " public users " /tmp/all; grep " public matches " /tmp/all; grep -vE " public (users|matches) " /tmp/all; } > /tmp/list
cat > /tmp/batch.awk <<"AWK"
copying && $0 == "\\." { copying = 0; print; next }
copying { print; if (++rows % 50000 == 0) { print "\\."; print header }; next }
/^COPY / { copying = 1; rows = 0; header = $0 }
{ print }
AWK
$restore --data-only -L /tmp/list -f - "$FILE" | awk -f /tmp/batch.awk | run
'

restore_and_verify() { # file
  PGOPTIONS='-c statement_timeout=0 -c backend_flush_after=256kB'
  tables=$(client 'psql "$DB_URL" -qAt -c "select count(*) from pg_tables where schemaname = '"'public'"'"')
  [ "$tables" = 0 ] || { echo "STOP: the target database is not empty ($tables tables). Nothing was changed."; exit 1; }
  client "set -o pipefail; FILE=/backups/$(basename "$1"); $LOAD"
  client 'psql "$DB_URL" -qc analyze'
  restored="$1.restored.$$"
  fingerprint > "$restored"
  if diff "$1.fingerprint" "$restored"; then
    rm "$restored"
    echo "VERIFIED: every table is identical to the backup."
    cat "$1.fingerprint" | awk '{print "  " $1 ": " $2 " rows"}'
  else
    rm -f "$restored"
    echo "FAILED: the databases differ (see above). Do not use the new one."
    exit 1
  fi
}

case "${1:-}" in
  backup)
    : "${DB_URL:?set DB_URL to the external URL of the old database}"
    mkdir -p backups && chmod 700 backups
    file="backups/krikbuzz-$(date +%Y%m%d-%H%M%S).dump"
    before=$(fingerprint)
    client "pg_dump --no-owner --no-acl -Fc -f /backups/$(basename "$file") \"\$DB_URL\""
    after=$(fingerprint)
    [ "$before" = "$after" ] || { rm -f "$file"; echo "STOP: the data changed during the backup. Suspend the app first."; exit 1; }
    printf '%s\n' "$after" > "$file.fingerprint"
    echo "Backup: $file ($(du -h "$file" | cut -f1 | tr -d ' '))"
    ;;
  check)
    file="${2:?give the backup file}"
    name="krikbuzz-check-$$"
    trap 'docker rm -f -v "$name" >/dev/null 2>&1; docker network rm "$name" >/dev/null 2>&1' EXIT
    docker network create "$name" >/dev/null
    # The same memory as the free plan, so a problem shows up here and not on the day.
    docker run -d --name "$name" --network "$name" --memory 256m --memory-swap 256m -e POSTGRES_PASSWORD=check "$IMAGE" \
      -c shared_buffers="${CHECK_BUFFERS:-64MB}" >/dev/null
    tries=0
    until docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do
      tries=$((tries + 1)); [ "$tries" -lt 60 ] || { echo "STOP: the local database did not start."; exit 1; }
      sleep 1
    done
    NETWORK="$name"
    DB_URL="postgresql://postgres:check@$name:5432/postgres"
    export DB_URL
    restore_and_verify "$file"
    ;;
  restore)
    : "${DB_URL:?set DB_URL to the external URL of the new database}"
    restore_and_verify "${2:?give the backup file}"
    ;;
  *)
    sed -n '2,12p' "$0"
    exit 1
    ;;
esac
