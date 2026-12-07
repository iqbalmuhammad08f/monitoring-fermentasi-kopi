# SETUP — Panduan Instalasi & Menjalankan

Panduan ini menjelaskan cara menyiapkan lingkungan pengembangan dari nol sampai bisa menjalankan infrastruktur, firmware, dan (setelah M2/M3) backend serta frontend.

Semua perintah dijalankan dari **root repo**, kecuali disebutkan lain.

---

## 1. Prasyarat

| Tool | Versi yang dipakai | Cek | Catatan |
|---|---|---|---|
| Git | 2.40+ | `git --version` | Wajib |
| Node.js | 22 atau 24 LTS | `node --version` | Mesin ini: 24.22.3 |
| npm | 10+ | `npm --version` | Mesin ini: 11.19.1. Tiap app (`apps/api`, `apps/web`) punya `package.json` sendiri — **bukan** npm workspaces |
| Docker Engine + Compose v2 | 24+ | `docker compose version` | Atau Podman + podman-compose |
| Podman + podman-compose | 4+ / 1.6+ | `podman --version && podman-compose --version` | Mesin ini: Podman 6.2.0 + podman-compose 1.6.0 |
| Arduino CLI | 1.6+ | `arduino-cli version` | Mesin ini: 1.6.0 |
| Core ESP32 | 3.3.12 | `arduino-cli core list` | `esp32:esp32` |
| MQTT client | bebas | `mosquitto_sub -h` | **Tidak terpasang di mesin ini** — pakai `podman exec kopi-mosquitto mosquitto_sub`, atau MQTTX/MQTT Explorer |
| Browser | Chrome/Edge/Firefox terbaru | — | Untuk dashboard |

> **Docker vs Podman.** Di mesin ini perintah `docker` diteruskan ke Podman (`podman-compose`). Perintah di dokumen ini tetap memakai `docker compose` agar portabel. Jika muncul error aneh dari podman-compose, jalankan `podman-compose` langsung.

> **Client MQTT & `psql` tidak ada di host.** Mesin ini tidak punya paket `mosquitto` maupun `psql`. Gunakan versi di dalam container (lihat §4.3 dan §4.2). Ini bukan masalah; tidak perlu install tambahan.

### 0.1 Hasil verifikasi mesin ini (M0.3)

Diverifikasi 27 November 2026. Kolom ini menyatakan kondisi nyata, bukan target.

| Item | Hasil |
|---|---|
| `docker compose` | ✅ Podman 6.2.0 + podman-compose 1.6.0; `compose config` valid |
| PostgreSQL | ✅ `postgres:16-alpine`, healthy, PostgreSQL 16.16 |
| Mosquitto | ✅ `eclipse-mosquitto:2`, healthy |
| Uji pub/sub MQTT | ✅ pesan diterima subscriber |
| Node.js / npm | ✅ 24.22.3 / 11.19.1 |
| Arduino CLI | ✅ 1.6.0 |
| Core ESP32 | ✅ `esp32:esp32 3.3.12` |
| Library firmware | ✅ 8/8 terpasang |
| Compile sketch tes | ✅ 353.448 byte (26% flash), 28.444 byte RAM |
| Upload + serial | ✅ `/dev/ttyUSB0`, boot log lengkap |
| Board | ESP32-D0WD-V3 rev 3.1, 240 MHz, 4 MB flash, MAC `38:3E:51:D3:78:F8` |
| Grup user | ✅ user ada di `dialout` (akses `/dev/ttyUSB0` tanpa sudo) |

Board bisa berubah MAC/tipe bila alat diganti — perbarui tabel ini.

### 1.1 Install cepat (Fedora)

```bash
sudo dnf install -y git nodejs npm mosquitto
# Docker/Podman biasanya sudah tersedia; jika belum:
sudo dnf install -y podman podman-compose
```

### 1.2 Install Arduino CLI

```bash
# Jika belum ada
curl -fsSL https://raw.githubusercontent.com/arduino/arduino-cli/master/install.sh | sh
export PATH="$HOME/bin:$PATH"      # sesuaikan dengan lokasi hasil install
arduino-cli version
```

Pastikan `arduino-cli` ada di `PATH` permanen (tambahkan ke `~/.bashrc` atau `~/.zshrc`).

---

## 2. Clone & struktur

```bash
git clone <url-repo> monitoring-kopi
cd monitoring-kopi
```

Struktur yang relevan:

```text
apps/api/                 # backend NestJS (M2, M3 berjalan)
apps/web/                 # dashboard React + Vite (M3–M4)
firmware/monitoring-kopi/ # sketch + sketch.yaml + config.h.example
docs/                     # dokumentasi
infra/mosquitto/          # konfigurasi broker development
docker-compose.yml
.env.example
```

---

## 3. Environment

```bash
cp .env.example .env
```

Buka `.env` dan ganti minimal:

| Variabel | Wajib diganti | Keterangan |
|---|---|---|
| `POSTGRES_PASSWORD` | Ya | Dipakai container dan `DATABASE_URL` |
| `MQTT_PASSWORD` | Ya | Kredensial backend ke broker (dipakai M2) |
| `CORS_ORIGIN` | Sesuaikan | Origin frontend |
| `DATABASE_URL` | Ya, ikuti password | Dari host: host `localhost` |
| `VITE_API_BASE_URL` / `VITE_WS_URL` | Sesuaikan | Untuk frontend |

Aturan:

- `.env` **tidak boleh** di-commit. Sudah masuk `.gitignore`.
- Jangan menaruh secret di kode, dokumen, atau screenshot.
- Nilai numerik di `environment:` compose ditulis sebagai string (`"3000"`) agar kompatibel dengan podman-compose.
- **`POSTGRES_PASSWORD` harus sama** di `.env` dan di dalam `DATABASE_URL`, jika tidak backend gagal connect.
- Nilai yang mengandung spasi **wajib dikutip** (`DEVICE_NAME="Fermenter 01"`), jika tidak `. env` gagal.
- Ganti `POSTGRES_PASSWORD` pada volume yang **sudah pernah jalan** akan membuat login gagal. Untuk development, reset dengan `docker compose down -v` lalu `up -d`. Jangan lakukan ini setelah ada data.

#### Generate password acak

```bash
# tulis .env langsung dari .env.example dengan password acak
PG_PW=$(openssl rand -hex 24)
MQ_PW=$(openssl rand -hex 24)
sed -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$PG_PW|" \
    -e "s|^DATABASE_URL=.*|DATABASE_URL=postgresql://kopi:$PG_PW@localhost:5432/kopi?schema=public|" \
    -e "s|^MQTT_PASSWORD=.*|MQTT_PASSWORD=$MQ_PW|" \
    .env.example > .env
chmod 600 .env
```

---

## 4. Infrastruktur (PostgreSQL + Mosquitto)

### 4.1 Jalankan

```bash
docker compose up -d
docker compose ps
```

Yang berjalan secara default:

| Service | Image | Port host | Volume |
|---|---|---|---|
| `postgres` | `postgres:16-alpine` | 5432 | `postgres_data` |
| `mosquitto` | `eclipse-mosquitto:2` | 1883 | `mosquitto_data`, `mosquitto_log` |

Service `api` dan `web` memakai profile `app`, jadi tidak ikut jalan sampai M2/M3:

```bash
docker compose --profile app up -d --build
```

Catatan untuk Podman di Fedora (SELinux **Enforcing**):

- Image ditulis lengkap (`docker.io/library/postgres:16-alpine`) agar podman tidak meminta konfirmasi short-name registry. Tanpa ini muncul `short-name resolution enforced but cannot prompt without a TTY`.
- Mount file konfigurasi Mosquitto memakai opsi `:ro,z` agar bisa dibaca container. Tanpa `z` muncul `Unable to open config file '/mosquitto/config/mosquitto.conf'` lalu container restart berulang.


### 4.2 Verifikasi PostgreSQL

```bash
docker compose exec postgres psql -U kopi -d kopi -c 'select version();'
```

Jika `psql` tidak ada di host dan Anda ingin memakai password `.env` secara eksplisit:

```bash
set -a && . ./.env && set +a
podman exec -e PGPASSWORD="$POSTGRES_PASSWORD" kopi-postgres psql -U kopi -d kopi -c '\dt'
```

### 4.3 Verifikasi MQTT

Client `mosquitto_pub`/`mosquitto_sub` **tidak terpasang di host mesin ini**. Jalankan dari dalam container broker.

Terminal 1:

```bash
podman exec -it kopi-mosquitto mosquitto_sub -h 127.0.0.1 -p 1883 -t 'kopi/v1/#' -v
```

Terminal 2:

```bash
podman exec kopi-mosquitto mosquitto_pub -h 127.0.0.1 -p 1883 -t 'kopi/v1/fermenter-01/telemetry' -m '{"test":true}'
```

Pesan harus muncul di terminal 1.

Jika client terpasang di host, perintah standar juga bisa dipakai:

```bash
mosquitto_sub -h localhost -p 1883 -t 'kopi/v1/#' -v
mosquitto_pub -h localhost -p 1883 -t 'kopi/v1/fermenter-01/telemetry' -m '{"test":true}'
```

### 4.4 Perintah container

```bash
docker compose logs -f mosquitto     # log broker
docker compose logs -f postgres      # log database
docker compose restart mosquitto     # restart broker
docker compose down                  # stop, data tetap
docker compose down -v               # stop + hapus volume (data hilang)
```

> `down -v` menghapus database dan riwayat reading. Pakai hanya saat reset total.

### 4.5 Keamanan broker (M2.5 — aktif)

Sejak M2.5 broker **menolak koneksi anonymous**. Konfigurasi di
`infra/mosquitto/mosquitto.conf`:

- `allow_anonymous false`
- `password_file /mosquitto/config/passwd`
- `acl_file /mosquitto/config/acl`

Dua user dibuat:

| User | Hak |
|---|---|
| `kopi-api` (backend) | baca `kopi/v1/+/telemetry`, `+/event`, `+/status`, `+/config/ack`, `+/command/ack`; tulis `+/config`, `+/command` |
| `<device_id>` (mis. `fermenter-01`) | baca `kopi/v1/<device_id>/config` dan `/command`; tulis `telemetry`, `event`, `status`, `config/ack`, `command/ack` |

Backend **tidak bisa** memalsukan telemetry, dan device **tidak bisa** menulis
config-nya sendiri. Wildcard `kopi/v1/#` dari device tetap tidak membocorkan
topik device lain karena Mosquitto memfilter per pesan.

`MOSQUITTO_PASSWORD` dan `MQTT_DEVICE_PASSWORD` di `.env` dipakai entrypoint
broker untuk membuat `passwd` **saat file belum ada**. File itu tidak di-commit
(`.gitignore`), dan setelah ada tidak pernah ditimpa — user tambahan aman.

Jangan buka port 1883 ke internet. TLS 8883 baru dipakai bila demo keluar LAN (M4.3).

### 4.6 Menambah / mengganti user MQTT

```bash
# User device baru (username WAJIB sama dengan device_id di firmware)
tools/mqtt-add-user.sh fermenter-02

# Ganti password user yang sudah ada (tanpa argumen password = acak)
tools/mqtt-add-user.sh kopi-api
```

Script menulis ke `infra/mosquitto/passwd` di dalam container dan mencetak
password sekali bila dibuat acak. Setelah itu:

- **device**: salin username/password ke `firmware/monitoring-kopi/config.h`
  (`MQTT_USERNAME`, `MQTT_PASSWORD`), lalu compile + upload. Jangan commit `config.h`.
- **backend**: sesuaikan `MQTT_USERNAME`/`MQTT_PASSWORD` di `.env`, restart API.

> `mosquitto_pub` QoS 0 tetap keluar kode 0 walau ACL menolak — verifikasi
> penolakan harus lewat subscriber, bukan exit code. Gunakan
> `python3 tools/verify-m2-broker.py` untuk memeriksa seluruh aturan.

---

## 5. Firmware (Arduino CLI)

Firmware dikembangkan dengan Arduino IDE, tetapi build dan verifikasi di repo memakai Arduino CLI agar reproducible.

### 5.1 Install core & library

```bash
arduino-cli core update-index
arduino-cli core install esp32:esp32@3.3.12

arduino-cli lib install "Adafruit ADS1X15@2.6.2"
arduino-cli lib install "Adafruit BusIO@1.17.4"
arduino-cli lib install "Adafruit Unified Sensor@1.1.15"
arduino-cli lib install "DHT sensor library@1.4.7"
arduino-cli lib install "OneWire@2.3.8"
arduino-cli lib install "DallasTemperature@4.0.6"
arduino-cli lib install "PubSubClient@2.8.0"
arduino-cli lib install "ArduinoJson@7.4.2"
```

Cek:

```bash
arduino-cli core list
arduino-cli lib list
```

### 5.2 Profil build

Profil ada di `firmware/monitoring-kopi/sketch.yaml` dan mengunci board + library. Arduino CLI membaca `sketch.yaml` dari folder sketch.

```bash
arduino-cli compile --profile esp32 firmware/monitoring-kopi
```

Jika profil belum resolve library, install manual seperti langkah 5.1.

### 5.3 Konfigurasi rahasia

```bash
cd firmware/monitoring-kopi
cp config.h.example config.h
```

Isi `config.h`:

| Variabel | Produksi (M4.1) | Dev LAN |
|---|---|---|
| `MQTT_HOST` | `"mqtt.iqbalaja.my.id"` | IP host broker, mis. `"192.168.18.167"` |
| `MQTT_USE_TLS` | `1` | `0` |
| `MQTT_PORT` | **jangan ditulis** — diturunkan dari `MQTT_USE_TLS` (1→8883, 0→1883) | — |
| `MQTT_USERNAME` | `"fermenter-01"` (wajib = `DEVICE_ID`, ACL pakai `%u`) | idem |
| `MQTT_PASSWORD` | **harus sama** dengan `MQTT_DEVICE_PASSWORD` di `.env` VPS | idem |

Jangan menulis `MQTT_PORT` manual. Kombinasi paling sering gagal adalah
`MQTT_USE_TLS 0` dengan port 8883 (atau sebaliknya): broker TLS menjawab
`Protocol error`, bukan pesan yang menjelaskan.

`config.h` masuk `.gitignore`. Jangan commit. **Jangan** menyalin password
device ke dokumentasi atau commit — sumbernya `.env` di VPS, dibaca dengan
`grep ^MQTT_DEVICE_PASSWORD= .env` di server.

Verifikasi cepat tanpa membuka serial:

```bash
ssh kopi-vps "docker logs --since 2m kopi-mosquitto | grep fermenter-01-"
# harus muncul: as fermenter-01-xxxxxx (p4, c1, k30, u'fermenter-01')
#               negotiated TLSv1.2 cipher ECDHE-ECDSA-AES256-GCM-SHA384
```

Tanpa `config.h`, compile berhenti dengan:

```text
#error "config.h belum ada. Salin firmware/monitoring-kopi/config.h.example menjadi config.h ..."
```

Nilai non-rahasia (pin, interval, kapasitas buffer) punya default di `settings.h`
dan **boleh** ditimpa dari `config.h`.

> Build dev mengaktifkan perintah serial `SIM`/`CAL`/`ADSTEST`. Untuk build
> production tambahkan `-DKOPI_DEV_FEATURES=0` lewat `--build-property`.

### 5.4 Upload & monitor

```bash
arduino-cli board list
arduino-cli compile --profile esp32 --build-path /tmp/kopi-tls firmware/monitoring-kopi
arduino-cli upload  --profile esp32 --build-path /tmp/kopi-tls -p /dev/ttyUSB0 firmware/monitoring-kopi
arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200
```

Port bisa `/dev/ttyUSB0` (CP210x/CH340) atau `/dev/ttyACM0` (native USB). Hentikan monitor dengan `Ctrl+C`.

> **Catatan mesin ini:** `arduino-cli monitor` tidak menghasilkan output.
> Pakai `tools/serial-monitor.py` (urutan reset: DTR deassert → RTS assert →
> tunggu 0,2 s → RTS deassert). Urutan salah membuat board masuk download mode.

### 5.4a Build TLS (v1.2.0) — ukuran & heap terukur

| Build | Flash | Global RAM | Heap saat boot | Heap setelah TLS |
|---|---|---|---|---|
| `MQTT_USE_TLS 0` | 1.046.586 B (79%) | 84.444 B (25%) | — | — |
| `MQTT_USE_TLS 1` | **1.139.346 B (86%)** | 84.988 B (25%) | **161.388 B** | **114.300–114.600 B** |

Biaya TLS ≈ **92 KB flash** dan **≈45 KB heap** saat sesi aktif. Sisa heap
≈114 KB masih cukup untuk buffer 1 jam (360 record) dan JSON config.

Log yang harus muncul setelah boot:

```text
[NET] TLS aktif, CA 2730 byte, handshake timeout 15 s
[MQTT] connect mqtt.iqbalaja.my.id:8883 (TLS)
[MQTT] terhubung TLS dalam 3429 ms, heap 114612 (-45044 sejak boot)
```

Bila handshake gagal, firmware mencetak pesan mbedTLS asli
(`g_wifiClient.lastError()`), mis. `X509 - Certificate verification failed` —
bukan hanya `state=-2` dari PubSubClient. Ini yang membedakan CA salah,
hostname tidak cocok, dan sertifikat kedaluwarsa.

`ca-roots.h` berisi **dua** akar Let's Encrypt (ISRG Root X1 + X2) dalam satu
buffer PEM. Perbarui hanya bila rantai Let's Encrypt berubah:
<https://letsencrypt.org/certificates/>.

### 5.5 Perintah serial firmware v1.2

| Perintah | Fungsi |
|---|---|
| `STATUS` | Ringkasan sensor, katup, buffer, koneksi, heap |
| `ADSRAW` | Tegangan pin A0–A3 + count mentah; untuk dibandingkan dengan multimeter (diagnostik offset GND MQ-3) |
| `CFG` | Cetak config aktif (JSON, format PRD §12.4) |
| `SLOPE` | Cek slope kalibrasi pH (target 0,15–0,22 V/pH) |
| `VALVE ON\|OFF\|AUTO` | Uji katup lewat antrean yang sama dengan MQTT |
| `SIM <mgL>` / `SIM OFF` | **Dev only.** Injeksi alkohol virtual untuk uji M1.5 |
| `CAL1 <pH>` / `CAL2 <pH>` | **Dev only.** Tangkap A2 sebagai titik kalibrasi |
| `ADSTEST` | **Dev only.** Paksa bus error ADS untuk uji re-init I2C |
| `DHTTEST` | Tera driver DHT22 sendiri: lama pembacaan, bit terbaca, checksum, status pin mengambang (5× berturut, ~11 s) |
| `HELP` | Daftar perintah |

> **Memantau tanpa reset:** `python3 tools/serial-monitor.py 600 --no-reset`.
> Tanpa `--no-reset`, skrip menarik DTR/RTS sehingga board **reboot** — matikan
> uptime dan menghapus bukti crash yang sedang diburu.

### 5.6 Verifikasi tanpa backend (M1)

```bash
# 1. Subscriber semua topik
podman exec -it kopi-mosquitto mosquitto_sub -h 127.0.0.1 -t 'kopi/v1/#' -v

# 2. Kirim config valid (retained) — harus dibalas config/ack applied
podman exec kopi-mosquitto mosquitto_pub -h 127.0.0.1 -t 'kopi/v1/fermenter-01/config' -m '{
  "schema":1,"version":7,
  "calibration":{"ph":{"v1":2.500,"ph1":7.00,"v2":2.679,"ph2":6.00}},
  "valve":{"open_threshold":1.0,"close_threshold":0.6}
}'

# 3. Kirim config invalid — harus rejected + alasan
podman exec kopi-mosquitto mosquitto_pub -h 127.0.0.1 -t 'kopi/v1/fermenter-01/config' -m '{
  "version":1,"valve":{"open_threshold":0.6,"close_threshold":1.0}
}'

# 4. Perintah manual + ACK
podman exec kopi-mosquitto mosquitto_pub -h 127.0.0.1 -t 'kopi/v1/fermenter-01/command' -m '{
  "schema":1,"command_id":"cmd-001","type":"valve_open","params":{"duration_s":15}
}'

# 5. Uji LWT: cabut daya board, tunggu keepalive → status "offline" retained
podman exec kopi-mosquitto mosquitto_sub -h 127.0.0.1 -t 'kopi/v1/fermenter-01/status' -v
```

Hasil yang diharapkan: telemetry tiap 10 s sesuai PRD §12.2, `heartbeat` tiap
30 s di topik `event`, `msg_id` naik terus setelah reboot, dan buffer diputar
`oldest-first` dengan `buffered=true` setelah broker/WiFi kembali.

### 5.7 Uji uap alkohol (M1.5)

Prosedur lengkap ada di [`docs/HARDWARE.md`](HARDWARE.md) §7.5. Target tegangan
untuk R0 = Rs udara bersih (**18,31 kΩ** dengan RL 1,0 kΩ): sinyal naik di
**0,338 V**, katup **buka di 0,470 V**. Angka ini sama dengan versi lama karena
`RL` saling menghapus pada `ratio = Rs/R0`.

```bash
# Jendela A: log + nilai mq3_v live
podman exec -it kopi-mosquitto mosquitto_sub -h 127.0.0.1 \
  -t 'kopi/v1/#' -F '%I %t %p' | tee /tmp/uji_alkohol.log

# Jendela B: serial (jangan buka bersamaan dengan Serial Monitor Arduino IDE)
python3 tools/serial-monitor.py 300
```

Ketik `SIM OFF` dulu di serial agar injeksi simulasi tidak aktif, lalu
`STATUS` untuk memastikan `etOH ≈ 0,4 mg/L`. **Jauhkan alkohol ±20 detik
setelah katup terbuka** supaya yang terekam `below_close_threshold`, bukan
`max_open_reached`.

### 5.8 Membaca health telemetry

| Field | Arti |
|---|---|
| `buffer_pending` | Record yang belum terkonfirmasi (sama di telemetry & heartbeat) |
| `dropped_records` | Record dibuang karena buffer penuh (maks 360) |
| `publish_failures` | `publish()` gagal total (koneksi sudah mati) |
| `delivery_retries` | Record dikirim ulang karena koneksi putus sebelum konfirmasi |

QoS 0 tidak menjamin data sampai. `delivery_retries` > 0 berarti mitigasi pop
tertunda bekerja; `dropped_records` > 0 berarti buffer benar-benar penuh.

### 5.9 Izin port serial

```bash
sudo usermod -aG dialout "$USER"
# logout lalu login lagi
```

Cek grup: `groups`.

### 5.10 Board di Arduino IDE

- Board: **ESP32 Dev Module** (`esp32:esp32:esp32`)
- Upload speed: 921600 (turunkan ke 115200 bila gagal)
- Flash size: 4 MB
- Partition: default

---

## 6. Backend (M2 — tersedia)

### 6.1 Menjalankan dari host (mode dev)

```bash
cd apps/api
npm install                      # postinstall menjalankan `prisma generate`
npx prisma migrate dev           # sekali di awal / setelah schema berubah
npm run seed:demo                # 1 device + config default + 24 jam reading
npm run start:dev                # watch mode, port 3000
```

Cek:

```bash
curl -s localhost:3000/api/health | jq
curl -s localhost:3000/api/overview | jq '.device'
curl -s 'localhost:3000/api/readings?interval=5m&from=2026-11-27T00:00:00Z' | jq '.count'
curl -s localhost:3000/api/config | jq '.version'
```

Dokumentasi API (OpenAPI 3.1):

```bash
# saat backend berjalan dengan NODE_ENV != production
xdg-open http://localhost:3000/api/docs        # halaman HTML
curl -s localhost:3000/api/docs/json | jq '.paths | keys'

# penjaga drift: gagal bila ada route yang belum/masih didokumentasikan
cd apps/api && npm run openapi:check
```

Catatan:

- `/api/docs` dan `/api/docs/json` **hanya terdaftar bila `NODE_ENV != production`**
  (lihat `app.module.ts`). Di VPS keduanya 404, jadi tidak ada permukaan tambahan.
- Spesifikasi ada di `apps/api/src/modules/docs/openapi.document.ts` dan ditulis
  tangan. Bila route controller berubah, perbarui file itu lalu jalankan
  `npm run openapi:check`.
- `docs.json` memakai format mentah OpenAPI 3.1; bisa diimpor ke Postman/Bruno
  atau dibaca alat validasi bila perlu.
- `DATABASE_URL` untuk host memakai `localhost` (dari `.env` root; `apps/api`
  membaca `.env` sendiri lebih dulu, lalu `.env` root).
- Prisma **7.10.1** (CLI dan client harus sama). URL koneksi ada di
  `apps/api/prisma.config.ts`, bukan `schema.prisma`, dan client memakai
  driver adapter `@prisma/adapter-pg`.
- Koneksi DB dipaksa UTC (`-c timezone=UTC`). Tanpa itu `@prisma/adapter-pg`
  menggeser `timestamptz` sebesar offset zona server.
> **Jangan jalankan `npm run build` saat `npm run start:dev` aktif.** `nest build`
> menghapus `dist/` milik watcher, membuat API mati sampai restart. Selama API
> mati tidak ada subscriber MQTT dan record alat **hilang** karena QoS 0.
> Untuk memeriksa tipe, pakai `npm run typecheck` saja.

- Backend butuh kredensial MQTT (`MQTT_USERNAME`/`MQTT_PASSWORD` di `.env`).
  Tanpa kredensial, broker menolak dan `GET /api/health` menampilkan
  `mqtt.state` bukan `connected` (API tetap hidup).

### 6.2 Perintah database

| Kebutuhan | Perintah |
|---|---|
| Migrasi (dev) | `cd apps/api && npx prisma migrate dev` |
| Migrasi (deploy) | `cd apps/api && npx prisma migrate deploy` |
| Seed demo | `cd apps/api && npm run seed:demo` |
| Reset + seed ulang | `cd apps/api && npm run seed:reset` |
| Lihat isi tabel | `docker compose exec postgres psql -U kopi -d kopi -c '\dt'` |
| Jumlah reading | `docker compose exec postgres psql -U kopi -d kopi -c 'select count(*) from readings;'` |
| Reading terbaru | `docker compose exec postgres psql -U kopi -d kopi -c 'select seq, recorded_at, ph, ethanol_mg_l, buffered from readings order by recorded_at desc limit 5;'` |
| Prisma Studio | `cd apps/api && npx prisma studio` |

`seed:demo` **tidak** menimpa database yang sudah berisi data alat nyata; ia
melewati diri sendiri. Pakai `seed:reset` bila memang ingin mengganti dengan
data demo (data device dihapus).

### 6.3 Menjalankan lewat Docker (profile `app`)

```bash
docker compose --profile app up -d --build
curl -s localhost:3000/api/health
```

Container menjalankan `prisma migrate deploy` sebelum start, memakai host
database `postgres` dan broker `mosquitto` (lihat `docker-compose.yml`).

### 6.4 Verifikasi ingest & keamanan broker

```bash
python3 tools/verify-m2-ingest.py    # dedupe 100 pesan, invalid payload, null, LWT
python3 tools/verify-m2-broker.py    # ACL: device tidak bisa akses topik device lain
```

### 6.4a Verifikasi M3 (realtime, config, katup)

```bash
python3 tools/verify-m3-realtime.py  # 29 pemeriksaan tanpa alat (ACK dipalsukan)
python3 tools/verify-m3-device.py    # 8 pemeriksaan dengan ALAT NYATA
```

`verify-m3-realtime.py` membuktikan: event WS `reading.created` < 1 detik,
`PUT /api/config` + seluruh aturan validasi, ACK 3 level diterima, ACK versi basi
diabaikan, `POST /api/valve` (payload §12.3, `expires_at` +60 s), 429 rate limit,
409 offline, 504 timeout, dan event `command.updated`/`valve.changed`.

`verify-m3-device.py` membiarkan ESP32 menjawab sendiri, jadi ia membuktikan
relay benar-benar bergerak (`valve.state: open` di telemetry berikutnya).
Alat wajib online.

> **Jangan jalankan serial monitor bersamaan dengan uji ini.**
> `tools/serial-monitor.py` menarik DTR/RTS dan **me-reset board**; alat akan
> offline ±60 detik dan uji katup gagal dengan 409 `DEVICE_OFFLINE`. Untuk membaca
> config aktif tanpa reset, pakai `tools/sync-device-config.py` (§6.5).

Manual tanpa skrip:

```bash
set -a && . ./.env && set +a

# 1. PUT config -> tunggu ACK (applied/rejected)
curl -s -X PUT localhost:3000/api/config -H 'Content-Type: application/json' \
  -d '{"valve":{"close_threshold":0.55}}' | jq '{version, status}'
podman exec kopi-mosquitto mosquitto_sub -h 127.0.0.1 \
  -u "$DEVICE_ID" -P "$MQTT_DEVICE_PASSWORD" \
  -t 'kopi/v1/fermenter-01/config/ack' -C 1 -W 30

# 2. Buka katup 20 detik -> ACK asli
curl -s -X POST localhost:3000/api/valve -H 'Content-Type: application/json' \
  -d '{"action":"open","duration_s":20}' | jq '{command_id, status, valve_state}'

# 3. Kembalikan AUTO
curl -s -X POST localhost:3000/api/valve -H 'Content-Type: application/json' \
  -d '{"action":"auto"}' | jq '{status, valve_state}'

# 4. Event WS (butuh klien socket.io; lihat tools/verify-m3-realtime.py)
curl -s localhost:3000/api/health | jq '.mqtt.topics'   # harus memuat config/ack & command/ack
```

Verifikasi dengan alat nyata (tanpa frontend):

```bash
set -a && . ./.env && set +a

# 1. Alat harus muncul sebagai user device di log broker
podman logs --since 2m kopi-mosquitto | grep "u'fermenter-01'"

# 2. Data nyata masuk (msg_id seed selalu berakhiran ':seed:NNNNNN')
docker compose exec postgres psql -U kopi -d kopi -c \
  "select seq, recorded_at, received_at - recorded_at as lag, ph, ethanol_mg_l, buffered \
   from readings where msg_id not like '%:seed:%' order by recorded_at desc limit 5;"

# 3. Badge online
curl -s localhost:3000/api/overview | jq '.device | {status, online, stale_for_s}'

# 4. Config round-trip (harus dibalas config/ack "applied")
podman exec kopi-mosquitto mosquitto_pub -h 127.0.0.1 \
  -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" \
  -t 'kopi/v1/fermenter-01/config' -q 1 -r \
  -m '{"schema":1,"version":40,"valve":{"open_threshold":1.0,"close_threshold":0.6}}'
podman exec kopi-mosquitto mosquitto_sub -h 127.0.0.1 \
  -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" \
  -t 'kopi/v1/fermenter-01/config/ack' -C 1

# 5. Command manual (harus ACK applied, lalu tutup otomatis sesuai duration_s)
podman exec kopi-mosquitto mosquitto_pub -h 127.0.0.1 \
  -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" \
  -t 'kopi/v1/fermenter-01/command' -q 1 \
  -m "{\"schema\":1,\"command_id\":\"$(uuidgen)\",\"type\":\"valve_open\",\"issued_at\":\"$(date -u +%FT%TZ)\",\"expires_at\":\"$(date -u -d '+60 seconds' +%FT%TZ)\",\"params\":{\"duration_s\":15}}"
```

> Data seed dan data alat nyata bisa dibedakan dari `msg_id`: seed memakai
> prefix `fermenter-01:seed:`. Hapus data seed dengan
> `delete from readings where msg_id like '%:seed:%';` bila ingin grafik hanya
> berisi data alat.

### 6.5 Menyelaraskan config DB dengan alat

Bila `devices.config` berbeda dari config yang benar-benar dipakai alat (mis.
pernah diubah lewat MQTT langsung saat uji M1):

```bash
python3 tools/sync-device-config.py           # tampilkan selisih saja
python3 tools/sync-device-config.py --apply   # tulis ke database
```

Tool membaca `CFG` dari serial **tanpa reset** — reset akan menghapus ring
buffer 360 record. Sumber kebenaran adalah alat, karena config aktif ada di NVS
firmware. Field PRD yang tidak dikirim balik firmware
(`calibration.mq3.status`) dipertahankan, tidak dihapus.

> Skrip ini **tidak** bisa dipakai untuk mengirim config baru ke alat: ia hanya
> menulis ke database dari config alat. Untuk mengirim nilai baru (mis. `RL`
> 1,0 kΩ dan `R0` 18,31 kΩ setelah koreksi 2 Des 2026), gunakan
> `PUT /api/config` di §6.5a.

> `calibration.*.calibrated_at` memakai **epoch detik (integer)**, bukan string
> ISO. Firmware mengabaikan string ISO dan menyimpannya sebagai `null`. Lihat
> CONVENTIONS §10.

### 6.5a Menyimpan calibration ke NVS alat (2 Des 2026)

Config yang benar-benar berlaku ada di NVS firmware. Setelah RL dikoreksi
(10 kΩ → **1,0 kΩ**, `R0` → **18,31 kΩ**) dan kalibrasi pH satu titik dipakai,
alat harus menerima config baru. Tanpa ini, DB benar tetapi alat masih memakai
angka lama.

```bash
curl -s -X PUT localhost:3000/api/config -H 'Content-Type: application/json' -d '{
  "calibration": {
    "ph":  {"v1": 2.500, "ph1": 7.00, "v2": 2.679, "ph2": 6.00},
    "mq3": {"rl_kohm": 1.0, "r0_kohm": 18.31}
  }
}' | jq '{version, status}'
```

Tunggu `status: "applied"` (ACK alat, ≤ 30 s), lalu verifikasi dengan
`python3 tools/sync-device-config.py` — harus melaporkan tidak ada selisih.
Angka `rl_kohm`/`r0_kohm` di atas khusus unit ini; jangan disalin ke modul lain
tanpa mengukur RL-nya.

### 6.6 Format error & waktu

Semua error berbentuk:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [{"field": "...", "issue": "..."}] } }
```

Semua waktu ISO-8601 UTC. Konversi ke `Asia/Jakarta` hanya di frontend.

---

## 7. Frontend (M3 — dashboard selesai)

`apps/web` berisi dashboard React 19 + Vite 8 + Tailwind 4 + recharts 3.
Frontend **berdiri sendiri** (bukan npm workspaces): install dan jalankan dari
direktorinya.

```bash
cd apps/web
cp .env.example .env.local   # opsional; default sudah memakai proxy dev
npm install
npm run dev                  # http://localhost:5173
npm run build                # dist/ untuk Nginx
```

Struktur (M3.4 selesai 28 Nov 2026):

| Berkas | Isi |
|---|---|
| `src/lib/api.ts` | fetch `/api/*`, error backend → pesan Indonesia (`ApiError`) |
| `src/lib/realtime.ts` | socket.io ke `/ws`; 3× reconnect gagal → sinyal polling |
| `src/hooks/useDashboard.ts` | REST + WS + polling fallback, aksi katup & config |
| `src/types/api.ts` | tipe kontrak backend (`ReadingPoint`, `DeviceConfig`, event WS) |
| `src/utils/thresholds.ts` | daftar 5 sensor + evaluasi ambang dari **config backend** |
| `src/components/SensorCards.tsx` | 5 kartu, `null` → `--` + peringatan |
| `src/components/TelemetryChart.tsx` | small multiples 5 metrik, gap untuk `null` |
| `src/components/ValvePanel.tsx` | AUTO/MANUAL + OPEN/CLOSED + konfirmasi |
| `src/components/SettingsDrawer.tsx` | kalibrasi pH/MQ-3, ambang, parameter katup |
| `src/components/ParameterStrip.tsx` | min/max/rata-rata 5 metrik |
| `src/components/DataTable.tsx` | riwayat (tanpa CSV, PRD §3.2) |

Catatan penting:

- Frontend **tidak** terhubung ke MQTT. Dependensi `mqtt` sudah dihapus; klien
  realtime hanya `socket.io-client` (browser tidak boleh membawa kredensial
  broker).
- Ambang batas selalu dibaca dari `config.thresholds` backend. Tidak ada
  konstanta ambang di frontend, sehingga mengubah ambang dari drawer langsung
  mengubah sorotan kartu.
- `VITE_WS_URL` menerima path (`/ws`, default) atau URL penuh
  (`ws://localhost:3000/ws`) bila backend berada di origin lain.
- Recharts dimuat lazy dalam chunk terpisah; shell tampil lebih dulu.

### 7.1 Cara frontend mengambil data

Frontend **tidak** terhubung ke broker MQTT. Semua data lewat backend:

| Kebutuhan | Jalur |
|---|---|
| Data terbaru + status alat | `GET /api/overview` |
| Histori grafik | `GET /api/readings?from&to&interval` |
| Live push | WebSocket `/ws` (`reading.created`, `device.status`, `valve.changed`, `config.updated`, `command.updated`) |
| Kontrol katup | `POST /api/valve` |
| Simpan pengaturan | `PUT /api/config` |

Fallback: bila WebSocket gagal reconnect 3×, frontend polling `/api/overview` tiap 10 detik
(PRD §12.6). Saat fallback aktif, badge header berubah menjadi `POLL 10S`.

Cek cepat setelah `npm run dev`:

| Yang diperiksa | Tanda benar |
|---|---|
| WebSocket | badge header `LIVE` |
| Data alat masuk | kartu sensor terisi, "data terakhir N detik" berdetak |
| Gap sensor | kartu menampilkan `--` + "sensor tidak terbaca" (bukan 0) |
| Config | ubah nilai di drawer → `Config vN diterapkan alat.` |
| Katup | klik Buka → dialog konfirmasi → telemetry `open/manual` |

> **Kenapa tidak MQTT langsung dari browser?** Kredensial broker akan ikut ke bundle JS dan
> bisa dibaca siapa pun lewat DevTools. Keputusan dan alasannya ada di
> [`docs/CONVENTIONS.md`](CONVENTIONS.md) §10.

### 7.2 Dev proxy (tanpa CORS)

`vite.config.ts` mem-proxy `/api` dan `/ws` ke `http://localhost:3000`, sehingga base URL
frontend cukup relatif (`/api`, `/ws`). Backend tetap berjalan di port 3000.

```ts
// ringkasan vite.config.ts
server: {
  proxy: {
    '/api': { target: 'http://localhost:3000', changeOrigin: true },
    '/ws':  { target: 'ws://localhost:3000', ws: true },
  },
}
```

> **Path WebSocket, bukan namespace.** Gateway NestJS memakai
> `@WebSocketGateway({ path: '/ws' })`, jadi klien harus
> `io(url, { path: '/ws' })`. Menulis `io('/ws')` membuat socket.io memakai
> `/ws` sebagai *namespace* di path default `/socket.io/` dan koneksi tidak
> pernah tersambung.

### 7.3 Produksi

Build statis (`npm run build` → `dist/`) disajikan Nginx di container `web`. `nginx.conf`
mem-proxy `/api` dan `/ws` ke service `api:3000`, sehingga dashboard dan API berada di satu
origin (`https://fermenter-kopi.iqbalaja.my.id`) dan CORS tidak diperlukan.

Berkas yang disiapkan M3 LANGKAH 0:

| Berkas | Isi |
|---|---|
| `apps/web/Dockerfile` | multi-stage `node:24-alpine` → `nginx:1.29-alpine`, `npm ci` + `npm run build` |
| `apps/web/nginx/default.conf.template` | SPA fallback, cache aset ber-hash, proxy `/api/` (timeout 90 s) dan `/ws/` (upgrade + timeout 1 jam); di-`envsubst` saat start |

`/api/` diberi `proxy_read_timeout 90s` karena `PUT /api/config` menunggu ACK
alat (≤30 detik) dan `POST /api/valve` menunggu ACK ≤10 detik; default 60 detik
cukup, tetapi margin ini mencegah request terpotong saat broker sibuk.

### 7.4 Deploy VPS (produksi) — lihat `docs/DEPLOY.md`

Produksi **tidak** memakai `vite dev` atau Nginx port 8080 langsung. Stack lengkap:

| Lapisan | Container | Port |
|---|---|---|
| TLS + Basic Auth | `caddy` | 80, 443 |
| Dashboard + proxy | `web` (Nginx) | hanya `127.0.0.1:8080` |
| API | `api` | tanpa `ports:` |
| Broker | `mosquitto` | 8883 (TLS) — 1883 hanya jaringan Docker |
| Database | `postgres` | tanpa `ports:` |

```sh
# di laptop: push ke VPS (bare repo + hook, lihat docs/DEPLOY.md §3)
git push vps master:main
```

Setelah push, hook menjalankan `docker compose -f docker-compose.yml -f docker-compose.prod.yml
--profile app up -d --build`. Prosedur pertama kali, isi `.env`, sertifikat,
backup, dan troubleshooting ada di [`DEPLOY.md`](DEPLOY.md).

Nama service `api` di-resolve **saat Nginx start**, bukan per request. Karena
itu `web` harus berada di **network user-defined** yang sama dengan `api`
(otomatis lewat `docker-compose.yml`) dan container `api` harus sudah ada.
Bila `api` dibuat ulang sendirian, IP lama tertahan sampai `web` di-restart —
jalankan `docker compose --profile app up -d --build`, bukan `restart api`.
Alasan tidak memakai `resolver` + variabel: podman (yang dipakai sebagai
`docker` di mesin pengembangan ini) tidak menjawab query DNS `resolver` untuk
alias service, sehingga proxy akan 502 walau `getent`/`/etc/hosts` benar.


> `CORS_ORIGIN` di `.env` tetap diisi untuk berjaga-jaga bila frontend dijalankan dari origin
> lain (mis. `vite dev` di port 5173 saat backend di VPS).

---

## 8. Urutan menjalankan sistem lengkap

1. `cp .env.example .env` (sekali). Isi `POSTGRES_PASSWORD`, `MQTT_PASSWORD`,
   dan `MQTT_DEVICE_PASSWORD`.
2. `docker compose up -d` → PostgreSQL + Mosquitto. Entrypoint broker membuat
   `passwd` dari `.env` pada start pertama (user `kopi-api` + device).
3. `cd apps/api && npm run start:dev` → backend.
4. `cd apps/web && npm run dev` → dashboard.
5. Nyalakan ESP32 → firmware connect WiFi → MQTT → kirim telemetry.
6. Buka dashboard → pastikan badge **Online** dan data muncul.

Saat mematikan: hentikan backend/frontend (`Ctrl+C`), lalu `docker compose down`. Data tetap tersimpan di volume.

---

## 9. Perintah harian

| Kebutuhan | Perintah |
|---|---|
| Nyalakan infra | `docker compose up -d` |
| Matikan infra | `docker compose down` |
| Lihat status | `docker compose ps` |
| Log broker | `docker compose logs -f mosquitto` |
| Masuk psql | `docker compose exec postgres psql -U kopi -d kopi` |
| Build firmware | `arduino-cli compile --profile esp32 --build-path /tmp/kopi-m1 firmware/monitoring-kopi` |
| Upload firmware | `arduino-cli upload --profile esp32 --build-path /tmp/kopi-m1 -p /dev/ttyUSB0 firmware/monitoring-kopi` |
| Serial (mesin ini) | `python3 tools/serial-monitor.py 30` |
| Lihat topik MQTT | `set -a && . ./.env && set +a && podman exec kopi-mosquitto mosquitto_sub -h 127.0.0.1 -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" -t 'kopi/v1/#' -v` |
| Serial monitor | `arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200` |
| Cek port alat | `arduino-cli board list` |
| Test broker | `set -a && . ./.env && set +a && podman exec kopi-mosquitto mosquitto_pub -h 127.0.0.1 -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" -t 'kopi/v1/_health' -m ok -q 1` |
| Migrasi DB | `cd apps/api && npx prisma migrate dev` |
| Seed demo | `cd apps/api && npm run seed:demo` |
| Reset seed | `cd apps/api && npm run seed:reset` |
| Typecheck backend | `cd apps/api && npm run typecheck` |
| Build backend | `cd apps/api && npm run build` (**hentikan `start:dev` dulu**) |
| Verifikasi ingest | `python3 tools/verify-m2-ingest.py` |
| Verifikasi ACL broker | `python3 tools/verify-m2-broker.py` |
| Frontend dev | `cd apps/web && npm run dev` (proxy `/api`, `/ws` → `:3000`) |
| Frontend build | `cd apps/web && npm run build` |

---

## 10. Troubleshooting

| Gejala | Kemungkinan penyebab | Solusi |
|---|---|---|
| `port is already allocated` (5432/1883) | Service lain memakai port | Hentikan service lain atau ubah `POSTGRES_PORT` di `.env` |
| `podman-compose ... expected str instance, int found` | Nilai numerik di `environment:` tidak dikutip | Tulis sebagai string (`APP_PORT: "3000"`) |
| `short-name resolution enforced but cannot prompt without a TTY` | Podman butuh nama image lengkap | Pakai `docker.io/library/<image>` di compose |
| Mosquitto restart terus: `Unable to open config file` | SELinux memblokir mount file (`Enforcing`) | Tambahkan `:ro,z` pada volume konfigurasi |
| `docker compose` tidak dikenal | Compose v2 belum terpasang | Install plugin Compose atau pakai `podman-compose` |
| `permission denied /dev/ttyUSB0` | User tidak masuk grup `dialout` | `sudo usermod -aG dialout $USER`, re-login |
| Serial monitor kosong / hanya karakter aneh | Board belum reset setelah upload, atau `arduino-cli monitor` bentrok dengan pembaca lain | Tutup semua pembaca port, reset board (tombol EN), atau baca mentah: `cat /dev/ttyUSB0` |
| `arduino-cli monitor` tidak menampilkan output | Monitor hanya menampilkan data baru; info chip muncul sekali saat boot | Reset board sambil monitor terbuka, atau tekan EN |
| `mosquitto_sub: command not found` | Client MQTT tidak terpasang di host | Pakai `podman exec kopi-mosquitto mosquitto_sub ...` (§4.3) |
| `psql: command not found` | Client PostgreSQL tidak terpasang di host | Pakai `docker compose exec postgres psql ...` (§4.2) |
| `./.env: line N: ...: command not found` | Ada nilai berspasi tanpa kutip | Kutip nilainya: `DEVICE_NAME="Fermenter 01"` |
| `arduino-cli board list` kosong | Driver CH340/CP210x belum ada atau kabel data rusak | Install driver, ganti kabel, cek port |
| `Profile 'esp32' not found` | `sketch.yaml` tidak ada di folder sketch | Pastikan `firmware/monitoring-kopi/sketch.yaml` ada |
| Compile gagal: library tidak ditemukan | Library belum terpasang | Install sesuai §5.1 atau jalankan profil |
| Upload gagal `Failed to connect` | Board tidak masuk mode boot / port salah | Tekan BOOT saat upload, cek port, turunkan baud |
| ESP32 reboot berulang | Catu daya kurang / brownout | Pakai adaptor 5 V ≥ 2 A, kabel pendek, cek kapasitor |
| MQTT `Connection refused` | Broker belum siap atau host salah | `docker compose ps`, cek `MQTT_HOST` = IP host, bukan `localhost` |
| MQTT `not authorized` | Username/password/ACL salah | Cek kredensial di `config.h` dan konfigurasi broker |
| DHT22 `NaN` | Pull-up hilang / timing | Pasang pull-up 10k, beri jeda ≥ 2 s antar pembacaan |
| ADS1115 tidak terdeteksi | Wiring/alamat salah (unit ini tanpa level shifter) | Cek SDA/SCL, VDD, `ADDR`→GND (0x48), scan I2C |
| pH terbaca ~6,7 saat buffer 4,0 | Konstanta lama `3.00 V` @ pH 7 | Kalibrasi 2 titik; lihat `docs/HARDWARE.md` |
| Alkohol selalu 0 / aneh | MQ-3 belum burn-in, R0 placeholder, atau `RL` salah | Burn-in 24–48 jam; ukur `RL` (unit ini **1,0 kΩ**), isi R0 hasil kalibrasi |
| `A3 live` **negatif** (mis. −0,038 V) | Offset GND / jalur 5 V heater — **bukan** `RL` | Ukur AO vs GND modul lalu AO vs GND ADS (`HARDWARE-CHECK.md` §1.5). Serial: `ADSRAW`, `STATUS` |
| Dashboard tidak update | WebSocket putus | Cek log backend; frontend fallback polling 10 detik |

---

## 11. Referensi

- [`docs/PRD.md`](PRD.md) — kebutuhan & kontrak
- [`docs/HARDWARE.md`](HARDWARE.md) — wiring & kalibrasi
- [`docs/CONVENTIONS.md`](CONVENTIONS.md) — aturan kode
- [`docs/TASKS.md`](TASKS.md) — urutan pekerjaan
- [`docs/DEMO.md`](DEMO.md) — persiapan demo
- Arduino CLI: <https://arduino.github.io/arduino-cli/>
- NestJS: <https://docs.nestjs.com/>
- Prisma: <https://www.prisma.io/docs/>
- Mosquitto: <https://mosquitto.org/man/mosquitto-conf-5.html>
