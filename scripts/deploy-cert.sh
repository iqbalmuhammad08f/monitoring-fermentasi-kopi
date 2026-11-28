#!/bin/sh
# =============================================================================
#  deploy-cert.sh — pasang & perbarui sertifikat Let's Encrypt di VPS (M4.3)
# -----------------------------------------------------------------------------
#  Dua nama dalam SATU sertifikat:
#    fermenter-kopi.iqbalaja.my.id   (HTTPS dashboard, dipakai Caddy)
#    mqtt.iqbalaja.my.id             (TLS broker, dipakai Mosquitto 8883)
#
#  `mqtt.iqbalaja.my.id` WAJIB tetap ada di daftar SAN. Skrip ini menyalin
#  sertifikat yang sama ke Mosquitto; bila SAN-nya hilang, firmware alat akan
#  menolak handshake (`Certificate verification failed`) dan alat langsung
#  putus. Broker 8883 dan dashboard berbagi satu sertifikat supaya hanya ada
#  satu tanggal kedaluwarsa dan satu langkah pembaruan.
#
#  CERT_NAME != DOMAIN. Lineage certbot SENGAJA tetap `iqbalaja.my.id`
#  (riwayat cert-nya sudah ada di sana sejak deploy pertama). DOMAIN hanya
#  menentukan SAN dan direktori `live/` yang dibaca.
#
#  PENTING — kenapa penyalinan cert TIDAK memakai `renew_hook`:
#  `certbot certonly` MENGHAPUS isi/nilai `renew_hook` dari file renewal.
#  Terbukti 29 Nov 2026: setelah menerbitkan ulang dengan SAN baru,
#  /etc/letsencrypt/renewal/iqbalaja.my.id.conf kehilangan baris renew_hook
#  tanpa peringatan. Bila dibiarkan, certbot.timer akan memperbarui cert di
#  /etc/letsencrypt tetapi Mosquitto tetap memakai salinan LAMA sampai
#  kedaluwarsa — alat berhenti bisa connect, dan tidak ada error di server.
#
#  Solusinya `deploy-hook` di /etc/letsencrypt/renewal-hooks/deploy/, yang
#  dijalankan certbot setelah SETIAP pembaruan sukses dan tidak ikut terhapus
#  oleh certonly. scripts/install-cert-hook.sh memasangnya.
#
#  Webroot dipakai, BUKAN --standalone: Caddy memegang port 80. Caddyfile
#  menyajikan `/.well-known/acme-challenge/` untuk KEDUA hostname dari
#  /srv/acme, sehingga tantangan HTTP-01 lewat tanpa menghentikan Caddy.
#
#  --no-random-sleep-on-renew: certbot menunda 0-8 menit secara acak saat
#  renew. Untuk cron harian itu berarti job bisa menggantung berjam-jam
#  menumpuk; kita tidak butuh penyebaran beban karena hanya satu sertifikat.
#
#  Pemakaian di VPS:
#    /srv/monitoring-kopi/scripts/deploy-cert.sh          # terbitkan/perbarui
#    /srv/monitoring-kopi/scripts/deploy-cert.sh --force  # paksa perbarui
#
#  Dipasang di cron oleh scripts/install-cron.sh (sekali sehari; certbot hanya
#  benar-benar memperbarui bila < 30 hari).
# =============================================================================
set -eu

COMPOSE_DIR="${COMPOSE_DIR:-/srv/monitoring-kopi}"
CERT_DIR="${CERT_DIR:-$COMPOSE_DIR/certs}"
WEBROOT="${WEBROOT:-/srv/acme}"
# Nama lineage certbot — JANGAN diubah tanpa memindahkan renew_hook.
CERT_NAME="${CERT_NAME:-iqbalaja.my.id}"
# Hostname dashboard (SAN pertama).
DOMAIN="${SITE_DOMAIN:-fermenter-kopi.iqbalaja.my.id}"
# Hostname broker — wajib ada di SAN.
MQTT_DOMAIN="${MQTT_DOMAIN:-mqtt.iqbalaja.my.id}"
EMAIL="${ACME_EMAIL:-iqbalnurhakimy83@gmail.com}"
LIVE="/etc/letsencrypt/live/$CERT_NAME"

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
    --cert-name "$CERT_NAME" \
    --non-interactive --agree-tos --email "$EMAIL" \
    --no-random-sleep-on-renew $FORCE \
    -d "$DOMAIN" -d "$MQTT_DOMAIN"
fi

# Sanity check sebelum menyentuh broker: SAN harus memuat kedua hostname.
# Tanpa pemeriksaan ini, sertifikat yang kehilangan `mqtt.*` tetap disalin dan
# memutus alat tanpa pesan yang jelas di sisi server.
SAN="$(openssl x509 -in "$LIVE/fullchain.pem" -noout -ext subjectAltName | tr -d ' \n')"
for name in "$DOMAIN" "$MQTT_DOMAIN"; do
  case "$SAN" in
    *"DNS:$name"*) ;;
    *) echo "FATAL: SAN sertifikat tidak memuat DNS:$name" >&2
       echo "  SAN sekarang: $SAN" >&2
       exit 1 ;;
  esac
done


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
echo "[cert] SAN: $(openssl x509 -in "$CERT_DIR/fullchain.pem" -noout -ext subjectAltName | tail -1 | sed 's/^ *//')"
