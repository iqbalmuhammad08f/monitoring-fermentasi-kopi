# Monitoring Fermentasi Kopi (IoT)

Sistem monitoring fermentasi kopi berbasis ESP32. Alat membaca lima besaran (suhu must, suhu udara, kelembaban, pH, dan estimasi alkohol), mengirim data lewat MQTT, lalu menampilkannya di dashboard near real-time. Satu katup gas buang dikendalikan otomatis berdasarkan bacaan MQ-3 dan bisa di-override manual dari dashboard.

> **Status: M0 — persiapan.** Dokumentasi dan skeleton repo sudah tersedia. Verifikasi lingkungan (M0.3) **lulus** 27 Nov 2026 — PostgreSQL, Mosquitto, compile/upload ESP32, dan 8 library terkonfirmasi. Berikutnya: pengukuran hardware (M0.4) lewat [`docs/HARDWARE-CHECK.md`](docs/HARDWARE-CHECK.md), lalu firmware, backend, dan frontend pada M1–M4 sesuai [`docs/TASKS.md`](docs/TASKS.md).

## Fitur MVP

| Fitur | Ringkasan |
|---|---|
| Monitoring real-time | 5 kartu sensor + badge status, update tiap 10 detik |
| Grafik histori | Rentang 1 jam / 6 jam / 24 jam, downsampling otomatis |
| Katup otomatis | Hysteresis + konfirmasi sampel + `max_open_s` + `min_closed_s` |
| Katup manual | Buka / Tutup / Kembali ke AUTO dengan konfirmasi dan ACK |
| Panel pengaturan | Kalibrasi pH 2 titik, R0 MQ-3, ambang, parameter katup |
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
| Broker | Eclipse Mosquitto 2 |
| Backend | Node.js 22/24 LTS, TypeScript, NestJS, Prisma |
| Database | PostgreSQL 16 |
| Frontend | Menyesuaikan tim frontend (REST + WebSocket) |
| Deployment | Docker Compose (backend, broker, DB, reverse proxy) |

## Struktur repo

```text
.
├── apps/
│   ├── api/                    # NestJS + Prisma (M2)
│   └── web/                    # dashboard (M3–M4)
├── firmware/
│   └── monitoring-kopi/        # sketch Arduino + sketch.yaml
├── docs/
│   ├── PRD.md
│   ├── SETUP.md
│   ├── HARDWARE.md
│   ├── HARDWARE-CHECK.md        # worksheet verifikasi M0.4
│   ├── CONVENTIONS.md
│   ├── TASKS.md
│   └── DEMO.md
├── infra/
│   └── mosquitto/              # konfigurasi broker untuk development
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
- MQTT: `localhost:1883`

Uji broker:

```bash
mosquitto_sub -h localhost -t 'kopi/v1/#' -v
mosquitto_pub -h localhost -t 'kopi/v1/fermenter-01/telemetry' -m '{"test":true}'
```

### 2. Firmware

```bash
cd firmware/monitoring-kopi
cp config.h.example config.h      # isi WiFi + kredensial MQTT
arduino-cli compile --profile esp32 .
arduino-cli upload --profile esp32 -p /dev/ttyUSB0 .
arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200
```

Sketch yang ada sekarang masih **sketch tes ESP32** (info chip + LED). Firmware sensor/MQTT ditulis di M1.

### 3. Backend & frontend

Belum tersedia. Langkah scaffold ada di [`docs/SETUP.md`](docs/SETUP.md) dan urutan pekerjaan di [`docs/TASKS.md`](docs/TASKS.md).

## Dokumentasi

| Dokumen | Isi |
|---|---|
| [`docs/PRD.md`](docs/PRD.md) | Kebutuhan produk, arsitektur, kontrak API/MQTT, aturan katup |
| [`docs/SETUP.md`](docs/SETUP.md) | Prasyarat, instalasi, perintah harian, troubleshooting |
| [`docs/HARDWARE.md`](docs/HARDWARE.md) | BOM, wiring, ADS1115, kalibrasi pH & MQ-3, keselamatan |
| [`docs/HARDWARE-CHECK.md`](docs/HARDWARE-CHECK.md) | Worksheet verifikasi hardware M0.4 (tabel ukur siap-isi) |
| [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) | Struktur, naming, branch, commit, secrets, decision log |
| [`docs/TASKS.md`](docs/TASKS.md) | Checklist M0–M4 + acceptance criteria + dependency |
| [`docs/DEMO.md`](docs/DEMO.md) | Checklist pra-demo, skrip 3 menit, fallback |

## Keamanan

Dashboard **tanpa login**. Siapa pun yang bisa membuka URL dapat melihat data, mengontrol katup, dan mengubah pengaturan.

- Jalankan di LAN saat pengembangan.
- Jangan ekspos port backend/MQTT langsung ke internet.
- Untuk demo publik, pasang **Basic Auth di reverse proxy** (Caddy/Nginx) dan gunakan MQTT TLS.

## Konteks

Proyek tugas kuliah. Prioritas: sederhana, bisa didemokan, dan terdokumentasi. Keputusan teknis mengikuti PRD; perubahan scope harus dicatat di [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) bagian decision log.
