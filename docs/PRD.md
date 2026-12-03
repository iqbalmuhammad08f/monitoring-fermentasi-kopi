# PRD — Sistem Monitoring Fermentasi Kopi (IoT)

| Field | Nilai |
|---|---|
| Versi | 1.1 (Simplified MVP + M0) |
| Tanggal | 27 November 2026 |
| Pemilik | Tim Backend & IoT |
| Status | Final draft untuk implementasi |
| Cakupan dokumen | Firmware ESP32, Mosquitto, backend NestJS, PostgreSQL, kontrak dashboard |
| Di luar dokumen | Desain UI/UX detail, kode frontend, desain PCB |

**Riwayat revisi**

| Versi | Tanggal | Perubahan |
|---|---|---|
| 0.1 | 27 Nov 2026 | Draft awal |
| 0.2 | 27 Nov 2026 | Temuan hardware (ADS1115 5 V, pH 2,50 V @ pH 7, MQ-3) dan deployment |
| 1.0 | 27 Nov 2026 | Penyederhanaan: hapus login, batch, alarm, ekspor, audit; tambah panel pengaturan; buffer RAM 1 jam; satu halaman dashboard |
| 1.1 | 27 Nov 2026 | Tambah M0 — persiapan (dokumentasi & skeleton repo); struktur monorepo |

---

## 1. Ringkasan

Sistem ini memantau fermentasi kopi dengan satu alat ESP32 yang membaca lima besaran: suhu must (DS18B20), suhu & kelembaban udara (DHT22), pH (probe pH via ADS1115), dan estimasi alkohol/gas (MQ-3 via ADS1115). Data dikirim lewat MQTT ke backend di VPS, disimpan di PostgreSQL, dan ditampilkan di satu halaman dashboard secara near real-time.

Sistem juga mengendalikan satu katup gas buang (solenoid, GPIO 17) secara otomatis berdasarkan bacaan MQ-3, dengan tombol override manual dari dashboard. Tidak ada login, batch, alarm, atau ekspor — fokus hanya pada monitoring dan kontrol katup.

### 1.1 Keputusan yang sudah disepakati

| Topik | Keputusan |
|---|---|
| Stack backend | Node.js + TypeScript (NestJS + Prisma) |
| Database | PostgreSQL 16 |
| Containerization | Backend, Mosquitto, PostgreSQL, reverse proxy via Docker Compose. Firmware **tidak** di-container. |
| Deployment | VPS cloud; sementara development lokal karena akses VPS & domain belum tersedia |
| Protokol perangkat | MQTT (Mosquitto, TLS di produksi) |
| Skala | 1 alat (`fermenter-01`) |
| Monitoring | Nilai real-time + grafik 1 jam / 6 jam / 24 jam |
| Katup | Otomatis berbasis MQ-3 + manual (Buka / Tutup / AUTO) |
| Alarm | Hanya badge status, tanpa tabel alarm |
| Autentikasi | **Tanpa login** (dashboard terbuka) |
| Batch | **Tidak ada**; reading kontinu |
| Kalibrasi & ambang | Panel pengaturan di dashboard |
| Buffer offline | RAM 1 jam (hilang saat reboot) |
| Ekspor | Tidak ada |
| Konteks | Tugas kuliah; prioritas simpel, bisa didemokan, dan terdokumentasi |

---

## 2. Latar Belakang & Masalah

Fermentasi kopi dipengaruhi suhu, pH, dan akumulasi gas. Pemantauan manual dilakukan sesekali sehingga:

1. Perubahan kondisi antar-pengamatan tidak tercatat.
2. Operator harus berada di lokasi untuk membuka katup gas.
3. Tidak ada grafik historis untuk melihat tren.
4. Tidak ada cara cepat memantau alat dari jauh.

Sistem ini menjawabnya dengan pencatatan otomatis tiap 10 detik, grafik histori, dan kontrol katup otomatis/manual dari dashboard.

---

## 3. Tujuan & Non-Tujuan

### 3.1 Tujuan (MVP)

1. Mencatat lima sensor tiap 10 detik dan menyimpannya secara kontinu.
2. Menampilkan nilai terbaru dan grafik histori 1 jam / 6 jam / 24 jam.
3. Membuka/menutup katup gas otomatis berdasarkan ambang alkohol dengan hysteresis.
4. Menyediakan kontrol manual Buka / Tutup / Kembali ke AUTO.
5. Menyediakan panel pengaturan untuk kalibrasi pH, R0 MQ-3, ambang, dan parameter katup.
6. Menampilkan badge status: online/offline, sensor error, buffer pending, status config, mode katup.
7. Tetap mengumpulkan data saat internet putus hingga 1 jam (buffer RAM) dan mengirim ulang saat online.

### 3.2 Non-Tujuan (MVP)

- Login, user, role, dan audit log.
- Batch fermentasi dan perbandingan antar-batch.
- Alarm, acknowledge, dan notifikasi eksternal (Telegram/WA/email).
- Ekspor CSV/PDF dan laporan.
- Multi-device, multi-lokasi, multi-tenant.
- OTA firmware.
- Prediksi/ML.
- Aplikasi mobile native.
- Kontrol lebih dari satu aktuator.

---

## 4. Metrik Keberhasilan

| Metrik | Target MVP |
|---|---|
| Kelengkapan data | ≥ 99% interval 10 detik tersimpan selama 24 jam uji |
| Latensi data → dashboard | ≤ 2 detik (p95) |
| Kehilangan data saat offline | 0 untuk outage ≤ 1 jam |
| Akurasi waktu | Selisih timestamp alat vs server ≤ 2 detik setelah NTP sync |
| Kontrol katup | Tidak ada osilasi buka-tutup > 2 kali/menit; setiap transisi tercatat di log |
| Kemudahan demo | Alur monitoring → kontrol → pengaturan selesai < 3 menit |
| Biaya operasional | ≤ Rp 150.000/bulan (VPS kecil) |

---

## 5. Pengguna & Akses

| Peran | Deskripsi | Hak akses |
|---|---|---|
| Pengguna | Operator/pemilik/dosen/penguji | Buka dashboard, lihat data & grafik, kontrol katup, ubah pengaturan |

- **Tidak ada login.** Siapa pun yang bisa membuka URL dashboard dapat melihat data, mengontrol katup, dan mengubah pengaturan.
- Tidak ada tabel user, JWT, atau role.
- **Keamanan:** dashboard tidak boleh diekspos langsung ke internet tanpa perlindungan. Untuk demo, jalankan di LAN atau pasang **Basic Auth di reverse proxy** (Caddy/Nginx). Ini bukan fitur aplikasi, hanya lapisan tambahan.

---

## 6. Ruang Lingkup

### 6.1 Termasuk MVP

- Firmware ESP32: WiFi, MQTT, NTP, buffer RAM 1 jam, logika katup, config dari server.
- Broker MQTT dengan autentikasi device (username/password) dan ACL per device.
- Backend REST + WebSocket tanpa login.
- PostgreSQL + migrasi + seed.
- Dashboard satu halaman: kartu sensor, grafik, panel katup, badge status, drawer pengaturan.
- Docker Compose untuk broker + database + backend + reverse proxy.
- Dokumentasi: OpenAPI, wiring diagram, SOP kalibrasi, skrip demo.

### 6.2 Tidak Termasuk MVP (Backlog)

- Login dan manajemen user.
- Batch fermentasi.
- Alarm dan notifikasi eksternal.
- Ekspor data.
- Multi-device.
- OTA.
- Deteksi otomatis awal/akhir fermentasi.

---

## 7. Alur Pengguna

### 7.1 Alur utama

```mermaid
flowchart LR
    A[Buka dashboard] --> B[Lihat 5 kartu + grafik]
    B --> C{Katup perlu diubah?}
    C -- Tidak --> D[Biarkan AUTO]
    C -- Ya --> E[Buka / Tutup manual]
    E --> F[Kembali ke AUTO]
    D --> G[Pantau terus]
    F --> G
    B --> H[Buka panel pengaturan]
    H --> I[Ubah kalibrasi / ambang]
    I --> J[Simpan → kirim ke alat]
    J --> B
```

### 7.2 Dashboard (satu halaman)

| Bagian | Isi |
|---|---|
| Header | Nama alat, badge online/offline, "data terakhir X detik lalu" |
| Kartu sensor | Suhu must, suhu udara, kelembaban, pH, alkohol (label **estimasi**) |
| Grafik | Tombol rentang 1 jam / 6 jam / 24 jam; garis per sensor; gap untuk nilai `null` |
| Panel katup | Mode `AUTO`/`MANUAL`, status `OPEN`/`CLOSED`, tombol **Buka**, **Tutup**, **AUTO** |
| Strip status | Sensor error, buffer pending, status config, RSSI |
| Tombol Pengaturan | Membuka drawer/modal pengaturan |

Tidak ada halaman login, batch, alarm, histori terpisah, atau laporan.

### 7.3 Panel pengaturan (drawer)

- **Kalibrasi pH:** V1/pH1, V2/pH2, tegangan live A2.
- **MQ-3:** R0, RL, Vcc, koefisien `a`/`b`, tegangan live A3.
- **Ambang:** suhu must, suhu udara, RH, pH, alkohol.
- **Parameter katup:** `open_threshold`, `close_threshold`, `open_confirm_samples`, `close_confirm_samples`, `max_open_s`, `min_closed_s`, `manual_override_max_min`, fallback purge.
- Tombol **Simpan** → config version baru → publish MQTT → status `pending` → `applied`/`rejected`.

### 7.4 Alur kontrol katup manual

```mermaid
sequenceDiagram
    actor U as Pengguna
    participant FE as Dashboard
    participant BE as Backend
    participant MQ as Mosquitto
    participant ESP as ESP32

    U->>FE: Klik "Buka katup"
    FE->>U: Dialog konfirmasi
    U->>FE: Konfirmasi
    FE->>BE: POST /api/valve
    BE->>BE: Simpan command (in-memory, pending)
    BE->>MQ: publish command
    MQ->>ESP: command
    ESP->>ESP: eksekusi + validasi
    ESP->>MQ: command/ack
    MQ->>BE: ack
    BE->>FE: WS command.updated + valve.changed
    FE->>U: Status "Terbuka (manual)"
    Note over BE,FE: Tanpa ACK dalam 10 detik → status timeout
```

Detail UX:

- Default mode **AUTO**.
- Tombol **Buka** / **Tutup** / **AUTO**.
- Dialog konfirmasi sebelum eksekusi.
- Setelah klik: status "Menunggu konfirmasi alat…".
- ACK sukses → status berubah + countdown kembali ke AUTO (default 60 menit).
- Timeout → toast "Perintah tidak dikonfirmasi alat"; status tidak berubah.
- Alat offline → tombol disabled dengan tooltip "Alat offline".
- Backend membatasi maksimal 1 perintah per 2 detik.

### 7.5 Badge status

| Badge | Kondisi | Tampilan |
|---|---|---|
| Online | LWT `online` dan `last_seen_at` ≤ 30 detik | Hijau |
| Offline | LWT `offline` atau `last_seen_at` > 30 detik | Merah |
| Sensor error | Ada nilai `null` di reading terbaru | Kuning + ikon warning |
| Nilai di luar ambang | Suhu/pH/RH/alkohol melewati ambang §10.2 | Kartu berwarna kuning + label "di luar ambang" |
| Buffer pending | `buffer_pending > 0` | Biru + jumlah record |
| Config pending | Config belum di-ACK alat | Abu-abu |
| Config rejected | Alat menolak config | Merah + alasan |
| Valve AUTO/MANUAL | Mode katup saat ini | Label |
| Valve OPEN/CLOSED | Posisi katup saat ini | Label |

Tidak ada tabel alarm, acknowledge, atau riwayat alarm.

### 7.6 Edge cases

| Kondisi | Yang dilihat pengguna | Yang terjadi |
|---|---|---|
| Internet lokasi putus | Badge offline, data terakhir tetap tampil, kontrol disabled | ESP32 buffer RAM; badge online kembali saat reconnect |
| Internet kembali | Data lama muncul di grafik | Buffer dikirim ulang, dedupe, badge buffer turun |
| Sensor pH/MQ-3 rusak | Kartu `--` + badge sensor error | Nilai `null`, katup fail-closed/fallback purge |
| Perintah kontrol timeout | Toast "tidak dikonfirmasi" | Command `timeout`, status katup tidak berubah |
| Config ditolak alat | Badge "rejected" + alasan | Config lama tetap aktif |
| Browser offline | Banner "koneksi terputus" | WS reconnect, fallback polling 10 detik |
| Power loss | Alat offline sebentar | Katup tertutup, alat reboot, buffer RAM hilang |

---

## 8. Arsitektur Sistem

### 8.1 Diagram

```mermaid
flowchart LR
    subgraph Lokasi["Lokasi Fermentasi"]
        S1["DS18B20<br/>suhu must"] --> ESP
        S2["DHT22<br/>suhu & RH udara"] --> ESP
        S3["Probe pH + ADS1115"] --> ESP
        S4["MQ-3 + ADS1115"] --> ESP
        ESP["ESP32<br/>sampling, buffer, valve logic"] -->|"GPIO 17"| V["Solenoid katup gas buang"]
    end

    ESP <-->|"MQTT over TLS 8883"| B["Mosquitto<br/>(VPS)"]
    B <--> BE["Backend NestJS<br/>REST + WebSocket"]
    BE <--> DB[("PostgreSQL")]
    BE <-->|"HTTPS / WSS"| FE["Dashboard Frontend"]
    B -->|"LWT + heartbeat"| BE
```

### 8.2 Komponen

| Komponen | Tanggung jawab |
|---|---|
| ESP32 | Akuisisi sensor, validasi, agregasi 10 detik, buffer RAM, publish MQTT, eksekusi logika katup, terima config & command |
| Mosquitto | Broker MQTT, autentikasi device, ACL per topik, TLS, LWT |
| Backend | Ingest telemetri, dedupe, simpan, API, WebSocket, kirim config/command, validasi config |
| PostgreSQL | Sumber kebenaran data: device, config, reading |
| Frontend | Dashboard satu halaman, grafik, kontrol katup, panel pengaturan |

### 8.3 Alur data utama

1. ESP32 membaca sensor tiap 2 detik, menyimpan sampel, dan tiap 10 detik menghitung rata-rata.
2. ESP32 mem-publish `telemetry` (QoS 1) dengan `msg_id` unik dan `recorded_at`.
3. Backend memvalidasi skema, dedupe berdasarkan `(device_id, msg_id)`, menyimpan ke `readings`.
4. Backend mem-broadcast `reading.created` via WebSocket.
5. Perubahan config dari panel pengaturan disimpan, dipublish ke topik `config` (retained), dan di-ACK alat.
6. Perintah manual katup dikirim ke `command`, dieksekusi alat, lalu di-ACK; backend mencatat hasil dan timeout.

### 8.4 Kepemilikan logika

| Logika | Dijalankan di | Alasan |
|---|---|---|
| Konversi volt → pH/alkohol | Firmware (utama); backend menyimpan nilai mentah | Data tetap bermakna saat offline |
| Otomasi katup berbasis sensor | **Firmware** | Harus tetap bekerja saat internet/broker mati |
| Validasi & dedupe | Backend | Mencegah data ganda/rusak masuk DB |
| Validasi config | Backend + firmware | Backend menolak input tidak valid; firmware menolak config yang tidak masuk akal |
| Kontrol manual | Backend → command → firmware | Butuh ACK & timeout |

Prinsip: **satu pemilik per keputusan** — firmware memegang kendali real-time katup; backend tidak menjalankan aturan katup paralel.

### 8.5 Deployment & Container

| Komponen | Container? | Catatan |
|---|---|---|
| Firmware ESP32 | **Tidak** | Build/flash via PlatformIO atau Arduino IDE di host |
| Mosquitto | Ya | 1883 (dev/LAN), 8883 (prod TLS) |
| PostgreSQL | Ya | Volume persisten; backup `pg_dump` harian |
| Backend NestJS | Ya | Port 3000; healthcheck |
| Reverse proxy (Caddy/Nginx) | Ya | TLS, WebSocket, HTTP→HTTPS, Basic Auth opsional |
| Frontend | Tergantung tim | Container Nginx atau `vite dev` |
| pgAdmin/Adminer | Opsional | Hanya dev |

- Dev: `compose.dev.yml`, hot reload, MQTT tanpa TLS hanya di LAN.
- Prod: `compose.prod.yml`, hanya 80/443/8883 terbuka, DB tidak diekspos.
- VPS minimal 2 GB RAM.
- Tanpa akses VPS/domain: jalankan Compose di laptop, ESP32 ke Mosquitto lokal, frontend via Cloudflare Tunnel/ngrok. Setelah akses ada: DuckDNS + Let's Encrypt DNS-01, buka 8883, lalu `docker compose up -d`.
- Jangan mengekspos MQTT 1883 tanpa TLS ke internet.

---

## 9. Kebutuhan Fungsional

Prioritas: **M** = Must, **S** = Should.

### FR-01 — Akuisisi & validasi sensor (M)

- Membaca DS18B20, DHT22, pH (A2), MQ-3 (A3), serta A0/A1 sebagai diagnostik opsional.
- Sampling internal 2 detik; agregasi rata-rata 10 detik sebelum publish.
- Validasi: rentang tegangan, deteksi sensor terputus, retry DHT22, cek `DEVICE_DISCONNECTED_C`.
- Nilai tidak valid dikirim sebagai `null` dan ditandai di `health.sensor_ok`.
- pH di-constrain 0–14; alkohol hanya dihitung bila tegangan valid.

**Kriteria penerimaan**
- Mencabut probe pH/DS18B20 tidak membuat firmware crash; field terkait `null` dan badge sensor error muncul.
- Satu nilai agregat dikirim tepat satu kali per interval.

### FR-02 — Konektivitas, waktu, dan buffer RAM (M)

- WiFi reconnect otomatis dengan backoff (1s → 2s → 5s → 10s → 30s).
- MQTT reconnect otomatis; LWT `offline`; heartbeat tiap 30 detik.
- NTP (`pool.ntp.org`, `time.google.com`); timestamp ISO-8601 UTC.
- Buffer RAM 1 jam: 360 record @10 detik; oldest-first saat reconnect; `buffered=true`.
- Jika penuh: hapus record tertua, tambah `dropped_records`.
- Buffer hilang saat reboot (kompromi kesederhanaan).
- Rate replay maksimum 5 pesan/detik.

**Kriteria penerimaan**
- Internet dimatikan 30 menit → data lengkap setelah online, tanpa duplikat.
- Broker restart → alat reconnect ≤ 60 detik.
- Reboot alat → data buffer sebelumnya hilang, tetapi alat kembali online dan melanjutkan publish.

### FR-03 — Device & config sync (M)

- Satu device terdaftar: `device_id`, nama, lokasi, firmware version, status, `last_seen_at`.
- Config tersimpan di `devices.config` (JSONB) + `config_version` + `config_status`.
- Perubahan config dari panel pengaturan divalidasi backend, dipublish retained, dan di-ACK alat.
- Jika alat offline, config menunggu dan diterapkan saat online.
- Status config: `pending` / `applied` / `rejected`.

**Kriteria penerimaan**
- Mengubah ambang membuat alat memakai nilai baru ≤ 30 detik setelah online.
- Config tidak valid ditolak backend dan tidak pernah sampai ke alat.
- Alat reconnect menerima config terbaru tanpa restart.

### FR-04 — Monitoring real-time & histori (M)

- Endpoint `GET /api/overview` mengembalikan device + reading terbaru + config.
- Grafik histori dengan rentang 1 jam / 6 jam / 24 jam dan downsampling.
- Data terbaru di-push via WebSocket (`reading.created`); fallback polling 10 detik.
- Zona waktu tampilan `Asia/Jakarta`; penyimpanan UTC.
- Nilai `null` ditampilkan sebagai gap.
- Tidak ada ekspor.

**Kriteria penerimaan**
- Grafik 24 jam memuat ≤ 1.500 titik dan tampil < 2 detik.
- Saat WebSocket putus, dashboard tetap update lewat polling.
- Data out-of-order diurutkan berdasarkan `recorded_at`.

### FR-05 — Katup otomatis (M)

Mode `AUTO` adalah default. Aturan dijalankan firmware:

1. Buka bila `ethanol_mg_l ≥ open_threshold` selama `open_confirm_samples` sampel (default 3 × 10 detik).
2. Tutup bila `ethanol_mg_l ≤ close_threshold` selama `close_confirm_samples` sampel (default 3).
3. Hysteresis wajib: `close_threshold < open_threshold`.
4. `max_open_s` (default 120 detik) → paksa tutup.
5. `min_closed_s` (default 60 detik) → cooldown sebelum boleh buka lagi.
6. Sensor MQ-3 invalid → tutup katup + fallback purge periodik (default 10 menit, 30 detik).
7. Setiap transisi mengirim event `valve.changed` dengan `from`, `to`, `reason`, `trigger_value`, `at`.

**Kriteria penerimaan**
- Nilai alkohol melewati ambang → katup terbuka setelah 3 sampel konfirmasi, bukan seketika.
- Nilai turun melewati ambang bawah → katup tertutup, tidak berkedip.
- Katup tidak pernah terbuka > `max_open_s` tanpa perintah manual baru.
- Mencabut sensor MQ-3 → katup tertutup + fallback purge.

### FR-06 — Katup manual (M)

- Perintah `open` / `close` / `auto` dari dashboard.
- `command_id`, `requested_by` (opsional, tanpa login), TTL 60 detik.
- Alat wajib ACK (`applied`/`rejected` + alasan).
- Backend menandai `timeout` bila tidak ada ACK dalam 10 detik.
- Mode manual berlaku sampai dikembalikan ke AUTO atau melewati `manual_override_max_min` (default 60 menit).
- Maksimal 1 perintah per 2 detik.
- Tidak ada tabel audit; aksi dicatat di log backend.

**Kriteria penerimaan**
- Klik Buka → katup terbuka dan status berubah setelah ACK.
- Tanpa ACK → status `timeout` dan UI memberi tahu.
- Perintah saat alat offline tidak dieksekusi saat alat online kembali.
- Setelah 60 menit mode manual, alat kembali ke AUTO.

### FR-07 — Panel pengaturan (M)

- Form kalibrasi pH: V1/pH1, V2/pH2; tampilkan tegangan live.
- Form MQ-3: R0, RL, Vcc, a/b; tampilkan tegangan live.
- Form ambang: suhu must, suhu udara, RH, pH, alkohol.
- Form parameter katup: semua parameter di §10.2.
- Validasi: `0 < close_threshold < open_threshold`, `max_open_s ≥ 10`, `min_closed_s ≥ 10`, `open_confirm_samples ≥ 1`, rentang sensor wajar.
- Simpan → `PUT /api/config` → config version baru → publish → ACK.
- Tampilkan status config dan waktu terakhir diubah.

**Kriteria penerimaan**
- Input tidak valid ditolak dengan pesan jelas.
- Config tersimpan meski alat offline dan diterapkan saat online.
- Alat menolak config → status `rejected` + alasan ditampilkan.

### FR-08 — Badge status (M)

- Badge online/offline, sensor error, buffer pending, config pending/rejected, mode & posisi katup.
- Kartu sensor disorot bila nilainya melewati ambang §10.2 (tanpa tabel alarm).
- Tidak ada tabel alarm, acknowledge, atau riwayat alarm.
- Badge dihitung dari reading terbaru + status koneksi.

**Kriteria penerimaan**
- Alat mati → badge offline ≤ 30 detik.
- Sensor dicabut → badge sensor error muncul.
- Buffer terisi → badge buffer menampilkan jumlah record.
- Suhu/pH melewati ambang → kartu berubah warna, tanpa membuat baris alarm.

---

## 10. Aturan Bisnis & Parameter Default

> Semua angka adalah **nilai awal**, bukan klaim agronomis. Parameter yang punya
> rujukan sudah diturunkan dari literatur laporan akhir ([1]–[3]); sisanya tetap
> asumsi dan ditandai di §10.2. Wajib divalidasi dengan dosen dan hasil
> kalibrasi lapangan.

### 10.1 Konversi sensor

**pH (2 titik):**
```
pH = pH1 + (V1 - V) * (pH2 - pH1) / (V1 - V2)
```

- Modul pH terukur **2,50 V pada pH 7**. Kode lama memakai `TEGANGAN_PH7 = 3.00`, sehingga pH terbaca **+2,78 lebih tinggi** (pH 4,0 tampil ~6,78). Konstanta wajib dikoreksi.
- Kalibrasi buffer pH 4,01 dan 6,86. Perkiraan tegangan dengan slope 0,18 V/pH:

| Buffer | Tegangan |
|---|---|
| pH 4,01 | 3,04 V |
| pH 6,86 | 2,53 V |
| pH 7,00 | 2,50 V |
| pH 5,50 | 3,27 V |
| pH 3,80 | 3,08 V |

- Prosedur: bilas probe dengan air suling → keringkan → buffer 4,01 (30–60 detik) → catat V1 → bilas → buffer 6,86 → catat V2.
- **Mode satu titik** (bila hanya buffer pH 7 tersedia): `V1 = 2,500 V`,
  `pH1 = 7,00`, lalu `V2`/`pH2` diturunkan dari slope asumsi 0,179 V/pH
  (`2,679 V @ pH 6,00`). Akurasi absolut mengikuti ketepatan slope tersebut;
  titik turunan bukan hasil ukur. Dipakai sejak 2 Des 2026.
- Simpan probe di larutan KCl saat tidak dipakai.
- Kalibrasi ulang setiap wiring/gain ADS berubah.
- Kompensasi suhu pH: opsional (backlog); pada 20–30 °C error kecil.

**MQ-3 (estimasi alkohol):**
```
Rs = ((Vcc - Vout) / Vout) * RL
ratio = Rs / R0
ethanol_mg_l = a * pow(ratio, b)
```

- `a` dan `b` dari kurva datasheet modul (kode saat ini: `0.4 * ratio^-1.43`).
- **Burn-in 24–48 jam** sebelum kalibrasi; heater 5 V (±150 mA).
- `R0` mengikuti definisi datasheet (umumnya pada konsentrasi referensi, mis. 0,4 mg/L alkohol), bukan otomatis Rs udara bersih. Jangan pakai placeholder `10.0`.
- Pembacaan 0,016 V dengan `RL = 1,0 kΩ` (unit ini) → `Rs ≈ 311 kΩ`; indikasi belum burn-in, heater mati, atau AOUT tidak terhubung.
- Verifikasi `RL` modul: unit ini **1,0 kΩ**, bukan 10 kΩ. Karena `RL` muncul di
  `Rs` dan `R0`, `ratio` dan estimasi alkohol tidak berubah — tetapi angka
  `Rs`/`R0` yang dilaporkan harus memakai RL yang benar.
- Estimasi **tidak selektif** (alkohol, aseton, LPG, asap, kelembaban). Label dashboard: "estimasi".

**Validasi:**
- pH valid bila `0.1 V ≤ V ≤ 3.5 V`.
- MQ-3 valid bila `0.05 V < V < Vcc_mq3`; di bawah 0,05 V → `null` + badge sensor error.
- Tegangan analog tidak boleh melebihi `VDD + 0.3 V` (ADS1115 VDD 5 V → 5,3 V).
- Suhu valid `-10…60 °C`; RH `0…100 %`.

### 10.2 Ambang default

Angka default dipilih dari literatur yang dipakai laporan akhir (rujukan di
`docs/Laporan-Akhir-IoT-Agro.docx`) bila tersedia; parameter tanpa rujukan tetap
merupakan asumsi dan ditandai di kolom Sumber. Ambang sensor **tidak**
menggerakkan katup — nilai ini hanya menentukan sorotan kartu di dashboard.
Logika katup memakai `open_threshold`/`close_threshold` dan parameter waktu di
bawahnya.

| Parameter | Nilai awal | Satuan | Sumber |
|---|---|---|---|
| Suhu must min / max | **24 / 30** | °C | [2] 20–30 °C, kritis > 30 °C; [3] terkontrol 24–32 °C |
| Suhu udara min / max | 18 / 32 | °C | asumsi konteks lingkungan (tidak dirujuk literatur) |
| Kelembaban min / max | 60 / 90 | % | asumsi; RH tidak dibahas literatur, tetapi memengaruhi MQ-3 |
| pH min / max | **3,9 / 5,4** | pH | [1] lendir awal 5,29–5,41, akhir 3,90–4,50 |
| Alkohol tinggi (badge) | 2,0 | mg/L (estimasi) | spesifik alat; literatur mengukur etanol di dalam biji |
| `open_threshold` katup | 1,0 | mg/L | kalibrasi empiris alat (baseline 0,4; buka pada 1,17 saat uji uap) |
| `close_threshold` katup | 0,6 | mg/L | kalibrasi empiris alat (tutup pada 0,47 saat uji uap) |
| `open_confirm_samples` | 3 | sampel | rekayasa (anti-osilasi) |
| `close_confirm_samples` | 3 | sampel | rekayasa (anti-osilasi) |
| `max_open_s` | 120 | detik | rekayasa; alasan membatasi udara masuk dirujuk [2] |
| `min_closed_s` | 60 | detik | rekayasa (anti-osilasi) |
| `manual_override_max_min` | 60 | menit | rekayasa |
| `fallback_purge_enabled` | true | — | rekayasa |
| `fallback_purge_interval_s` | 600 | detik | rekayasa |
| `fallback_purge_duration_s` | 30 | detik | rekayasa |
| Interval publish | 10 | detik | rekayasa |
| Heartbeat | 30 | detik | rekayasa |

Validasi: `0 < close_threshold < open_threshold`, `max_open_s ≥ 10`, `min_closed_s ≥ 10`, `open_confirm_samples ≥ 1`.

> **Catatan validasi lapangan 2 Des 2026.** Data alat nyata menunjukkan pH
> stabil di **≈6,0** (rentang 5,0–6,99), bukan 4–5. Penyebabnya kalibrasi pH
> masih satu titik dengan slope asumsi, dan probe belum diverifikasi dengan
> buffer 4,01/6,86. Selama itu belum dilakukan, kartu pH akan terus disorot
> "di luar rentang" meskipun alat bekerja benar. Ambang **tidak** dilonggarkan
> untuk menyembunyikan hal ini; yang perlu diperbaiki adalah kalibrasinya
> (M4.2).

### 10.3 State machine katup

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> OPEN: ethanol >= open_threshold<br/>(N sampel) & cooldown lewat
    OPEN --> CLOSED: ethanol <= close_threshold<br/>(N sampel)
    OPEN --> CLOSED: max_open_s tercapai
    CLOSED --> OPEN: manual open (TTL)
    OPEN --> CLOSED: manual close
    OPEN --> CLOSED: sensor invalid / fault
    CLOSED --> CLOSED: fallback purge (buka-tutup terjadwal)
```

### 10.4 Buffer & retensi

| Data | Retensi |
|---|---|
| Reading mentah 10 detik | 30 hari |
| Config | 1 baris aktif per device |
| Buffer offline | RAM 1 jam (360 record) |
| Pending command | In-memory, maksimal 60 detik |

Tidak ada tabel agregat. Downsampling grafik dilakukan saat query (`date_trunc`/bucket).

### 10.5 Aturan badge

| Badge | Aturan |
|---|---|
| Online | LWT `online` dan `last_seen_at` ≤ 30 detik |
| Offline | LWT `offline` atau `last_seen_at` > 30 detik |
| Sensor error | Ada `null` di reading terbaru |
| Di luar ambang | Bandingkan reading terbaru dengan `thresholds`; hanya sorotan UI, bukan alarm |
| Buffer pending | `buffer_pending > 0` |
| Config pending | `config_status = pending` |
| Config rejected | `config_status = rejected` |
| Valve | `valve_state` + `valve_mode` dari reading terbaru |

---

## 11. Model Data

### 11.1 ERD

```mermaid
erDiagram
    DEVICES ||--o{ READINGS : produces
```

### 11.2 Tabel

**devices**
`id (uuid, pk)`, `device_id (text, unique, mis. fermenter-01)`, `name`, `location`, `firmware_version`, `status (online|offline)`, `last_seen_at`, `config (jsonb)`, `config_version (int)`, `config_status (pending|applied|rejected)`, `config_updated_at`, `created_at`.

**readings**
`id (bigserial, pk)`, `device_id (fk)`, `msg_id (text)`, `recorded_at (timestamptz)`, `received_at (timestamptz)`, `buffered (bool)`, `time_synced (bool)`,
`suhu_must_c`, `suhu_udara_c`, `kelembaban_pct`, `ph`, `ethanol_mg_l`, `ph_v`, `mq3_v`, `aux_v0`, `aux_v1`, `valve_state`, `valve_mode`, `rssi`, `uptime_s`, `free_heap`, `buffer_pending`.
Index: unique `(device_id, msg_id)`, index `(device_id, recorded_at desc)`.

Tidak ada tabel `users`, `batches`, `alerts`, `audit_logs`, `commands`, `config_versions`, `readings_1m`. Pending command disimpan di memori backend.

### 11.3 Downsampling

| Rentang | Bucket |
|---|---|
| 1 jam | raw 10 detik |
| 6 jam | 1 menit |
| 24 jam | 5 menit |

Query mengembalikan `avg` per bucket; nilai `null` diabaikan. Batas maksimum 1.500 titik per request.

---

## 12. Kontrak Integrasi

### 12.1 Topik MQTT

Prefix: `kopi/v1/{device_id}`

| Topik | Arah | QoS | Retained | Isi |
|---|---|---|---|---|
| `.../telemetry` | device → server | 1 | tidak | payload sensor 10 detik |
| `.../event` | device → server | 1 | tidak | transisi katup, boot, error, buffer |
| `.../status` | device → server | 1 | ya | `online` / `offline` (LWT) |
| `.../config` | server → device | 1 | ya | config lengkap + `version` |
| `.../config/ack` | device → server | 1 | tidak | `applied` / `rejected` + alasan |
| `.../command` | server → device | 1 | tidak | perintah manual + `command_id`, `ttl` |
| `.../command/ack` | device → server | 1 | tidak | hasil eksekusi |

Aturan:
- ACL: device hanya boleh publish/subscribe ke topik dengan `{device_id}` miliknya.
- Payload maksimum 4 KB.
- JSON UTF-8, waktu ISO-8601 UTC.
- Backend mengabaikan payload tidak valid dan mencatat metrik `invalid_payload`.

### 12.2 Payload telemetry

```json
{
  "schema": 1,
  "msg_id": "fermenter-01:7f3a2c:000123",
  "device_id": "fermenter-01",
  "recorded_at": "2026-11-27T07:15:10.000Z",
  "time_synced": true,
  "buffered": false,
  "seq": 123,
  "firmware": "1.1.0",
  "sensors": {
    "suhu_must_c": 24.61,
    "suhu_udara_c": 27.12,
    "kelembaban_pct": 68.4,
    "ph": 4.12,
    "ethanol_mg_l": 0.73
  },
  "raw": {
    "ph_v": 2.413,
    "mq3_v": 1.824,
    "aux_v0": 0.012,
    "aux_v1": 0.008
  },
  "valve": {
    "state": "closed",
    "mode": "auto",
    "changed_at": "2026-11-27T07:10:02.000Z",
    "reason": "below_close_threshold"
  },
  "health": {
    "rssi": -61,
    "uptime_s": 3600,
    "free_heap": 182344,
    "buffer_pending": 0,
    "dropped_records": 0,
    "sensor_ok": {
      "ds18b20": true,
      "dht22": true,
      "ph": true,
      "mq3": true
    }
  }
}
```

### 12.3 Payload command

```json
{
  "schema": 1,
  "command_id": "0f0d4c2e-6a6e-4f3e-9a0e-2b7c1d9e5f11",
  "type": "valve_open",
  "issued_at": "2026-11-27T07:20:00.000Z",
  "expires_at": "2026-11-27T07:21:00.000Z",
  "params": { "duration_s": 30 }
}
```

ACK:
```json
{
  "command_id": "0f0d4c2e-...",
  "status": "applied",
  "applied_at": "2026-11-27T07:20:01.120Z",
  "valve_state": "open",
  "error": null
}
```

### 12.4 Payload config

```json
{
  "schema": 1,
  "version": 7,
  "publish_interval_s": 10,
  "heartbeat_s": 30,
  "hardware": {
    "ads1115_vdd": 5.0,
    "ads1115_gain": "TWOTHIRDS",
    "i2c_level_shifter": false,
    "ph_divider_ratio": 1.0,
    "mq3_divider_ratio": 1.0
  },
  "calibration": {
    "ph": { "v1": 2.5, "ph1": 7.0, "v2": 2.679, "ph2": 6.0, "calibrated_at": 1795793346 },
    "mq3": { "r0_kohm": 18.31, "rl_kohm": 1.0, "vcc": 5.0, "a": 0.4, "b": -1.43, "calibrated_at": 1795793346, "status": "estimated_air_clean" }
  },
  "thresholds": {
    "suhu_must_min": 24, "suhu_must_max": 30,
    "suhu_udara_min": 18, "suhu_udara_max": 32,
    "kelembaban_min": 60, "kelembaban_max": 90,
    "ph_min": 3.9, "ph_max": 5.4,
    "ethanol_high": 2.0
  },
  "valve": {
    "mode": "auto",
    "open_threshold": 1.0,
    "close_threshold": 0.6,
    "open_confirm_samples": 3,
    "close_confirm_samples": 3,
    "max_open_s": 120,
    "min_closed_s": 60,
    "manual_override_max_min": 60,
    "fallback_purge": { "enabled": true, "interval_s": 600, "duration_s": 30 }
  }
}
```

Catatan: `r0_kohm: null` berarti MQ-3 belum dikalibrasi; dashboard menampilkan
status "belum terkalibrasi" dan otomasi berbasis alkohol dinonaktifkan (fallback
purge tetap jalan) sampai R0 terisi. Angka di atas adalah nilai **terukur unit
ini** (2 Des 2026): `rl_kohm` hasil multimeter, `r0_kohm = Rs` udara bersih
dengan `RL` tersebut, dan kalibrasi pH satu titik buffer 7 + slope asumsi
(lihat §10.1).

### 12.5 REST API

Base: `/api`. Tanpa autentikasi.

| Method | Path | Fungsi |
|---|---|---|
| GET | `/health` | Health check |
| GET | `/overview` | Device + reading terbaru + config |
| GET | `/readings` | Histori (`from`, `to`, `interval=raw\|1m\|5m`, `limit`) |
| GET | `/config` | Config aktif |
| PUT | `/config` | Simpan config + publish ke alat |
| POST | `/valve` | `{ "action": "open" \| "close" \| "auto" }` |

Konvensi:
- Error: `{ "error": { "code": "...", "message": "...", "details": [...] } }`.
- Waktu ISO-8601 UTC; frontend mengonversi ke Asia/Jakarta.
- `GET /readings` maksimum 31 hari per request dan 1.500 titik.
- Rate limit `POST /valve`: 1 request per 2 detik.
- CORS hanya untuk origin frontend yang dikonfigurasi.
- OpenAPI 3.1 disajikan di `/api/docs` (mode dev).

### 12.6 WebSocket

Endpoint: `/ws`. Room: satu device.

| Event | Arah | Payload |
|---|---|---|
| `reading.created` | server → client | objek reading |
| `device.status` | server → client | `{ device_id, status, last_seen_at }` |
| `valve.changed` | server → client | `{ device_id, from, to, reason, at }` |
| `config.updated` | server → client | `{ device_id, version, status }` |
| `command.updated` | server → client | objek command |

Fallback: jika WS gagal 3× reconnect, frontend polling `GET /overview` tiap 10 detik.

### 12.7 Data seed

- 1 device (`fermenter-01`), 1 config default, 24 jam reading sintetis (10 detik).
- Skrip `npm run seed:demo` dan `npm run seed:reset`.
- Endpoint mock opsional dari OpenAPI agar frontend tidak menunggu backend.

---

## 13. Spesifikasi Firmware

### 13.1 Peta pin

| Fungsi | GPIO | Catatan |
|---|---|---|
| DHT22 data | 15 | pull-up 10k ke 3,3 V |
| DS18B20 data | 16 | pull-up 4,7k ke 3,3 V, probe waterproof di must |
| Relay/katup | 17 | low-trigger, default HIGH (tertutup), pull-up eksternal |
| I2C SDA | 21 | ke ADS1115 (sisi ESP32 3,3 V). **Rangkaian 2 Des 2026 tanpa level shifter** — lihat HARDWARE §4 |
| I2C SCL | 22 | ke ADS1115 (sisi ESP32 3,3 V). **Rangkaian 2 Des 2026 tanpa level shifter** — lihat HARDWARE §4 |
| ADS1115 VDD | — | 5 V; pull-up I2C mengikuti VDD → **level shifter diwajibkan**; rangkaian aktual belum memakainya (risiko) |
| ADS1115 gain | — | `GAIN_TWOTHIRDS` (±6,144 V) karena input MQ-3 bisa mendekati 5 V |
| ADS1115 A0/A1 | — | diagnostik opsional |
| ADS1115 A2 | — | pH, langsung, 2,5–3,1 V |
| ADS1115 A3 | — | MQ-3, langsung, 0–5 V |

### 13.2 Arsitektur firmware

- **Non-blocking scheduler** berbasis `millis()`: sampling 2 s, publish 10 s, heartbeat 30 s, cek config/command, evaluasi katup 1 s.
- Tidak ada `delay()` > 20 ms di loop utama.
- DS18B20 non-blocking (`setWaitForConversion(false)`).
- Parser serial non-blocking (bukan `readStringUntil`).
- Watchdog 30 detik.
- Re-init ADS1115/I2C bila bus error; reconnect WiFi/MQTT dengan backoff.
- `seq` disimpan di NVS agar tetap naik setelah reboot.

### 13.3 State machine koneksi

`BOOT → WIFI_CONNECTING → TIME_SYNC → MQTT_CONNECTING → ONLINE → (DEGRADED saat buffer terisi) → WIFI_CONNECTING/MQTT_CONNECTING` bila putus.

LED onboard: cepat = connecting, lambat = online, mati = error kritis.

### 13.4 Buffer RAM

- Ring buffer 360 record (1 jam @10 detik).
- Setiap record: `msg_id`, `recorded_at`, payload ringkas.
- Replay oldest-first, maksimum 5 pesan/detik, `buffered=true`.
- Jika penuh: drop oldest, increment `dropped_records`.
- Hilang saat reboot.

### 13.5 Config & kalibrasi

- Config disimpan di NVS; diperbarui dari topik `config` retained.
- Firmware memvalidasi config (rentang, `close < open`); invalid → ACK `rejected`.
- Kalibrasi pH (dua titik buffer, atau satu titik buffer 7 + slope asumsi sejak 2 Des 2026) dan R0 MQ-3 diisi dari panel pengaturan.
- Tegangan live dikirim di telemetry (`ph_v`, `mq3_v`) agar panel bisa menampilkan saat kalibrasi.

### 13.6 Logika katup

- Default `AUTO`; fail-closed saat boot/power loss.
- Hysteresis + konfirmasi sampel + `max_open_s` + `min_closed_s`.
- Sensor invalid → tutup + fallback purge.
- Perintah manual idempoten berdasarkan `command_id`.
- Setiap transisi publish `event` + update `valve` di telemetry.

### 13.7 Keamanan firmware

- Kredensial WiFi & MQTT di NVS/`config.h` yang tidak di-commit; sediakan `config.h.example`.
- MQTT TLS dengan CA root; verifikasi hostname.
- Jangan log password/token.
- Provisioning: WiFiManager captive portal atau Serial.

### 13.8 Perbaikan terhadap kode saat ini

| # | Temuan | Dampak | Rekomendasi |
|---|---|---|---|
| 1 | `delay(5)` × 10 saat baca ADS1115 | memblokir loop ~50 ms | scheduler non-blocking |
| 2 | `requestTemperatures()` blocking ~750 ms | MQTT/loop tersendat | async + `setWaitForConversion(false)` |
| 3 | `Serial.readStringUntil()` | bisa memblokir | parser baris non-blocking |
| 4 | Belum ada WiFi/MQTT | data tidak masuk backend | WiFiManager + MQTT + reconnect |
| 5 | Belum ada NTP | timestamp tidak valid | NTP + flag `time_synced` |
| 6 | Belum ada buffer | data hilang saat putus | RAM ring buffer 1 jam |
| 7 | `TEGANGAN_PH7 = 3.00` padahal 2,50 V | pH bias +2,78 | kalibrasi 2 titik |
| 8 | `R0_MQ3 = 10.0` placeholder | alkohol tidak akurat | burn-in + kalibrasi R0 |
| 9 | ADS1115 VDD 5 V + I2C ESP32 3,3 V | pin ESP32 berisiko | level shifter atau VDD 3,3 V |
| 10 | MQ-3 direct + `GAIN_ONE` | saturasi >4,096 V | `GAIN_TWOTHIRDS` atau divider |
| 11 | Tidak ada validasi/median filter | noise | median 5 sampel |
| 12 | Tidak ada watchdog | firmware hang | task watchdog |
| 13 | Belum ada `msg_id` | duplikat | `msg_id` + dedupe |
| 14 | Belum ada indikator koneksi | sulit debug | LED + event `boot`/`error` |

### 13.9 Catatan hardware

- **ADS1115 VDD 5 V** → level logika I2C 5 V. ESP32 tidak 5 V tolerant. Wajib level shifter BSS138 atau pindahkan VDD ADS ke 3,3 V.
- **pH** → 2,50 V @ pH 7; output 2,5–3,1 V di rentang fermentasi. Aman di A2 dengan VDD 5 V.
- **MQ-3** → output bisa mendekati 5 V; gunakan `GAIN_TWOTHIRDS`. Pembacaan 0,016 V mengindikasikan sensor belum burn-in/heater/AOUT.
- **Katup** → solenoid normally-closed, flyback diode, relief valve mekanis.

---

## 14. Kebutuhan Non-Fungsional

| Kategori | Kebutuhan |
|---|---|
| Performa | Ingest 1 msg/10 s; API p95 < 300 ms; WS latency < 1 s; dashboard awal < 2 s |
| Skalabilitas | Siap untuk 20 device tanpa perubahan skema (MVP 1 device) |
| Keandalan | Reconnect otomatis; buffer 1 jam; dedupe idempoten |
| Ketersediaan | Target 99% / bulan (best effort) |
| Keamanan | TLS MQTT & HTTPS; CORS; rate limit; secret via env; **tanpa login** → wajib LAN/reverse proxy Basic Auth bila publik |
| Privasi | Hanya data operasional; tidak ada PII |
| Maintainability | TypeScript strict; ESLint/Prettier; unit test; migrasi Prisma; Docker Compose |
| Observability | Log terstruktur (pino); `/api/health`; metrik invalid payload & buffer replay |
| Biaya | VPS ≤ Rp 150.000/bulan; open source |
| Kompatibilitas | Chrome/Edge/Firefox terbaru; responsif minimal tablet |
| Waktu | Penyimpanan UTC; tampilan Asia/Jakarta; NTP di alat |
| Retensi | 30 hari reading; backup harian DB |
| Deployment | Docker Compose; VPS ≥ 2 GB; firmware tidak di-container |
| Keselamatan hardware | Level shifter I2C; input analog ≤ VDD+0,3 V; katup fail-closed |

---

## 15. Rencana Pengujian & Kriteria Penerimaan

### 15.1 Unit test

- Konversi pH 2 titik & MQ-3 (termasuk input invalid).
- State machine katup: hysteresis, konfirmasi sampel, max open, cooldown, fallback purge.
- Validasi config (menolak `close >= open`, rentang tidak wajar).
- Dedupe `(device_id, msg_id)`.
- Downsampling query.

### 15.2 Integration test

- MQTT publish → ingest → DB → WS event.
- Replay buffer: 100 pesan out-of-order & duplikat → tepat 100 baris unik.
- Config update → publish retained → ACK → config aktif berubah.
- Command manual → ACK → status benar; tanpa ACK → timeout.
- Device offline (LWT) → badge offline.

### 15.3 Uji perangkat keras

| Uji | Prosedur | Kriteria |
|---|---|---|
| pH | Buffer 4,01 & 6,86 | error ≤ ±0,1 pH setelah kalibrasi |
| pH titik nol | Buffer pH 7 | 2,50 V ±0,1 V di A2 |
| I2C level | Ukur SDA/SCL idle di sisi ESP32 | ≤3,3 V; komunikasi stabil |
| ADS1115 gain | Masukkan referensi 2,5 V ke A2 | error ≤ ±5 mV |
| DS18B20 | Bandingkan termometer | error ≤ ±0,5 °C |
| DHT22 | Bandingkan hygrometer | suhu ±0,5 °C, RH ±5% |
| MQ-3 burn-in | Heater 5 V, 24–48 jam | arus ±150 mA; AOUT stabil |
| MQ-3 | Udara bersih + paparan alkohol | tren naik/turun konsisten; absolut = estimasi |
| Katup | Siklus buka/tutup 100× | tidak macet, tidak osilasi |
| Power loss | Cabut daya saat katup terbuka | katup tertutup, alat boot normal |

### 15.4 Uji ketahanan

- Internet mati 30 menit dan 1 jam.
- Broker restart; VPS reboot.
- Sensor dicabut satu per satu.
- WebSocket putus saat dashboard terbuka.
- 5 klien dashboard bersamaan.

### 15.5 Definition of Done

- Semua FR prioritas **M** lulus kriteria penerimaan.
- OpenAPI cocok dengan implementasi.
- Seed demo berjalan satu perintah.
- README + wiring diagram + SOP kalibrasi tersedia.
- Demo end-to-end < 3 menit.

---

## 16. Milestone & Deliverable

| Milestone | Estimasi | Output |
|---|---|---|
| M0 — Persiapan | 1–2 hari | README, SETUP, HARDWARE, CONVENTIONS, TASKS, DEMO, `.env.example`, skeleton Compose, `sketch.yaml`, verifikasi lingkungan |
| M1 — Firmware v1.1 | Minggu 1 | Non-blocking, WiFi/MQTT/NTP, buffer RAM, valve logic, config NVS |
| M2 — Backend & DB | Minggu 2 | Docker Compose, schema, migrasi, ingest MQTT, REST overview/readings |
| M3 — Real-time & kontrol | Minggu 3 | WebSocket, command/ACK, panel pengaturan, config sync |
| M4 — Integrasi & demo | Minggu 4 | Integrasi frontend, uji offline/valve, dokumentasi, skrip demo |

Deliverable akhir:

1. Repo monorepo: `apps/api`, `apps/web`, `firmware/monitoring-kopi`, `docs/`.
2. `docker-compose.yml` + `.env.example`.
3. OpenAPI + koleksi Bruno/Postman.
4. Skema DB + migrasi + seed.
5. Wiring diagram & SOP kalibrasi.
6. Laporan pengujian & skrip demo.

Dokumentasi M0 yang sudah tersedia: `README.md`, `docs/SETUP.md`, `docs/HARDWARE.md`, `docs/CONVENTIONS.md`, `docs/TASKS.md`, `docs/DEMO.md`. Rincian task M0–M4 ada di `docs/TASKS.md`.

---

## 17. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Tanpa login | Siapa pun bisa kontrol katup/ubah ambang | LAN atau Basic Auth di reverse proxy; jangan ekspos port backend langsung |
| Buffer RAM hilang saat reboot | Data offline hilang | Tampilkan badge buffer; reboot minim; upgrade LittleFS di backlog |
| Tanpa alarm | Kondisi abnormal terlewat | Badge status mencolok; user memantau dashboard |
| MQ-3 tidak selektif & drift | Keputusan katup salah | Label estimasi, kalibrasi R0, hysteresis, max open |
| I2C 5 V vs ESP32 3,3 V | Pin ESP32 rusak | Level shifter BSS138 atau VDD ADS 3,3 V |
| MQ-3 saturasi `GAIN_ONE` | Estimasi alkohol salah | `GAIN_TWOTHIRDS` atau pembagi 2:1 |
| Konstanta pH salah | pH bias +2,78 | Kalibrasi 2 titik + uji buffer |
| Katup gagal tertutup/terbuka | Gas menumpuk/oksigen masuk | Fail-closed, relief valve, max open |
| VPS tidak bisa diakses | Deployment tertunda | Compose lokal + Cloudflare Tunnel |
| WiFi ESP32 lemah | Data bolong | Posisi/antena, buffer, badge RSSI |
| Scope creep | Tidak selesai | Non-tujuan §3.2 |

---

## 18. Asumsi & Pertanyaan Terbuka

### Asumsi

1. Satu device fisik; `device_id` tetap `fermenter-01`.
2. Tanpa login; dashboard dijalankan di LAN atau di belakang reverse proxy Basic Auth.
3. Katup solenoid normally-closed, low-trigger, ada relief valve mekanis.
4. DS18B20 di dalam must; DHT22 di udara sekitar tangki.
5. Modul pH menghasilkan 2,50 V pada pH 7; output 0–5 V.
6. ADS1115 VDD 5 V; pH & MQ-3 langsung ke A2/A3; gain `GAIN_TWOTHIRDS`. **Level shifter tidak dipasang** (2 Des 2026) — menyimpang dari kebutuhan keamanan, dicatat sebagai risiko terbuka di HARDWARE §4.
7. MQ-3 sudah burn-in ≥ 24 jam; `RL` terukur 1,0 kΩ sehingga `R0` = 18,31 kΩ.
8. VPS tersedia dan dipakai (`fermenter-kopi.iqbalaja.my.id`).
9. Backend, broker, DB di-container; firmware tidak.
10. Data demo boleh sintetis.

### Status pertanyaan

| # | Pertanyaan | Status |
|---|---|---|
| 1 | Login | ✅ Tanpa login |
| 2 | Monitoring | ✅ Real-time + grafik 1j/6j/24j |
| 3 | Kalibrasi & ambang | ✅ Panel pengaturan dashboard |
| 4 | Offline | ✅ Buffer RAM 1 jam |
| 5 | Alarm | ✅ Badge status saja |
| 6 | Ekspor | ✅ Dihapus |
| 7 | Batch | ✅ Dihapus |

### Pertanyaan baru

1. ~~**Merk/tipe modul ADS1115**~~ → **J&BT I2C ADS1115 ADC-PGA** (chip `B179`),
   tanpa level shifter/regulator onboard yang dipakai (2 Des 2026).
2. **Merk/tipe modul pH** — untuk memastikan rentang output dan offset.
   *Belum dicatat*; yang diketahui hanya 2,500 V @ pH 7.
3. ~~**Nilai RL modul MQ-3**~~ → **1,0 kΩ** (multimeter, 2 Des 2026).
4. ~~**Sudah berapa lama MQ-3 burn-in?**~~ → **≥ 24 jam** (27 Nov 2026).
5. ~~**Nilai ambang**~~ → **diselaraskan 3 Des 2026.** Ambang sensor yang punya
   rujukan diturunkan dari literatur laporan ([1]–[3]): suhu must 24/30 °C,
   pH 3,9/5,4. Suhu udara, RH, dan ambang alkohol tetap asumsi/spesifik alat
   dan ditandai di §10.2. `ph_max` alat yang sempat 5,7 (sisa uji M4.1)
   dikembalikan ke nilai default.
6. **Deadline** — asumsi 4 minggu; sesuaikan bila berbeda.
7. **Akses VPS & domain** — kapan tersedia?
8. **Basic Auth reverse proxy** — perlu dipasang untuk demo publik?

---

## 19. Lampiran

### 19.1 Istilah

| Istilah | Arti |
|---|---|
| Must | Cairan/larutan kopi yang sedang difermentasi |
| Hysteresis | Dua ambang berbeda (buka/tutup) untuk mencegah osilasi |
| LWT | Last Will and Testament MQTT; pesan otomatis saat device terputus |
| Retained | Pesan MQTT terakhir yang disimpan broker untuk subscriber baru |
| QoS 1 | Pengiriman minimal sekali; bisa duplikat, karena itu perlu dedupe |
| Fail-closed | Kondisi aman = katup tertutup saat error/daya hilang |

### 19.2 Contoh payload telemetry

Lihat §12.2.

### 19.3 Referensi yang perlu dilampirkan

- Datasheet ADS1115, MQ-3, DHT22, DS18B20.
- Datasheet modul probe pH.
- Diagram wiring final (Fritzing/diagram blok).
- SOP kalibrasi pH & MQ-3.
- Dokumen OpenAPI versi final.
