# Monitoring Fermentasi Kopi (IoT)

Sistem monitoring fermentasi kopi berbasis ESP32. Alat membaca lima besaran (suhu must, suhu udara, kelembaban, pH, dan estimasi alkohol), mengirim data lewat MQTT, lalu menampilkannya di dashboard near real-time. Satu katup gas buang dikendalikan otomatis berdasarkan bacaan MQ-3 dan bisa di-override manual dari dashboard.

> **Status: M4 — M0–M3 selesai dan diverifikasi dengan ALAT NYATA; M4.1 & M4.3 selesai.**
> Alat `fermenter-01` terhubung ke broker ber-autentikasi (`u'fermenter-01'`),
> telemetry masuk PostgreSQL dengan latensi **≈1 detik**, config & command
> round-trip ter-ACK (`applied`), dan dedupe terbukti pada `msg_id` asli alat
> (20 kiriman ulang → 0 baris baru). Backend NestJS + Prisma 7 (PostgreSQL 16) berjalan
> di `apps/api` dengan ingest `kopi/v1/+/telemetry|event|status`, dedupe
> `(device_id, msg_id)`, REST `/api/health|overview|readings|config`, dan broker
> ber-autentikasi (ACL per device). Bukti uji ada di [`docs/TASKS.md`](docs/TASKS.md)
> (M2.1–M2.5).
>
> **M3 SELESAI 28 Nov 2026 (diverifikasi dengan ALAT NYATA):** WebSocket `/ws`,
> `PUT /api/config`, `POST /api/valve`, dan dashboard di `apps/web` semuanya
> berjalan end-to-end. Dashboard React 19 + Vite 8 + Tailwind 4 menampilkan 5
> kartu sensor, grafik 1j/6j/24j dengan gap untuk `null`, panel katup
> AUTO/MANUAL dengan dialog konfirmasi, drawer pengaturan (kalibrasi pH 2 titik
> atau 1 titik + slope, MQ-3, ambang, parameter katup), serta fallback polling
> 10 detik saat WebSocket putus. Frontend **tidak** bicara langsung ke MQTT —
> semua data lewat REST + WebSocket backend (lihat `CONVENTIONS.md` §10).
>
> **Infrastruktur:** VPS `104.234.177.60`, dashboard di
> **`https://fermenter-kopi.iqbalaja.my.id`**, broker TLS di
> `mqtt.iqbalaja.my.id:8883`. Keduanya sudah berjalan (M4.1/M4.3).
>
> Firmware v1.2 (M1/M4.1) sudah berjalan di alat nyata: telemetry 10 s sesuai PRD
> §12.2, buffer RAM 360 record replay `oldest-first`, state machine katup
> AUTO/MANUAL, config & command dari MQTT, watchdog 30 s. Terukur loop
> **11,1 ms** (AC < 20 ms), **0 iterasi > 20 ms** pada link sehat. Karena
> publish memakai QoS 0, backend **wajib** dedupe — dan itu sudah diuji
> (100 pesan duplikat → 100 baris unik).
>
> Hardware 27 Nov 2026 malam: **DHT22** dan **MQ-3** pulih setelah konektor
> longgar dirapikan. MQ-3 0,259 V stabil, `RL` modul **1,0 kΩ** (terukur) →
> `R0` = **18,31 kΩ** → `ethanol_mg_l` ≈ 0,4 mg/L. **Uji uap alkohol lulus 28
> Nov 2026**: MQ-3 naik 0,234 → 0,815 V, katup buka di 1,17 mg/L dan tutup di
> 0,47 mg/L. pH dikalibrasi **satu titik** (buffer 7, 2,500 V) + slope asumsi
> 0,179 V/pH; akurasi absolut menunggu buffer 4,01/6,86. Detail di
> [`docs/HARDWARE-CHECK.md`](docs/HARDWARE-CHECK.md).
>
> **4 Des 2026:** `mq3_v` sempat terbaca **−0,038 V** (intermiten) walau wiring
> terhubung dan uji uap alkohol berhasil. Ini **bukan** masalah `RL` — pembagi
> pasif tidak bisa menghasilkan tegangan negatif. Dugaan: offset GND/jalur 5 V
> heater. Prosedur ukur ada di `docs/HARDWARE-CHECK.md` §1.5. Firmware kini
> punya `ADSRAW`, label `NEGATIF` di `STATUS`, dan log min/max `mq3_v` per
> agregat.

## Fitur MVP

| Fitur | Ringkasan |
|---|---|
| Monitoring real-time | 5 kartu sensor + badge status, update tiap 10 detik |
| Grafik histori | Rentang 1 jam / 6 jam / 24 jam, downsampling otomatis |
| Katup otomatis | Hysteresis + konfirmasi sampel + `max_open_s` + `min_closed_s` |
| Katup manual | Buka / Tutup / Kembali ke AUTO dengan konfirmasi dan ACK |
| Panel pengaturan | Kalibrasi pH (2 titik atau 1 titik + slope), R0 MQ-3, ambang, parameter katup |
| Buffer offline | Ring buffer RAM 1 jam, dikirim ulang saat online |
| Badge status | Online/offline, sensor error, buffer pending, config pending/rejected |

**Di luar cakupan:** login, batch fermentasi, tabel alarm, ekspor CSV, audit log, multi-device, OTA.

Rincian lengkap ada di [`docs/PRD.md`](docs/PRD.md).

## Arsitektur

```mermaid
flowchart LR
    subgraph Lokasi["Lokasi Fermentasi"]
        S["5 sensor"] --> ESP["ESP32"]
        ESP -->|GPIO 17| V["Katup gas buang"]
    end

    ESP <-->|"MQTT"| MQ["Mosquitto"]
    MQ <--> BE["Backend NestJS"]
    BE <--> DB[("PostgreSQL")]
    BE <-->|"REST + WebSocket"| FE["Dashboard"]
```

## Stack

| Bagian | Teknologi |
|---|---|
| Firmware | ESP32 DevKit V1, Arduino framework, Arduino IDE / Arduino CLI |
| Broker | Eclipse Mosquitto 2 (auth + ACL per device) |
| Backend | Node.js 24, TypeScript 5.9, NestJS 12, Prisma 7.10.1 |
| Database | PostgreSQL 16 |
| Frontend | React 19, TypeScript, Vite 8, Tailwind 4, Recharts 3, socket.io-client |
| Deployment | Docker Compose (backend, broker, DB, reverse proxy) di VPS `104.234.177.60` |

## Struktur repo

```text
.
├── apps/
│   ├── api/                    # NestJS + Prisma (M2, M3 berjalan)
│   └── web/                    # dashboard React + Vite (M3–M4)
├── firmware/
│   ├── monitoring-kopi/        # sketch Arduino + sketch.yaml (M1)
│   ├── diagnostik/             # alat uji hardware M0.4 (bukan produksi)
│   └── cek-sensor/             # cek sensor + kalibrasi lapangan (mandiri)
├── tools/                      # skrip bantu (serial monitor, dsb.)
├── docs/
│   ├── PRD.md
│   ├── SETUP.md
│   ├── HARDWARE.md
│   ├── HARDWARE-CHECK.md
│   ├── CONVENTIONS.md
│   ├── TASKS.md
│   └── DEMO.md
├── infra/
│   └── mosquitto/              # broker: mosquitto.conf, acl, entrypoint
├── tools/
│   ├── serial-monitor.py
│   ├── verify-m2-ingest.py     # uji dedupe/validasi/LWT
│   ├── verify-m2-broker.py     # uji ACL device
│   └── mqtt-add-user.sh        # tambah user device/backend
├── docker-compose.yml
├── .env.example
└── README.md
```

## Mulai cepat

### 1. Infrastruktur (PostgreSQL + Mosquitto)

```bash
cp .env.example .env
docker compose up -d
docker compose ps
```

- PostgreSQL: `localhost:5432`
- MQTT: `localhost:1883` (butuh user/password, lihat `docs/SETUP.md` §4.5)

Uji broker (client tidak ada di host, jalankan dari container):

```bash
set -a && . ./.env && set +a
podman exec -it kopi-mosquitto mosquitto_sub -h 127.0.0.1 \
  -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" -t 'kopi/v1/#' -v
```

### 2. Firmware

```bash
cd firmware/monitoring-kopi
cp config.h.example config.h      # isi WiFi + MQTT_HOST (IP host di LAN)
arduino-cli compile --profile esp32 --build-path /tmp/kopi-m1 .
arduino-cli upload  --profile esp32 --build-path /tmp/kopi-m1 -p /dev/ttyUSB0 .
arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200
```

Firmware v1.1 membaca 5 sensor, publish telemetry tiap 10 s, heartbeat 30 s,
buffer 360 record, dan menjalankan logika katup. Perintah serial `STATUS`,
`CFG`, `SLOPE`, `VALVE`, serta `SIM`/`CAL`/`ADSTEST` (dev only) dijelaskan di
[`docs/SETUP.md`](docs/SETUP.md) §5.

> Di mesin ini `arduino-cli monitor` tidak menghasilkan output; pakai
> `python3 tools/serial-monitor.py 30`.
>
> Sejak M2.5 broker ber-auth: isi `MQTT_USERNAME` (= `device_id`) dan
> `MQTT_PASSWORD` (= `MQTT_DEVICE_PASSWORD` di `.env`) di `config.h` sebelum
> upload, atau alat akan gagal connect.

Verifikasi MQTT tanpa backend:

```bash
set -a && . ./.env && set +a
podman exec kopi-mosquitto mosquitto_sub -h 127.0.0.1 \
  -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" -t 'kopi/v1/#' -v
```

Untuk memverifikasi wiring dan mengisi [`docs/HARDWARE-CHECK.md`](docs/HARDWARE-CHECK.md), pakai sketch diagnostik:

```bash
arduino-cli compile --profile esp32 firmware/diagnostik
arduino-cli upload  --profile esp32 -p /dev/ttyUSB0 firmware/diagnostik
arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200
```

Perintah serial (`HELP`, `CAL1`, `CAL2`, `R0`, `GAIN`) dijelaskan di [`docs/HARDWARE-CHECK.md`](docs/HARDWARE-CHECK.md) §3.

Untuk pengecekan berulang dan kalibrasi lapangan, pakai sketch mandiri
[`firmware/cek-sensor/`](firmware/cek-sensor/README.md). Sketch ini punya
perintah `STATUS`, `REPORT`, `TEST`, `I2C`, `CAL1`/`CAL2`, `R0`, `RL`, `GAIN`,
dan `VALVE`, tanpa WiFi/MQTT:

```bash
cd firmware/cek-sensor
cp config.h.example config.h   # opsional
arduino-cli compile --profile esp32 .
arduino-cli upload  --profile esp32 -p /dev/ttyUSB0 .
python3 ../../tools/serial-monitor.py 60
```

### 3. Backend (M2)

```bash
cd apps/api
npm install
npx prisma migrate dev        # sekali di awal
npm run seed:demo             # 1 device + config default + 24 jam reading
npm run start:dev             # http://localhost:3000/api
```

Cek cepat:

```bash
curl -s localhost:3000/api/health | jq
curl -s localhost:3000/api/overview | jq '.device'
curl -s 'localhost:3000/api/readings?interval=5m' | jq '.count'

# M3: config + kontrol katup (menunggu ACK alat, timeout 10 detik)
curl -s -X PUT localhost:3000/api/config -H 'Content-Type: application/json' \
  -d '{"valve":{"close_threshold":0.55}}' | jq '{version, status}'
curl -s -X POST localhost:3000/api/valve -H 'Content-Type: application/json' \
  -d '{"action":"open","duration_s":20}' | jq '{command_id, status, valve_state}'
```

Ingest berjalan otomatis: backend subscribe `kopi/v1/+/telemetry`, `+/event`,
`+/status` (dan sejak M3 `+/config/ack`, `+/command/ack`). Broker menolak anonymous
sejak M2.5 — kredensial ada di `.env` (`MQTT_USERNAME`/`MQTT_PASSWORD`). Cara
menjalankan lengkap, migrasi, seed, dan cek database ada di
[`docs/SETUP.md`](docs/SETUP.md) §6.

Dokumentasi REST (OpenAPI 3.1) tersedia saat backend berjalan di mode
non-produksi: `http://localhost:3000/api/docs` (halaman HTML) dan
`/api/docs.json` (spesifikasi mentah). Di produksi (`NODE_ENV=production`)
kedua route **tidak terdaftar** (404). Spesifikasi ditulis tangan di
`apps/api/src/modules/docs/openapi.document.ts`; setelah mengubah route,
jalankan `npm run openapi:check` agar dokumen tidak menyimpang dari kode.

Verifikasi:

```bash
python3 tools/verify-m2-ingest.py       # dedupe, invalid payload, LWT
python3 tools/verify-m2-broker.py       # ACL per device
python3 tools/verify-m3-realtime.py     # WS, config sync, katup (ACK palsu), 28 cek
python3 tools/verify-m3-device.py       # config + katup dengan ALAT NYATA
```

> `verify-m3-device.py` memerlukan alat online dan **tidak boleh** dijalankan
> bersamaan dengan serial monitor — `tools/serial-monitor.py` me-reset board.

### Frontend

```bash
cd apps/web
npm install
npm run dev                  # http://localhost:5173 (proxy /api & /ws ke :3000)
npm run build                # dist/ untuk Nginx
```

Dashboard memakai kontrak `/api/overview` + `/api/readings` + `/api/config` +
`/api/valve` + WebSocket `/ws`. Tidak ada data mock dan tidak ada kredensial
broker di bundle. Rincian di [`docs/SETUP.md`](docs/SETUP.md) §7.

## Deployment

VPS `104.234.177.60`, DNS `fermenter-kopi` dan `mqtt` → VPS.

| Komponen | Rencana |
|---|---|
| Web + API | `https://fermenter-kopi.iqbalaja.my.id` (reverse proxy Caddy, satu origin) |
| MQTT alat | `mqtts://mqtt.iqbalaja.my.id:8883` (TLS, firmware perlu reflash) |
| Broker internal | `mosquitto:1883` hanya di jaringan Docker, tidak diekspos |
| Backup | `pg_dump` harian di luar volume container |

> Port 1883 **tidak** dibuka ke internet. Hanya 22/80/443/8883.

## Dokumentasi

| Dokumen | Isi |
|---|---|
| [`docs/PRD.md`](docs/PRD.md) | Kebutuhan produk, arsitektur, kontrak API/MQTT, aturan katup |
| [`docs/SETUP.md`](docs/SETUP.md) | Prasyarat, instalasi, backend M2, MQTT auth, troubleshooting |
| [`docs/HARDWARE.md`](docs/HARDWARE.md) | BOM, wiring, ADS1115, kalibrasi pH & MQ-3, keselamatan |
| [`docs/HARDWARE-CHECK.md`](docs/HARDWARE-CHECK.md) | Worksheet verifikasi M0.4 + hasil ukur 27 Nov 2026 + panduan firmware diagnostik |
| [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) | Struktur, naming, branch, commit, secrets, decision log |
| [`docs/TASKS.md`](docs/TASKS.md) | Checklist M0–M4 + acceptance criteria + dependency |
| [`docs/DEMO.md`](docs/DEMO.md) | Checklist pra-demo, skrip 3 menit, fallback |

## Keamanan

Dashboard **tanpa login**. Siapa pun yang bisa membuka URL dapat melihat data, mengontrol katup, dan mengubah pengaturan.

- Development di LAN; produksi di VPS di belakang reverse proxy.
- Jangan ekspos port backend (3000) atau MQTT (1883) langsung ke internet.
- Broker sudah menolak anonymous (M2.5); ACL membatasi device ke topiknya sendiri.
  `infra/mosquitto/passwd` dan semua `.env` tidak pernah di-commit.
- Untuk demo publik, pasang **Basic Auth di reverse proxy** (Caddy/Nginx) dan gunakan MQTT TLS.

## Konteks

Proyek tugas kuliah. Prioritas: sederhana, bisa didemokan, dan terdokumentasi. Keputusan teknis mengikuti PRD; perubahan scope harus dicatat di [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) bagian decision log.
