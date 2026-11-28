#!/bin/sh
# =============================================================================
#  Entrypoint Mosquitto — membuat password_file bila belum ada (M2.5).
# -----------------------------------------------------------------------------
#  `allow_anonymous false` membuat broker menolak SEMUA klien tanpa kredensial,
#  termasuk healthcheck. Agar fresh clone tetap bisa `docker compose up -d`
#  tanpa langkah manual yang mudah terlewat, file passwd dibuat sekali dari
#  environment bila belum ada.
#
#  File yang SUDAH ada TIDAK pernah ditimpa: user tambahan yang dibuat lewat
#  `tools/mqtt-add-user.sh` tetap aman setelah restart.
# =============================================================================
set -eu

CONFIG_DIR="${MOSQUITTO_CONFIG_DIR:-/mosquitto/config}"
# Produksi menaruh passwd di volume data (/mosquitto/data) supaya user device
# tidak hilang saat container dibuat ulang. Dev memakai lokasi lama.
PASSWD_FILE="${MOSQUITTO_PASSWD_FILE:-$CONFIG_DIR/passwd}"
ACL_FILE="$CONFIG_DIR/acl"
mkdir -p "$(dirname "$PASSWD_FILE")"

if [ ! -f "$PASSWD_FILE" ]; then
  : "${MQTT_API_PASSWORD:?MQTT_API_PASSWORD wajib diisi untuk membuat passwd pertama kali}"

  echo "[entrypoint] passwd belum ada, membuat dari environment..." >&2
  mosquitto_passwd -b -c "$PASSWD_FILE" "${MQTT_API_USER:-kopi-api}" "$MQTT_API_PASSWORD"

  if [ -n "${MQTT_DEVICE_ID:-}" ] && [ -n "${MQTT_DEVICE_PASSWORD:-}" ]; then
    mosquitto_passwd -b "$PASSWD_FILE" "$MQTT_DEVICE_ID" "$MQTT_DEVICE_PASSWORD"
    echo "[entrypoint] user device '${MQTT_DEVICE_ID}' ditambahkan" >&2
  else
    echo "[entrypoint] MQTT_DEVICE_ID/MQTT_DEVICE_PASSWORD kosong: belum ada user device" >&2
  fi

  # Mosquitto menolak file yang bisa dibaca semua user.
  chown mosquitto:mosquitto "$PASSWD_FILE"
  chmod 0600 "$PASSWD_FILE"
fi

if [ ! -f "$ACL_FILE" ]; then
  echo "[entrypoint] FATAL: $ACL_FILE tidak ada. ACL wajib agar device terisolasi." >&2
  exit 1
fi

echo "[entrypoint] user terdaftar:" >&2
cut -d: -f1 "$PASSWD_FILE" | sed 's/^/[entrypoint]   - /' >&2

exec "$@"
