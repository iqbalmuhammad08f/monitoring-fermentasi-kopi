#!/usr/bin/env sh
# Tambah/ubah user MQTT di dalam container broker (M2.5).
#
# Pemakaian:
#   tools/mqtt-add-user.sh <username> [password]
#
# Bila password tidak diberikan, script membuat password acak dan mencetaknya
# SEKALI. Untuk user device, username HARUS sama dengan device_id di firmware
# karena ACL memakai pola `kopi/v1/%u/#`.
#
# Contoh menambah device kedua:
#   tools/mqtt-add-user.sh fermenter-02
#
# Setelah menambah user, tidak perlu restart broker: Mosquitto membaca ulang
# password_file saat ada koneksi baru (SIGHUP juga bisa dipakai).
set -eu

if [ $# -lt 1 ]; then
  echo "Pemakaian: $0 <username> [password]" >&2
  exit 1
fi

USERNAME="$1"
if [ $# -ge 2 ]; then
  PASSWORD="$2"
else
  PASSWORD="$(openssl rand -hex 24)"
fi

if [ -z "$USERNAME" ]; then
  echo "Username tidak boleh kosong" >&2
  exit 1
fi

docker compose exec -T mosquitto mosquitto_passwd -b /mosquitto/config/passwd "$USERNAME" "$PASSWORD"

echo "User '$USERNAME' ditambahkan/diperbarui."
if [ $# -lt 2 ]; then
  echo "Password (simpan sekarang, tidak ditampilkan lagi): $PASSWORD"
fi

echo
echo "Untuk device: isi MQTT_USERNAME/MQTT_PASSWORD di firmware/monitoring-kopi/config.h"
echo "lalu reflash. Untuk backend: isi MQTT_USERNAME/MQTT_PASSWORD di .env lalu restart api."
