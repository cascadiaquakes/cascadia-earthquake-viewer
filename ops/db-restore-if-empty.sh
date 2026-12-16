#!/bin/bash
# A new instance starts with an empty database. Restore the newest dump from S3, then restart the services that read it.
# Does nothing when the database already has events. DB can be overridden to test against a scratch database.
# Trust: the dump is restored as the database superuser, so it is only as trustworthy as write access to the
# bucket prefix. That is this instance's role plus any admin principal in the account, the deploy role included.
# Those principals can already run commands on this instance, so the dump grants them nothing new.
set -euo pipefail

S3=s3://crescent-react-hosting/temp
DB=${DB:-gis}
count() { docker exec postgis-eq psql -U postgres -d "$DB" -Atc "select count(*) from earthquake.events" 2>/dev/null || echo 0; }

for _ in $(seq 1 30); do docker exec postgis-eq pg_isready -U postgres -q && break; sleep 5; done
if [ "$(count)" -gt 0 ]; then echo "database $DB has data, nothing to restore"; exit 0; fi

key=$(aws s3 ls "$S3/nightly/" | awk -v today="$(date -u +%Y%m%d)" '$4 ~ /^gis_[0-9]{8}\.dump$/ && substr($4, 5, 8) <= today {print $4}' | sort | tail -1)
# Fallback is the last manual dump, from before the nightly job existed.
if [ -n "$key" ]; then src="$S3/nightly/$key"; else src="$S3/gis_FINAL_jun11_2026.dump"; fi

echo "restoring $DB from $src"
aws s3 cp "$src" /tmp/restore.dump --no-progress
docker exec -i postgis-eq pg_restore -U postgres -d "$DB" --clean --if-exists --no-owner < /tmp/restore.dump ||
    echo "pg_restore reported warnings, checking the result"
rm -f /tmp/restore.dump

n=$(count)
if [ "$n" -eq 0 ]; then echo "restore failed, $DB is still empty"; exit 1; fi
echo "restored $n events into $DB"
if [ "$DB" = gis ]; then
    cd "$(dirname "$0")/.."
    /usr/local/bin/docker-compose -f docker-compose.prod.yml restart api-eq martin-eq
fi
