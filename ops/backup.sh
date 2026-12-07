#!/bin/sh
set -eu
umask 077

destination=${1:-backups}
mkdir -p "$destination"
temporary=$(mktemp "$destination/.indieforth.XXXXXX")
trap 'rm -f "$temporary"' 0
trap 'exit 1' HUP INT TERM

docker compose exec -T app node src/backup.js > "$temporary"
test -s "$temporary"
snapshot="$destination/indieforth-$(date -u +%Y%m%dT%H%M%SZ)-${temporary##*.}.sqlite"
mv "$temporary" "$snapshot"
printf '%s\n' "$snapshot"
