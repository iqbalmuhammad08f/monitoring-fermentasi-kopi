# TASKS — Checklist M0–M4

Checklist eksekusi. Setiap task punya **acceptance criteria** dan **dependency**. Tandai `[x]` saat selesai dan lulus kriteria.

Aturan:

- Kerjakan berurutan dalam satu milestone, kecuali ditulis "paralel".
- Jangan mulai task yang dependency-nya belum `[x]`.
- Kalau scope berubah, catat di `docs/CONVENTIONS.md` §10 lebih dulu.
- Referensi kebutuhan: [`docs/PRD.md`](PRD.md) (FR-01…FR-08).

---

## M0 — Persiapan (±1–2 hari)

**Tujuan:** repo siap dikerjakan, alat bisa di-build, tidak ada blocker lingkungan.

### M0.1 Dokumentasi & struktur
- [x] Struktur monorepo (`apps/api`, `apps/web`, `firmware`, `docs`, `infra`)
- [x] `README.md`
- [x] `docs/SETUP.md`
- [x] `docs/HARDWARE.md`
- [x] `docs/CONVENTIONS.md`
- [x] `docs/TASKS.md`
- [x] `docs/DEMO.md`
- [x] Pindahkan sketch ke `firmware/monitoring-kopi/`

**AC:** orang baru bisa mengikuti SETUP dari nol tanpa bertanya.

### M0.2 Konfigurasi repo
- [x] `.gitignore` (node_modules, .env, config.h, build, volume)
- [x] `.env.example`
- [x] `docker-compose.yml` (postgres + mosquitto; api/web di profile `app`)
- [x] `infra/mosquitto/mosquitto.conf`
- [x] `firmware/monitoring-kopi/sketch.yaml`
- [x] `firmware/monitoring-kopi/config.h.example`

**AC:** `docker compose config` valid; `arduino-cli compile --profile esp32` menghasilkan build sukses.

### M0.3 Verifikasi lingkungan
- [x] `docker compose up -d` → postgres & mosquitto healthy
- [x] `mosquitto_pub`/`mosquitto_sub` saling terhubung
- [x] `psql` bisa connect ke database `kopi`
- [x] `arduino-cli core list` menampilkan `esp32:esp32 3.3.12`
- [x] 8 library terpasang sesuai `docs/SETUP.md` §5.1
- [x] Upload sketch tes ke board berhasil
- [x] Serial Monitor menampilkan info chip + MAC

**AC:** semua perintah di `docs/SETUP.md` §4 dan §5 berjalan tanpa error.

> Selesai 27 Nov 2026. Hasil: ESP32-D0WD-V3 rev 3.1, 240 MHz, 4 MB flash, MAC `38:3E:51:D3:78:F8`; build 353.448 byte (26%). Rincian di `docs/SETUP.md` §0.1. Catatan: client MQTT & `psql` tidak ada di host → dipakai `podman exec`.

### M0.4 Hardware check (sebelum coding firmware)
- [x] Rangkaian terpasang & terbaca firmware diagnostik (`firmware/diagnostik`)
- [x] ADS1115 terdeteksi @0x48, DS18B20 (1 device) & DHT22 terbaca stabil
- [x] Relay default HIGH saat boot (fail-closed) — terkonfirmasi
- [ ] Konfirmasi merk/tipe modul ADS1115 (belum dicatat fisik)
- [ ] Konfirmasi merk/tipe modul pH (belum dicatat fisik)
- [ ] Konfirmasi nilai `RL` modul MQ-3 (belum diukur resistor)
- [ ] MQ-3 sudah burn-in ≥ 24 jam — **belum terverifikasi**
- [ ] Ukur tegangan A2 saat probe di buffer pH 7 → **hasil 2,6634 V** (target 2,50 V; perlu kalibrasi 2 titik)
- [ ] Ukur A3 di udara bersih → **hasil 0,0244 V = GAGAL** (< 0,05 V)
- [ ] Level shifter I2C terpasang & SDA/SCL idle ≤ 3,3 V (belum diukur multimeter)

**AC:** semua nilai tercatat di `docs/HARDWARE.md` atau catatan terpisah; tidak ada pin 5 V ke GPIO.

> **Worksheet:** [`docs/HARDWARE-CHECK.md`](HARDWARE-CHECK.md) — sudah berisi hasil pengukuran 27 Nov 2026.
>
> **Blocker firmware (M1.2/M1.5):**
> 1. **MQ-3 0,0244 V** → `Rs` tidak valid, `ethanol_mg_l` tidak bisa dihitung. Penyebab: belum burn-in / heater mati / AOUT lepas. **Otomasi katup alkohol tidak boleh diaktifkan** sampai ini beres.
> 2. **pH belum dikalibrasi** → bias +2,78 terkonfirmasi empiris. Wajib 2 titik buffer.
> 3. **`RL` belum dipastikan** → menentukan rumus `Rs`. Salah 10 kΩ vs 1 kΩ = error 10×.
> 4. **Level shifter belum diukur fisik** → ADS merespons, tapi bila VDD 5 V tanpa shifter, pin ESP32 berisiko rusak.
>
> Item 1–4 di atas **tidak** memblokir struktur firmware M1.1/M1.3/M1.4/M1.6/M1.7 (scheduler, WiFi/MQTT, buffer, config, command). Yang terblokir hanya **kalibrasi & logika katup berbasis alkohol**.

### M0.5 Blocker yang harus diselesaikan
- [ ] Akses VPS & domain (atau putuskan: demo di LAN)
- [ ] Keputusan Basic Auth reverse proxy untuk demo publik
- [x] Deadline final dikonfirmasi → **4 minggu** (M1 minggu 1, M2 minggu 2, M3 minggu 3, M4 minggu 4)

> Status 27 Nov 2026: VPS/domain dan Basic Auth **ditunda** — keputusan menyusul. Rencana sementara: demo di LAN. Ini blocker deployment (M4.3), bukan blocker M1–M3.

---

## M1 — Firmware v1.1 (Minggu 1)

**Tujuan:** alat membaca 5 sensor, publish MQTT, buffer 1 jam, logika katup jalan, config bisa diterima.

**Dependency:** M0 selesai (terutama M0.4).

### M1.1 Kerangka non-blocking
- [ ] Ganti sketch tes dengan firmware sensor
- [ ] Scheduler `millis()`: sampling 2 s, publish 10 s, heartbeat 30 s, evaluasi katup 1 s
- [ ] Hapus semua `delay()` > 20 ms di `loop()`
- [ ] LED status: cepat = connecting, lambat = online, mati = error

**AC:** loop tidak pernah terblokir > 20 ms; LED mengikuti state koneksi.

### M1.2 Sensor
- [ ] DS18B20 async (`setWaitForConversion(false)`)
- [ ] DHT22 dengan retry + jeda ≥ 2 s
- [ ] pH via ADS1115 A2 + konversi 2 titik
- [ ] MQ-3 via ADS1115 A3 + konversi Rs/ratio/ethanol
- [ ] Median filter 5 sampel untuk analog
- [ ] Validasi rentang → nilai invalid jadi `null` + `sensor_ok=false`

**AC:** mencabut tiap sensor tidak membuat crash; field terkait `null` (PRD FR-01).

### M1.3 WiFi, NTP, MQTT
- [ ] WiFi reconnect backoff 1→2→5→10→30 s
- [ ] NTP sync + flag `time_synced`
- [ ] MQTT connect, LWT `offline`, reconnect otomatis
- [ ] Publish `telemetry` QoS 1 dengan `msg_id` + `seq` (NVS)
- [ ] Heartbeat 30 s

**AC:** broker restart → reconnect ≤ 60 s; timestamp valid setelah NTP.

### M1.4 Buffer RAM
- [ ] Ring buffer 360 record
- [ ] Replay oldest-first, maks 5 pesan/detik, `buffered=true`
- [ ] Penuh → drop oldest + `dropped_records`
- [ ] `buffer_pending` dilaporkan di telemetry

**AC:** internet mati 30 menit → semua data terkirim setelah online, tanpa duplikat (PRD FR-02).

### M1.5 Logika katup
- [ ] State machine: CLOSED/OPEN, mode AUTO/MANUAL
- [ ] Hysteresis `open_threshold`/`close_threshold`
- [ ] Konfirmasi 3 sampel buka & tutup
- [ ] `max_open_s` 120 s, `min_closed_s` 60 s
- [ ] Fail-closed saat boot/error
- [ ] Sensor MQ-3 invalid → tutup + fallback purge (600 s / 30 s)
- [ ] Publish `event` saat transisi (`from`, `to`, `reason`, `trigger_value`)

**AC:** tidak ada osilasi > 2×/menit; katup tidak pernah terbuka > `max_open_s` (PRD FR-05).

### M1.6 Config dari MQTT
- [ ] Subscribe `config`
- [ ] Validasi config (rentang, `close < open`)
- [ ] Simpan ke NVS, terapkan tanpa restart
- [ ] Publish `config/ack` (`applied`/`rejected` + alasan)
- [ ] `r0_kohm == null` → otomasi alkohol nonaktif, fallback purge tetap

**AC:** config baru aktif ≤ 30 detik setelah dikirim; config invalid ditolak dengan alasan.

### M1.7 Command manual
- [ ] Subscribe `command`
- [ ] Idempoten berdasarkan `command_id`
- [ ] Hormati `expires_at`
- [ ] Eksekusi open/close/auto + ACK
- [ ] Auto-kembali ke AUTO setelah `manual_override_max_min`

**AC:** command dobel tidak dieksekusi dua kali; ACK selalu terkirim (PRD FR-06).

### M1.8 Stabilitas
- [ ] Watchdog 30 s
- [ ] Re-init I2C/ADS saat bus error
- [ ] Uji 24 jam non-stop (catat free heap tiap jam)

**AC:** tidak reboot spontan; free heap stabil.

---

## M2 — Backend & DB (Minggu 2)

**Tujuan:** data dari MQTT masuk PostgreSQL dan bisa dibaca lewat REST.

**Dependency:** M1.3 (format telemetry final).

### M2.1 Scaffold
- [ ] `apps/api` NestJS + TypeScript strict
- [ ] Prisma init + koneksi PostgreSQL
- [ ] Struktur modul: `device`, `readings`, `config`, `mqtt`
- [ ] `Dockerfile` multi-stage
- [ ] Healthcheck `GET /api/health`

**AC:** `npm run start:dev` jalan; `/api/health` mengembalikan 200.

### M2.2 Schema
- [ ] Tabel `devices` sesuai PRD §11.2
- [ ] Tabel `readings` + index `(device_id, recorded_at desc)` + unique `(device_id, msg_id)`
- [ ] Migrasi awal
- [ ] Seed: 1 device + config default + 24 jam reading sintetis
- [ ] Script `npm run seed:demo` dan `npm run seed:reset`

**AC:** `npx prisma migrate dev` bersih dari nol; seed selesai < 30 detik.

### M2.3 Ingest MQTT
- [ ] Subscribe `kopi/v1/+/telemetry`, `event`, `status`
- [ ] Validasi skema payload (tolak invalid, hitung metrik)
- [ ] Dedupe `(device_id, msg_id)`
- [ ] Simpan reading; update `last_seen_at` + `status`
- [ ] LWT `offline` → update status

**AC:** 100 pesan duplikat → tepat 100 baris unik (PRD §15.2).

### M2.4 REST
- [ ] `GET /api/overview`
- [ ] `GET /api/readings?from&to&interval` + downsampling (1j raw, 6j 1m, 24j 5m)
- [ ] `GET /api/config`
- [ ] Format error konsisten
- [ ] CORS sesuai `CORS_ORIGIN`

**AC:** grafik 24 jam ≤ 1.500 titik, respons < 2 detik.

### M2.5 Broker security
- [ ] `password_file` + `acl_file`
- [ ] `allow_anonymous false`
- [ ] User device hanya topik miliknya
- [ ] Dokumentasikan cara tambah user

**AC:** device tidak bisa subscribe topik device lain.

---

## M3 — Real-time & Kontrol (Minggu 3)

**Tujuan:** dashboard live, config sync, kontrol katup manual end-to-end.

**Dependency:** M2 selesai; M1.6 & M1.7 untuk ACK.

### M3.1 WebSocket
- [ ] Gateway `/ws`
- [ ] Broadcast `reading.created`
- [ ] Broadcast `device.status`, `valve.changed`, `config.updated`, `command.updated`

**AC:** event sampai ke klien < 1 detik setelah ingest.

### M3.2 Config sync
- [ ] `PUT /api/config` + validasi
- [ ] Naikkan `config_version`, set `config_status=pending`
- [ ] Publish retained ke `config`
- [ ] Terima `config/ack` → `applied`/`rejected` + alasan
- [ ] Config tetap tersimpan saat device offline

**AC:** ubah ambang dari dashboard → alat pakai ≤ 30 detik; invalid ditolak backend (PRD FR-07).

### M3.3 Kontrol katup
- [ ] `POST /api/valve` (`open|close|auto`)
- [ ] Simpan pending command di memori (TTL 60 s)
- [ ] Publish `command`
- [ ] Terima `command/ack` → update status + broadcast
- [ ] Timeout 10 s → `timeout`
- [ ] Rate limit 1 perintah / 2 detik
- [ ] Tolak saat device offline

**AC:** klik Buka → ACK → status berubah; tanpa ACK → timeout (PRD FR-06).

### M3.4 Dashboard
- [ ] Header + badge online/offline + "data terakhir X detik"
- [ ] 5 kartu sensor; `null` tampil `--` + warning
- [ ] Sorotan kartu untuk nilai di luar ambang (bukan alarm)
- [ ] Grafik 1j/6j/24j; gap untuk `null`
- [ ] Panel katup: mode, posisi, tombol Buka/Tutup/AUTO + konfirmasi
- [ ] Drawer pengaturan: kalibrasi pH, R0 MQ-3, ambang, parameter katup
- [ ] Badge buffer pending & config status
- [ ] Fallback polling 10 s saat WS putus

**AC:** semua elemen PRD §7.2/§7.3 tampil dan berfungsi dengan data seed.

### M3.5 Kalibrasi dari dashboard
- [ ] Tampilkan `ph_v` & `mq3_v` live
- [ ] Simpan V1/pH1 dan V2/pH2 → hitung slope/offset
- [ ] Peringatan bila `r0_kohm` null

**AC:** kalibrasi dikirim sebagai config dan di-ACK alat.

---

## M4 — Integrasi & Demo (Minggu 4)

**Tujuan:** sistem utuh, teruji, siap dipresentasikan.

**Dependency:** M3 selesai.

### M4.1 Integrasi
- [ ] ESP32 nyata → broker → backend → dashboard
- [ ] Hapus mock/seed dari jalur produksi
- [ ] Data seed tetap tersedia sebagai fallback demo

**AC:** data alat nyata muncul ≤ 2 detik setelah publish.

### M4.2 Pengujian
- [ ] Unit: konversi pH/MQ-3, state machine katup, validasi config, dedupe, downsampling
- [ ] Integrasi: MQTT → DB → WS; replay buffer; config ACK; command timeout; LWT offline
- [ ] Hardware: pH buffer 4,01/6,86 ±0,1; DS18B20 ±0,5 °C; DHT22 RH ±5 %
- [ ] Uji offline 30 menit dan 1 jam
- [ ] Power loss saat katup terbuka → katup tertutup
- [ ] 5 klien dashboard bersamaan

**AC:** seluruh kriteria PRD §15 lulus atau tercatat sebagai known issue.

### M4.3 Deployment
- [ ] `docker compose --profile app up -d --build`
- [ ] Reverse proxy + HTTPS (bila domain tersedia)
- [ ] Basic Auth (bila demo publik)
- [ ] Backup `pg_dump` harian
- [ ] Restart policy + log rotation

**AC:** sistem jalan setelah reboot VPS tanpa intervensi manual.

### M4.4 Dokumentasi & demo
- [ ] OpenAPI final di `/api/docs`
- [ ] Wiring diagram final (foto/diagram)
- [ ] SOP kalibrasi sesuai `docs/HARDWARE.md`
- [ ] Laporan pengujian
- [ ] `docs/DEMO.md` diverifikasi
- [ ] README diperbarui (status M4)

**AC:** demo 3 menit berjalan lancar dua kali berturut-turut.

---

## Ringkasan dependency

```mermaid
flowchart LR
    M0["M0 Persiapan"] --> M1["M1 Firmware"]
    M1 --> M2["M2 Backend & DB"]
    M2 --> M3["M3 Real-time & Kontrol"]
    M3 --> M4["M4 Integrasi & Demo"]
    M1 -.->|"format telemetry"| M2
    M1 -.->|"ACK config/command"| M3
```

| Milestone | Estimasi | Gate keluar |
|---|---|---|
| M0 | 1–2 hari | Environment & hardware check lulus |
| M1 | Minggu 1 | Data masuk broker, katup otomatis jalan |
| M2 | Minggu 2 | Data tersimpan & bisa dibaca REST |
| M3 | Minggu 3 | Dashboard live + kontrol manual end-to-end |
| M4 | Minggu 4 | Demo siap, deployment jalan |
