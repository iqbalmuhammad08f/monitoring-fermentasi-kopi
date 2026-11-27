# CONVENTIONS — Aturan Kerja & Kode

Tujuan: keputusan teknis tidak diulang-ulang di setiap sesi, dan kode dari beberapa orang tetap konsisten.

---

## 1. Struktur repo

```text
.
├── apps/
│   ├── api/                     # NestJS + Prisma
│   │   ├── src/
│   │   │   ├── modules/         # fitur: mqtt, readings, config, valve, device
│   │   │   ├── common/          # filter, interceptor, dto, util
│   │   │   └── main.ts
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/
│   │   │   └── seed.ts
│   │   ├── test/
│   │   ├── Dockerfile
│   │   └── package.json
│   └── web/                     # dashboard
├── firmware/
│   └── monitoring-kopi/
│       ├── monitoring-kopi.ino  # entry point Arduino
│       ├── sketch.yaml          # profil Arduino CLI
│       ├── config.h             # rahasia (gitignored)
│       └── config.h.example
├── docs/
├── infra/
│   └── mosquitto/
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

Aturan:

- Semua kode backend ada di `apps/api`. Jangan menaruh logika bisnis di `main.ts`.
- Firmware hanya di `firmware/`. Jangan menyalin sketch ke `apps/`.
- Dokumentasi baru masuk `docs/` dan ditautkan dari `README.md`.
- File rahasia (`config.h`, `.env`) tidak pernah di-commit.

---

## 2. Naming

### Umum

| Jenis | Gaya | Contoh |
|---|---|---|
| Folder | `kebab-case` | `mqtt-ingest`, `valve-control` |
| File TypeScript | `kebab-case` + suffix | `valve.service.ts`, `reading.dto.ts` |
| Class | `PascalCase` | `ValveService`, `ReadingDto` |
| Variabel/fungsi | `camelCase` | `openThreshold`, `publishConfig()` |
| Konstanta | `SCREAMING_SNAKE_CASE` | `MAX_OPEN_SECONDS` |
| Kolom DB | `snake_case` | `recorded_at`, `valve_state` |
| Tabel DB | `snake_case` plural | `devices`, `readings` |
| Topik MQTT | `kopi/v1/{device_id}/{chan}` | `kopi/v1/fermenter-01/telemetry` |
| Endpoint REST | `kebab-case` plural | `/api/readings`, `/api/config` |
| Event WebSocket | `resource.action` | `reading.created`, `valve.changed` |

### Firmware (C++)

| Jenis | Gaya | Contoh |
|---|---|---|
| Fungsi | `camelCase` | `readSensors()`, `evalValve()` |
| Variabel global | `g_` prefix | `g_buffer`, `g_config` |
| Konstanta | `SCREAMING_SNAKE_CASE` | `PIN_VALVE`, `BUFFER_CAPACITY` |
| Struct | `PascalCase` | `SensorSample`, `ValveConfig` |
| File | `kebab-case` | `valve-logic.h` |

Nama field JSON mengikuti kontrak PRD §12.2 — jangan diganti gaya.

---

## 3. Git

### Branch

| Branch | Fungsi |
|---|---|
| `main` | Selalu bisa di-build |
| `feat/<ringkas>` | Fitur baru, mis. `feat/mqtt-ingest` |
| `fix/<ringkas>` | Perbaikan bug |
| `docs/<ringkas>` | Dokumentasi |
| `chore/<ringkas>` | Tooling, dependency |

Satu branch = satu tujuan. Merge ke `main` setelah build/test lulus.

### Commit (Conventional Commits)

Format:

```text
<type>(<scope>): <ringkasan imperatif>

<opsional: alasan/konteks>
```

| Type | Dipakai untuk |
|---|---|
| `feat` | Fitur baru |
| `fix` | Perbaikan bug |
| `docs` | Dokumentasi |
| `refactor` | Perubahan struktur tanpa ubah perilaku |
| `test` | Tes |
| `chore` | Tooling, dependency, config |
| `perf` | Optimasi performa |

Scope yang dipakai: `api`, `web`, `firmware`, `db`, `infra`, `docs`.

Contoh:

```text
feat(api): tambah ingest telemetry via MQTT
fix(firmware): tutup katup saat sensor MQ-3 invalid
docs(prd): kunci parameter katup default
```

Larangan:

- Jangan commit `.env`, `config.h`, kunci, atau dump database.
- Jangan mencampur refactor besar dengan fitur dalam satu commit.
- Jangan memakai `--force` ke `main`.

---

## 4. TypeScript / NestJS

- `strict: true` di `tsconfig`. Tidak ada `any` implisit.
- Validasi input dengan DTO + `class-validator`.
- Logika bisnis di service, bukan controller.
- Satu modul per domain: `device`, `readings`, `config`, `valve`, `mqtt`.
- Prisma adalah satu-satunya jalur akses DB. Tidak ada SQL mentah kecuali untuk query downsampling.
- Semua waktu disimpan **UTC** (`timestamptz`); konversi ke `Asia/Jakarta` hanya di frontend.
- Format error konsisten:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "close_threshold harus lebih kecil dari open_threshold",
    "details": [{ "field": "close_threshold", "issue": "must be < open_threshold" }]
  }
}
```

Kode error yang dipakai: `VALIDATION_ERROR`, `NOT_FOUND`, `CONFLICT`, `DEVICE_OFFLINE`, `COMMAND_TIMEOUT`, `RATE_LIMITED`, `INTERNAL_ERROR`.

- Nama field API mengikuti PRD §12, jangan diterjemahkan.
- Jangan mengembalikan stack trace ke klien.

---

## 5. Firmware

- Tidak ada `delay()` > 20 ms di `loop()`. Gunakan scheduler `millis()`.
- Tidak ada `String` dinamis di jalur panas; pakai buffer tetap atau `ArduinoJson` dengan `StaticJsonDocument`/`JsonDocument` sesuai versi.
- Semua waktu dari NTP; jika belum sync, kirim `time_synced: false`.
- Setiap publish memakai `msg_id` unik (`device_id:boot_id:seq`).
- Logika katup hanya di firmware. Backend tidak menghitung ulang.
- Fail-closed: setiap error tak tertangani → katup tertutup.
- Jangan log password WiFi/MQTT.
- Pin dan interval didefinisikan di `config.h`, bukan tersebar di `.ino`.

---

## 6. Database

- Semua perubahan schema lewat `prisma migrate`, bukan edit manual di DB.
- Nama migrasi deskriptif: `add_readings_index`, `add_config_status`.
- Index wajib untuk kolom yang dipakai filter/urut: `(device_id, recorded_at desc)`, unique `(device_id, msg_id)`.
- Retensi reading 30 hari; pembersihan lewat job terjadwal (M4).
- Backup: `pg_dump` harian, simpan di luar volume container.

---

## 7. MQTT

- Prefix `kopi/v1/{device_id}/`.
- QoS 1 untuk semua pesan data; dedupe di backend via `msg_id`.
- `config` dan `status` retained; `telemetry`, `event`, `command` tidak.
- Payload JSON UTF-8, maksimum 4 KB.
- Field `schema` wajib ada untuk evolusi.
- ACL: device hanya boleh mengakses topik miliknya.

---

## 8. Secrets

| Secret | Lokasi | Jangan |
|---|---|---|
| WiFi SSID/password | `firmware/monitoring-kopi/config.h` | Commit, screenshot, log |
| MQTT password | `config.h` + `.env` | Commit |
| DB password | `.env` | Commit, hardcode di kode |
| CA certificate | `infra/mosquitto/certs/` (gitignored) | Commit private key |

- Sediakan selalu `.example` untuk file rahasia.
- Jika secret tidak sengaja ter-commit: ganti secret, jangan hanya hapus commit.
- Repo ini publik? Perlakukan semua kredensial sebagai sudah bocor.

---

## 9. Gaya dokumentasi

- Bahasa Indonesia, istilah teknis tetap Inggris bila lazim (`endpoint`, `payload`, `retained`).
- Setiap dokumen punya judul, tujuan singkat, dan tautan ke PRD.
- Tabel untuk keputusan/parameter; langkah bernomor untuk prosedur.
- Kode dan nama field dalam `code`.
- Jangan menyalin isi PRD; tautkan ke section-nya.
- Perbarui dokumen di commit yang sama dengan perubahan kode terkait.

---

## 10. Decision log

Catat keputusan yang mengubah arah. Tambahkan baris baru, jangan hapus yang lama.

| Tanggal | Keputusan | Alasan |
|---|---|---|
| 2026-11-27 | Backend NestJS + Prisma + PostgreSQL 16 | Familiar, TypeScript, migrasi jelas |
| 2026-11-27 | MQTT, 1 device (tanpa batch) | Skala tugas kuliah |
| 2026-11-27 | Hapus login/batch/alarm/ekspor/audit | Fokus monitoring + katup |
| 2026-11-27 | Logika katup di firmware | Tetap aman saat internet mati |
| 2026-11-27 | Buffer RAM 1 jam | Simpel, cukup untuk outage demo |
| 2026-11-27 | Tanpa tabel command; pending command di memori | 1 device, TTL 60 detik |
| 2026-11-27 | Monorepo (apps/api, apps/web, firmware) | Satu repo untuk tugas |
| 2026-11-27 | Firmware via Arduino IDE; build dengan Arduino CLI | Familiar + reproducible |
| 2026-11-27 | Task tracking markdown (`docs/TASKS.md`) | Tidak butuh GitHub Issues |
| 2026-11-27 | Downsampling saat query, tanpa tabel agregat | Volume kecil, schema simpel |
| 2026-11-27 | Demo di LAN; VPS/domain & Basic Auth ditunda | Akses VPS belum tersedia; keputusan menyusul, tidak memblokir M1–M3 |
| 2026-11-27 | Firmware memakai injeksi alkohol virtual lewat perintah serial `SIM <mgL>` (opsi A) untuk uji M1.5, hanya aktif bila `KOPI_DEV_FEATURES=1`; build production memakai `-DKOPI_DEV_FEATURES=0` | MQ-3 unit ini 0,024–0,093 V sehingga otomasi alkohol berbasis sensor nyata tidak bisa diuji; `SIM` membuktikan state machine, konfirmasi 3 sampel, `max_open_s`, dan event tanpa memalsukan data sensor. Event diberi `simulated:true` agar tidak tertukar dengan data nyata |
| 2026-11-27 | Semua akuisisi sensor (ADS1115, DHT22, DS18B20) dan I/O jaringan berjalan di task core 0; loop core 1 hanya membaca snapshot | Terukur: `DHT::read()` memblokir 77 ms saat sensor dicabut dan `initAds()` 23 ms saat ADS terlepas. AC M1.1 (<20 ms) hanya bisa dipenuhi dengan memisahkan task |
| 2026-11-27 | `seq` di NVS direservasi per blok 32 dan ditulis oleh task jaringan, bukan loop | Tulis flash ~20 ms melanggar AC M1.1; reservasi blok menghindari aus flash (8640 tulis/hari turun jadi ~270) sekaligus menjamin `seq` tidak mundur setelah reboot |
| 2026-11-27 | `sensor_ok` mengikuti AC M1.2: `false` bila field yang dikirim `null` (termasuk karena belum terkalibrasi) | pH/MQ-3 yang belum dikalibrasi memang mengirim `null`; dashboard menampilkan "sensor error / belum terkalibrasi", bukan angka palsu |
| 2026-11-27 | Telemetry ditahan sampai NTP sinkron; record pra-NTP menyimpan `epoch=0` dan direkonstruksi dari uptime saat replay | Tanpa ini `recorded_at` bisa `1970-01-01` dan merusak urutan data di backend |
| 2026-11-27 | Perintah dev `ADSTEST` menambah scope kecil: memaksa bus error ADS untuk membuktikan re-init I2C | Jalur re-init tidak bisa dipicu tanpa mencabut kabel fisik di tengah uji; perintah ini hanya ada di build dev |
| 2026-11-27 | `r0_kohm` MQ-3 diisi **183,1 kΩ** (opsi B), ditandai `status: estimated_air_clean` | Port longgar diperbaiki + burn-in membuat `Vout` naik 0,024 → 0,259 V (stdev 1 mV, drift −0,009 V/jam). Nilai = Rs udara bersih sesuai HARDWARE §7.3. Ini **estimasi**, bukan R0 datasheet pada konsentrasi referensi; wajib diverifikasi uji uap alkohol (HARDWARE §7.5) dan ditinjau ulang bila `Vout` bergeser >20% |
| 2026-11-28 | Tetap memakai PubSubClient (QoS 0) untuk M1, dengan **pop tertunda** 1,5 s + kirim ulang saat reconnect | Uji uap alkohol membuktikan QoS 0 menghilangkan **15 record** saat WiFi putus (publish() hanya berarti "masuk socket"). Mengganti library berarti mengubah 1 dari 8 library terkunci dan menguji ulang seluruh jalur MQTT. Pop tertunda menurunkan kehilangan ke **0 record** pada uji 2 menit. **Residual risk:** bila broker sudah menerima tetapi koneksi putus sebelum jendela 1,5 s, record terkirim dua kali — dedupe `msg_id` backend menanganinya. Dijadwalkan ditinjau di M2.3 saat backend bisa mengukur data hilang |
| 2026-11-28 | Telemetry membawa `valve.trigger_value` (nilai mg/L yang memicu keputusan) | Tanpa ini, record pada detik transisi hanya menyimpan state tanpa bukti angka pemicu; audit keputusan katup jadi mustahil dari data mentah |
| 2026-11-28 | Event boot dikirim setelah NTP dengan `at: null`; event/heartbeat lain ditahan sampai NTP | Timestamp `1970-01-01` menyesatkan backend dan merusak urutan data. Waktu boot yang sebenarnya tidak diketahui alat, jadi `null` lebih jujur daripada menebak |
| 2026-11-28 | Replay in-flight maksimum 4 record dengan jendela konfirmasi 1,5 s (≈2,7 pesan/detik) | Memperketat konfirmasi menurunkan kehilangan data ke 0, tetapi memperlambat replay dari 5 ke ≈2,7 pesan/detik. PRD hanya menetapkan batas maksimum 5/detik, jadi sah. Pemulihan buffer penuh menjadi ≈133 s, dapat diterima karena buffer 1 jam praktis tidak pernah penuh pada 1 record/10 s |
| 2026-11-28 | `WiFi.persistent(false)` | Default `true` menulis kredensial ke NVS setiap `WiFi.begin()`. Setiap tulis flash mematikan cache instruksi kedua core dan menahan loop ~23 ms. Kredensial sudah ada di firmware, jadi persistensi tidak diperlukan |
| 2026-11-27 | Publish keluar (telemetry/event/status/ack) memakai **QoS 0**, menyimpang dari PRD §12.1 (QoS 1) | PubSubClient 2.8.0 tidak mendukung publish QoS 1 (hanya subscribe). Diganti library berarti mengganti 1 dari 8 library yang dikunci dan menguji ulang seluruh jalur. Mitigasi: `msg_id` unik + ring buffer + dedupe backend; ACK tidak dibuang saat publish gagal. Ditinjau ulang di M2.3 saat backend bisa mengukur data hilang |

Cara menambah: tambahkan baris dengan tanggal, keputusan satu kalimat, dan alasan singkat.
