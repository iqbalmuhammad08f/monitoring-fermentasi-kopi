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
| 2026-11-28 | Prisma **7.10.1** (CLI = client), TypeScript 5.9.3, NestJS 12 | Prisma `latest` saat itu 8.0.0-rc.36 sementara client stabil 7.10.1 → mismatch. NestJS 12 CLI menarik TypeScript 6; proyek dipin ke TS 5 karena ekosistem masih menguji TS 6. `@nestjs/schematics` tidak dipasang eksplisit agar peer `typescript@^6` tidak memaksa upgrade. |
| 2026-11-28 | Prisma 7 memakai `prisma.config.ts` + driver adapter `@prisma/adapter-pg`; URL koneksi tidak lagi di `schema.prisma` | Prisma 7 menghapus `datasource.url` dari schema (P1012) dan mewajibkan adapter saat membuat client. Semua akses DB tetap lewat Prisma; adapter hanya transport. |
| 2026-11-28 | Sesi PostgreSQL dipaksa **UTC** (`options: '-c timezone=UTC'`) | `@prisma/adapter-pg` menormalkan `timestamptz` dengan mengganti offset menjadi `+00:00` tanpa menggeser nilai. Dengan container `TZ=Asia/Jakarta`, semua waktu bergeser +7 jam dan filter SQL mentah meleset. Terbukti: query 15 menit mengembalikan 0 baris padahal ada 90. Memaksa UTC di koneksi lebih tahan daripada mengandalkan konfigurasi server. |
| 2026-11-28 | Dedupe ingest memakai UNIQUE `(device_id, msg_id)`; `P2002` diperlakukan **sukses (duplikat)** | QoS 0 membuat duplikat normal, bukan anomali. Unique constraint adalah satu-satunya penjaga yang benar saat dua pesan sama diproses bersamaan; pengecekan `findUnique` sebelum insert saja rawan race. Uji: 100 unik × 2 kiriman acak → tepat 100 baris. |
| 2026-11-28 | `received_at` = waktu server, `recorded_at` = waktu alat. `last_seen_at` memakai **waktu terima**, bukan `recorded_at` | Record replay (`buffered=true`) punya `recorded_at` lama tetapi membuktikan device hidup sekarang. Memakai `recorded_at` akan menandai device offline padahal baru mengirim 100 record. `received_at` tetap disimpan untuk audit keterlambatan. |
| 2026-11-28 | Payload `event` divalidasi + di-log, **tidak** disimpan ke tabel | PRD §11.2 melarang tabel audit/event. Event hanya dibutuhkan untuk badge dan log; menyimpannya berarti menambah tabel di luar kontrak. `heartbeat` tetap memperbarui `last_seen_at`. |
| 2026-11-28 | `null` sensor selalu disimpan sebagai SQL `NULL`, tidak pernah 0 | `ethanol_mg_l: null` berarti R0 belum diisi (otomasi alkohol nonaktif) — keadaan sah. Mengisi 0 akan tampak seperti "alkohol nol" dan menyesatkan grafik. Downsampling juga mempertahankan NULL agar gap tergambar. |
| 2026-11-28 | REST reading memakai bentuk bersarang yang sama dengan payload telemetry PRD §12.2 (`sensors`/`raw`/`valve`/`health`) | Frontend hanya perlu satu tipe untuk data live dan histori. Titik hasil downsampling menambahkan `samples` dan mengosongkan `msg_id`; tidak ada field yang diterjemahkan. |
| 2026-11-28 | Rentang default `/api/readings` mengikuti interval: `raw`=1 jam, `1m`=6 jam, `5m`=24 jam; tanpa parameter = 1 jam raw | Mengikuti pilihan grafik PRD §7.2. Bila kombinasi rentang+interval melebihi 1500 titik, bucket diperbesar otomatis (`coarsened:true`) alih-alih menolak request — dashboard tetap dapat grafik, pengguna diberi tahu resolusinya turun. |
| 2026-11-28 | Broker M2.5: `allow_anonymous false` + `passwd` dibuat dari `.env` oleh entrypoint bila belum ada; ACL memakai `pattern` + `%u` | Fresh clone harus bisa `docker compose up -d` tanpa langkah manual yang mudah terlewat. File `passwd` yang sudah ada tidak pernah ditimpa, jadi user tambahan aman. Pola `%u` mengikat topik ke username, sehingga username device WAJIB sama dengan `device_id`; satu ACL berlaku untuk semua device. |
| 2026-11-28 | ACL memisahkan hak tulis: device tidak boleh menulis `config`/`command`, backend tidak boleh menulis `telemetry` | Tanpa pemisahan ini, device bisa memalsukan config-nya sendiri atau backend bisa memalsukan data sensor. Keduanya diuji dan ditolak broker. |
| 2026-11-28 | Verifikasi penolakan ACL dilakukan lewat subscriber, bukan exit code `mosquitto_pub` | `mosquitto_pub` QoS 0 tetap exit 0 saat pesan dibuang ACL; mengandalkan exit code akan memberi kesimpulan salah. Skrip `tools/verify-m2-broker.py` menangkap pesan untuk membuktikan. |
| 2026-11-28 | `calibration.*.calibrated_at` memakai **epoch detik (integer)**, menyimpang dari contoh ISO-8601 di PRD §12.4 | Firmware v1.1 mem-parse field ini dengan `v["calibrated_at"].is<int64_t>()`; string ISO diabaikan dan tersimpan sebagai null, sehingga jejak waktu kalibrasi hilang. Backend mengikuti bentuk yang benar-benar dipakai alat. Bila firmware diperbaiki di masa depan, migrasi nilai epoch→ISO harus dilakukan bersama. |
| 2026-11-28 | `DEFAULT_CONFIG.calibration.mq3.r0_kohm` = **183,1 kΩ** (bukan null), `status: estimated_air_clean` | Null berarti otomasi alkohol nonaktif. Alat nyata sudah memakai 183,1 kΩ sejak config v33, jadi device baru dari seed tidak boleh mendapat default yang membuat otomasi mati. Nilai tetap ditandai estimasi (HARDWARE §7.3) dan wajib ditinjau bila `Vout` bergeser >20%. |
| 2026-11-28 | Config DB diselaraskan dari **alat** (sumber kebenaran), bukan sebaliknya, memakai `tools/sync-device-config.py` | Config yang benar-benar dipakai ada di NVS firmware; DB bisa tertinggal bila config pernah diubah lewat MQTT langsung saat uji M1. Tool membaca `CFG` lewat serial TANPA reset (reset menghapus ring buffer), menampilkan diff, dan hanya menulis dengan `--apply`. Field PRD yang tidak di-round-trip firmware (`calibration.mq3.status`) dipertahankan, tidak dihapus. |
| 2026-11-28 | Jangan menjalankan `npm run build` saat `npm run start:dev` aktif | `nest build` menghapus `dist/` yang sedang dipakai watcher. Terbukti menyebabkan API mati 60 detik dan **5 record hilang** (16359–16363) karena QoS 0 tanpa subscriber. Untuk memeriksa tipe cukup `npm run typecheck` yang tidak menulis `dist/`; bila perlu build, hentikan dev server dulu. |
| 2026-11-28 | Frontend dipindah ke `apps/web` dari repo `Cleonixx/dashboard-fermentasikopi` | Repo itu ditulis untuk perangkat lain: endpoint `/api/devices/{id}/telemetry`, payload `{dev_id, ts, tmp, ph, etoh}`, 3 metrik dengan etanol satuan ppm, siklus 5 menit, dan tanpa kontrol katup. Kontrak backend kita berbeda total (`/api/overview`, `/api/readings`, 5 sensor, etanol mg/L), jadi hanya lapisan visual yang dipakai ulang. Monorepo menjaga dokumentasi + kode + deploy dalam satu commit. |
| 2026-11-28 | Browser **tidak** terhubung langsung ke MQTT; semua data lewat REST + WebSocket backend | `mqttTelemetrySource.ts` lama mengirim `VITE_MQTT_USERNAME`/`PASSWORD` ke bundle JS — siapa pun bisa membuka DevTools dan mendapat kredensial broker, lalu memalsukan telemetry atau membaca data device. Selain itu ACL memisahkan hak tulis device vs backend; klien browser tidak punya tempat yang sah di model itu. Backend menjadi satu-satunya penjaga kontrak dan dedupe. Konsekuensi: perlu listener WebSocket Mosquitto **tidak** diperlukan, dan broker tidak perlu dibuka ke internet untuk dashboard. |
| 2026-11-28 | Panel siklus 5 menit (EXHAUST/STABILIZING/ACQUIRING) dihapus, diganti panel katup AUTO/MANUAL + OPEN/CLOSED | Firmware v1.1 tidak punya state machine siklus; yang ada adalah `valve.state (open/closed)` + `valve.mode (auto/manual)` dengan alasan transisi (`valve.reason`) dan `trigger_value`. Mempertahankan animasi 05:00 berarti dashboard menampilkan keadaan yang tidak pernah terjadi di alat — akan jadi pertanyaan pertama penguji dan menyulitkan audit keputusan katup. |
| 2026-11-28 | M0.5 **selesai**: VPS `104.234.177.60` (Ubuntu 24.04.3, 5,8 GB RAM) + domain `iqbalaja.my.id` tersedia | Deployment tidak lagi terbatas di LAN. DNS `@`, `www`, dan `mqtt` sudah mengarah ke VPS. Konsekuensi: rencana "demo di LAN" di PRD §8.5 diganti deploy VPS, dan keputusan Basic Auth reverse proxy untuk demo publik menjadi relevan (M4.3). |
| 2026-11-28 | MQTT alat→VPS memakai **TLS 8883** di `mqtt.iqbalaja.my.id`; port 1883 tidak diekspos ke internet | PRD §8.5 dan §14 mewajibkan TLS untuk trafik di luar LAN. Listener 1883 tetap ada **hanya** di jaringan internal Docker (tanpa `ports:`), sehingga backend dan healthcheck tidak berubah. Konsekuensi: firmware butuh `WiFiClientSecure` + CA root dan harus di-reflash (M3/M4); `MQTT_DEVICE_PASSWORD` di `.env` VPS wajib sama dengan `config.h` alat. |
| 2026-11-28 | `apps/web` berdiri sendiri (bukan npm workspaces); SETUP §7 dikoreksi | Root repo tidak punya `package.json`, padahal SETUP §1 menyebut "pakai npm workspaces". Menambah workspaces berarti mengubah cara `apps/api` meng-install dan berisiko memecah lockfile yang sudah terverifikasi M2. Frontend cukup `npm install` di direktorinya sendiri, dan Docker build-nya terisolasi. |
| 2026-11-28 | `parseTopic()` mendukung channel **dua level** (`config/ack`, `command/ack`); topik dikenali berdasarkan jumlah segmen setelah prefix | Blocker M3.2: versi M2 memaksa `parts.length === prefix + 2`, sehingga ACK 3 level selalu dianggap topik asing dan `PUT /api/config` tidak akan pernah keluar dari `pending`. ACL broker sudah mengizinkan keduanya, jadi tidak ada perubahan ACL |
| 2026-11-28 | ACK config/command dihubungkan lewat **bus domain in-process** (`common/events/domain-events.service.ts` + `EventsModule` global), bukan impor modul langsung | `MqttModule` harus memproses ACK, sementara config/valve butuh MQTT untuk publish — impor langsung membentuk siklus Nest. Bus menjaga arah dependensi satu arah dan tetap bertipe kuat (bukan string event bebas). Listener ACK juga memakai jalur yang sama untuk memicu emit WebSocket |
| 2026-11-28 | `PUT /api/config` memakai **merge semantik firmware** (`undefined` diabaikan, `null` dipertahankan) dan **validasi cermin `configApplyJson`** di backend | Firmware menerima config parsial; tanpa merge yang identik, validasi backend bisa meloloskan config yang kemudian ditolak alat (dashboard macet di `pending` lalu `rejected`). `null` harus dipertahankan karena `r0_kohm: null` adalah perintah mematikan otomasi, bukan "jangan ubah". Salinan aturan ada di `modules/config/config-validator.ts` dan wajib diperbarui bila firmware berubah |
| 2026-11-28 | `POST /api/valve` mengembalikan **HTTP 200** (bukan 201 bawaan Nest) | Perintah tidak membuat resource baru; ia mengubah state alat yang sudah ada. Frontend membaca `status` dari body, dan 201 menyesatkan klien yang memeriksa `response.ok` + `status === 200` |
| 2026-11-28 | Pending command in-memory menyimpan `from`/`to` state katup lewat **cache** (`valve-state-cache.service.ts`), diisi dari telemetry/event terakhir | `command/ack` hanya membawa state SESUDAH eksekusi; `valve.changed` (PRD §12.6) butuh `from`. Cache ini **bukan** perhitungan ulang keputusan katup (CONVENTIONS §5) — hanya memori nilai terakhir yang dilaporkan alat, hilang saat restart (`from: null` sampai telemetry berikutnya) |
| 2026-11-28 | Frontend tetap **tanpa** `mqtt.js`; `socket.io-client` jadi satu-satunya klien realtime | Sudah dicatat bahwa browser tidak boleh bicara MQTT langsung. Menghapus dependensi `mqtt` dari `apps/web` membuat kebocoran kredensial broker secara struktural mustahil, bukan sekadar dilarang |
| 2026-11-28 | `tools/serial-monitor.py` **me-reset board** (DTR/RTS); uji end-to-end katup/config tidak boleh berjalan bersamaan dengan serial monitor | Saat uji nyata, membuka serial monitor membuat alat reboot → offline 60 s → `POST /api/valve` 409 dan pemeriksaan gagal. Itu artefak alat uji, bukan bug backend. Untuk membaca `CFG` tanpa reset, gunakan `tools/sync-device-config.py` |
| 2026-11-28 | Grafik dashboard memakai **small multiples**: lima baris, satu metrik per baris, sumbu-Y sendiri, sumbu-X waktu bersama | Satu bidang dengan lima sumbu-Y sudah dicoba dan terbukti tidak terbaca: skala °C 18–32, %RH 60–90, pH 3,8–5,5, dan mg/L 0–3 saling menimpa sehingga bentuk kurva hilang dan label bertabrakan. Small multiples menjaga tren tetap bisa dibandingkan secara vertikal tanpa mengorbankan keterbacaan |
| 2026-11-28 | Klien realtime memakai `io(url, { path: '/ws' })`; argumen pertama `io()` adalah **origin**, bukan path | `io('/ws')` dibaca socket.io sebagai *namespace* di path default `/socket.io/`, sehingga tidak pernah tersambung ke gateway NestJS dan badge selamanya "MENYAMBUNG". Terbukti di browser: tidak ada frame `42[...]` masuk. `VITE_WS_URL` menerima path (`/ws`) maupun URL penuh (`ws://host:3000/ws`) |
| 2026-11-28 | Status config final disimpan **per versi** di frontend; respons HTTP `PUT /api/config` tidak boleh menurunkan status yang sudah di-ACK | `config/ack` lewat WebSocket bisa tiba sebelum respons HTTP selesai. Respons membawa `status:"pending"` (kondisi saat disimpan), sehingga `applied` tertimpa dan drawer terus menampilkan "Menunggu ACK alat…". Menyimpan ACK di ref per versi membuat sumber yang lebih baru selalu menang |
| 2026-11-28 | Recharts dimuat lewat `React.lazy` (chunk terpisah ≈422 KB); shell + kartu + panel katup ≈318 KB | Grafik adalah dependensi terbesar dan tidak dibutuhkan untuk melihat status alat. Memisahkannya membuat tampilan awal lebih cepat tanpa mengubah perilaku; `Suspense` menampilkan `ChartSkeleton` yang sudah ada |
| 2026-11-28 | `apps/web/src/legacy/` dihapus setelah M3.4 | Kerangka visual lama hanya berguna sebagai referensi selama lapisan data dirombak. Setelah dashboard baru terbukti dengan alat nyata, menyimpannya berarti memelihara kode mati yang memakai kontrak `{dev_id, ts, tmp}` yang sudah dihapus |
| 2026-11-28 | Produksi memakai **Caddy di depan Nginx `web`**, bukan Caddy menggantikan Nginx | Nginx sudah memegang SPA fallback, cache aset, `proxy_read_timeout 90s` untuk ACK config, dan header WebSocket sejak M3. Menduplikasi aturan itu di Caddy berarti dua sumber kebenaran. Caddy hanya menangani TLS, Basic Auth, redirect `www`, dan ACME webroot untuk `mqtt.*`. |
| 2026-11-28 | `docker-compose.prod.yml` adalah **override** (`-f docker-compose.yml -f docker-compose.prod.yml`), bukan file mandiri | Menghindari duplikasi definisi image/env; dev tetap `docker compose up -d` dan produksi menambahkan port, TLS, Caddy, log rotation. Konsekuensi: setiap perintah produksi WAJIB menyebut kedua `-f`. |
| 2026-11-28 | 1883 di produksi memakai `ports: !override` menjadi `8883` saja; passwd broker dipindah ke volume data | `ports` di Compose *merge* (menambah), bukan mengganti — tanpa `!override` 1883 tetap terbuka. Passwd di `/mosquitto/config` hilang saat container dibuat ulang karena bind mount read-only, sehingga user device harus berada di `/mosquitto/data`. |
| 2026-11-28 | Sertifikat Let's Encrypt diterbitkan dengan **webroot** `/srv/acme`, bukan `--standalone` | Caddy memegang port 80, jadi `--standalone` gagal saat renew. Block `http://mqtt.iqbalaja.my.id` di Caddyfile menyajikan tantangan HTTP-01 dari volume yang sama. `renew_hook` certbot menjalankan `deploy-cert.sh --skip-certbot` agar salinan di `certs/` + SIGHUP Mosquitto ikut diperbarui. **Diganti 29 Nov 2026** — lihat baris `deploy-hook` di bawah. |
| 2026-11-28 | Basic Auth dipasang di **seluruh situs** (dashboard, `/api`, `/ws`) | PRD §14/§15: dashboard tanpa login bisa membuka katup dan mengubah ambang. Melindungi hanya panel kontrol akan butuh perubahan kode dan pengujian ulang frontend; melindungi seluruh origin adalah lapisan yang sudah tersedia di reverse proxy. Kredensial di `.env`, hash bcrypt wajib dikutip karena `$`. |
| 2026-11-28 | Pesan 404 "belum ada device" **tidak lagi** menyuruh `npm run seed:demo` | Pesan lama muncul di dashboard produksi saat database masih kosong, dan menyarankan tindakan yang dilarang di produksi. Device dibuat otomatis oleh ingest telemetry pertama (`DeviceService.ensureDevice`); frontend memperlakukan 404 ini sebagai keadaan "menunggu sampel pertama", bukan banner gangguan. |
| 2026-11-28 | Deploy VPS memakai **bare repo + `post-receive` hook** di `/srv/monitoring-kopi/repo.git` | Tidak ada remote publik; `git push vps main` langsung checkout + `compose up -d --build` di VPS. `checkout -f` tidak menghapus file untracked sehingga `.env`, `certs/`, dan `backup/` aman, dan deploy selalu berasal dari commit yang sama dengan dokumentasi. |
| 2026-11-28 | Image API harus menyalin **seluruh folder `prisma/`**, bukan hanya `schema.prisma` | Bug deploy nyata: `migrate deploy` melaporkan "No migration found" lalu API jalan dengan tabel yang tidak ada (`devices` tidak eksis) tanpa error saat start. Menyalin folder migrasi membuat deploy gagal keras bila migrasi bermasalah, bukan diam-diam kosong. |
| 2026-11-28 | MQTT alat memakai **TLS 8883 dengan CA tersemat** (`ca-roots.h`, ISRG Root X1+X2); verifikasi hostname aktif, **bukan** `setInsecure()` | Tanpa verifikasi, siapa pun di jalur jaringan bisa menyamar sebagai broker dan memalsukan perintah katup. Verifikasi hostname sudah otomatis karena `PubSubClient` memanggil `connect(host, port)` → mbedTLS `set_hostname`. Biaya terukur: +92 KB flash, −45 KB heap. |
| 2026-11-28 | `MQTT_PORT` **diturunkan** dari `MQTT_USE_TLS` di `settings.h`, tidak lagi ditulis di `config.h` | Kombinasi port/mode yang tidak cocok adalah penyebab kegagalan yang paling sering, dan gejalanya menyesatkan (`Protocol error`, bukan pesan konfigurasi). Satu sumber kebenaran menghilangkan seluruh kelas kesalahan itu. |
| 2026-11-28 | `networkTask` memakai stack **12 KB** (dari 8 KB) pada build TLS | Handshake mbedTLS memakai rantai sertifikat (leaf + 3 CA) dan buffer record di stack. Kekurangan stack muncul sebagai `Stack canary watchpoint triggered (kopi-net)` — panic yang tidak menyebut TLS sama sekali. Biaya RAM 4 KB diambil dari heap yang tersisa 114 KB. |
| 2026-11-28 | Firmware mencetak `lastError()` mbedTLS dan heap sebelum/sesudah handshake | `state=-2` dari PubSubClient tidak membedakan CA salah, hostname tidak cocok, dan sertifikat kedaluwarsa. Pesan mbedTLS + delta heap membuat diagnosis bisa dilakukan dari serial saja, tanpa menebak. Socket juga di-`stop()` eksplisit saat gagal agar buffer sesi tidak menahan heap untuk percobaan berikutnya. |
| 2026-11-28 | `config.h` alat **mengikuti** `MQTT_DEVICE_PASSWORD` di `.env` VPS, bukan sebaliknya | Broker adalah sumber kebenaran kredensial (passwd dibuat dari `.env`); `config.h` hanya konsumen. Mengubah `.env` berarti mengubah backend juga, sehingga arah sebaliknya berisiko memutus dua klien sekaligus. |
| 2026-11-28 | Kehilangan data pada QoS 0 **tetap diterima** untuk M4.1 meski terukur 1 dari 143 record (0,7%) saat RSSI −80 dBm | Peningkatan ke publish QoS 1 berarti mengganti PubSubClient (1 dari 8 library terkunci) dan menguji ulang seluruh jalur MQTT + replay + dedupe, di luar anggaran M4. Data yang hilang terdeteksi lewat `seq` yang tidak berurutan dan `publish_failures` di heartbeat, jadi tidak senyap. Keputusan ditinjau bila kehilangan >1% pada kondisi sinyal normal. |
| 2026-11-29 | Domain dashboard pindah ke **`fermenter-kopi.iqbalaja.my.id`**; `iqbalaja.my.id` & `www` tidak lagi dilayani | Keputusan pemilik. DNS apex/www dibiarkan menunjuk parking hosting. Broker TETAP di `mqtt.iqbalaja.my.id` sehingga firmware tidak perlu di-reflash. |
| 2026-11-29 | Sertifikat dashboard diterbitkan **Caddy sendiri** (TLS-ALPN), sertifikat Mosquitto dari **certbot** dengan SAN `fermenter-kopi.*` + `mqtt.*` | Caddy lebih dulu meminta cert saat dilayani untuk dashboard, jadi certbot tidak perlu lagi menangani dashboard. Mosquitto butuh file di disk sehingga tetap certbot. Dua cert berbeda = dua jalur pembaruan yang harus dimonitor. |
| 2026-11-29 | Penyalinan cert ke Mosquitto memakai **`renewal-hooks/deploy/`**, BUKAN `renew_hook` di file renewal | `certbot certonly` menghapus `renew_hook` tanpa peringatan (terbukti saat pindah domain). Bila tidak diperbaiki, cert Mosquitto berhenti diperbarui dan alat gagal handshake saat cert lama kedaluwarsa. `renewal-hooks/deploy/` tidak disentuh `certonly`. |
| 2026-11-29 | `deploy-cert.sh` **menolak** menyalin cert bila SAN tidak memuat hostname dashboard DAN `mqtt.*` | Cert yang kehilangan `mqtt.*` tetap dipasang ke Mosquitto dan memutus semua alat, tanpa error di server. Pemeriksaan SAN mengubah kegagalan senyap menjadi kegagalan keras sebelum broker disentuh. |
| 2026-11-29 | Header dashboard memakai **brand statis "Fermenter Kopi"**; nama & lokasi device pindah ke subjudul | `device.name` bisa berganti bila ada unit kedua, sedangkan brand harus tetap. Mengubah `device.name` menjadi nama brand akan mencampur identitas alat dengan identitas aplikasi. |
| 2026-11-30 | Header hanya menampilkan brand "Fermenter Kopi"; subjudul nama/lokasi device dan baris `device_id · FW` dihapus, footer halaman dihapus | Semua informasi itu duplikat: device_id & firmware ada di panel Spesifikasi Alat, status LIVE/POLL ada di badge header, resolusi `RAW 10 S` ada di tab bar. Judul dua baris + footer hanya menambah tinggi tanpa menambah informasi. |
| 2026-11-29 | DHT22 dibaca dengan **driver sendiri** (`dht22.cpp`), bukan `DHT::read()` dari library | Library DHT 1.4.7 membungkus 41 pulsa dengan `InterruptLock` (= `noInterrupts()`) dan timeout 1 ms per pulsa. Bila pin DHT22 mengambang, interrupt CPU0 mati hingga ~41 ms sementara core 0 juga menjalankan WiFi/TLS/MQTT dan akses `digitalRead()` per iterasi — hasilnya `Guru Meditation: Interrupt wdt timeout on CPU0`. Terbukti di lapangan 29 Nov 2026 (5 reboot dalam 8 menit, backtrace menunjuk `DHT::expectPulse`). |
| 2026-11-29 | Driver DHT22 tetap **mengunci interrupt**, tetapi hanya selama frame 40 bit (`portENTER_CRITICAL`, anggaran <=12 ms, terukur ~6 ms), dan bit-banging dijalankan dari **IRAM** dengan register GPIO langsung | Task sensor berbagi core 0 dengan WiFi/TLS/MQTT. Tanpa penguncian, preemption menggeser tepi pulsa dan ~50% frame gagal checksum (terukur 5 OK / 4 gagal dalam 45 s), sedangkan driver yang sama 100% OK di `cek-sensor` yang tanpa WiFi. `digitalRead()` ada di flash; memanggilnya di dalam kunci berisiko panic saat core lain menulis NVS, jadi `waitLevel()`/`readFrame()` dibuat `IRAM_ATTR`+`noinline` dan membaca `GPIO_IN_REG`. Kunci berbatas waktu ini tidak memicu INT_WDT. |
| 2026-11-29 | Kegagalan DHT22 **tidak** memblokir telemetry; nilainya `null` dan `dhtFailStreak` naik | DHT22 adalah satu-satunya sensor yang butuh bit-banging timing-kritis. Data suhu/pH/alkohol dari DS18B20+ADS1115 tetap dikirim, sehingga satu sensor rusak tidak menghentikan seluruh monitoring. |
| 2026-11-29 | Driver DHT22 menandai **`pinFloating`** bila 40 bit semuanya `1` (raw `FF FF FF FF FF`) | Pola itu berarti tidak ada sensor yang menjawab (kabel putus/lepas), bukan data rusak. Tanpa deteksi ini kegagalan dilaporkan sebagai "checksum salah" yang mengarahkan diagnosis ke bug software — kesalahan yang sempat terjadi saat investigasi ini. |
| 2026-11-29 | `esp_reset_reason()` dicetak saat boot dan dikirim di event boot (`reset_reason`, `reset_reason_name`); backend menaikkan level log ke WARN bila bukan POWERON | Sebelum ini, reboot lapangan hanya terlihat sebagai "dashboard offline" tanpa sebab. Backend sekarang membedakan brownout (1/15), panic (3), dan watchdog (4/5) tanpa perlu membuka serial monitor di lokasi alat. |
| 2026-12-02 | `RL` MQ-3 dikoreksi dari asumsi **10 kΩ** menjadi **1,0 kΩ** (terukur multimeter); `R0`/`Rs` diskalakan ulang 183,1 → **18,31 kΩ** | Nilai resistor diukur langsung dengan daya lepas setelah keraguan 10 kΩ vs 1 kΩ sejak M0.4. `RL` hanya muncul di `Rs = ((Vcc−Vout)/Vout)·RL` dan `R0`, sehingga `ratio = Rs/R0` dan semua estimasi alkohol/ambang tegangan **tidak berubah**; yang salah hanya angka absolut yang dilaporkan. Default config, `app-config.h`, `cek-sensor`, HARDWARE §7, dan HARDWARE-CHECK §1.1 diselaraskan. |
| 2026-12-02 | Kalibrasi pH memakai **satu titik buffer pH 7 + slope asumsi 0,179 V/pH**; titik 2 (`2,679 V @ pH 6,00`) diturunkan, bukan diukur | Buffer 4,01/6,86 belum tersedia, sedangkan firmware/backend hanya menerima dua titik. Menolak kalibrasi berarti `ph` selamanya `null` dan dashboard tidak bisa mendemokan pH. Konsekuensi: **akurasi absolut hanya sebaik slope asumsi** (error 0,01 V/pH ≈ 0,25 pH di ujung bawah rentang). Titik 2 tidak boleh dilaporkan sebagai hasil buffer 6,00. Drawer dashboard punya mode "satu titik" yang menghitung V2 dari slope; validasi firmware/backend ditambah syarat `pH1 ≠ pH2` (sebelumnya dua titik dengan label pH sama menghasilkan slope tak terdefinisi). |
| 2026-12-02 | Rangkaian **tanpa level shifter** (ADS1115 VDD 5 V langsung ke GPIO21/22); `i2c_level_shifter` di config menjadi `false` | Keputusan pemilik alat saat merakit ulang di breadboard. Ini **menyimpang dari PRD §13.1 dan HARDWARE §4** yang mewajibkan shifter untuk VDD 5 V: modul menarik SDA/SCL ke 5 V sementara ESP32 tidak 5 V tolerant. Dicatat sebagai **risiko terbuka**, bukan keputusan yang disetujui: kegagalannya bisa muncul sebagai I2C mati mendadak/pin rusak permanen. Mitigasi berikutnya: pasang BSS138, atau pindah VDD ke 3,3 V + pembagi 2:1 di MQ-3. |
| 2026-12-03 | Ambang sensor diturunkan dari literatur laporan: suhu must **24/30 °C** dan pH **3,9/5,4**; suhu udara, RH, dan ambang alkohol tetap asumsi/spesifik alat | PRD §10.2 sebelumnya mengaku sendiri bahwa semua angka adalah "nilai awal untuk demo". Dua parameter punya rujukan langsung di laporan: suhu proses 20–30 °C dan kritis > 30 °C [2], rentang terkontrol 24–32 °C [3], serta pH lendir awal 5,29–5,41 dan akhir 3,90–4,50 [1]. Irisan kedua sumber dipakai agar peringatan tidak bertentangan dengan ambang kritis. Ambang ini **tidak** menggerakkan katup — hanya sorotan kartu dashboard — sehingga perubahan tidak berisiko pada aktuasi. |
| 2026-12-03 | `ph_max` alat **dikembalikan 5,7 → 5,4** (bukan 5,5 seperti default lama) | Nilai 5,7 tersisa dari uji M4.1 (`TASKS.md` mencatat "ph_max 5,7 tersimpan di alat") dan tidak pernah dikembalikan. Karena ambang pH kini diturunkan dari literatur [1], nilai kembali ke 3,9/5,4 sekaligus menutup selisih kode-vs-alat yang sebelumnya menjadi kelas bug berulang (bandingkan kasus `r0_kohm`). |
| 2026-12-03 | Kartu pH akan terus disorot "di luar rentang" sampai kalibrasi dua titik dilakukan | Data alat nyata menunjukkan pH ≈6,0 (rentang 5,0–6,99) padahal rentang proses literatur 3,90–5,41. Penyebabnya kalibrasi satu titik + slope asumsi, bukan ambang yang terlalu ketat. Ambang **tidak** dilonggarkan untuk menyembunyikan gejala; perbaikannya ada di M4.2 (buffer 4,01/6,86). |
| 2026-12-04 | `sensor_ok` diturunkan dari **nilai final record**, bukan hitungan sampel per 2 s | Sebelumnya `validEth++` per sampel bisa true sementara rata-rata tegangan agregat jatuh di bawah ambang, sehingga payload bisa berisi `ethanol_mg_l` non-null dengan `sensor_ok.mq3 = false` (atau sebaliknya). Flag kesehatan harus konsisten dengan angka yang benar-benar dikirim. `mq3` dinilai dari tegangan mentah, bukan `ethanolMgL`, supaya `SIM` tidak membuat sensor mati tampak sehat. |
| 2026-12-04 | `mq3_v` negatif diperlakukan sebagai **offset GND/jalur 5 V**, bukan kesalahan `RL` | Pembagi pasif `Vout = Vcc × RL / (Rs + RL)` tidak mungkin menghasilkan tegangan negatif, dan `RL` tidak dipakai menghitung `mq3_v`/validitas. Nilai −0,038 V berarti ADS1115 melihat pin di bawah GND-nya (masih dalam batas −0,3 V), biasanya karena heater ±150 mA menaikkan GND modul saat kontaknya buruk. Nilai **tidak** di-clamp: tetap dikirim apa adanya + label di UI/serial, supaya gejala terlihat dan bisa didiagnosis. |
| 2026-12-07 | OpenAPI disajikan di `/api/docs` + `/api/docs/json` **hanya saat `NODE_ENV != production`** | PRD §12.5 meminta "mode dev". Modul `DocsModule` tidak diimpor sama sekali di produksi, jadi route benar-benar 404 (bukan hanya disembunyikan), dan tidak menambah payload/permukaan serangan di VPS. Halaman `/api/docs` dirender dari objek spec sebagai HTML biasa tanpa JavaScript/CDN, sehingga bisa dibuka tanpa internet dan tanpa menambah dependency runtime. |
| 2026-12-07 | Spesifikasi OpenAPI **ditulis tangan dan statis**, bukan digenerate dari DTO | Semua tipe respons masih `interface` sehingga tidak bisa diintrospeksi; mengubahnya menjadi class berdekorasi akan menyentuh 6 modul hanya untuk dokumentasi. Kontrak REST sudah stabil dan dipakai frontend/firmware/skrip, jadi membekukannya lebih murah. Risikonya drift, karena itu ada `npm run openapi:check` yang membandingkan route controller dengan `paths` di dokumen dan **gagal** bila tidak cocok. |

Cara menambah: tambahkan baris dengan tanggal, keputusan satu kalimat, dan alasan singkat.
