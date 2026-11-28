#!/bin/sh
# =============================================================================
#  deploy-cert.sh — pasang & perbarui sertifikat Let's Encrypt di VPS (M4.3)
# -----------------------------------------------------------------------------
#  Tiga nama dalam SATU sertifikat:
#    iqbalaja.my.id, www.iqbalaja.my.id (HTTPS dashboard, dipakai Caddy)
#    mqtt.iqbalaja.my.id               (TLS broker, dipakai Mosquitto 8883)
#
#  Kenapa satu sertifikat: satu permintaan, satu tanggal kedaluwarsa, satu
#  langkah pembaruan. Caddy memakai cert-nya sendiri (disimpan di volume
#  caddy_data) dan memperbarui otomatis; skrip ini mengurus salinan untuk
#  Mosquitto.
#
#  Webroot dipakai, BUKAN --standalone: Caddy memegang port 80. Block
#  `http://mqtt.iqbalaja.my.id` di Caddyfile menyajikan
#  /.well-known/acme-challenge/ dari /srv/acme, sehingga tantangan HTTP-01 bisa
#  lewat tanpa menghentikan Caddy.
#
#  Pemakaian di VPS:
#    /srv/monitoring-kopi/scripts/deploy-cert.sh          # terbitkan/perbarui
#    /srv/monitoring-kopi/scripts/deploy-cert.sh --force  # paksa perbarui
#
#  Dipasang di cron oleh scripts/install-cron.sh (dua kali sehari, certbot
#  hanya benar-benar memperbarui bila < 30 hari).
# =============================================================================
set -eu

COMPOSE_DIR="${COMPOSE_DIR:-/srv/monitoring-kopi}"
CERT_DIR="${CERT_DIR:-$COMPOSE_DIR/certs}"
WEBROOT="${WEBROOT:-/srv/acme}"
DOMAIN="${SITE_DOMAIN:-iqbalaja.my.id}"
EMAIL="${ACME_EMAIL:-iqbalnurhakimy83@gmail.com}"
LIVE="/etc/letsencrypt/live/$DOMAIN"

FORCE=""
SKIP_CERTBOT=""
for arg in "$@"; do
  case "$arg" in
    --force) FORCE="--force-renewal" ;;
    # Dipakai sebagai `renew_hook` certbot.timer: certbot sudah memperbarui
    # /etc/letsencrypt, skrip hanya perlu menyalin + memuat ulang broker.
    --skip-certbot) SKIP_CERTBOT="1" ;;
  esac
done

mkdir -p "$WEBROOT/.well-known/acme-challenge"
mkdir -p "$CERT_DIR"

if [ -z "$SKIP_CERTBOT" ]; then
  certbot certonly --webroot -w "$WEBROOT" \
    --non-interactive --agree-tos --email "$EMAIL" $FORCE \
    -d "$DOMAIN" -d "www.$DOMAIN" -d "mqtt.$DOMAIN"
fi

# Mosquitto berjalan sebagai uid/gid 1883; file harus terbaca olehnya.
install -m 644 "$LIVE/fullchain.pem" "$CERT_DIR/fullchain.pem"
install -m 644 "$LIVE/chain.pem" "$CERT_DIR/chain.pem"
install -m 640 "$LIVE/privkey.pem" "$CERT_DIR/privkey.pem"
chgrp 1883 "$CERT_DIR/fullchain.pem" "$CERT_DIR/chain.pem" "$CERT_DIR/privkey.pem"

# Muat ulang cert tanpa memutus klien yang sedang terhubung.
docker compose -f "$COMPOSE_DIR/docker-compose.yml" \
  -f "$COMPOSE_DIR/docker-compose.prod.yml" \
  exec -T mosquitto sh -c 'kill -HUP "$(pidof mosquitto)"' 2>/dev/null \
  || docker compose -f "$COMPOSE_DIR/docker-compose.yml" \
       -f "$COMPOSE_DIR/docker-compose.prod.yml" restart mosquitto

echo "[cert] ok: $LIVE -> $CERT_DIR (berlaku sampai $(openssl x509 -in "$CERT_DIR/fullchain.pem" -noout -enddate | cut -d= -f2))"
