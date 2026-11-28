#!/bin/sh
# =============================================================================
#  install-cert-hook.sh — pasang deploy-hook certbot (M4.3, diperbaiki 29 Nov 2026)
# -----------------------------------------------------------------------------
#  Masalah yang diselesaikan:
#  `certbot certonly` (dipakai deploy-cert.sh untuk menerbitkan ulang) MENGHAPUS
#  `renew_hook` dari file /etc/letsencrypt/renewal/*.conf. Terbukti saat pindah
#  domain: setelah SAN berubah, hook hilang tanpa peringatan.
#
#  Bila hook hilang, certbot.timer tetap memperbarui
#  /etc/letsencrypt/live/<lineage>/fullchain.pem, tetapi
#  /srv/monitoring-kopi/certs/fullchain.pem (yang dibaca Mosquitto) TIDAK ikut.
#  Akibatnya, sekitar 90 hari kemudian sertifikat broker kedaluwarsa dan semua
#  alat gagal handshake — tanpa error apa pun di sisi server.
#
#  `renewal-hooks/deploy/` dipanggil certbot setelah setiap pembaruan sukses dan
#  tidak pernah disentuh oleh `certonly`, jadi ini tempat yang benar.
#
#  Idempoten: jalankan ulang kapan pun (mis. setelah rebuild VPS).
# =============================================================================
set -eu

COMPOSE_DIR="${COMPOSE_DIR:-/srv/monitoring-kopi}"
HOOK="/etc/letsencrypt/renewal-hooks/deploy/kopi-mosquitto.sh"

mkdir -p "$(dirname "$HOOK")"

cat > "$HOOK" <<EOF
#!/bin/sh
# Dipasang oleh $COMPOSE_DIR/scripts/install-cert-hook.sh — jangan diedit manual.
# Sinkronkan cert hasil renew ke direktori Mosquitto, lalu muat ulang broker
# tanpa memutus klien yang sedang terhubung (SIGHUP).
#
# Path absolut, BUKAN prefix assignment seperti
#   COMPOSE_DIR=/x exec "\$COMPOSE_DIR/scripts/..."
# karena ekspansi argumen terjadi SEBELUM assignment berlaku -> variabel kosong
# dan skrip gagal dengan "parameter not set" (bug nyata 29 Nov 2026).
set -eu
COMPOSE_DIR=$COMPOSE_DIR
export COMPOSE_DIR
exec "$COMPOSE_DIR/scripts/deploy-cert.sh" --skip-certbot
EOF

chmod +x "$HOOK"
echo "[hook] terpasang: $HOOK"
sed -n '1,10p' "$HOOK"
