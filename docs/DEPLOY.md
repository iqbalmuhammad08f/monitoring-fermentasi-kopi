# DEPLOY — VPS produksi

Panduan operasional untuk `https://fermenter-kopi.iqbalaja.my.id`. Ditulis dari hasil deploy
28 Nov 2026 (M4.3), bukan dari rencana. Semua perintah dijalankan **di VPS**
sebagai `root` kecuali ditulis lain.

| Hal | Nilai |
|---|---|
| VPS | `104.234.177.60`, Ubuntu 24.04.3, 4 vCPU, RAM 5,8 GB, disk 60 GB |
| Domain | `fermenter-kopi.iqbalaja.my.id` (dashboard), `mqtt.iqbalaja.my.id` (broker) |
| Direktori | `/srv/monitoring-kopi` (repo) — `.env` di sini |
| Port publik | `22/tcp`, `80/tcp`, `443/tcp`, `8883/tcp` (ufw) |
| Port internal | `1883` (MQTT plaintext, hanya jaringan Docker), `3000`, `5432`, `8080` (bind `127.0.0.1` atau tanpa publish) |
| Sertifikat | Let's Encrypt, satu cert untuk 3 nama, berlaku sampai 26 Feb 2027 |
| Backup | `/srv/monitoring-kopi/backup`, harian 02:30 WIB, retensi 7 hari |

---

## 1. Arsitektur produksi

```mermaid
flowchart LR
    subgraph Internet
        ALAT["ESP32<br/>TLS 8883"]
        BR["Browser<br/>HTTPS + Basic Auth"]
    end

    subgraph VPS["VPS 104.234.177.60"]
        CADDY["Caddy :80/:443<br/>TLS + Basic Auth"]
        WEB["Nginx web:80<br/>SPA + proxy /api /ws"]
        API["NestJS api:3000"]
        PG[("PostgreSQL 16")]
        MQ["Mosquitto :8883 TLS<br/>:1883 internal"]
    end

    ALAT -->|"mqtt.iqbalaja.my.id:8883"| MQ
    MQ --> API
    API --> PG
    BR --> CADDY --> WEB --> API
```

Kenapa begini:

- **Caddy di depan, Nginx di belakang.** Nginx (`web`) sudah memegang aturan
  SPA fallback, cache aset, timeout ACK 90 s, dan header WebSocket sejak M3.
  Mengulang aturan itu di Caddy berarti dua tempat yang bisa berbeda pendapat.
  Caddy hanya menangani TLS, Basic Auth, dan tantangan ACME certbot.
- **Satu origin, tanpa CORS.** Dashboard, `/api`, dan `/ws` berada di
  `https://fermenter-kopi.iqbalaja.my.id`. Domain lama (`iqbalaja.my.id`,
  `www`) sengaja tidak lagi dilayani; DNS-nya menunjuk parking hosting.
- **1883 tidak pernah dipublikasikan.** Di `docker-compose.prod.yml`,
  `mosquitto.ports` di-*override* menjadi `8883:8883` saja. Backend dan
  healthcheck tetap memakai `mosquitto:1883` lewat jaringan Docker.
- **Postgres & API tanpa `ports:`.** Tidak ada jalur dari internet. `web`
  hanya bind `127.0.0.1:8080` supaya bisa diuji lewat SSH tunnel tanpa
  membuka port tambahan.
- **Passwd MQTT di volume data.** `MOSQUITTO_PASSWD_FILE=/mosquitto/data/passwd`
  agar user device tidak hilang saat container dibuat ulang. File di
  `/mosquitto/config` akan hilang bersama container karena bind mount
  read-only.

---

## 2. Berkas yang dipakai

| Berkas | Fungsi |
|---|---|
| `docker-compose.yml` | definisi dasar (dev + produksi) |
| `docker-compose.prod.yml` | override produksi: port, TLS, Caddy, log rotation |
| `infra/mosquitto/prod/conf.d/tls.conf` | listener 8883, `password_file` volume data |
| `infra/caddy/Caddyfile` | HTTPS, Basic Auth, ACME webroot untuk dashboard & `mqtt.*` |
| `scripts/backup-db.sh` | `pg_dump` + gzip + rotasi 7 hari |
| `scripts/deploy-cert.sh` | terbitkan/perbarui cert, salin ke `certs/`, SIGHUP broker |
| `scripts/install-cert-hook.sh` | pasang `deploy-hook` certbot (lihat §7) |
| `scripts/install-cron.sh` | pasang dua cron (backup, cert) secara idempoten |

Perintah panjangnya selalu sama:

```sh
cd /srv/monitoring-kopi
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile app up -d --build
```

---

## 3. Deploy dari laptop (git)

Repo tidak punya remote publik, jadi VPS memakai **bare repo + hook** di
`/srv/monitoring-kopi/.deploy/repo.git` (disembunyikan di subdirektori agar
tidak bercampur dengan file aplikasi). Laptop menambahkan remote `vps`;
`git push` langsung membangun ulang stack.

Sekali saja (sudah dilakukan):

```sh
# di VPS
mkdir -p /srv/monitoring-kopi/.deploy
git init --bare /srv/monitoring-kopi/.deploy/repo.git
git --git-dir=/srv/monitoring-kopi/.deploy/repo.git symbolic-ref HEAD refs/heads/main
cat > /srv/monitoring-kopi/.deploy/repo.git/hooks/post-receive <<'EOF'
#!/bin/sh
set -e
cd /srv/monitoring-kopi
git --git-dir=/srv/monitoring-kopi/.deploy/repo.git --work-tree=/srv/monitoring-kopi checkout -f
chmod +x scripts/*.sh infra/mosquitto/docker-entrypoint.sh
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile app up -d --build
EOF
chmod +x /srv/monitoring-kopi/.deploy/repo.git/hooks/post-receive

# di laptop (branch lokal `master` dipetakan ke `main` di VPS)
git remote add vps ssh://root@104.234.177.60/srv/monitoring-kopi/.deploy/repo.git
```

Sehari-hari:

```sh
git push vps master:main
```

Cabang default VPS adalah `main`, sedangkan repo lokal memakai `master`; memetakan
eksplisit lebih jelas daripada mengubah nama cabang lokal di tengah milestone.

`checkout -f` **tidak** menghapus file yang tidak dilacak, jadi `.env`,
`certs/`, dan `backup/` aman. Jangan pernah `git clean -x` di direktori itu.

---

## 4. Pertama kali / dari nol

```sh
# 1. Firewall — pastikan 22 DULU, baru enable.
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 8883/tcp
ufw enable

# 2. Docker
apt-get update && apt-get install -y docker.io docker-compose-v2 certbot
systemctl enable --now docker

# 3. Repo + .env
# (repo di VPS sudah ada; lihat §3 untuk remote push)
cp .env.example .env && chmod 600 .env
# isi: POSTGRES_PASSWORD, MQTT_PASSWORD, MQTT_DEVICE_PASSWORD (openssl rand -hex 24),
#      CORS_ORIGIN, SITE_DOMAIN, WWW_DOMAIN, MQTT_DOMAIN, ACME_EMAIL,
#      BASIC_AUTH_USER, BASIC_AUTH_HASH (caddy hash-password --plaintext '...')

# 4. Sertifikat (Caddy harus hidup lebih dulu agar port 80 dipakai webroot)
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile app up -d
./scripts/deploy-cert.sh

# 5. Cron + deploy-hook sertifikat
./scripts/install-cron.sh
./scripts/install-cert-hook.sh
```

Urutan 4 penting: `deploy-cert.sh` memakai **webroot** `/srv/acme` yang
disajikan Caddy untuk `mqtt.iqbalaja.my.id`. `certbot --standalone` akan gagal
karena Caddy sudah memegang port 80.

---

## 5. Variabel `.env` produksi

| Variabel | Contoh | Catatan |
|---|---|---|
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` | jangan pakai `change-me` |
| `MQTT_PASSWORD` | `openssl rand -hex 24` | user backend `kopi-api` |
| `MQTT_DEVICE_PASSWORD` | `openssl rand -hex 24` | **harus sama** dengan `config.h` alat |
| `CORS_ORIGIN` | `https://fermenter-kopi.iqbalaja.my.id` | tidak dipakai saat satu origin, tetap diisi |
| `SITE_DOMAIN` | `fermenter-kopi.iqbalaja.my.id` | Caddy |
| `MQTT_DOMAIN` | `mqtt.iqbalaja.my.id` | Caddy (hanya ACME) + SAN Mosquitto |
| `ACME_EMAIL` | email aktif | notifikasi kedaluwarsa |
| `BASIC_AUTH_USER` | `admin` | |
| `BASIC_AUTH_HASH` | keluaran `caddy hash-password` | **kutip** di `.env` (mengandung `$`) |
| `MOSQUITTO_CERTS_DIR` | `/srv/monitoring-kopi/certs` | |
| `ACME_WEBROOT` | `/srv/acme` | |

`.env` **tidak pernah** di-commit (`.gitignore`). Kredensial Basic Auth
disimpan di `/root/.kopi-basic-auth` (mode 600) agar bisa dibagikan ke pemilik
demo tanpa membacanya dari hash.

> `BASIC_AUTH_HASH` wajib dikutip: Compose memperlakukan `$` sebagai interpolasi
> sehingga hash bcrypt `$2a$14$...` akan terpotong jadi string kosong.

---

## 6. Backup & retensi

```sh
./scripts/backup-db.sh            # manual
crontab -l                        # 30 19 * * * (02:30 WIB)
ls -lh backup/
```

Isi skrip: `pg_dump --no-owner --no-acl` → `gzip -9` → verifikasi
`gzip -t` + header `PostgreSQL database dump` → hapus file > 7 hari. File
sementara `.tmp` hanya di-`mv` setelah selesai, jadi dump terpotong tidak
pernah dianggap sah.

**Restore** (hati-hati: menimpa database):

```sh
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop api
gunzip -c backup/kopi-YYYYMMDDTHHMMSSZ.sql.gz \
  | docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T postgres \
      psql -U kopi -d kopi
docker compose -f docker-compose.yml -f docker-compose.prod.yml start api
```

Backup berada **di luar** volume container: `docker compose down -v` tidak
menghapusnya.

---

## 7. Sertifikat: cara memperbarui

Satu sertifikat mencakup `fermenter-kopi.iqbalaja.my.id` dan
`mqtt.iqbalaja.my.id` (SAN). Lineage certbot tetap bernama `iqbalaja.my.id`
karena riwayat cert-nya ada di sana — `CERT_NAME` sengaja dipisah dari
`SITE_DOMAIN` di `scripts/deploy-cert.sh`.

- `certbot.timer` (systemd) memeriksa dua kali sehari.
- **`deploy-hook`** di `/etc/letsencrypt/renewal-hooks/deploy/kopi-mosquitto.sh`
  menjalankan `scripts/deploy-cert.sh --skip-certbot` → menyalin cert ke
  `certs/` dan mengirim `SIGHUP` ke Mosquitto (klien tidak terputus).
  Dipasang oleh `scripts/install-cert-hook.sh`.

  > **Jangan memakai `renew_hook` di file renewal.** `certbot certonly` (yang
  > dipakai untuk menerbitkan ulang saat SAN berubah) **menghapus** baris itu
  > tanpa peringatan. Terbukti 29 Nov 2026: setelah pindah domain, hook hilang
  > dan cert Mosquitto tidak akan pernah diperbarui lagi — alat baru gagal
  > connect ±90 hari kemudian, tanpa error di server. `renewal-hooks/deploy/`
  > tidak disentuh `certonly`, jadi lokasi itu yang benar.
- Caddy memakai penyimpanannya sendiri (`caddy_data`) dan memperbarui otomatis;
  tidak perlu tindakan.

Manual:

```sh
./scripts/deploy-cert.sh --force      # terbitkan ulang + pasang
openssl s_client -connect 127.0.0.1:8883 -servername mqtt.iqbalaja.my.id </dev/null 2>/dev/null \
  | openssl x509 -noout -dates
```

Bila `deploy-cert.sh` gagal karena tantangan HTTP-01:

1. `curl -v http://mqtt.iqbalaja.my.id/.well-known/acme-challenge/uji`
   harus 200 (bukan 404). Kalau 404, Caddy tidak memuat block `http://{$MQTT_DOMAIN}`.
2. Pastikan `/srv/acme` ter-mount read-only di container Caddy.
3. Cek `docker logs kopi-caddy` dan `/var/log/letsencrypt/letsencrypt.log`.

Mosquitto membaca file cert dari `/mosquitto/certs` (bind mount
`MOSQUITTO_CERTS_DIR`). Izin file: `fullchain.pem`/`chain.pem` 644,
`privkey.pem` 640, group `1883` (uid mosquitto di image).

---

## 8. Operasional harian

| Kebutuhan | Perintah |
|---|---|
| Status | `docker compose -f docker-compose.yml -f docker-compose.prod.yml ps` |
| Log API | `docker logs -f --tail 100 kopi-api` |
| Log broker | `docker logs -f --tail 100 kopi-mosquitto` |
| Kesehatan | `curl -s localhost:8080/api/health` (lewat `docker exec`) |
| Uji TLS broker | lihat §9 |
| Restart satu layanan | `docker compose ... up -d --force-recreate api` |
| Disk | `df -h /; du -sh /srv/monitoring-kopi/backup` |

**Jangan** `docker compose restart api` setelah build baru — pakai `up -d`,
karena `web` me-resolve alamat `api` saat start (SETUP §7.3).

---

## 9. Verifikasi produksi (bukti CHECKPOINT 1)

```sh
# 1. Port dari luar (laptop)
for p in 22 80 443 1883 3000 5432 8080 8883; do
  timeout 5 bash -c "</dev/tcp/104.234.177.60/$p" 2>/dev/null && echo "$p OPEN" || echo "$p tertutup"
done
# harapan: 22, 80, 443, 8883 OPEN; sisanya tertutup

# 2. TLS broker dengan CA publik
podman run --rm docker.io/library/eclipse-mosquitto:2 sh -c \
  "mosquitto_pub --cafile /etc/ssl/certs/ca-certificates.crt \
   -h mqtt.iqbalaja.my.id -p 8883 -u fermenter-01 -P '<password>' \
   -t kopi/v1/fermenter-01/telemetry -q 1 -m '{}'"

# 3. HTTPS + Basic Auth
curl -s -o /dev/null -w '%{http_code}\n' https://fermenter-kopi.iqbalaja.my.id/        # 401
curl -s -u admin:<pass> https://fermenter-kopi.iqbalaja.my.id/api/health | head -c 200  # 200

# 4. Setelah reboot
reboot; # tunggu ~40 s
ssh kopi-vps 'docker ps --format "{{.Names}} {{.Status}}"'
```

---

## 10. Larangan

- **Jangan** menjalankan `npm run seed:demo` di produksi. Data sintetis pernah
  bercampur dengan data alat dan 8.640 baris harus dihapus manual.
  Device dibuat otomatis saat telemetry pertama; nama/lokasi diisi lewat SQL
  bila perlu.
- **Jangan** menambahkan `ports: 1883` di compose produksi.
- **Jangan** membuka `5432`/`3000` ke internet.
- **Jangan** `git clean -x` di `/srv/monitoring-kopi` (menghapus `.env`).
- **Jangan** memakai `certbot --standalone` selama Caddy hidup.
