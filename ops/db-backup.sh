#!/bin/bash
# Dump the catalog database to S3. Runs nightly from the systemd timer set up by ops/install.sh.
set -euo pipefail

S3=s3://crescent-react-hosting/temp/nightly
KEEP=14

n=$(docker exec postgis-eq psql -U postgres -d gis -Atc "select count(*) from earthquake.events" 2>/dev/null || echo 0)
# An empty database must never rotate good dumps out.
if [ "${n:-0}" -eq 0 ]; then echo "database is empty, not backing up"; exit 1; fi

f=gis_$(date -u +%Y%m%d).dump
docker exec postgis-eq pg_dump -U postgres -d gis -Fc > "/tmp/$f"
aws s3 cp "/tmp/$f" "$S3/$f" --no-progress
rm -f "/tmp/$f"

aws s3 ls "$S3/" | awk -v today="$(date -u +%Y%m%d)" '$4 ~ /^gis_[0-9]{8}\.dump$/ && substr($4, 5, 8) <= today {print $4}' | sort | head -n -"$KEEP" |
    while read -r old; do aws s3 rm "$S3/$old"; done
echo "backed up $n events to $S3/$f"
