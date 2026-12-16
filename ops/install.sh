#!/bin/bash
# Run once as root on the backend instance. User data runs it on a new instance.
# Sets up the nightly database dump and restores the database if it is empty.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"

cat > /etc/systemd/system/eq-db-backup.service <<EOF
[Unit]
Description=Dump the earthquake catalog database to S3

[Service]
Type=oneshot
ExecStart=/bin/bash $here/db-backup.sh
EOF

cat > /etc/systemd/system/eq-db-backup.timer <<EOF
[Unit]
Description=Nightly earthquake catalog database dump

[Timer]
OnCalendar=*-*-* 09:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now eq-db-backup.timer
bash "$here/db-restore-if-empty.sh"
