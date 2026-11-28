#!/bin/sh
# =============================================================================
#  install-cron.sh — backup harian + perbarui sertifikat (M4.3)
# -----------------------------------------------------------------------------
#  Dipasang sekali di VPS:  /srv/monitoring-kopi/scripts/install-cron.sh
#  Idempoten: menjalankan ulang hanya mengganti blok milik proyek ini.
#
#  Jadwal (waktu server UTC; VPS memakai Etc/UTC):
#    02:30 WIB  = 19:30 UTC  -> backup DB
#    03:00 WIB  = 20:00 UTC  -> periksa perbaruan sertifikat
#
#  Log: /var/log/kopi-backup.log dan /var/log/kopi-cert.log
# =============================================================================
set -eu

COMPOSE_DIR="${COMPOSE_DIR:-/srv/monitoring-kopi}"
MARK="# >>> monitoring-kopi cron >>>"
END="# <<< monitoring-kopi cron <<<"

touch /var/log/kopi-backup.log /var/log/kopi-cert.log
chmod 600 /var/log/kopi-backup.log /var/log/kopi-cert.log

TMP="$(mktemp)"
# Buang blok lama bila ada, sisakan cron milik pengguna lain.
if crontab -l >/dev/null 2>&1; then
  crontab -l | sed "/^$MARK\$/,/^$END\$/d" > "$TMP"
else
  : > "$TMP"
fi

cat >> "$TMP" <<EOF
$MARK
30 19 * * * COMPOSE_DIR=$COMPOSE_DIR $COMPOSE_DIR/scripts/backup-db.sh >> /var/log/kopi-backup.log 2>&1
0 20 * * * COMPOSE_DIR=$COMPOSE_DIR $COMPOSE_DIR/scripts/deploy-cert.sh >> /var/log/kopi-cert.log 2>&1
$END
EOF

crontab "$TMP"
rm -f "$TMP"
echo "cron terpasang:"
crontab -l | sed -n "/^$MARK\$/,/^$END\$/p"
