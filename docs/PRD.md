# PRD — Sistem Monitoring Fermentasi Kopi (IoT)

| Field | Nilai |
|---|---|
| Versi | 0.2 (Draft) |
| Tanggal | 27 November 2026 |
| Pemilik | Tim Backend & IoT |
| Status | Draft untuk direview bersama tim frontend; temuan hardware & deployment sudah dimasukkan |
| Cakupan dokumen | Firmware ESP32, broker MQTT, backend API, database, kontrak integrasi frontend |
| Di luar dokumen | Desain UI/UX detail, kode frontend, desain PCB final |

**Riwayat revisi**

| Versi | Tanggal | Perubahan |
|---|---|---|
| 0.1 | 27 Nov 2026 | Draft awal |
| 0.2 | 27 Nov 2026 | Tambah §7.5 (container & deployment); koreksi kalibrasi pH (2,50 V @ pH 7); level shifter I2C; gain `GAIN_TWOTHIRDS`; status pertanyaan §17 |

---

## 1. Ringkasan

Sistem ini memantau proses fermentasi kopi secara terus-menerus menggunakan ESP32 yang membaca lima besaran: suhu must (DS18B20), suhu & kelembaban udara (DHT22), pH (probe pH via ADS1115), dan estimasi kadar alkohol/gas (MQ-3 via ADS1115). Data dikirim lewat MQTT ke backend di VPS, disimpan di PostgreSQL, dan disajikan ke dashboard frontend secara near real-time. Sistem juga mengendalikan satu katup gas buang (solenoid, GPIO 17) secara otomatis berdasarkan bacaan sensor, dengan tombol override manual dari dashboard.

Kode firmware yang sudah diuji di lapangan menjadi basis. PRD ini mendefinisikan penyempurnaan firmware (konektivitas, buffer offline, kalibrasi terpusat, keamanan, keandalan) serta backend yang harus dibangun.

### 1.1 Keputusan yang sudah disepakati

| Topik | Keputusan |
|---|---|
| Stack backend | Node.js + TypeScript (NestJS + Prisma) |
| Database | PostgreSQL 16 |
| Containerization | Backend, Mosquitto, PostgreSQL, dan reverse proxy via Docker Compose. Firmware **tidak** di-container (PlatformIO/Arduino di host). Frontend opsional. |
| Deployment | VPS cloud (Docker Compose). Sementara development lokal karena akses VPS & domain belum tersedia. |
| Protokol perangkat | MQTT (Mosquitto, TLS) |
| Skala MVP | 1 alat, 1 batch aktif |
| Relay | Katup gas buang, mode otomatis berbasis sensor + override manual |
| Alarm | Hanya di dashboard (tanpa Telegram/WA/email) |
| Peran pengguna | Satu role (semua user yang login punya akses penuh) |
| Batch | Sederhana: nama/jenis kopi + tanggal mulai/selesai + catatan |
| Kalibrasi | pH 2 titik + R0 MQ-3, diatur dari dashboard, dikirim ke alat via MQTT |
| Hardware ADC | ADS1115 VDD 5 V; pH & MQ-3 masuk langsung ke A2/A3; perlu level shifter I2C + `GAIN_TWOTHIRDS` (lihat §12.7) |
| Internet lokasi | Kadang putus → wajib buffer offline di ESP32 |
| Konteks | Tugas kuliah; prioritas demo yang meyakinkan, dokumentasi, dan biaya rendah |

---

## 2. Latar Belakang & Masalah

Fermentasi kopi (terutama proses anaerob/washed) dipengaruhi oleh suhu, pH, dan akumulasi gas. Pemantauan manual memakai termometer dan kertas pH dilakukan sesekali, sehingga:

1. Perubahan kondisi antar-pengamatan tidak tercatat (tidak ada histori kontinu).
2. Operator harus berada di lokasi untuk mengecek dan membuka katup gas.
3. Hasil antar-batch sulit dibandingkan karena catatan tidak terstruktur.
4. Tidak ada peringatan ketika kondisi keluar dari rentang aman.

Sistem ini menjawab keempat masalah tersebut dengan pencatatan otomatis, kontrol katup, histori per batch, dan alarm di dashboard.

---

## 3. Tujuan & Non-Tujuan

### 3.1 Tujuan (MVP)

1. Mencatat data sensor tiap 10 detik dan menyimpannya secara kontinu.
2. Menampilkan data terbaru dan grafik histori di dashboard.
3. Mengendalikan katup gas buang otomatis berdasarkan ambang alkohol/gas yang dapat diatur, dengan pengaman dan override manual.
4. Mengelola satu batch fermentasi sederhana dan mengaitkan setiap pembacaan ke batch aktif.
5. Memberi alarm di dashboard saat nilai keluar ambang, sensor rusak, atau alat offline.
6. Tetap mengumpulkan data saat internet putus (buffer lokal) dan mengirim ulang saat online.
7. Menyediakan kontrak API + data seed agar tim frontend bisa bekerja paralel.

### 3.2 Non-Tujuan (MVP)

- Multi-alat, multi-lokasi, multi-tenant.
- Aplikasi mobile native.
- Notifikasi eksternal (Telegram/WhatsApp/email).
- OTA firmware dari dashboard.
- Prediksi/ML (mis. prediksi akhir fermentasi).
- Sensor tambahan (CO₂, tekanan, Brix, ORP).
- Integrasi pembayaran/inventori.
- Kontrol lebih dari satu aktuator.

---

## 4. Metrik Keberhasilan

| Metrik | Target MVP |
|---|---|
| Kelengkapan data | ≥ 99% interval 10 detik tersimpan selama 24 jam uji |
| Latensi data → dashboard | ≤ 2 detik (p95) |
| Kehilangan data saat offline | 0 untuk outage ≤ 12 jam (buffer lokal) |
| Akurasi waktu | Selisih timestamp alat vs server ≤ 2 detik setelah NTP sync |
| Kontrol katup | Tidak ada osilasi buka-tutup > 2 kali/menit; setiap perubahan tercatat |
| Kemudahan demo | Seluruh alur (login → monitoring → kontrol → alarm → batch) selesai < 5 menit |
| Biaya operasional | ≤ Rp 150.000/bulan (VPS kecil) |

---

## 5. Pengguna & Peran

| Peran | Deskripsi | Hak Akses |
|---|---|---|
| Pengguna (satu role) | Operator, pemilik, dosen/penguji, atau anggota tim | Login, lihat dashboard & histori, buat/akhiri batch, kontrol katup, ubah konfigurasi & ambang, acknowledge alarm, ekspor data |

Catatan:
- Tetap ada autentikasi (username + password) walaupun hanya satu role. User pertama di-seed lewat migration/seed.
- Aksi sensitif (ubah konfigurasi, kontrol manual katup, hapus batch) dicatat di audit log.

---

## 6. Ruang Lingkup

### 6.1 Termasuk MVP

- Firmware ESP32: WiFi, MQTT TLS, NTP, buffer offline, konfigurasi dari server, kontrol katup, watchdog.
- Broker MQTT dengan autentikasi per device dan ACL.
- Backend REST + WebSocket, auth JWT, validasi input.
- Database PostgreSQL + migrasi + seed.
- Halaman/endpoint pendukung dashboard: ringkasan, grafik, histori, alarm, batch, konfigurasi.
- Dokumentasi: OpenAPI, koleksi request (Bruno/Postman), README, wiring diagram, SOP kalibrasi.
- Docker Compose untuk broker + database + backend.

### 6.2 Tidak Termasuk MVP (Backlog)

- Dukungan > 1 alat (skema data sudah disiapkan).
- Notifikasi eksternal.
- OTA.
- Deteksi otomatis awal/akhir fermentasi.
- Perbandingan multi-batch side-by-side.
- Mobile app / PWA offline.

---

## 7. Arsitektur Sistem

### 7.1 Diagram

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

### 7.2 Komponen

| Komponen | Tanggung jawab |
|---|---|
| ESP32 | Akuisisi sensor, validasi, agregasi 10 detik, buffer offline, publish MQTT, eksekusi logika katup, terima config & command |
| Mosquitto | Broker MQTT, autentikasi device, ACL per topik, TLS, LWT |
| Backend | Ingest telemetri, dedupe, attach batch, simpan, evaluasi alarm, API, WebSocket, audit, kirim config/command |
| PostgreSQL | Sumber kebenaran data: user, device, config, batch, reading, alert, command, audit |
| Reverse proxy (Caddy/Nginx) | Terminasi TLS, HTTP→HTTPS, upgrade WebSocket |
| Frontend | Login, dashboard real-time, grafik, kontrol, batch, alarm, pengaturan |

### 7.3 Alur data utama

1. ESP32 membaca sensor tiap 2 detik, menyimpan sampel, dan tiap 10 detik menghitung rata-rata.
2. ESP32 mem-publish `telemetry` (QoS 1) dengan `msg_id` unik dan `recorded_at`.
3. Backend memvalidasi skema, dedupe berdasarkan `(device_id, msg_id)`, mengaitkan `batch_id` aktif, menyimpan ke `readings`.
4. Backend mengevaluasi aturan alarm, menyimpan/menutup alarm, dan mem-broadcast event WebSocket.
5. Perubahan konfigurasi dari dashboard disimpan, lalu dipublish ke topik `config` (retained) dan di-ACK alat.
6. Perintah manual katup dikirim ke `command`, dieksekusi alat, lalu di-ACK; backend mencatat hasil dan timeout.

### 7.4 Kepemilikan logika

| Logika | Dijalankan di | Alasan |
|---|---|---|
| Konversi volt → pH/alkohol | Firmware (utama), backend menyimpan nilai mentah | Data tetap bermakna saat offline; backend bisa hitung ulang |
| Otomasi katup berbasis sensor | **Firmware** | Harus tetap bekerja saat internet/broker mati |
| Validasi & dedupe | Backend | Mencegah data ganda/rusak masuk DB |
| Alarm | Backend | Butuh histori & status lintas koneksi |
| Override manual | Backend → command → firmware | Butuh audit & kontrol akses |

Prinsip: **satu pemilik per keputusan** — firmware memegang kendali real-time katup, backend tidak menjalankan aturan katup paralel.

### 7.5 Deployment & Container

**Yang di-container dan yang tidak:**

| Komponen | Container? | Catatan |
|---|---|---|
| Firmware ESP32 | **Tidak** | Build/flash via PlatformIO atau Arduino IDE di host; butuh akses USB |
| Mosquitto | Ya | 1883 (dev/LAN), 8883 (prod TLS) |
| PostgreSQL | Ya | Volume persisten; backup `pg_dump` harian |
| Backend NestJS | Ya | Port 3000; healthcheck; env dari `.env` |
| Reverse proxy (Caddy/Nginx) | Ya | TLS otomatis, WebSocket, HTTP→HTTPS |
| Frontend | Tergantung tim | Container Nginx (prod) atau `vite dev` (dev) |
| pgAdmin/Adminer | Opsional | Hanya dev; jangan diekspos di prod |

**Dev vs prod:**

- Dev: `compose.dev.yml`, hot reload, port terbuka, MQTT tanpa TLS hanya di LAN.
- Prod: `compose.prod.yml`, hanya 80/443/8883 terbuka, DB tidak diekspos, restart policy, secret dari env.
- Image sama di kedua lingkungan → mengurangi masalah "works on my machine".

**Kebutuhan VPS:** minimal 2 GB RAM (Mosquitto + PostgreSQL + NestJS). 1 GB bisa jalan tetapi mepet.

**Rencana sementara tanpa akses VPS/domain:**

1. Jalankan seluruh stack dengan Docker Compose di laptop.
2. ESP32 terhubung ke Mosquitto lokal di WiFi yang sama (dev, tanpa TLS).
3. Frontend diakses lewat Cloudflare Tunnel (HTTPS gratis) atau `ngrok`.
4. Setelah akses VPS & domain tersedia: daftarkan DuckDNS (atau domain sendiri), terbitkan Let's Encrypt via DNS-01, buka port 8883, lalu `docker compose up -d` di VPS.
5. Alternatif jika port 8883 tidak bisa dibuka: MQTT via HiveMQ Cloud free tier (backend & ESP32 konek keluar), backend tetap di VPS/lokal.
6. Alternatif tanpa domain: sertifikat self-signed dengan IP SAN dan CA di-pin di firmware.

**Catatan keamanan:** jangan mengekspos MQTT 1883 tanpa TLS ke internet, walaupun hanya untuk demo.

---

## 8. Kebutuhan Fungsional

Prioritas memakai MoSCoW: **M** = Must, **S** = Should, **C** = Could.

### FR-01 — Akuisisi & validasi sensor (M)

- Membaca DS18B20 (suhu must), DHT22 (suhu & RH udara), pH (ADS1115 A2), MQ-3 (ADS1115 A3), serta A0/A1 sebagai diagnostik opsional.
- Sampling internal 2 detik; agregasi rata-rata 10 detik sebelum publish.
- Validasi: rentang tegangan, deteksi sensor terputus, retry DHT22, cek `DEVICE_DISCONNECTED_C` DS18B20.
- Nilai tidak valid dikirim sebagai `null` (bukan 0) dan ditandai di `health`.
- Nilai pH di-constrain 0–14; estimasi alkohol hanya dihitung bila tegangan valid.

**Kriteria penerimaan**
- Mencabut probe pH/DS18B20 tidak membuat firmware crash; field terkait `null` dan alarm sensor muncul di dashboard.
- Nilai rata-rata 10 detik dikirim tepat satu kali per interval (tidak ada burst).

### FR-02 — Konektivitas, waktu, dan buffer offline (M)

- WiFi reconnect otomatis dengan backoff (1s → 2s → 5s → 10s → 30s, maks 30s).
- MQTT reconnect otomatis; LWT `offline`; heartbeat tiap 30 detik.
- Sinkronisasi waktu NTP (`pool.ntp.org`, `time.google.com`); timestamp ISO-8601 UTC.
- Bila waktu belum sync, data diberi flag `time_synced=false` dan `recorded_at` memakai estimasi (epoch + millis), backend menandai kualitas waktu.
- Buffer offline di LittleFS (NDJSON append-only), minimal 12 jam @10 detik (≈ 4.320 record).
- Saat reconnect, kirim ulang berurutan (oldest first) dengan rate limit, `buffered=true`.
- Bila buffer penuh: hapus record tertua, tambah counter `dropped_records`, kirim alarm.

**Kriteria penerimaan**
- Internet dimatikan 30 menit → data tetap lengkap setelah online, tanpa duplikat.
- Broker restart → alat reconnect ≤ 60 detik dan melanjutkan publish.
- Reboot alat → data buffer sebelumnya tetap terkirim.

### FR-03 — Manajemen perangkat & konfigurasi (M)

- Satu device terdaftar dengan `device_id` tetap (mis. `fermenter-01`), nama, lokasi, firmware version, status online/offline, `last_seen_at`.
- Konfigurasi tersimpan di DB dan disinkronkan ke alat: kalibrasi pH (2 titik), R0 MQ-3, ambang alarm, parameter katup, interval publish.
- Perubahan config dari dashboard dipublish retained + di-ACK; bila alat offline, config diterapkan saat online berikutnya.
- Riwayat perubahan config disimpan (config version + audit).

**Kriteria penerimaan**
- Mengubah ambang dari dashboard membuat alat memakai nilai baru ≤ 30 detik setelah online.
- Alat yang reconnect menerima config terbaru tanpa perlu restart.
- Config tidak valid ditolak backend (validasi rentang) dan tidak pernah sampai ke alat.

### FR-04 — Batch fermentasi sederhana (M)

- CRUD batch: `name` (wajib), `coffee_type` (wajib), `started_at`, `ended_at` (opsional), `status` (`active`/`ended`), `notes` (opsional).
- Hanya boleh ada **satu batch aktif** pada satu waktu untuk MVP.
- Memulai batch baru otomatis mengakhiri batch aktif sebelumnya (dengan konfirmasi di UI) atau ditolak — backend memilih: **ditolak** dengan pesan jelas, user harus mengakhiri batch aktif dulu.
- Semua reading yang masuk saat batch aktif otomatis diberi `batch_id`.
- Ringkasan batch: durasi, jumlah data, min/max/rata-rata tiap sensor, jumlah alarm, waktu katup terbuka total.

**Kriteria penerimaan**
- Reading sebelum batch dibuat memiliki `batch_id = null`.
- Mengakhiri batch menghentikan penempelan `batch_id` pada reading berikutnya.
- Ringkasan batch dapat diekspor CSV.

### FR-05 — Monitoring real-time & histori (M)

- Endpoint data terbaru per device (1 query ringan untuk kartu dashboard).
- Grafik histori dengan rentang waktu dan downsampling (`raw`, `1m`, `5m`, `1h`).
- Data terbaru di-push via WebSocket (`reading.created`), fallback polling 10 detik.
- Zona waktu tampilan `Asia/Jakarta`; penyimpanan UTC.
- Indikator kualitas data: `null` ditampilkan sebagai gap, bukan garis putus-putus menyesatkan.
- Ekspor CSV untuk rentang terpilih.

**Kriteria penerimaan**
- Grafik 24 jam @1m memuat ≤ 1.500 titik dan tampil < 2 detik.
- Saat WebSocket putus, dashboard tetap update lewat polling.
- Data out-of-order (hasil buffer) diurutkan berdasarkan `recorded_at`.

### FR-06 — Kontrol & otomasi katup gas buang (M)

Mode: `AUTO` (default), `MANUAL_OPEN`, `MANUAL_CLOSED`.

**Aturan otomatis (dieksekusi firmware, parameter dari config):**

1. Buka katup bila `ethanol_mg_l ≥ open_threshold` selama `open_confirm_samples` sampel berturut-turut (default 3 × 10 detik = 30 detik).
2. Tutup katup bila `ethanol_mg_l ≤ close_threshold` selama `close_confirm_samples` sampel (default 3).
3. Hysteresis wajib: `close_threshold < open_threshold` (mis. buka 1,0 / tutup 0,6 mg/L) untuk mencegah osilasi.
4. Batas aman: `max_open_seconds` (default 120 detik) → paksa tutup; `min_closed_seconds` (default 60 detik) → cooldown sebelum boleh buka lagi.
5. Bila sensor MQ-3 invalid/`null`: tutup katup, kirim alarm; bila `fallback_purge_enabled` aktif, buka periodik sesuai `fallback_purge_interval` (default 10 menit, 30 detik).
6. Setiap transisi mengirim event `valve.changed` berisi `from`, `to`, `reason`, `trigger_value`, `at`.

**Kontrol manual:**
- Perintah `open`/`close`/`auto` dari dashboard, dengan `command_id`, `requested_by`, dan TTL 60 detik.
- Alat wajib mengirim ACK (`applied`/`rejected` + alasan). Backend menandai command `timeout` bila tidak ada ACK.
- Mode manual berlaku sampai dikembalikan ke `AUTO` atau melewati `manual_override_max_minutes` (default 60 menit), lalu kembali AUTO.
- Aksi manual tercatat di audit log.

**Keamanan perangkat keras:**
- Katup default **tertutup** saat boot, power loss, atau firmware crash (fail-closed).
- Wajib ada relief valve mekanis pada tangki untuk mencegah overpressure bila katup gagal terbuka.
- Perintah tidak boleh dieksekusi dua kali (idempotensi berdasarkan `command_id`).

**Kriteria penerimaan**
- Nilai alkohol naik melewati ambang → katup terbuka setelah 3 sampel konfirmasi, bukan seketika (anti-noise).
- Nilai turun melewati ambang bawah → katup tertutup, tidak berkedip.
- Katup tidak pernah terbuka > `max_open_seconds` tanpa perintah manual baru.
- Mencabut sensor MQ-3 → katup tertutup + alarm.
- Perintah manual saat alat offline berakhir `timeout` di backend dan tidak dieksekusi saat alat online kembali (kecuali user mengirim ulang).

### FR-07 — Alarm di dashboard (M)

Jenis alarm:

| Kode | Kondisi | Severity |
|---|---|---|
| `TEMP_OUT_OF_RANGE` | suhu must di luar ambang selama 3 sampel | warning |
| `PH_OUT_OF_RANGE` | pH di luar ambang selama 3 sampel | warning |
| `ETHANOL_HIGH` | estimasi alkohol di atas ambang tinggi | warning |
| `SENSOR_INVALID` | sensor `null`/terputus > 60 detik | critical |
| `DEVICE_OFFLINE` | tidak ada heartbeat > 90 detik | critical |
| `VALVE_OPEN_TOO_LONG` | katup terbuka > `max_open_seconds` | critical |
| `BUFFER_NEAR_FULL` | buffer > 80% | warning |
| `CLOCK_UNSYNCED` | waktu tidak sync > 10 menit | info |

- Siklus: `active` → `acknowledged` → `resolved` (otomatis saat kondisi normal, atau manual).
- Dedupe: satu alarm aktif per `(device_id, code)`; tidak membuat baris baru tiap sampel.
- Cooldown notifikasi UI: minimal 5 menit per kode.
- Riwayat alarm dapat difilter dan diekspor.

**Kriteria penerimaan**
- Kondisi abnormal 10 menit menghasilkan **satu** alarm aktif, bukan 60.
- Alarm otomatis `resolved` saat nilai kembali normal.
- Alarm `DEVICE_OFFLINE` muncul ≤ 2 menit setelah alat mati.

### FR-08 — Autentikasi & keamanan akses (M)

- Login username/password; password di-hash Argon2id (atau bcrypt cost ≥ 12).
- JWT access token (8 jam) + refresh token (7 hari, rotasi).
- Semua endpoint kecuali `/auth/login` dan `/health` memerlukan token.
- Rate limit login: 5 percobaan/menit per IP+username.
- Device memakai kredensial MQTT terpisah (bukan akun user).
- CORS hanya untuk origin frontend yang dikonfigurasi.
- Validasi input ketat (class-validator/zod) dan error yang tidak membocorkan detail internal.

**Kriteria penerimaan**
- Password tidak pernah muncul di log/response.
- Token kedaluwarsa → 401 dengan pesan generik.
- Device tidak bisa publish ke topik device lain (ACL diuji).

### FR-09 — Audit log (S)

Mencatat: login sukses/gagal, perubahan config, kontrol manual katup, pembuatan/penutupan batch, acknowledge alarm, ekspor data. Field: `actor`, `action`, `target`, `before`, `after`, `ip`, `at`.

### FR-10 — Ringkasan dashboard (S)

Satu endpoint `GET /dashboard/summary` mengembalikan: status device, batch aktif, reading terbaru, status katup, jumlah alarm aktif, uptime data hari ini. Tujuan: mengurangi jumlah request saat halaman dibuka.

---

## 9. Aturan Bisnis & Parameter Default

> Semua angka di bawah adalah **nilai awal untuk demo**, bukan klaim agronomis. Wajib divalidasi dengan literatur/dosen pembimbing dan hasil kalibrasi lapangan.

### 9.1 Konversi sensor

**pH (2 titik):**
```
pH = pH1 + (V1 - V) * (pH2 - pH1) / (V1 - V2)
```
- Modul pH yang dipakai menghasilkan **2,50 V pada pH 7** (hasil ukur). Kode lama memakai `TEGANGAN_PH7 = 3.00`, sehingga pH terbaca **+2,78 lebih tinggi** (pH 4,0 tampil ~6,78). Konstanta ini wajib dikoreksi sebelum data dipakai.
- Kalibrasi dengan buffer pH 4,01 dan 6,86. Perkiraan tegangan dengan slope 0,18 V/pH:

| Buffer | Tegangan |
|---|---|
| pH 4,01 | 3,04 V |
| pH 6,86 | 2,53 V |
| pH 7,00 | 2,50 V |
| pH 5,50 | 3,27 V |
| pH 3,80 | 3,08 V |

- Simpan `ph_v1, ph_1, ph_v2, ph_2` di config; nilai lama `TEGANGAN_PH7` & `SENSITIVITAS_PH` diganti.
- Prosedur: bilas probe dengan air suling → keringkan dengan tisu → celup buffer 4,01 (30–60 detik) → catat V1 → bilas → buffer 6,86 → catat V2. Simpan probe di larutan KCl saat tidak dipakai.
- Kalibrasi ulang setiap kali wiring atau gain ADS1115 berubah.
- Kompensasi suhu pH: opsional (backlog); pada 20–30 °C error kecil. Tampilkan catatan bila tidak diterapkan.

**MQ-3 (estimasi alkohol):**
```
Rs = ((Vcc - Vout) / Vout) * RL
ratio = Rs / R0
ethanol_mg_l = a * pow(ratio, b)
```
- `a` dan `b` dari kurva datasheet modul (kode saat ini: `0.4 * ratio^-1.43`).
- **Burn-in 24–48 jam** sebelum kalibrasi; heater harus mendapat 5 V (±150 mA).
- `R0` adalah hasil kalibrasi sesuai definisi datasheet. Untuk MQ-3, R0 umumnya mengacu pada konsentrasi referensi (mis. 0,4 mg/L alkohol), **bukan otomatis Rs udara bersih**. Jangan pakai placeholder `10.0`.
- Pembacaan 0,016 V dengan `RL = 10 kΩ` berarti `Rs ≈ 3,1 MΩ`; ini indikasi sensor belum burn-in, heater tidak aktif, atau AOUT tidak terhubung. Periksa dulu sebelum menyimpulkan kadar alkohol.
- Verifikasi nilai `RL` pada modul (10 kΩ vs 1 kΩ); nilai yang salah membuat perhitungan bias.
- Estimasi ini **tidak selektif** (alkohol, aseton, LPG, asap, kelembaban). Dashboard wajib memberi label "estimasi", bukan "kadar alkohol absolut".

**Validasi:**
- pH valid bila `0.1 V ≤ V ≤ 3.5 V` (sesuaikan modul; modul ini 2,5–3,1 V).
- MQ-3 valid bila `0.05 V < V < Vcc_mq3` dan hasil rasio masuk akal. Di bawah 0,05 V → `null` + alarm sensor.
- Tegangan analog tidak boleh melebihi `VDD + 0.3 V` (ADS1115 VDD 5 V → 5,3 V).
- Suhu valid `-10…60 °C`; RH `0…100 %`.

### 9.2 Ambang default (dapat diubah dari dashboard)

| Parameter | Nilai awal | Satuan |
|---|---|---|
| Suhu must min / max | 18 / 30 | °C |
| Suhu udara min / max | 18 / 32 | °C |
| Kelembaban min / max | 60 / 90 | % |
| pH min / max | 3,8 / 5,5 | pH |
| Alkohol tinggi (alarm) | 2,0 | mg/L (estimasi) |
| `open_threshold` katup | 1,0 | mg/L |
| `close_threshold` katup | 0,6 | mg/L |
| `open_confirm_samples` | 3 | sampel |
| `close_confirm_samples` | 3 | sampel |
| `max_open_seconds` | 120 | detik |
| `min_closed_seconds` | 60 | detik |
| `manual_override_max_minutes` | 60 | menit |
| `fallback_purge_enabled` | true | — |
| `fallback_purge_interval` | 600 | detik |
| `fallback_purge_duration` | 30 | detik |
| Interval publish | 10 | detik |
| Heartbeat | 30 | detik |

Aturan validasi: `0 < close_threshold < open_threshold`, `max_open_seconds ≥ 10`, `min_closed_seconds ≥ 10`, `open_confirm_samples ≥ 1`.

### 9.3 State machine katup

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> OPEN: ethanol >= open_threshold<br/>(N sampel) & cooldown lewat
    OPEN --> CLOSED: ethanol <= close_threshold<br/>(N sampel)
    OPEN --> CLOSED: max_open_seconds tercapai
    CLOSED --> OPEN: manual open (TTL)
    OPEN --> CLOSED: manual close
    OPEN --> CLOSED: sensor invalid / fault
    CLOSED --> CLOSED: fallback purge (buka-tutup terjadwal)
```

Catatan: `fallback purge` sebaiknya diimplementasikan sebagai sub-state `PURGE` agar tidak bertabrakan dengan aturan sensor; log tetap mencatat `reason`.

### 9.4 Retensi data

| Data | Retensi |
|---|---|
| Reading mentah 10 detik | 30 hari |
| Agregat 1 menit | 1 tahun |
| Alarm & audit | 1 tahun |
| Command log | 90 hari |

Agregat 1 menit dibuat oleh job berkala (cron) dari reading mentah: `avg/min/max/count` per sensor.

---

## 10. Model Data

### 10.1 ERD

```mermaid
erDiagram
    USERS ||--o{ AUDIT_LOGS : performs
    USERS ||--o{ COMMANDS : requests
    DEVICES ||--o{ READINGS : produces
    DEVICES ||--o{ ALERTS : raises
    DEVICES ||--o{ COMMANDS : receives
    DEVICES ||--o{ CONFIG_VERSIONS : has
    DEVICES ||--o{ BATCHES : runs
    BATCHES ||--o{ READINGS : groups
```

### 10.2 Tabel

**users**
`id (uuid, pk)`, `username (unique)`, `password_hash`, `display_name`, `created_at`, `last_login_at`.

**devices**
`id (uuid, pk)`, `device_id (text, unique, mis. fermenter-01)`, `name`, `location`, `firmware_version`, `status (online|offline)`, `last_seen_at`, `active_batch_id (fk, nullable)`, `created_at`.

**config_versions**
`id`, `device_id (fk)`, `version (int)`, `payload (jsonb)`, `created_by (fk users)`, `created_at`, `applied_at`, `ack_status (pending|applied|rejected)`.
Config aktif = versi terbaru yang `applied`.

**batches**
`id (uuid, pk)`, `device_id (fk)`, `name`, `coffee_type`, `status (active|ended)`, `started_at`, `ended_at`, `notes`, `created_by`, `created_at`.
Constraint: partial unique index `(device_id) WHERE status='active'`.

**readings**
`id (bigserial)`, `device_id (fk)`, `batch_id (fk, nullable)`, `msg_id (text)`, `recorded_at (timestamptz)`, `received_at (timestamptz)`, `buffered (bool)`, `time_synced (bool)`,
`suhu_must_c`, `suhu_udara_c`, `kelembaban_pct`, `ph`, `ethanol_mg_l`, `ph_v`, `mq3_v`, `aux_v0`, `aux_v1`, `rssi`, `uptime_s`, `free_heap`, `valve_state`, `valve_mode`.
Index: unique `(device_id, msg_id)`, index `(device_id, recorded_at desc)`.
Partisi bulanan (opsional untuk MVP; siapkan bila data > 5 juta baris).

**readings_1m** (agregat)
`device_id`, `bucket (timestamptz)`, `suhu_must_avg/min/max`, `ph_avg/min/max`, `ethanol_avg/min/max`, `count`. PK `(device_id, bucket)`.

**alerts**
`id`, `device_id`, `batch_id (nullable)`, `code`, `severity`, `status (active|acknowledged|resolved)`, `message`, `value`, `opened_at`, `acknowledged_at`, `acknowledged_by`, `resolved_at`.
Partial unique: `(device_id, code) WHERE status='active'`.

**commands**
`id (uuid)`, `device_id`, `type (valve_open|valve_close|valve_auto|config_sync)`, `payload (jsonb)`, `status (pending|acknowledged|applied|rejected|timeout)`, `requested_by`, `created_at`, `sent_at`, `acked_at`, `expires_at`, `error`.

**audit_logs**
`id`, `actor_user_id (nullable)`, `action`, `target_type`, `target_id`, `before (jsonb)`, `after (jsonb)`, `ip`, `created_at`.

**device_events** (opsional)
`id`, `device_id`, `type (valve_changed|boot|error|buffer_full|clock_sync)`, `payload (jsonb)`, `recorded_at`.

---

## 11. Kontrak Integrasi

### 11.1 Topik MQTT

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
- Semua payload JSON UTF-8, field waktu ISO-8601 UTC.
- Backend mengabaikan pesan dengan skema tidak valid dan mencatat metrik `invalid_payload`.

### 11.2 Payload telemetry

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

`batch_id` **tidak** dikirim alat; backend mengaitkan berdasarkan batch aktif saat `recorded_at` diterima.

### 11.3 Payload command

```json
{
  "schema": 1,
  "command_id": "0f0d4c2e-6a6e-4f3e-9a0e-2b7c1d9e5f11",
  "type": "valve_open",
  "requested_by": "user:iqbal",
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

### 11.4 REST API

Base: `/api/v1`. Auth: `Authorization: Bearer <jwt>`.

| Method | Path | Fungsi |
|---|---|---|
| POST | `/auth/login` | Login, kembalikan access + refresh |
| POST | `/auth/refresh` | Perbarui access token |
| GET | `/auth/me` | Profil user |
| GET | `/dashboard/summary` | Ringkasan untuk halaman utama |
| GET | `/devices` | Daftar device |
| GET | `/devices/:id` | Detail + status |
| PATCH | `/devices/:id` | Ubah nama/lokasi |
| GET | `/devices/:id/config` | Config aktif |
| PUT | `/devices/:id/config` | Simpan config baru + publish ke alat |
| GET | `/devices/:id/readings/latest` | Reading terbaru |
| GET | `/devices/:id/readings` | Histori (`from`, `to`, `interval=raw|1m|5m|1h`, `limit`, `cursor`) |
| GET | `/devices/:id/readings/export` | CSV |
| POST | `/devices/:id/commands` | Kirim perintah katup (`valve_open/close/auto`) |
| GET | `/devices/:id/commands` | Riwayat perintah |
| GET | `/devices/:id/events` | Event alat (katup, boot, error) |
| GET | `/batches` | Daftar batch |
| POST | `/batches` | Buat batch |
| GET | `/batches/:id` | Detail batch |
| PATCH | `/batches/:id` | Ubah nama/jenis/catatan |
| POST | `/batches/:id/end` | Akhiri batch |
| GET | `/batches/:id/summary` | Statistik batch |
| GET | `/alerts` | Daftar alarm (`status`, `severity`) |
| POST | `/alerts/:id/ack` | Acknowledge |
| POST | `/alerts/:id/resolve` | Resolve manual |
| GET | `/audit-logs` | Audit (pagination) |
| GET | `/health` | Health check (tanpa auth) |

Konvensi:
- Error: `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }`.
- Pagination: `limit` (default 100, max 1000) + `cursor`.
- Waktu: ISO-8601 UTC; frontend mengonversi ke Asia/Jakarta.
- Rentang histori maksimum 31 hari per request; di luar itu wajib `interval` agregat.
- OpenAPI 3.1 dihasilkan dari decorator dan disajikan di `/api/docs` (mode dev).

### 11.5 WebSocket

Endpoint: `/ws` (Socket.IO atau native WS). Auth via token saat handshake. Room per `device_id`.

| Event | Arah | Payload |
|---|---|---|
| `reading.created` | server → client | objek reading + `batch_id` |
| `device.status` | server → client | `{ device_id, status, last_seen_at }` |
| `valve.changed` | server → client | `{ device_id, from, to, reason, at }` |
| `alert.created` | server → client | objek alert |
| `alert.updated` | server → client | objek alert |
| `config.updated` | server → client | `{ device_id, version }` |
| `command.updated` | server → client | objek command |

Fallback: jika WS gagal 3× reconnect, frontend polling `GET /readings/latest` tiap 10 detik.

### 11.6 Data seed untuk frontend

- 1 user demo, 1 device, 1 batch aktif, 24 jam reading sintetis (10 detik) + beberapa alarm dan command.
- Endpoint mock opsional (Prism/MSW) dari OpenAPI agar frontend tidak menunggu backend selesai.
- Skrip `npm run seed:demo` dan `npm run seed:reset`.

---

## 12. Spesifikasi Firmware (Penyempurnaan)

### 12.1 Peta pin (dipertahankan)

| Fungsi | GPIO | Catatan |
|---|---|---|
| DHT22 data | 15 | pull-up 10k ke 3,3 V |
| DS18B20 data | 16 | pull-up 4,7k ke 3,3 V, probe waterproof di must |
| Relay/katup | 17 | low-trigger, default HIGH (tertutup), tambah pull-up eksternal |
| I2C SDA | 21 | ke ADS1115 lewat level shifter (sisi ESP32 3,3 V) |
| I2C SCL | 22 | ke ADS1115 lewat level shifter (sisi ESP32 3,3 V) |
| ADS1115 VDD | — | 5 V; pull-up I2C mengikuti VDD → wajib level shifter |
| ADS1115 gain | — | `GAIN_TWOTHIRDS` (±6,144 V) karena input MQ-3 bisa mendekati 5 V |
| ADS1115 A0/A1 | — | diagnostik opsional |
| ADS1115 A2 | — | pH, langsung, 2,5–3,1 V |
| ADS1115 A3 | — | MQ-3, langsung, 0–5 V |

### 12.2 Arsitektur firmware

- **Non-blocking scheduler** berbasis `millis()` untuk: sampling 2 s, publish 10 s, heartbeat 30 s, cek config/command, valve evaluation 1 s.
- Tidak ada `delay()` > 20 ms di loop utama.
- DS18B20 memakai mode non-blocking (`setWaitForConversion(false)` + baca pada siklus berikutnya).
- Pembacaan serial non-blocking (parser baris), bukan `readStringUntil` yang memblokir.
- Watchdog task (30 s) dan reset terkontrol bila loop macet.
- Re-init ADS1115/I2C bila bus error; reconnect WiFi/MQTT dengan backoff.
- Publikasi memakai QoS 1; simpan `seq` di NVS agar tetap naik setelah reboot.

### 12.3 State machine koneksi

`BOOT → WIFI_CONNECTING → TIME_SYNC → MQTT_CONNECTING → ONLINE → (DEGRADED saat buffer terisi) → WIFI_CONNECTING/MQTT_CONNECTING` bila putus.

Indikator LED onboard: cepat = connecting, lambat = online, mati = error kritis.

### 12.4 Buffer offline

- Format NDJSON di LittleFS: `{"msg_id","recorded_at","payload"}`.
- Kapasitas target ≥ 5.000 record (12 jam @10 s) dengan batas ukuran file (mis. 1,5 MB).
- Write atomic (tulis ke file sementara lalu rename) untuk menghindari korupsi saat reboot.
- Replay oldest-first, maksimum 5 pesan/detik, hapus setelah ACK publish (QoS 1).
- `msg_id = {device_id}:{boot_id}:{seq}` agar unik lintas reboot.

### 12.5 Konfigurasi & kalibrasi

- Config disimpan di NVS dan diperbarui dari topik `config` (retained).
- Firmware memvalidasi config (rentang, `close < open`); config invalid ditolak + ACK `rejected`.
- Mode kalibrasi pH 2 titik dapat dipicu dari dashboard (command `calibrate_ph`), dengan alur: masukkan probe ke buffer 1 → simpan V1, buffer 2 → simpan V2 → hitung slope/offset → ACK.
- Nilai kalibrasi ditampilkan di dashboard beserta waktu terakhir kalibrasi.

### 12.6 Keamanan firmware

- Kredensial WiFi & MQTT disimpan di NVS/`config.h` yang tidak di-commit; sediakan `config.h.example`.
- MQTT TLS dengan CA root; verifikasi hostname.
- Jangan pernah log password/token.
- Provisioning awal: WiFiManager captive portal (opsional) atau konfigurasi via Serial.

### 12.7 Perbaikan terhadap kode saat ini

| # | Temuan pada kode sekarang | Dampak | Rekomendasi |
|---|---|---|---|
| 1 | `delay(5)` × 10 saat baca ADS1115 | memblokir loop ~50 ms | scheduler non-blocking / baca 1 sampel per tick |
| 2 | `sensors.requestTemperatures()` blocking ~750 ms | MQTT/loop tersendat | mode async + `setWaitForConversion(false)` |
| 3 | `Serial.readStringUntil()` | bisa memblokir hingga timeout | parser baris non-blocking |
| 4 | Belum ada WiFi/MQTT | data tidak masuk backend | WiFiManager + MQTT TLS + reconnect backoff |
| 5 | Belum ada NTP | timestamp tidak valid | NTP + flag `time_synced` |
| 6 | Belum ada buffer offline | data hilang saat internet putus | LittleFS NDJSON + replay |
| 7 | `TEGANGAN_PH7 = 3.00` padahal terukur **2,50 V** | pH bias **+2,78** (pH 4 terbaca ~6,78) | ganti ke kalibrasi 2 titik; verifikasi buffer 4,01 & 6,86 |
| 8 | `R0_MQ3 = 10.0` placeholder; belum burn-in | estimasi alkohol tidak akurat; 0,016 V → Rs ≈ 3,1 MΩ | burn-in 24–48 jam, cek heater 5 V/150 mA, kalibrasi R0 sesuai datasheet |
| 9 | ADS1115 VDD 5 V + I2C ke ESP32 3,3 V | `VIH` = 3,5 V; pull-up 5 V berisiko merusak pin ESP32 | **level shifter I2C** (Jalur A) atau pindah VDD ADS ke 3,3 V (Jalur B) |
| 10 | MQ-3 langsung ke A3 dengan `GAIN_ONE` (±4,096 V) | output MQ-3 bisa >4,096 V → saturasi | `GAIN_TWOTHIRDS` (±6,144 V) atau pembagi 2:1 + `GAIN_ONE` |
| 11 | Modul pH ber-offset 2,5 V, single-ended | output tetap positif 0–5 V; aman di A2 | verifikasi rentang; pembagi opsional selama ≤5,3 V (VDD 5 V) |
| 12 | Tidak ada validasi/median filter | noise & nilai aneh masuk | median 5 sampel + rentang valid |
| 13 | Tidak ada watchdog | firmware bisa hang | task watchdog + reset |
| 14 | Urutan `digitalWrite` sebelum `pinMode` | benar untuk hindari glitch, tapi rapuh | pertahankan + pull-up eksternal + fail-closed |
| 15 | Belum ada `msg_id` | duplikat saat retry | `msg_id` + dedupe backend |
| 16 | A0/A1 dibaca tapi tidak dipakai | payload membengkak | kirim sebagai `aux` opsional atau hapus |
| 17 | Tidak ada OTA | update manual ke lokasi | backlog (bukan MVP) |
| 18 | Belum ada indikator status koneksi | sulit debug di lapangan | LED status + event `boot`/`error` |

---

## 13. Kebutuhan Non-Fungsional

| Kategori | Kebutuhan |
|---|---|
| Performa | Ingest 1 msg/10 s; API p95 < 300 ms; WS latency < 1 s; dashboard awal < 2 s |
| Skalabilitas | Siap untuk 20 device tanpa perubahan skema (MVP 1 device) |
| Keandalan | Reconnect otomatis; tidak ada kehilangan data ≤ 12 jam offline; dedupe idempoten |
| Ketersediaan | Target 99% / bulan (best effort untuk tugas kuliah) |
| Keamanan | TLS untuk MQTT & HTTPS; Argon2id/bcrypt; JWT; validasi input; ACL device; rate limit; secret via env |
| Privasi | Hanya data akun & operasional; tidak ada PII pihak ketiga |
| Maintainability | TypeScript strict; ESLint/Prettier; unit test untuk konversi & aturan; migrasi Prisma; Docker Compose |
| Observability | Log terstruktur (pino); `/health`; metrik dasar (msg/detik, invalid payload, buffer replay) |
| Biaya | VPS ≤ Rp 150.000/bulan; semua komponen open source |
| Kompatibilitas | Chrome/Edge/Firefox versi terbaru; layout responsif minimal tablet |
| Waktu | Penyimpanan UTC; tampilan Asia/Jakarta; NTP di alat |
| Retensi | Sesuai §9.4; backup harian DB (pg_dump) ke object storage/VPS lain |
| Deployment | Docker Compose; dev/prod parity; VPS ≥ 2 GB; firmware tidak di-container |
| Keselamatan hardware | Level shifter I2C; input analog ≤ VDD+0,3 V; katup fail-closed |

---

## 14. Rencana Pengujian & Kriteria Penerimaan

### 14.1 Unit test

- Konversi pH 2 titik & MQ-3 (termasuk input invalid).
- State machine katup: hysteresis, konfirmasi sampel, max open, cooldown, fallback purge.
- Aturan alarm: dedupe, resolve otomatis, cooldown.
- Auth: hash, JWT expiry, rate limit.
- Validasi config (menolak `close >= open`).

### 14.2 Integration test

- MQTT publish → ingest → DB → WS event.
- Replay buffer: 100 pesan out-of-order & duplikat → tepat 100 baris unik.
- Config update → publish retained → ACK → config aktif berubah.
- Command manual → ACK → status command benar; tanpa ACK → timeout.
- Device offline (LWT) → alarm `DEVICE_OFFLINE`.

### 14.3 Uji perangkat keras

| Uji | Prosedur | Kriteria |
|---|---|---|
| pH | Celup ke buffer 4,01 & 6,86 | error ≤ ±0,1 pH setelah kalibrasi |
| pH titik nol | Probe di buffer pH 7 | 2,50 V ±0,1 V di A2 |
| I2C level | Ukur SDA/SCL idle di sisi ESP32 | ≤3,3 V; komunikasi stabil |
| ADS1115 gain | Masukkan tegangan referensi 2,5 V ke A2 | error ≤ ±5 mV |
| DS18B20 | Bandingkan dengan termometer referensi | error ≤ ±0,5 °C |
| DHT22 | Bandingkan dengan hygrometer | suhu ±0,5 °C, RH ±5% |
| MQ-3 burn-in | Heater 5 V selama 24–48 jam | arus ±150 mA; AOUT stabil |
| MQ-3 | Udara bersih + paparan alkohol uji | tren naik/turun konsisten; nilai absolut = estimasi |
| Katup | Siklus buka/tutup 100× | tidak macet, tidak ada osilasi |
| Power loss | Cabut daya saat katup terbuka | katup tertutup, alat boot normal, buffer utuh |

### 14.4 Uji ketahanan

- Internet mati 30 menit, 2 jam, 12 jam.
- Broker restart; VPS reboot.
- Sensor dicabut satu per satu.
- Token kedaluwarsa saat dashboard terbuka.
- 5 klien dashboard bersamaan.

### 14.5 Definisi selesai (Definition of Done)

- Semua FR prioritas **M** lulus kriteria penerimaan.
- OpenAPI tersedia dan cocok dengan implementasi.
- Seed demo berjalan satu perintah.
- README + wiring diagram + SOP kalibrasi tersedia.
- Demo end-to-end < 5 menit tanpa intervensi manual di server.

---

## 15. Milestone & Deliverable

| Milestone | Estimasi | Output |
|---|---|---|
| M0 — Finalisasi PRD & review hardware | Minggu 1 | PRD disetujui; level shifter I2C, gain ADS, kalibrasi pH 2 titik, burn-in MQ-3 |
| M1 — Firmware v1.1 | Minggu 1–2 | Non-blocking, WiFi/MQTT TLS, NTP, buffer offline, config sync, kalibrasi 2 titik |
| M2 — Infrastruktur | Minggu 2 | Docker Compose lokal (Mosquitto + PostgreSQL + backend); TLS/ACL disiapkan; pindah VPS setelah akses |
| M3 — Backend inti | Minggu 2–3 | Auth, device, config, batch, ingest, reading, OpenAPI |
| M4 — Real-time & kontrol | Minggu 3–4 | WebSocket, command/ACK, alarm, audit |
| M5 — Integrasi frontend | Minggu 4–5 | Kontrak final, mock/seed, perbaikan bug integrasi |
| M6 — Pengujian & demo | Minggu 5–6 | Laporan uji, dokumentasi, skrip demo |

**Ketergantungan eksternal:** akses VPS dan domain belum tersedia. M2 dimulai dengan Docker Compose lokal + Cloudflare Tunnel; migrasi ke VPS tidak memblokir M3–M6.

Deliverable akhir:

1. Repo backend + firmware (monorepo atau dua repo terpisah).
2. `docker-compose.yml` + `.env.example`.
3. OpenAPI + koleksi Bruno/Postman.
4. Skema DB + migrasi + seed.
5. Wiring diagram & SOP kalibrasi.
6. Laporan pengujian & skrip demo.

---

## 16. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| MQ-3 tidak selektif & drift | Keputusan katup salah | Label "estimasi", kalibrasi R0, hysteresis, batas max open, validasi lapangan |
| I2C 5 V (ADS1115) vs ESP32 3,3 V | Pin ESP32 rusak / komunikasi tidak stabil | Level shifter BSS138 atau VDD ADS 3,3 V; ukur SDA/SCL idle |
| MQ-3 saturasi di `GAIN_ONE` | Estimasi alkohol salah | `GAIN_TWOTHIRDS` atau pembagi 2:1 |
| Konstanta pH salah (3,00 vs 2,50 V) | pH bias +2,78 | Kalibrasi 2 titik + uji buffer |
| Probe pH drift | Data pH menyesatkan | Kalibrasi 2 titik berkala, tampilkan waktu kalibrasi terakhir |
| Internet lokasi putus | Data hilang | Buffer LittleFS 12 jam + replay + alarm buffer penuh |
| Katup gagal tertutup/terbuka | Gas menumpuk / oksigen masuk | Fail-closed, relief valve mekanis, max open, alarm |
| VPS mati | Monitoring berhenti | Health check, restart policy, backup harian, buffer alat |
| VPS tidak bisa diakses | Deployment tertunda | Compose lokal + Cloudflare Tunnel; migrasi belakangan |
| WiFi ESP32 lemah | Data bolong | Antena eksternal/posisi, buffer, indikator RSSI |
| Scope creep | Tidak selesai | Non-tujuan §3.2, backlog eksplisit |
| Kontrak API berubah | Frontend rework | OpenAPI versioned, mock, review bersama sebelum M5 |
| Kredensial bocor | Akses tidak sah | Env var, `.gitignore`, rotasi, ACL |
| Waktu tidak sync | Urutan data kacau | NTP + flag + koreksi server |

---

## 17. Asumsi & Pertanyaan Terbuka

### Asumsi

1. Login tetap diperlukan meski hanya satu role.
2. Satu device fisik; `device_id` tetap `fermenter-01`.
3. Katup adalah solenoid normally-closed, low-trigger, dan ada relief valve mekanis.
4. DS18B20 ditempatkan di dalam must; DHT22 di udara sekitar tangki.
5. pH probe berada di rentang asam; modul ber-offset 2,5 V sehingga output tetap positif 0–5 V.
6. VPS tersedia tetapi **akses dan domain belum**; rencana sementara memakai Docker Compose lokal + Cloudflare Tunnel, lalu DuckDNS + Let's Encrypt DNS-01 saat akses tersedia.
7. Frontend memakai REST + WebSocket; tidak ada kebutuhan GraphQL.
8. Data demo boleh sintetis untuk presentasi.
9. ADS1115 memakai VDD 5 V; pH dan MQ-3 masuk langsung ke A2/A3.
10. Modul pH menghasilkan 2,50 V pada pH 7.
11. MQ-3 belum tentu sudah burn-in; pembacaan 0,016 V belum bisa dipakai sebagai kadar alkohol.
12. Backend, broker, dan database dijalankan sebagai container; firmware tidak.

### Status pertanyaan

| # | Pertanyaan | Status |
|---|---|---|
| 1 | Tegangan/wiring MQ-3 | ✅ Terjawab: VDD ADS 5 V, direct A3; tindakan = level shifter + `GAIN_TWOTHIRDS`; burn-in pending |
| 2 | Model/rentang modul pH | ⚠️ Sebagian: pH 7 = 2,50 V; merk/tipe belum; kompensasi suhu ditunda |
| 3 | Nilai ambang | ✅ Pakai default §9.2 |
| 4 | Durasi fermentasi | ✅ Pakai default retensi §9.4 |
| 5 | Deadline | ✅ Pakai milestone 6 minggu §15 |
| 6 | Domain & akses VPS | ⚠️ VPS ada, akses & domain belum; rencana di §7.5 |
| 7 | Preferensi frontend | ✅ OpenAPI + seed |

### Pertanyaan baru

1. **Merk/tipe modul ADS1115** — apakah ada level shifter/regulator onboard?
2. **Merk/tipe modul pH** — untuk memastikan rentang output dan offset.
3. **Nilai RL modul MQ-3** — 10 kΩ atau 1 kΩ?
4. **Sudah berapa lama MQ-3 burn-in?**

---

## 18. Lampiran

### 18.1 Istilah

| Istilah | Arti |
|---|---|
| Must | Cairan/larutan kopi yang sedang difermentasi |
| Batch | Satu sesi fermentasi dari mulai sampai selesai |
| Hysteresis | Dua ambang berbeda (buka/tutup) untuk mencegah osilasi |
| LWT | Last Will and Testament MQTT; pesan otomatis saat device terputus |
| Retained | Pesan MQTT terakhir yang disimpan broker untuk subscriber baru |
| QoS 1 | Pengiriman minimal sekali; bisa duplikat, karena itu perlu dedupe |
| Fail-closed | Kondisi aman = katup tertutup saat error/daya hilang |

### 18.2 Contoh config payload

```json
{
  "schema": 1,
  "version": 7,
  "publish_interval_s": 10,
  "heartbeat_s": 30,
  "hardware": {
    "ads1115_vdd": 5.0,
    "ads1115_gain": "TWOTHIRDS",
    "i2c_level_shifter": true,
    "ph_divider_ratio": 1.0,
    "mq3_divider_ratio": 1.0
  },
  "calibration": {
    "ph": { "v1": 3.04, "ph1": 4.01, "v2": 2.53, "ph2": 6.86, "calibrated_at": "2026-11-20T03:00:00Z" },
    "mq3": { "r0_kohm": null, "rl_kohm": 10.0, "vcc": 5.0, "a": 0.4, "b": -1.43, "calibrated_at": null, "status": "pending_burn_in" }
  },
  "thresholds": {
    "suhu_must_min": 18, "suhu_must_max": 30,
    "suhu_udara_min": 18, "suhu_udara_max": 32,
    "kelembaban_min": 60, "kelembaban_max": 90,
    "ph_min": 3.8, "ph_max": 5.5,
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

Catatan: nilai `ph` di atas adalah contoh; ganti dengan hasil ukur buffer. `r0_kohm: null` berarti MQ-3 belum dikalibrasi — dashboard menampilkan status "belum terkalibrasi" dan otomasi katup berbasis alkohol dinonaktifkan (fallback purge tetap jalan) sampai R0 terisi.

### 18.3 Referensi yang perlu dilampirkan saat implementasi

- Datasheet ADS1115, MQ-3, DHT22, DS18B20.
- Datasheet modul probe pH yang dipakai.
- Diagram wiring final (Fritzing/diagram blok).
- SOP kalibrasi pH & MQ-3.
- Dokumen kontrak API (OpenAPI) versi final.
