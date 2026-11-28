#!/bin/sh
# =============================================================================
#  Backup harian PostgreSQL (M4.3)
# -----------------------------------------------------------------------------
#  Di VPS: dipasang di /srv/monitoring-kopi/scripts/ dan dijalankan cron
#  setiap 02:30 WIB (19:30 UTC). Lihat docs/DEPLOY.md §6.
#
#  Kenapa lewat `docker compose exec` dan bukan volume:
#    - pg_dump menghasilkan file SQL konsisten tanpa menghentikan database;
#    - hasilnya disimpan di /srv/monitoring-kopi/backup, DI LUAR volume
#      container, sehingga `docker compose down -v` tidak menghapus backup.
#
#  Retensi: 7 hari (file lebih tua dari 7 hari dihapus). PRD §14 minta
#  backup harian; retensi 7 hari dipilih agar disk VPS 50 GB tidak penuh
#  (dump ~10 s record/hari berukuran kecil, tetapi tetap dibatasi).
#
#  Pemakaian:
#    ./scripts/backup-db.sh              # backup + rotasi
#    BACKUP_KEEP_DAYS=14 ./scripts/backup-db.sh
#  Exit code != 0 bila pg_dump gagal, supaya cron mengirim email/syslog.
# =============================================================================
set -eu

COMPOSE_DIR="${COMPOSE_DIR:-/srv/monitoring-kopi}"
BACKUP_DIR="${BACKUP_DIR:-/srv/monitoring-kopi/backup}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-7}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/kopi-$STAMP.sql.gz"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

cd "$COMPOSE_DIR"

# -T: jangan alokasikan TTY (wajib saat dipanggil dari cron).
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U "${POSTGRES_USER:-kopi}" -d "${POSTGRES_DB:-kopi}" --no-owner --no-acl \
  | gzip -9 > "$OUT.tmp"

# Ganti nama hanya bila selesai, jadi file .tmp yang terpotong tidak pernah
# dianggap backup sah.
mv "$OUT.tmp" "$OUT"
chmod 600 "$OUT"

# Verifikasi cepat: gzip harus utuh dan berisi header dump PostgreSQL.
gzip -t "$OUT"
gzip -dc "$OUT" | head -3 | grep -q "PostgreSQL database dump" \
  || { echo "backup tidak valid: $OUT" >&2; exit 1; }

find "$BACKUP_DIR" -name 'kopi-*.sql.gz' -type f -mtime "+$KEEP_DAYS" -delete

echo "[backup] ok: $OUT ($(du -h "$OUT" | cut -f1)), retensi ${KEEP_DAYS} hari"
