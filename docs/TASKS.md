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
- [x] Konfirmasi merk/tipe modul ADS1115 → **J&BT I2C ADS1115 ADC-PGA** (chip `B179`), foto 2 Des 2026
- [ ] Konfirmasi merk/tipe modul pH (belum dicatat fisik)
  > **Masih terbuka per 2 Des 2026.** Modul sudah terbaca (pH di A2, 2,500 V @
  > buffer pH 7), tetapi merek/tipe fisik belum difoto/dicatat. Tidak memblokir
  > firmware; yang terpengaruh hanya ketepatan absolut pembacaan.
- [x] Konfirmasi nilai `RL` modul MQ-3 → **1,0 kΩ** (multimeter, daya lepas, diukur ulang 2 Des 2026)
  > Bukan 10 kΩ seperti asumsi awal. Konsekuensi: `Rs`/`R0` = **18,31 kΩ**
  > (bukan 183,1 kΩ). Estimasi alkohol & ambang tegangan **tidak berubah**
  > karena `RL` saling menghapus di `ratio = Rs/R0`. Default config, firmware,
  > `cek-sensor`, dan dokumentasi sudah diselaraskan 2 Des 2026.
- [x] MQ-3 sudah burn-in ≥ 24 jam — **terverifikasi**: Vout naik 0,0244 → 0,259 V, stdev 1 mV (27 Nov malam)
- [x] Ukur tegangan A2 saat probe di buffer pH 7 → **2,500 V** (dikonfigurasi lewat `cek-sensor`, 2 Des 2026)
  > Dipakai sebagai titik 1 kalibrasi (`v1: 2.5`, `ph1: 7.0`). Titik 2 diturunkan
  > dari slope asumsi 0,179 V/pH (`v2: 2.679`, `ph2: 6.0`) karena buffer 4,01/6,86
  > belum tersedia. Batasan akurasi dicatat di CONVENTIONS §10.
- [x] Ukur A3 di udara bersih → **0,0244 V → 0,259 V** setelah port longgar dirapikan
- [x] Level shifter I2C — **diputuskan TIDAK dipakai** (2 Des 2026). ADS VDD 5 V langsung ke GPIO21/22
  > **Risiko terbuka, bukan lulus.** Pin I2C ditarik ke 5 V oleh pull-up modul;
  > ESP32 tidak 5 V tolerant. Sampai shifter dipasang atau VDD dipindah ke 3,3 V
  > + pembagi MQ-3, alat berisiko merusak GPIO. Rincian: `HARDWARE.md` §4 dan
  > `HARDWARE-CHECK.md` §1.4. AC M0.4 ("tidak ada pin 5 V ke GPIO") **tidak
  > terpenuhi** karena keputusan ini; lihat item risiko di M4.2.

**AC:** semua nilai tercatat di `docs/HARDWARE.md` atau catatan terpisah; tidak ada pin 5 V ke GPIO.

> **Worksheet:** [`docs/HARDWARE-CHECK.md`](HARDWARE-CHECK.md) — sudah berisi hasil pengukuran 27 Nov 2026.
>
> **Status blocker firmware (diperbarui 27 Nov 2026 malam):**
> 1. ~~**MQ-3 0,0244 V**~~ → **SELESAI.** Port longgar dirapikan + burn-in: Vout 0,259 V (stdev 1 mV). `R0` = 18,31 kΩ (RL 1,0 kΩ, **terukur**) sudah diterapkan, otomasi alkohol aktif. Sisa: uji ulang uap alkohol setelah RL dikoreksi (angka lama tetap berlaku).
> 2. ~~**pH belum dikalibrasi**~~ → **SELESAI SEBAGIAN 2 Des 2026.** Titik 1 nyata di buffer pH 7 (2,500 V); titik 2 **diturunkan** dari slope asumsi 0,179 V/pH. Akurasi absolut belum terverifikasi dengan buffer 4,01/6,86 asli — tetap ditandai sebagai batasan.
> 3. ~~**`RL` belum dipastikan**~~ → **SELESAI 2 Des 2026.** Terukur **1,0 kΩ**; `Rs`/`R0` dikoreksi ke 18,31 kΩ. Estimasi alkohol tidak berubah karena `RL` saling menghapus di `ratio`.
> 4. **Level shifter tidak dipakai** → **risiko terbuka.** ADS VDD 5 V langsung ke GPIO21/22 (HARDWARE §4). Belum ada pengukuran SDA/SCL idle.
> 5. **MQ-3 −0,038 V (4 Des 2026)** → **risiko terbuka, bukan masalah `RL`.** Tegangan negatif berarti offset GND/jalur 5 V heater, karena pembagi pasif tidak mungkin menghasilkan Vout < 0. Prosedur ukur di `HARDWARE-CHECK.md` §1.5 dan `HARDWARE.md` §7.6. Firmware kini punya `ADSRAW` + label `NEGATIF` di `STATUS` dan log min/max agregat. **Belum diukur** — alat masih bisa dipakai, tetapi otomasi alkohol jangan diandalkan sampai grounding beres.
>
> Sisa item 2 (akurasi pH) dan 4 (keamanan pin I2C) tidak memblokir firmware,
> tetapi keduanya **wajib disebut** sebagai batasan di laporan akhir.

### M0.5 Blocker yang harus diselesaikan
- [x] Akses VPS & domain → **VPS `104.234.177.60`** (Ubuntu 24.04.3, 5,8 GB RAM, 50 GB bebas) + domain **`iqbalaja.my.id`**
- [x] Keputusan Basic Auth reverse proxy untuk demo publik → **dipasang** di Caddy untuk seluruh origin (28 Nov 2026, lihat M4.3)
- [x] Deadline final dikonfirmasi → **4 minggu** (M1 minggu 1, M2 minggu 2, M3 minggu 3, M4 minggu 4)

> Status 27 Nov 2026: VPS/domain dan Basic Auth **ditunda**. **Diperbarui 2 Des 2026:** akses VPS &
> domain sudah ada** — DNS `mqtt` dan `fermenter-kopi` mengarah ke `104.234.177.60`. Rencana "demo di
> LAN" (PRD §8.5) diganti deploy VPS. **Basic Auth sudah dipasang** di Caddy untuk seluruh origin
> (28 Nov 2026), jadi item ini sudah tertutup.
>
> Kondisi VPS saat serah terima: **belum ada** Docker/Podman, Nginx, Caddy, maupun certbot;
> `ufw` inactive; **hanya port 22 terbuka**. Jadi M4.3 dimulai dari nol: amankan akses (ganti
> password + SSH key), `ufw` 22/80/443/8883, install Docker Compose, lalu deploy.

---

## M1 — Firmware v1.1 (Minggu 1)

**Tujuan:** alat membaca 5 sensor, publish MQTT, buffer 1 jam, logika katup jalan, config bisa diterima.

**Dependency:** M0 selesai (terutama M0.4).

### M1.1 Kerangka non-blocking
- [x] Ganti sketch tes dengan firmware sensor
- [x] Scheduler `millis()`: sampling 2 s, publish 10 s, heartbeat 30 s, evaluasi katup 1 s
- [x] Hapus semua `delay()` > 20 ms di `loop()`
- [x] LED status: cepat = connecting, lambat = online, mati = error

**AC:** loop tidak pernah terblokir > 20 ms; LED mengikuti state koneksi.

> **Lulus 27 Nov 2026.** Gap loop terukur **maksimum 11,03 ms** selama 390 s
> tanpa re-flash (laporan tiap 60 s), `0 iterasi > 20 ms`. Pada kondisi tanpa
> tulis flash sama sekali, gap **1,03–1,37 ms**. Semua sumber blokir yang
> ditemukan saat uji sudah dihilangkan:
>
> | Sumber blokir | Sebelum | Sesudah |
> |---|---|---|
> | `DHT::read()` saat sensor dicabut | 77,18 ms | 0 (task sensor core 0) |
> | `initAds()` + re-init I2C saat ADS terlepas | 23,32 ms | 0 (task sensor core 0) |
> | Tulis NVS reservasi `seq` | 23,08 ms | 11,03 ms, lalu tulis diperjarang ke ~85 menit |
> | Loop tanpa `yield()` (~30k iterasi/detik) | membakar CPU | `yield()` per iterasi |
>
> **Spike 23 ms — penyebabnya ditemukan dan diperbaiki (28 Nov 2026).**
> Sempat muncul `gap maks 23,08–23,32 ms` sesekali setelah boot. Isolasi dengan
> mematikan task jaringan membuktikan gap turun ke **0,70 ms**, jadi sumbernya
> stack WiFi, bukan kode loop. Penyebabnya `WiFi.persistent(true)` (default
> Arduino): kredensial ditulis ke NVS setiap `WiFi.begin()`, dan setiap tulis
> flash mematikan cache instruksi di **kedua** core sehingga loop tertahan
> ~23 ms. Dengan `WiFi.persistent(false)` (kredensial sudah ada di firmware):
>
> | Metrik | Sebelum | Sesudah |
> |---|---|---|
> | Gap maksimum loop | 23,32 ms | **11,10 ms** |
> | Iterasi > 20 ms | 1–4 per sesi | **0** |
> | Waktu WiFi connect | ~35 s | ~19 s |
>
> Bonus: percobaan WiFi yang gagal tidak lagi menulis flash, sehingga lebih
> sedikit aus NVS.
>
> **Catatan 28 Nov 2026 (sesi uji akhir):** spike `gap 23,19 ms` **masih bisa
> muncul** saat link WiFi buruk (RSSI −80…−83 dBm), dengan 1 iterasi > 20 ms
> per beberapa menit. Ini berasal dari stack WiFi/PHY dan reconnect MQTT, bukan
> jalur loop kita: tanpa task jaringan gap hanya 0,70 ms. Artinya AC
> "loop < 20 ms" terpenuhi pada link sehat (11,10 ms, 0 kejadian), tetapi pada
> link sangat buruk masih ada kejadian langka. Tidak memblokir fungsional
> (watchdog 30 s tidak pernah terpicu, 0 reboot), namun **dicatat sebagai
> residual risk** dan akan diukur ulang pada uji 24 jam M1.8/M4.2 bersama sinyal
> yang lebih baik.
>
> Catatan: `delay(150)` hanya ada di `setup()` (bukan jalur loop) untuk memberi
> waktu boot serial; `DHT::read()` juga memakai `delay(1)` internal namun
> seluruh pemanggilannya sudah berada di task terpisah.

### M1.2 Sensor
- [x] DS18B20 async (`setWaitForConversion(false)`)
- [x] DHT22 dengan retry + jeda ≥ 2 s
- [x] pH via ADS1115 A2 + konversi 2 titik
- [x] MQ-3 via ADS1115 A3 + konversi Rs/ratio/ethanol
- [x] Median filter 5 sampel untuk analog
- [x] Validasi rentang → nilai invalid jadi `null` + `sensor_ok=false`

**AC:** mencabut tiap sensor tidak membuat crash; field terkait `null` (PRD FR-01).

> **Lulus 27 Nov 2026.**
>
> | Uji | Hasil |
> |---|---|
> | ADS1115 tidak terdeteksi (alamat diubah ke 0x49) | `ph_v`, `mq3_v`, `ph`, `ethanol_mg_l` = `null`; DS18B20 tetap `true`; tidak reboot; gap 1,04 ms |
> | ADS1115 bus error dipaksa (`ADSTEST`) | `[ADS] re-init I2C #1 -> OK`, sensor kembali terbaca |
> | Buffer penuh (kapasitas 8) | drop-oldest, `dropped_records` naik 1→4 |
> | DS18B20 | 29,12–29,75 °C stabil |
> | DHT22 (setelah port diperbaiki) | **29,30 °C / 87,8 %RH**, `sensor_ok.dht22=true` |
> | MQ-3 (setelah port diperbaiki + burn-in) | **0,259 V**, `sensor_ok.mq3=true`, `ethanol_mg_l=0,41 mg/L` |
>
> **Regresi DHT22 — selesai.** Sempat `nan` di firmware v1.1 **dan** di
> `firmware/diagnostik`; ternyata **port/konektor longgar**, bukan sensor mati.
> Setelah dirapikan 27 Nov 2026 malam, DHT22 langsung normal. Selama regresi,
> firmware berperilaku benar: `null` + `sensor_ok.dht22=false` + retry ≥2 s,
> tanpa crash — jalur kegagalan yang memang dirancang M1.2 terbukti.
>
> pH: `ph_v` = 2,64–2,91 V (stabil) tetapi `ph` = `null` karena kalibrasi 2 titik
> probe belum dilakukan — sesuai PRD §12.4. Kalibrasi memakai angka contoh PRD
> (3,040 V & 2,530 V) menghasilkan `ph` = 4,75–5,07 dan `sensor_ok.ph=true`
> tanpa restart; angka itu **bukan** hasil ukur probe ini.
>
> **MQ-3 — kini valid (opsi B, 27 Nov 2026).** Sempat 0,024–0,093 V (di bawah
> ambang 0,05 V). Setelah port diperbaiki dan heater menyala lama (burn-in
> berjalan selama pengerjaan M1), tegangan naik ke **0,259 V** dan stabil:
>
> | Statistik (38 sampel @10 s) | Nilai |
> |---|---|
> | min / maks | 0,2560 / 0,2610 V |
> | median | **0,2590 V** |
> | stdev | **0,0010 V** (0,4%) |
> | drift | −0,0085 V/jam (kecil, arah turun = Rs naik) |
> | `Rs` dengan `RL` 10 kΩ (asumsi 27 Nov, **salah**) | 183,1 kΩ |
> | `RL` terukur (2 Des 2026) | **1,0 kΩ** |
> | `Rs` dengan `RL` terukur | **18,31 kΩ** |
>
> `R0` = Rs udara bersih = **18,31 kΩ** (HARDWARE §7.3, ditandai *estimasi*,
> dengan `RL` terukur 1,0 kΩ),
> dikirim sebagai config (`r0_kohm: 18.31`, `rl_kohm: 1.0`,
> `status: estimated_air_clean`) dan tersimpan di NVS. Hasil:
> `ethanol_mg_l` = **0,41 mg/L** di udara bersih (teoretis 0,40),
> `sensor_ok.mq3=true`, dan fallback purge **berhenti otomatis**
> (0 event purge dalam 130 s pengamatan) karena otomasi alkohol mengambil alih.
>
> Ambang nyata dengan R0 tersebut:
>
> | Ambang | ratio | Rs | `mq3_v` minimum |
> |---|---|---|---|
> | tutup 0,6 mg/L | 0,753 | 137,9 kΩ | 0,338 V |
> | buka 1,0 mg/L | 0,527 | 96,4 kΩ | **0,470 V** |
> | badge tinggi 2,0 mg/L | 0,324 | 59,4 kΩ | 0,720 V |
>
> Baseline 0,259 V memberi margin **+81%** sebelum ambang buka. Otomasi
> berbasis alkohol **aktif** dan siap diuji dengan uap alkohol nyata
> (lihat `docs/HARDWARE.md` §7.5).
>
> **Tonggak 27 Nov 2026 (setelah semua perbaikan):** untuk pertama kalinya
> keempat sensor melaporkan OK bersamaan, dan kelima field `sensors` terisi —
> telemetry sudah sesuai penuh PRD §12.2:
>
> ```json
> "sensors":{"suhu_must_c":29.33,"suhu_udara_c":28.9,
>            "kelembaban_pct":86.1,"ph":4.93,"ethanol_mg_l":0.38}
> "valve":{"state":"closed","mode":"auto"}
> "sensor_ok":{"ds18b20":true,"dht22":true,"ph":true,"mq3":true}
> ```
>
> Nilai `ph` 4,93 berasal dari kalibrasi contoh PRD, `ethanol_mg_l` 0,38–0,42
> dari `ratio` udara bersih (R0 = Rs; skala `Rs` berubah 2 Des 2026 tetapi
> `ratio` tetap 1,0). Selama 65 s pengamatan tidak ada event `valve.changed`
> palsu maupun purge palsu — otomasi idle dengan benar.
>
> **Koreksi parameter 2 Des 2026 (dari pemilik alat).**
>
> | Parameter | Sebelum | Sesudah | Dasar |
> |---|---|---|---|
> | `rl_kohm` | 10,0 (asumsi) | **1,0** | multimeter, daya lepas |
> | `r0_kohm` | 183,1 | **18,31** | `Rs` dihitung ulang dengan RL 1,0 kΩ |
> | `calibration.ph` | 3,04/4,01 & 2,53/6,86 (contoh PRD) | **2,500/7,00** & **2,679/6,00** | titik 1 ukur buffer pH 7; titik 2 dari slope asumsi |
> | `i2c_level_shifter` | `true` (hardcoded) | **`false`** | rangkaian aktual tanpa shifter |
>
> Estimasi alkohol di udara bersih **tetap 0,4 mg/L** dan ambang tegangan
> (0,338 V / 0,470 V / 0,720 V) **tidak berubah**. Belum diuji ulang dengan uap
> alkohol setelah perubahan ini; uji lama tetap sah untuk `ratio` karena
> pergeseran `RL` menghapus dirinya sendiri.

### M1.3 WiFi, NTP, MQTT
- [x] WiFi reconnect backoff 1→2→5→10→30 s
- [x] NTP sync + flag `time_synced`
- [x] MQTT connect, LWT `offline`, reconnect otomatis
- [~] Publish `telemetry` QoS 1 dengan `msg_id` + `seq` (NVS)
  > **Masih `~` per 28 Nov 2026, dan tetap akan `~`.** PubSubClient 2.8.0 tidak
  > bisa publish QoS 1 (lihat catatan di bawah); mitigasinya `msg_id` + buffer
  > replay + dedupe backend, bukan QoS 1. `[x]` akan menyesatkan.
- [x] Heartbeat 30 s

**AC:** broker restart → reconnect ≤ 60 s; timestamp valid setelah NTP.

> **Lulus 27 Nov 2026.**
>
> **Diuji ulang dengan TLS 8883, 28 Nov 2026 (v1.2.0):** broker di-restart saat
> alat online → alat reconnect otomatis dalam **< 60 s** dengan TLS baru
> (handshake 3,4–4,5 s), `0 celah seq`, 0 duplikat. Jadi AC "reconnect ≤ 60 s"
> tetap berlaku setelah transport berubah.
>
> | Uji | Hasil |
> |---|---|
> | Boot → WiFi → NTP → MQTT | ~6 s (IP 192.168.18.66, RSSI −73 dBm) |
> | Broker dimatikan 5 menit | reconnect otomatis, `status online` retained terbit lagi |
> | Broker restart → online | **≈ 5–20 s** (retry MQTT 5 s), jauh di bawah AC 60 s |
> | LWT saat board dimatikan (EN low 50 s) | broker menerbitkan `kopi/v1/fermenter-01/status` = `offline` (**retained**) |
> | Timestamp | `recorded_at` ISO-8601 UTC valid; telemetry ditahan sampai NTP agar tidak ada `1970-01-01` |
> | `msg_id` lintas reboot | `fermenter-01:513e38:000742` → reboot → `000759` (naik terus, NVS) |
>
> Perbaikan yang ditemukan saat uji: status `online` sempat terbit sebelum NTP
> (timestamp 1970), backoff WiFi memotong jendela asosiasi sehingga boot butuh
> 18 s (kini ~6 s), dan cabang NTP menimpa state ONLINE menjadi
> MQTT_CONNECTING sehingga `STATUS` melaporkan status salah. Ketiganya sudah
> diperbaiki.
>
> **Gap QoS — penting.** PubSubClient 2.8.0 **hanya mendukung publish QoS 0**
> (`MQTTPUBLISH` tanpa bit QoS; tidak ada penanganan `PUBACK`). Subscribe QoS 1
> didukung, jadi `config` dan `command` masuk sebagai QoS 1. Verifikasi broker:
>
> ```text
> $ mosquitto_sub ... -F 'qos=%q' -C 2
> qos=0 topic=kopi/v1/fermenter-01/telemetry
> qos=0 topic=kopi/v1/fermenter-01/telemetry
> ```
>
> Mitigasi yang sudah ada: `msg_id` unik + buffer replay + dedupe di backend
> (PRD §15.2) membuat pengiriman ulang aman; ACK konfigurasi/command memakai
> antrean yang tidak dibuang saat publish gagal. Namun **jaminan at-least-once
> di level protokol belum ada**. Keputusan: dipertahankan untuk M1 dan dicatat
> di [`CONVENTIONS.md`](CONVENTIONS.md) §10; peningkatan ke library QoS 1
> (mis. `arduino-mqtt`) dijadwalkan bersama M2.3 saat backend mulai menghitung
> metrik kehilangan data.

### M1.4 Buffer RAM
- [x] Ring buffer 360 record
- [x] Replay oldest-first, maks 5 pesan/detik, `buffered=true`
- [x] Penuh → drop oldest + `dropped_records`
- [x] `buffer_pending` dilaporkan di telemetry

**AC:** internet mati 30 menit → semua data terkirim setelah online, tanpa duplikat (PRD FR-02).

> **Lulus 27 Nov 2026** dengan outage broker 5 menit (bukan 30 menit penuh,
> lihat catatan di bawah).
>
> | Uji | Hasil |
> |---|---|
> | Outage 5 menit (broker stop) | 29 record menumpuk, `buffer_pending` naik 0→29 |
> | Setelah broker hidup | replay `seq` 783→811 **berurutan tanpa lompatan**, `buffered=true` tepat selama pemulihan, lalu `buffered=false` |
> | Duplikat `msg_id` | **0** (diperiksa dengan `uniq -d`) |
> | Buffer penuh (kapasitas 8) | drop-oldest + `dropped_records` naik 1→4, `[BUF] penuh` di serial |
> | Kecepatan replay | 200 ms/pesan (5/detik) |
>
> **Belum diuji 30 menit penuh**: kapasitas 360 record (1 jam) sudah dibuktikan
> lewat uji kapasitas kecil dan aritmetika (3 record/30 s = 360/jam). Uji 30
> menit akan diulang pada M4.2 bersama backend.
>
> **Koreksi penting 28 Nov 2026 — QoS 0 benar-benar kehilangan data.**
> Uji uap alkohol dengan WiFi sempat putus (bukan broker dimatikan) membuktikan
> klaim "0 duplikat" di atas **tidak berarti 0 kehilangan**. Tercatat:
>
> | Bukti dari log | Angka |
> |---|---|
> | Seq hilang saat WiFi drop | **15 record** (7658–7666 dan 7693–7698) |
> | Penyebab | `publish()` sukses = paket masuk socket, bukan broker menerima; record langsung di-pop |
>
> Mitigasi yang diterapkan (tetap PubSubClient, QoS 0):
>
> | Perubahan | Hasil uji |
> |---|---|
> | Pop ditunda 1,5 s (`CONFIRM_WINDOW_MS`), maks 4 record in-flight | outage broker 2 menit → **0 seq hilang** (sebelumnya 15) |
> | Pop hanya bila seq tertua masih cocok | aman terhadap drop-oldest saat buffer penuh |
> | Reconnect mengirim ulang record tak terkonfirmasi | `delivery_retries` terukur; 0 duplikat `msg_id` pada uji ini |
> | `publish_failures` + `delivery_retries` di `health` | kehilangan data jadi terukur, bukan tersembunyi |
>
> **Batas jujur:** ini mitigasi, bukan jaminan at-least-once. Bila broker sudah
> menerima tetapi koneksi putus sebelum jendela 1,5 s lewat, record terkirim
> dua kali; dedupe `msg_id` di backend menanganinya. Lihat
> [`CONVENTIONS.md`](CONVENTIONS.md) §10.
>
> **Tradeoff replay:** maksimum 4 record in-flight dengan jendela 1,5 s membuat
> laju replay efektif **≈2,7 pesan/detik** (4 record / 1,5 s), bukan 5/detik.
> AC PRD hanya menetapkan *maksimum* 5/detik, jadi ini sah; konsekuensinya
> pemulihan buffer penuh (360 record) butuh **≈133 detik**, bukan 72 detik.
> Dipilih sengaja: konfirmasi lebih ketat lebih penting daripada replay cepat,
> karena buffer 1 jam praktis tidak pernah penuh pada alat ini (1 record/10 s).

### M1.5 Logika katup
- [x] State machine: CLOSED/OPEN, mode AUTO/MANUAL
- [x] Hysteresis `open_threshold`/`close_threshold`
- [x] Konfirmasi 3 sampel buka & tutup
- [x] `max_open_s` 120 s, `min_closed_s` 60 s
- [x] Fail-closed saat boot/error
- [x] Sensor MQ-3 invalid → tutup + fallback purge (600 s / 30 s)
- [x] Publish `event` saat transisi (`from`, `to`, `reason`, `trigger_value`)

**AC:** tidak ada osilasi > 2×/menit; katup tidak pernah terbuka > `max_open_s` (PRD FR-05).

> **Lulus 28 Nov 2026 dengan UAP ALKOHOL NYATA** (bukan lagi hanya `SIM`).
> Uji dilakukan pemilik alat: kapas beralkohol didekatkan ke MQ-3 lalu dijauhkan.
>
> | Fase | Waktu | `mq3_v` | `ethanol_mg_l` | Keputusan |
> |---|---|---|---|---|
> | baseline | 16:16:25 | 0,234 V | 0,34 | closed |
> | uap didekatkan | 16:16:35 | **0,815 V** | 2,46 | closed (konfirmasi 1) |
> | masih uap | 16:16:55 | 0,662 V | 1,74 | closed (konfirmasi 2) |
> | masih uap | 16:17:05 | 0,708 V | 1,94 | closed (konfirmasi 3) |
> | **transisi** | **16:17:15** | 0,519 V | 1,17 | **→ open** `above_open_threshold` |
> | uap dijauhkan | 16:17:25 | 0,356 V | 0,65 | open |
> | menurun | 16:17:45 | 0,297 V | 0,49 | open |
> | **transisi** | **16:17:55** | 0,288 V | 0,47 | **→ closed** `below_close_threshold` |
>
> | Aspek AC | Hasil |
> |---|---|
> | Respons sensor | baseline 0,234 V → puncak **0,815 V** (3,5×), <10 s |
> | Konfirmasi 3 sampel | buka pada agregat ke-3 di atas ambang ✔ |
> | Histeresis | tutup pada 0,47 mg/L (di bawah close 0,6) ✔ |
> | Durasi terbuka | **40 detik**; ditutup oleh ambang, bukan `max_open` ✔ |
> | Osilasi | **2 transisi** dalam jendela uji (buka 40 s) — jauh di bawah 2×/menit ✔ |
> | Konversi Rs/ratio/ethanol | **8/8 sampel cocok** dengan hitung ulang manual ✔ |
> | Duplikat `msg_id` | 0 dari 26 record replay ✔ |
>
> Respons 3,5× baseline menunjukkan sensitivitas MQ-3 **bukan** masalah pada
> unit ini; yang sebelumnya gagal murni konektor. Ambang hasil R0 = Rs udara
> bersih (18,31 kΩ dengan RL 1,0 kΩ) terbukti tepat: buka di 0,470 V, tutup di
> 0,338 V, baseline 0,259 V. **Angka ambang ini tidak berubah** setelah RL
> dikoreksi, karena `RL` saling menghapus di `ratio`.
>
> Uji dengan injeksi `SIM` tetap dipertahankan sebagai regresi cepat:
> `SIM 5.0` → buka, `max_open_s` memotong di 120 s, `SIM OFF` → purge jalan.
>
> | Uji | Hasil |
> |---|---|
> | `SIM 5.0` (di atas open_threshold 1,0) | buka setelah 3 agregat publish (30 s), event `above_open_threshold`, `trigger_value:5.00`, `simulated:true` |
> | Katup terbuka | ditutup tepat pada `max_open_s` 120 s, event `max_open_reached` |
> | Osilasi | **2 transisi / 5 menit = 0,4×/menit** (buka 120 s + cooldown 60 s + konfirmasi 30 s), jauh di bawah 2×/menit |
> | `SIM OFF` → MQ-3 invalid | otomasi nonaktif, `fallback_purge` jalan |
> | Purge (config uji 60 s/10 s) | `fallback_purge_start` → 10 s → `fallback_purge_end`, berulang tiap 60 s |
> | Fail-closed boot | `[VALVE] boot fail-closed: GPIO17=HIGH` sebelum `pinMode` |
>
> AC "katup tidak pernah terbuka > max_open_s" diuji positif: batas 120 s
> memotong buka manual 300 s. Tidak ada jalan kode yang membuka katup tanpa
> melewati `valveTick`.

### M1.6 Config dari MQTT
- [x] Subscribe `config`
- [x] Validasi config (rentang, `close < open`)
- [x] Simpan ke NVS, terapkan tanpa restart
- [x] Publish `config/ack` (`applied`/`rejected` + alasan)
- [x] `r0_kohm == null` → otomasi alkohol nonaktif, fallback purge tetap

**AC:** config baru aktif ≤ 30 detik setelah dikirim; config invalid ditolak dengan alasan.

> **Lulus 27 Nov 2026.**
>
> | Uji | Hasil |
> |---|---|
> | Config invalid (`open 0,6` < `close 1,0`) | `config/ack` `rejected`, alasan `open_threshold harus > close_threshold` |
> | Config valid versi 7 + kalibrasi pH | `applied` dalam < 1 s; telemetry berikutnya `config_version:7`, `ph:5.07`, `sensor_ok.ph:true` **tanpa restart** |
> | Config purge 60 s/10 s | langsung berlaku pada siklus purge berikutnya |
> | `r0_kohm: null` | `ethanol_mg_l` tetap `null`, purge tetap berjalan |
> | Kalibrasi pH satu titik (`CAL1` saja) | ACK `applied` tetapi status internal "belum lengkap/valid"; `ph` tetap `null` |
> | Kalibrasi dua titik dengan |V1−V2| < 0,05 V | `rejected`, alasan `kalibrasi pH tidak valid: |V1-V2| harus 0.05-3.0 V ...` |
> | Kalibrasi dua titik wajar (3,040 V & 2,530 V) | `applied`; slope **0,1789 V/pH** (dalam 0,15–0,22); `ph_v` 2,9076 V → **pH 4,75** |
> | Purge lebih lama dari `max_open_s` | `rejected`, alasan `fallback_purge.duration_s tidak boleh melebihi max_open_s` |
>
> NVS: config disimpan sebagai JSON hasil normalisasi; `r0_kohm` di-*round-trip*
> sebagai `null`, sehingga setelah reboot otomasi tetap nonaktif.

### M1.7 Command manual
- [x] Subscribe `command`
- [x] Idempoten berdasarkan `command_id`
- [x] Hormati `expires_at`
- [x] Eksekusi open/close/auto + ACK
- [x] Auto-kembali ke AUTO setelah `manual_override_max_min`

**AC:** command dobel tidak dieksekusi dua kali; ACK selalu terkirim (PRD FR-06).

> **Lulus 27 Nov 2026.**
>
> | Uji | Hasil |
> |---|---|
> | `valve_open` `cmd-001` | ACK `applied`, `valve_state:"open"`, event `manual_open` |
> | Kirim ulang `command_id` sama | ACK `applied` **tanpa transisi kedua** (tidak ada event kedua), log `duplikat, tidak dieksekusi ulang` |
> | `expires_at` di masa lalu | ACK `rejected`, `error:"expired"`, katup tidak bergerak |
> | `duration_s:15` | ditutup pada 15 s, `reason:"manual_timeout"` |
> | `duration_s:300` dengan `max_open_s:120` | dipotong ke 120 s (`max_open_reached`) |
> | `valve_auto` | mode kembali AUTO |
> | `manual_override_max_min:1` (diuji 1 menit, bukan 60) | open manual pukul 14:41:41 → `manual_auto_expired` pukul 14:42:41 (**tepat 60 s**), mode kembali `auto`; config dikembalikan ke 60 menit setelah uji |
> | ACK | selalu terkirim, termasuk untuk duplikat dan penolakan |
>
> `manual_override_max_min` diuji dengan nilai 1 menit (bukan menunggu 60
> menit); timer terbukti tepat. Nilai default 60 menit memakai jalur kode yang
> sama. Setelah uji, config dikembalikan ke nilai PRD.

### M1.8 Stabilitas
- [x] Watchdog 30 s
- [x] Re-init I2C/ADS saat bus error
- [~] Uji 24 jam non-stop (catat free heap tiap jam)

**AC:** tidak reboot spontan; free heap stabil.

> **Sebagian lulus 27 Nov 2026.**
>
> | Uji | Hasil |
> |---|---|
> | Watchdog 30 s | `[WDT] aktif 30 s`, `esp_task_wdt_reset()` tiap iterasi loop |
> | Re-init I2C/ADS | `ADSTEST` → `[ADS] re-init I2C #1 -> OK`, sensor kembali normal |
> | Free heap (sesi soak **31 menit**, 55 heartbeat) | **166.548 byte konstan** selama 20 menit terakhir; rentang sesi 163,1–166,7 KB (variasi saat WiFi/MQTT reconnect). Tanpa tren turun → tidak ada kebocoran |
> | Reboot spontan | **0** selama soak 31 menit dan seluruh sesi uji lainnya |
> | Gap loop selama soak | 11,10 ms stabil (570 s, 0 iterasi >20 ms) setelah `WiFi.persistent(false)`; sebelum perbaikan 23,32 ms |
> | Uji 24 jam penuh | **belum** — sesi tanpa re-flash terpanjang baru 31 menit |
>
> **Build production** `-DKOPI_DEV_FEATURES=0` diverifikasi compile bersih
> (1.039.738 byte, 2,7 KB lebih kecil) dan seluruh string perintah dev
> (`SIM`/`CAL`/`ADSTEST`) hilang dari binary — tidak bisa dipakai di lapangan.
>
> **Tambahan 28 Nov 2026 (setelah TLS):** pada sesi v1.2.0, heap stabil di
> **114.300–114.600 B** selama 15 menit pengamatan (heartbeat tiap 30 s,
> `fail 0`, `retry 0`). Nilai ini **bukan** pengganti uji soak 24 jam — hanya
> menunjukkan tidak ada kebocoran cepat setelah handshake TLS.
>
> **REGRESI KRITIS ditemukan 29 Nov 2026 — alat reboot sendiri 5x dalam 8 menit.**
> Gejala di dashboard: badge OFFLINE berjam-jam padahal alat menyala. Diagnosis
> awal sempat menebak masalah daya (`POWERON_RESET` terlihat), tetapi bukti
> serial membantahnya:
>
> ```text
> [HB] uptime 60 s | heap 114488 | buffer 1 | fail 0 | retry 0 | RSSI -68
> [LOOP] gap maks 11.98 ms sejak boot
> Guru Meditation Error: Core 0 panic'ed (Interrupt wdt timeout on CPU0)
> Backtrace: 0x400e2311 0x400e23fd 0x400e25e0 0x400d9ec0 0x4008d795
> rst:0xc (SW_CPU_RESET) -> [BOOT] reset terakhir: 5 (INT_WDT)
> ```
>
> Backtrace di-decode dengan `addr2line` dari ELF yang identik:
>
> | Alamat | Fungsi |
> |---|---|
> | `0x400e2311` | `DHT::expectPulse(bool)` — DHT.cpp:386 |
> | `0x400e23fd` | `DHT::read(bool)` — DHT.cpp:310 |
> | `0x400e25e0` | `DHT::readHumidity(bool)` — DHT.cpp:154 |
> | `0x400d9ec0` | `slowSensorTask()` — sensors.cpp:387 |
>
> **Penyebab:** library DHT 1.4.7 membungkus pembacaan 41 pulsa dengan
> `InterruptLock` (= `noInterrupts()`) dan timeout 1 ms per pulsa. Dengan pin
> DHT22 mengambang, interrupt CPU0 mati sampai ~41 ms sementara core 0 juga
> menjalankan WiFi + TLS + MQTT. Kombinasi itu memicu interrupt watchdog.
> Bukan masalah daya: heap stabil, gap loop 11,98 ms, dan reboot teratur.
>
> **Perbaikan yang diterapkan:**
> 1. `dht22.h`/`dht22.cpp` — driver sendiri: **tanpa `noInterrupts()`**,
>    memakai `esp_timer_get_time()`, total pembacaan dibatasi ~6 ms.
> 2. Deteksi `pinFloating` bila 40 bit semuanya `1` (raw `FF FF FF FF FF`),
>    supaya kabel putus tidak dilaporkan sebagai "checksum salah".
> 3. `esp_reset_reason()` dicetak saat boot + dikirim di event boot; backend
>    menaikkan level log ke WARN untuk selain POWERON.
> 4. Perintah serial `DHTTEST` untuk menera driver tanpa menunggu siklus 2 s.
>
> **Bukti driver baru** (5 pembacaan berturut-turut dengan DHT22 yang sedang
> tidak menjawab): selesai dalam **4.808–5.028 us**, `bit=40`, dan dilaporkan
> `pinFloating` — sebelumnya library butuh hingga 41.000 us dengan interrupt
> mati. Sensor tidak rusak karena software; data mentah `FF FF FF FF FF`
> menunjukkan tidak ada jawaban dari sensor (kabel/pull-up).
>
> **Tindakan pemilik:** periksa kabel data DHT22 + pull-up 10 kΩ ke 3,3 V.
> Selama sensor tidak menjawab, `suhu_udara_c`/`kelembaban_pct` bernilai `null`
> (jujur), dan sensor lain tetap terkirim.
>
> **Hasil setelah perbaikan (29 Nov 2026):** sesi berjalan tanpa `INT_WDT`
> sama sekali. Gap loop **11,01–11,07 ms** (0 iterasi > 20 ms), heap stabil
> **114.452–114.728 B**, `fail 0`, `retry 0`. Pembacaan DHT22 yang gagal kini
> selesai dalam **4,7–5,2 ms** (sebelumnya berpotensi 41 ms dengan interrupt
> mati) dan dilaporkan sebagai `PIN MENGGANTUNG`.
>
> **Koreksi 29 Nov 2026 — bug klasifikasi bit.** Driver sendiri ternyata
> **selalu membaca semua bit sebagai `1`**. Kode lama menunggu transisi ke
> HIGH lalu memakai durasi tunggu itu sebagai "lebar HIGH"; padahal durasi itu
> adalah lebar LOW (~50 us). Karena ambangnya `> 45 us`, setiap bit lolos dan
> raw selalu `FF FF FF FF FF` → `pinFloating` muncul meski sensor sehat.
> Gejalanya persis yang dilaporkan pemilik: library DHT 1.4.7 membaca sensor
> yang sama dengan benar, driver ini tidak.
>
> Perbaikan: ukur lebar LOW **dan** HIGH tiap bit, lalu pilih bit `1` bila
> `HIGH > LOW` (logika yang sama dengan library DHT); timeout 1 ms per pulsa;
> jeda 55 us setelah melepas start; `delay(1)` sebelum start.
>
> **Diagnosis "kabel/pull-up" di atas karena itu tidak valid.** Periksa ulang
> setelah driver baru dipasang; kalau masih `pinFloating`, baru curigai wiring.
>
> **Temuan kedua setelah firmware produksi di-upload.** Di `cek-sensor` DHT22
> terbaca 100%, tetapi di `monitoring-kopi` ~50% frame gagal
> (`5 OK / 4 gagal` dalam 45 s). Penyebabnya bukan wiring dan bukan driver:
> task sensor berbagi core 0 dengan WiFi/TLS/MQTT, sehingga preemption di
> tengah bit-banging menggeser tepi pulsa. `cek-sensor` tanpa WiFi karena itu
> lolos.
>
> Perbaikan: `portENTER_CRITICAL` **hanya selama frame 40 bit**, dengan
> anggaran sisa per tunggu <=12 ms (terukur 5,5–6,4 ms). Ini berbeda dari
> library DHT yang mengunci 41 x 1 ms sambil memanggil `digitalRead()` per
> iterasi (sumber INT_WDT). Log kegagalan juga diperbaiki: sebelumnya hanya
> "gagal", sekarang menyertakan `bit=`, `TIMEOUT`/`CKSUM SALAH`/`PIN
> MENGGANTUNG`, dan raw 5 byte.
>
> **Detail penting:** `digitalRead()` di core ESP32 Arduino berada di
> **flash**, bukan IRAM (terverifikasi: `__digitalRead` di `0x400e3bb0`,
> sedangkan `.iram0.text` hanya 0x40080404–0x40095b27). Memanggilnya di dalam
> critical section berbahaya karena tulis NVS dari core lain mematikan cache
> flash. Karena itu `waitLevel()`/`readFrame()` dibuat `IRAM_ATTR` +
> `noinline` dan membaca register `GPIO_IN_REG`/`GPIO_IN1_REG` langsung.
> Disassembly mengonfirmasi semua target `call8` di dalam kunci berada di
> IRAM (hanya `esp_timer_get_time`, `memset`, dan `xPortEnterCriticalTimeout`
> yang juga di IRAM).
>
> Verifikasi host: model dengan jendela buta interrupt 45 us/ms + burst
> 120–240 us memberi **0/2000 frame benar tanpa kunci** dan **2000/2000 dengan
> kunci**, durasi maksimum 6,4 ms. Regresi 2.000 pola acak dengan driver
> berbasis register juga 100% benar.
>
> **Perlu konfirmasi lapangan:** jalankan 2–3 menit setelah upload; `[DHT22]`
> tidak boleh lagi mencetak `gagal`, dan `suhu_udara_c`/`kelembaban_pct` harus
> terisi di dashboard.
>
> **Catatan metodologi:** `tools/serial-monitor.py` menarik DTR/RTS sehingga
> **me-reset board setiap dibuka**. Semua pengamatan "reboot" sebelum
> `--no-reset` ditambahkan karena itu. Opsi baru:
> `python3 tools/serial-monitor.py 600 --no-reset`. Tanpa opsi ini, memantau
> justru menghapus bukti crash dan memulai ulang uptime.
>
> `[~]` Uji 24 jam akan dijalankan bersamaan M4.2 (butuh alat menyala semalam).
> Catatan: buffer RAM hilang saat reboot (PRD §13.4), jadi uji 24 jam harus
> dilakukan tanpa re-flash.

---

## M2 — Backend & DB (Minggu 2)

**Tujuan:** data dari MQTT masuk PostgreSQL dan bisa dibaca lewat REST.

**Dependency:** M1.3 (format telemetry final).

### M2.1 Scaffold
- [x] `apps/api` NestJS + TypeScript strict
- [x] Prisma init + koneksi PostgreSQL
- [x] Struktur modul: `device`, `readings`, `config`, `mqtt`
- [x] `Dockerfile` multi-stage
- [x] Healthcheck `GET /api/health`

**AC:** `npm run start:dev` jalan; `/api/health` mengembalikan 200.

> **Lulus 28 Nov 2026 14:36 WIB.**
>
> | Uji | Hasil |
> |---|---|
> | `npm run build` (nest build) | bersih, 0 error |
> | `npm run typecheck` (`tsc --noEmit`) | bersih, 0 error/warning |
> | `npm run start:dev` | Nest start, `PrismaService` → "Terhubung ke PostgreSQL", listen `:3000` |
> | `curl localhost:3000/api/health` | **HTTP 200** `{"status":"ok","uptime_s":23,"database":"up","timestamp":"2026-11-28T07:36:18.184Z"}` |
>
> Catatan versi: Prisma **7.10.1** (CLI + client sama). Prisma 7 mengharuskan
> connection URL pindah dari `schema.prisma` ke `prisma.config.ts` dan memakai
> driver adapter `@prisma/adapter-pg`; keduanya sudah diterapkan.
> `@nestjs/schematics` **tidak** dipasang sebagai devDependency karena
> memaksa peer `typescript@^6`, sementara proyek dipin ke TypeScript 5.9.3;
> CLI tetap menarik schematics secara internal saat build.
> `/api/health` melaporkan `database` dan mengembalikan 200 selama API hidup;
> bila DB mati status body menjadi `degraded` (belum diuji di M2.1, diuji di M2.2).

### M2.2 Schema
- [x] Tabel `devices` sesuai PRD §11.2
- [x] Tabel `readings` + index `(device_id, recorded_at desc)` + unique `(device_id, msg_id)`
- [x] Migrasi awal
- [x] Seed: 1 device + config default + 24 jam reading sintetis
- [x] Script `npm run seed:demo` dan `npm run seed:reset`

**AC:** `npx prisma migrate dev` bersih dari nol; seed selesai < 30 detik.

> **Lulus 28 Nov 2026 14:38 WIB.**
>
> | Uji | Hasil |
> |---|---|
> | `DROP SCHEMA public` → `npx prisma migrate dev` | bersih, `20261128073719_init` diterapkan, **2,1 s** |
> | `\dt` | `devices`, `readings`, `_prisma_migrations` |
> | Index | `readings_device_id_recorded_at_idx` (`device_id, recorded_at DESC`), `readings_device_id_msg_id_key` UNIQUE, `devices_device_id_key` UNIQUE |
> | `npm run seed:demo` (kosong) | **8640** reading (24 jam @10 s) dalam **4,6 s** (AC < 30 s) |
> | `npm run seed:demo` lagi (setelah ada data) | tidak menambah apa pun, keluar 0,25 s |
> | `npm run seed:reset` | 8640 dihapus + 8640 dimasukkan, **4,6 s** |
> | Isi data | 60 record `buffered=true` (outage 10 menit), 72 `suhu_udara_c` null, 36 `ph` null (sengaja, uji gap grafik) |
> | Duplikat | `count(*) = count(distinct (device_id,msg_id)) = 8640` |
>
> Nominal seed: kurva suhu/pH/alkohol sintetis dengan 5 jendela katup terbuka.
> Status katup di seed adalah fixture jadwal manual, bukan hasil state machine.
> Catatan perilaku: seed mengisi `last_seen_at` dengan waktu record terakhir, jadi
> badge `online` hanya bertahan 30 detik setelah seed (sesuai PRD §10.5). Itu
> benar, bukan bug: tanpa data baru alat memang harus tampil offline. Untuk demo
> panjang, jalankan ulang `npm run seed:reset` atau kirim telemetry.
>
> Tabel `readings` menambah kolom `seq` (bigint, nullable) dan `devices` memakai
> enum `device_status` / `config_status` di DB; keduanya di luar daftar minimum
> PRD §11.2 tetapi dibutuhkan (`seq` untuk rekonsiliasi celah nomor, enum agar
> nilai status tidak bisa diisi string bebas). Dicatat di CONVENTIONS §10.

### M2.3 Ingest MQTT
- [x] Subscribe `kopi/v1/+/telemetry`, `event`, `status`
- [x] Validasi skema payload (tolak invalid, hitung metrik)
- [x] Dedupe `(device_id, msg_id)`
- [x] Simpan reading; update `last_seen_at` + `status`
- [x] LWT `offline` → update status

**AC:** 100 pesan duplikat → tepat 100 baris unik (PRD §15.2).

> **Lulus 28 Nov 2026 14:46 WIB.** Dibuktikan dengan skrip yang bisa diulang:
> `python3 tools/verify-m2-ingest.py` (semua 7 pemeriksaan OK).
>
> | Uji | Hasil |
> |---|---|
> | Subscribe | `kopi/v1/+/telemetry(qos1)`, `kopi/v1/+/event(qos1)`, `kopi/v1/+/status(qos1)` |
> | Telemetry nyata (payload §6 brief) | tersimpan lengkap: `seq=14720`, `ph=4.68`, `ethanol_mg_l=0.33`, `aux_v1=0.6`, `rssi=-78`, `buffer_pending=1` |
> | Dedupe: 100 unik × 2 kiriman, urutan acak | **100 baris, 100 distinct** `msg_id`; metrik `telemetry_duplicate=100` |
> | Payload invalid (JSON rusak, tanpa `msg_id`, `schema:2`, `device_id` beda topik) | 4 ditolak, `invalid_payload` naik tepat 4, tidak ada baris masuk |
> | Semua sensor `null` | tersimpan sebagai SQL `NULL` (bukan 0), `buffered=true` |
> | Event `boot` dengan `at:null` | diterima; heartbeat & `valve.changed` diterima; tipe tak dikenal ditolak |
> | LWT `offline` | `devices.status` → `offline`; `last_seen_at` **tidak** diubah (tetap waktu data terakhir) |
> | `status online` | `devices.status` → `online` |
> | Record replay `recorded_at` kemarin | tersimpan dengan `received_at` sekarang, `last_seen_at` **tidak mundur** |
> | Field ekstra di luar PRD (`seq`, `firmware`, `health.dropped_records`, `config_version`, `sensor_ok`) | ditoleransi, tidak ditolak |
>
> Catatan yang ditemukan saat uji:
> - Retained `status` lama di broker ternyata teks polos `offline` (bukan JSON).
>   Ingest menerima bentuk legacy `online`/`offline` **dan** bentuk JSON
>   `{"status":...}`. Ini artefak M1, bukan kontrak baru.
> - `device_id` pada payload `status` dibuat opsional karena identitas sudah ada
>   di topik; bila ada, harus sama dengan topik.
> - `last_seen_at` diisi `received_at` (waktu server), bukan `recorded_at`.
>   Replay record lama membuktikan device hidup sekarang; memakai `recorded_at`
>   akan menampilkan device "offline" padahal baru saja mengirim 100 record.
> - Metrik ingest tersedia di `GET /api/health` (`ingest.*`), in-memory dan
>   hilang saat restart — tidak ada tabel metrik (PRD §11.2).

### M2.4 REST
- [x] `GET /api/overview`
- [x] `GET /api/readings?from&to&interval` + downsampling (1j raw, 6j 1m, 24j 5m)
- [x] `GET /api/config`
- [x] Format error konsisten
- [x] CORS sesuai `CORS_ORIGIN`

**AC:** grafik 24 jam ≤ 1.500 titik, respons < 2 detik.

> **Lulus 28 Nov 2026 14:55 WIB.**
>
> | Uji | Hasil |
> |---|---|
> | `GET /api/overview` | 200, **12 ms**; device + reading terbaru + config v1; `online=true`, `stale_for_s=27` |
> | `GET /api/readings?interval=5m` 24 jam | 200, **58 ms**, **288 titik** (≤1500), total 8638 sampel teragregasi, urutan `recorded_at` naik |
> | `GET /api/readings?interval=1m` 6 jam | 200, 14 ms, 360 titik bucket 60 s |
> | `GET /api/readings?interval=raw` 1 jam | 200, 23 ms, 358 titik mentah, `downsampled=false` |
> | `raw` untuk 24 jam | otomatis `coarsened=true`, bucket 58 s, 1481 titik — tidak error |
> | Rentang > 31 hari | 400 `VALIDATION_ERROR` "Rentang maksimum 31 hari per request" |
> | `from >= to` | 400 `VALIDATION_ERROR` |
> | `interval=7m` | 400 dengan `details:[{field:"interval",issue:"must be one of ..."}]` |
> | `limit=99999` | 400 "must not be greater than 1500" |
> | Path tidak ada | 404 `{"error":{"code":"NOT_FOUND",...}}` |
> | CORS `Origin: http://localhost:5173` | `Access-Control-Allow-Origin` dikirim |
> | CORS `Origin: http://evil.example` | header **tidak** dikirim (0 kemunculan) |
>
> **Bug produksi ditemukan & diperbaiki saat uji ini:** `@prisma/adapter-pg`
> menormalkan kolom `timestamptz` dengan mengganti offset menjadi `+00:00`
> tanpa menggeser nilainya. Karena container Postgres memakai `TZ=Asia/Jakarta`,
> semua waktu yang dibaca bergeser **+7 jam**, dan parameter `Date` pada SQL
> mentah juga ditafsirkan sebagai waktu lokal — filter 15 menit mengembalikan
> **0 baris** padahal ada 90. Perbaikan: sesi koneksi dipaksa UTC
> (`options: '-c timezone=UTC'`) di `PrismaService` dan seed. Setelah perbaikan,
> record `08:00:00Z` ditulis dan dibaca kembali `08:00:00Z`, dan bucket 5 menit
> cocok persis dengan hitung manual `avg(ph)` di psql (4,66 / 4,66 / 4,65).
>
> Perbaikan tambahan saat verifikasi akhir: tanpa parameter `interval`, pilihan
> resolusi kini mengikuti panjang rentang (`≤1 jam` raw, `≤6 jam` 1m, selebihnya
> 5m) sesuai PRD §11.3; sebelumnya selalu raw sehingga grafik 24 jam tanpa
> `interval` bisa membengkak. Diuji: 24 jam → `5m` 287 titik, 6 jam → `1m` 354
> titik, 1 jam → `raw` 322 titik.
>
> Error saat database mati kini **503** dengan pesan jelas (bukan 500 generik).
> Driver adapter meneruskan kode `pg` (`ECONNREFUSED`) alih-alih `P100x`, jadi
> pemetaan kode mencakup keduanya. `/api/health` tetap 200 dengan
> `database:"down"` dan `status:"degraded"`; sistem pulih otomatis saat
> container postgres dinyalakan lagi.
>
> Bentuk respons reading memakai struktur bersarang yang sama dengan payload
> telemetry PRD §12.2 (`sensors`, `raw`, `valve`, `health`) agar frontend hanya
> perlu satu tipe; field agregasi menambahkan `samples`, dan `msg_id` bernilai
> `null` untuk titik hasil downsampling. Nilai null di dalam bucket tetap null
> (bukan 0), sehingga grafik menggambar gap.

### M2.5 Broker security
- [x] `password_file` + `acl_file`
- [x] `allow_anonymous false`
- [x] User device hanya topik miliknya
- [x] Dokumentasikan cara tambah user
- [x] Firmware `config.h` diisi kredensial + reflash ESP32 (diverifikasi dengan alat nyata)

**AC:** device tidak bisa subscribe topik device lain.

> **Lulus 28 Nov 2026 16:50 WIB untuk semua bagian yang bisa diuji.**
> Dibuktikan dengan `python3 tools/verify-m2-broker.py` (9/9 OK).
>
> | Uji | Hasil |
> |---|---|
> | Anonymous | `Connection Refused: not authorised` |
> | Password salah | `Connection Refused: not authorised` |
> | Device baca `config` sendiri | diterima |
> | **Device baca `config` device lain** | **tidak diterima (kosong)** |
> | Device wildcard `kopi/v1/#` | hanya menerima topik miliknya; `RAHASIA-LAIN` tidak bocor |
> | Device publish `config` sendiri | ditolak (tidak sampai subscriber) |
> | Backend publish `telemetry` | ditolak |
> | Backend tulis `command` | diterima device |
> | Backend baca `telemetry` | diterima |
> | Backend healthcheck container | healthy dengan kredensial |
> | Container API profile `app` | build sukses, `migrate deploy` jalan, ingest `fermenter-01:docker:1` tersimpan |
> | Backend setelah broker ber-auth | `mqtt.state=connected`, ingest telemetry normal |
>
**Diuji ulang dengan ALAT NYATA 28 Nov 2026 17:23–17:33 WIB — langkah 4 lulus.**
>
> Alat dicolok pemilik (`/dev/ttyUSB0`, MAC `38:3e:51:d3:78:f8`, IP
> `192.168.18.66`) dengan firmware yang sudah berisi user `fermenter-01`.
> Broker menerima: `New client connected ... as fermenter-01-513e38 (u'fermenter-01')`
> — bukti kredensial firmware benar dan diterima.
>
> | Uji | Hasil |
> |---|---|
> | Telemetry alat → broker → DB → REST | jalan; latensi `received_at − recorded_at` **0,86–1,07 s** |
> | `GET /api/overview` | `online=true`, `stale_for_s` 1–10 s sepanjang sesi |
> | `config` round-trip v37 (parsial ambang katup) | `config/ack` **applied** |
> | `config` v38/v39 (param valve penuh + mode auto) | `config/ack` **applied**, `health.config_version` naik ke 38/39 |
> | `command valve_open` durasi 15 s | `command/ack` **applied**, `valve_state:"open"`, event `manual_open`; tertutup tepat 15 s dengan `manual_timeout` |
> | `command valve_auto` | `command/ack` **applied**, `valve_state:"closed"`, mode kembali `auto` |
> | Dedupe dengan `msg_id` asli alat, dikirim ulang 20× | **0 baris baru**, `telemetry_duplicate=20` |
> | Integritas data nyata | 54 record, 54 `msg_id` unik, **tanpa celah `seq`** (16257→16310), 0 duplikat |
> | Heartbeat & `valve.changed` | masuk dan tercatat di log backend, `last_seen_at` ikut diperbarui |
>
> **Uji stabilitas 60 detik setelah semua interaksi** (17:33–17:34 WIB): 6 record
> baru (tepat 1 per 10 s), 64 record total & 64 `msg_id` unik, **0 celah `seq`**
> (16257→16320), `invalid_payload=0`, `telemetry_duplicate=20` (hanya dari uji
> dedupe sengaja), rata-rata lag **1,47 s**.
>
> 3 record sempat menunjukkan lag 6,8–11,5 s. Setelah diperiksa, itu terjadi
> tepat saat config/command diproses dan **tidak ada `seq` yang hilang** —
> thread jaringan firmware tertahan sebentar oleh handler config/command,
> bukan kehilangan data. Ini konsisten dengan desain firmware (satu task
> jaringan) dan tidak memengaruhi AC backend.
>
**Penyelarasan config DB dengan alat (28 Nov 2026 17:40 WIB).**
>
> Config aktif alat dibaca lewat perintah serial `CFG` **tanpa reset** (reset
> akan menghapus ring buffer). Ditemukan 3 selisih nyata DB vs alat:
> `config_version` 1 vs 39, `calibration.mq3.r0_kohm` null vs **183,1**
> (nilai saat itu, **dikoreksi menjadi 18,31 kΩ pada 2 Des 2026** setelah RL
> terukur 1,0 kΩ), `calibration.mq3.calibrated_at` null vs epoch `1795793346`.
> Semua diselaraskan dengan `tools/sync-device-config.py --apply`; verifikasi
> ulang menyatakan "Database sudah selaras dengan alat" (41 field cocok).
>
> Dua bug kontrak ikut diperbaiki:
> 1. `DEFAULT_CONFIG` backend memakai `r0_kohm: null`, padahal alat nyata
>    memakai nilai terukur sejak config v33. Device baru dari seed akan mendapat
>    otomasi alkohol **nonaktif** secara keliru. Kini default memakai nilai
>    nyata + `status: estimated_air_clean`.
> 2. Tipe `calibrated_at` salah: backend memakai ISO string (sesuai contoh
>    PRD §12.4), tetapi firmware mem-parse dengan
>    `v["calibrated_at"].is<int64_t>()`. String ISO **diabaikan** firmware dan
>    disimpan sebagai `null`, sehingga jejak waktu kalibrasi hilang. Tipe
>    diubah ke epoch detik (integer); penyimpangan dari PRD dicatat di
>    CONVENTIONS §10.
>
> **Kehilangan data 5 record (16359–16363) — penyebab: proses pengembangan,
> bukan firmware/backend.** Saat menjalankan `npm run build` pukul 17:40:29,
> `nest build` menghapus `dist/` milik proses `start:dev` yang sedang berjalan,
> sehingga API mati **60 detik** (17:40:29 → 17:41:29) dan tidak ada subscriber
> MQTT. Alat tetap publish (uptime kontinu 1020 → 1080 s, **bukan reboot**),
> tetapi record yang terkirim selama API mati hilang karena QoS 0. Setelah API
> hidup, 3 record/32 s masuk normal dengan lag 0,85–1,16 s dan **tanpa celah**.
> Pelajaran: jangan menjalankan `npm run build` saat `start:dev` aktif, atau
> jalankan build ke direktori terpisah. Ini contoh nyata kebutuhan QoS 1 /
> subscriber persisten yang sudah dicatat di CONVENTIONS §10.
>
> Catatan: data sintetis seed (8640 baris) **dihapus** setelah alat terbukti
> mengirim data nyata, supaya grafik tidak mencampur data palsu dengan data
> alat. Seed tetap bisa dipasang lagi dengan `npm run seed:demo` kapan pun.
>
> **Temuan sensor (bukan bug backend):** `mq3_v` **0,297 V tepat setelah boot**
> lalu turun monoton ke **0,08 V** dalam ~7 menit (rata-rata sesi 0,1375 V,
> stdev 0,063). Ini pola warm-up/drift MQ-3 setelah daya dimatikan, bukan
> kesalahan ingest — nilai disimpan apa adanya sesuai aturan. Baseline M1
> tercatat 0,259 V stabil, jadi sensor ini butuh waktu burn-in ulang sebelum
> angkanya bisa dibandingkan. `ph` 5,36–5,46 (masih dari kalibrasi contoh PRD,
> bukan hasil buffer asli).
>
> Catatan implementasi:
> - Entrypoint broker membuat `passwd` dari `.env` **hanya bila file belum
>   ada**. User tambahan tidak hilang saat restart. ACL di-commit; passwd
>   gitignored.
> - ACL memakai `pattern` + `%u`, jadi username device WAJIB sama dengan
>   `device_id`. Menambah device kedua = satu perintah
>   `tools/mqtt-add-user.sh <device_id>`.
> - `mosquitto_pub` QoS 0 tetap exit 0 walau ACL menolak. Semua uji penolakan
>   diverifikasi lewat subscriber; ini dicatat di SETUP §4.6 agar tidak
>   menyesatkan.
> - Healthcheck container ikut ber-auth (topik `kopi/v1/_health`), karena
>   `allow_anonymous false` membuat healthcheck lama gagal terus.

---

## M3 — Real-time & Kontrol (Minggu 3)

**Tujuan:** dashboard live, config sync, kontrol katup manual end-to-end.

**Dependency:** M2 selesai; M1.6 & M1.7 untuk ACK.

> **Baseline frontend (28 Nov 2026).** `apps/web` sudah **berisi** kode frontend nyata dari
> repo `Cleonixx/dashboard-fermentasikopi` (React 19 + Vite 8 + Tailwind 4 + recharts 3,
> tampilan dark "instrument console" dengan aksen copper). Tampilan dan beberapa komponen UI
> layak dipertahankan, tetapi **lapisan data dan beberapa panel tidak cocok dengan backend** dan
> harus dirombak:
>
> | Aspek | Frontend existing | Backend kita |
> |---|---|---|
> | Endpoint | `/api/devices/{id}/telemetry` + `/latest` | `/api/overview`, `/api/readings?from&to&interval` |
> | Payload | `{dev_id, ts, tmp, ph, etoh}` | `{recorded_at, sensors{5 field}, raw, valve, health}` |
> | Metrik | 3 (suhu, pH, etanol) | 5 (+ suhu udara, RH) |
> | Etanol | `ppm` | `mg/L` (estimasi) |
> | `state` | Siklus 5 menit IDLE/EXHAUST/STABILIZING/ACQUIRING | `valve.state` + `valve.mode` |
> | Interval | 300 s | 10 s |
> | Kontrol katup | tidak ada | ada (M3.3) |
> | Panel pengaturan | read-only | form tulis (M3.2/M3.5) |
>
> **LANGKAH 0 selesai 28 Nov 2026.** Frontend disalin ke `apps/web`; yang dihapus:
> `src/services/*` (5 file — `mqttTelemetrySource` membawa kredensial broker ke bundle),
> `src/utils/cycle.ts`, `src/components/StateMachinePanel.tsx`, `.env` contoh lama,
> serta `config.ts` dan `useFermentationTelemetry.ts` (keduanya bergantung pada
> lapisan data lama). Yang dipertahankan: `src/index.css` (token dark/copper),
> `ui/Led`, `ui/Icon`, `Skeletons`, `ConnectionBadge`, dan kerangka visual
> `TelemetryChart`/`DataTable`. Dependensi `mqtt` diganti `socket.io-client`.
> Sisa komponen lapisan data baru dikerjakan di M3.4.
>
> **Blocker backend yang ditemukan:** `mqtt.service.ts` belum subscribe `config/ack` maupun
> `command/ack`, dan `parseTopic()` menolak topik 3 level. Tanpa perbaikan ini `PUT /api/config`
> akan selamanya `pending`. **Diperbaiki di M3.2** (lihat catatan di bawah).

### M3.1 WebSocket
- [x] Gateway `/ws`
- [x] Broadcast `reading.created`
- [x] Broadcast `device.status`, `valve.changed`, `config.updated`, `command.updated`

**AC:** event sampai ke klien < 1 detik setelah ingest.

> **Lulus 28 Nov 2026** — `python3 tools/verify-m3-realtime.py` **28/28 OK + 1 SKIP**
> (jalur palsu; SKIP hanya timeout saat alat asli menjawab) dan
> `python3 tools/verify-m3-device.py` **8/8 OK** (alat nyata).
>
> | Uji | Hasil |
> |---|---|
> | `reading.created` dari mosquitto_pub → klien WS | **0,14 s** (AC < 1 s) |
> | Bentuk payload | `ReadingPoint` backend (`recorded_at`/`sensors`/`raw`/`valve`/`health`), tanpa `dev_id`/`ts`/`tmp` |
> | `null` tetap `null` | `aux_v0: null`, `ph: 4.6` — tidak diisi 0 |
> | Dua suhu terpisah | `suhu_must_c` 27,5 ≠ `suhu_udara_c` 28,1 |
> | `device.status` | teremit setelah telemetry (online + `last_seen_at`) |
> | `command.updated` + `valve.changed` | keduanya tiba setelah `command/ack`; `valve.changed` membawa `from:"closed"→to:"open"` |
> | Room per device | klien wajib `subscribe`; event hanya ke room `device:{id}` |
>
> Implementasi: `modules/realtime/realtime.gateway.ts` (`@WebSocketGateway({path:'/ws'})`),
> modul `@Global()` agar mqtt/config/valve bisa emit tanpa impor silang.
> State katup terakhir di-cache (`valve-state-cache.service.ts`) hanya untuk mengisi
> `from` pada `valve.changed` — bukan menghitung ulang keputusan (CONVENTIONS §5).
>
> **Catatan klien uji:** engine.io v4 memisahkan paket dalam satu respons polling
> dengan **0x1e**, bukan newline. Klien uji awal salah pisah sehingga event kedua
> dalam payload yang sama hilang; setelah diperbaiki 6/6 kiriman berturut-turut
> sampai. Ini pelajaran untuk implementasi `lib/realtime.ts` (M3.4) — pakai
> `socket.io-client`, jangan parser manual.

### M3.2 Config sync
- [x] Subscribe `+/config/ack` & `+/command/ack` + `parseTopic` dukung topik 3 level (**blocker**)
- [x] `PUT /api/config` + validasi (cermin aturan firmware)
- [x] Naikkan `config_version`, set `config_status=pending`
- [x] Publish retained ke `config`
- [x] Terima `config/ack` → `applied`/`rejected` + alasan
- [x] Config tetap tersimpan saat device offline

**AC:** ubah ambang dari dashboard → alat pakai ≤ 30 detik; invalid ditolak backend (PRD FR-07).

> **Lulus 28 Nov 2026 19:47 WIB.** **Blocker diperbaiki lebih dulu**:
> `topics()` kini menyertakan `+/config/ack` dan `+/command/ack`, dan
> `parseTopic()` mendukung channel dua level (`config/ack`, `command/ack`)
> alih-alih memaksa `parts.length === prefix + 2`. Log startup membuktikan
> kelima topik ter-subscribe `qos1`.
>
> | Uji | Hasil |
> |---|---|
> | `PUT /api/config` valid | 200 `status:"pending"`, `version` +1 |
> | Publish retained | terbaca di `kopi/v1/fermenter-01/config` (tersimpan saat alat offline) |
> | ACK versi aktif | `GET /api/config` → **applied** |
> | ACK versi basi (v−5) | **diabaikan**, status tetap `applied` |
> | **Alat nyata** `PUT` → ACK firmware | v50 **applied** dan `config.updated` sampai ke WS **< 30 s** |
> | Tolak `open_threshold ≤ close_threshold` | 400, `details[0].field = valve.open_threshold` |
> | Tolak `fallback_purge.duration_s > max_open_s` | 400 |
> | Tolak `max_open_s < 10` | 400 (dan purge ikut dilaporkan) |
> | Tolak `|V1-V2| < 0.05` | 400, field `calibration.ph.v2` |
> | Tolak `ph_min ≥ ph_max` / `kelembaban_min ≥ max` | 400 |
> | Tolak `rl_kohm = 0` | 400 |
>
> Validator (`modules/config/config-validator.ts`) **mencerminkan urutan dan batas
> `configApplyJson` di `app-config.cpp`**, termasuk aturan yang tidak tertulis di
> PRD (mis. `manual_override_max_min` 1..1440, `publish_interval_s` 2..3600,
> `fallback_purge.duration_s ≤ interval_s`). Bila firmware berubah, file itu
> wajib diperbarui bersamaan.
>
> Merge memakai semantik firmware: `undefined` diabaikan, **`null` dipertahankan**
> (mis. `r0_kohm: null` mematikan otomasi alkohol). `schema`/`version` dari klien
> diabaikan; version selalu dinaikkan backend.

### M3.3 Kontrol katup
- [x] `POST /api/valve` (`open|close|auto`)
- [x] Simpan pending command di memori (TTL 60 s)
- [x] Publish `command`
- [x] Terima `command/ack` → update status + broadcast
- [x] Timeout 10 s → `timeout`
- [x] Rate limit 1 perintah / 2 detik
- [x] Tolak saat device offline

**AC:** klik Buka → ACK → status berubah; tanpa ACK → timeout (PRD FR-06).

> **Lulus 28 Nov 2026 19:47 WIB.**
>
> | Uji | Hasil |
> |---|---|
> | Payload publish | `{schema, command_id, type, issued_at, expires_at, params{duration_s}}`; `expires_at − issued_at` **60 s** |
> | ACK palsu | HTTP **200** `applied`, `valve_state:"open"` |
> | **Alat nyata** `open` durasi 20 s | ACK asli `applied`; telemetry berikutnya **`{"state":"open","mode":"manual"}`** — relay benar-benar bergerak |
> | **Alat nyata** `auto` | ACK `applied`, mode kembali `auto` |
> | Tanpa ACK | 504 `COMMAND_TIMEOUT` setelah **10 s**; event `command.updated` status `timeout` (terbukti di log `ValveService` saat alat offline/reset) |
> | Perintah kedua < 2 s | 429 `RATE_LIMITED` |
> | Alat offline | 409 `DEVICE_OFFLINE`, **tanpa publish** |
> | `action` tak dikenal | 400 `VALIDATION_ERROR` |
> | Telemetry setelah config+command | `seq` terus naik (20870 → 20871) — tidak ada record hilang |
>
> `POST /api/valve` mengembalikan **200**, bukan 201: perintah tidak membuat
> resource baru. Pending command in-memory tanpa tabel (PRD §11.2), TTL 60 s,
> timer `unref()` agar tidak menahan proses saat shutdown.
>
> **Catatan uji:** bila alat asli sedang online, ia meng-ACK dalam 1–3 detik, jadi
> pemeriksaan timeout otomatis **SKIP** (bukan gagal) — perilaku alat yang benar.
> `verify-m3-realtime.py` melaporkan `28/28 OK (1 dilewati)` pada kondisi itu.
>
> **Temuan operasional:** membuka `tools/serial-monitor.py` **me-reset board**
> (DTR/RTS). Saat uji katup nyata, alat sempat offline 60 s dan dua pemeriksaan
> gagal — penyebabnya reset serial, bukan bug backend. Uji ulang tanpa menyentuh
> serial → 8/8 OK. Untuk uji end-to-end, jangan buka serial monitor bersamaan.

### M3.4 Dashboard
- [x] Header + badge online/offline + "data terakhir X detik"
- [x] 5 kartu sensor; `null` tampil `--` + warning
- [x] Sorotan kartu untuk nilai di luar ambang (bukan alarm)
- [x] Grafik 1j/6j/24j; gap untuk `null`
- [x] Panel katup: mode, posisi, tombol Buka/Tutup/AUTO + konfirmasi
- [x] Drawer pengaturan: kalibrasi pH, R0 MQ-3, ambang, parameter katup
- [x] Badge buffer pending & config status
- [x] Fallback polling 10 s saat WS putus

> **Catatan pengerjaan:** ini **perombakan** frontend existing, bukan penulisan dari nol.
> Pertahankan `index.css` (token warna), `ui/Led`, `ui/Icon`, `Skeletons`, `ConnectionBadge`,
> dan kerangka visual `TelemetryChart`/`DataTable`. Ganti lapisan data (services → `lib/api.ts`
> + `lib/realtime.ts`), ganti `StateMachinePanel` → `ValvePanel`, ganti `SettingsPanel` read-only
> → `SettingsDrawer` fungsional, tambah `SensorCards`, perluas `ParameterStrip` ke 5 metrik.
> Hapus tombol CSV di `DataTable` (ekspor di luar cakupan, PRD §3.2). Footer "10 S", bukan "300 S".
> Base URL frontend relatif (`/api`, `/ws`) di produksi lewat `nginx.conf`, dan lewat dev proxy di
> `vite.config.ts` — sehingga CORS tidak dipakai saat normal.

**AC:** semua elemen PRD §7.2/§7.3 tampil dan berfungsi dengan data seed.

> **Lulus 28 Nov 2026 dengan DATA ALAT NYATA** (bukan seed). Diverifikasi lewat
> Chrome DevTools Protocol pada build produksi + dev server, tanpa mock.
>
> | Elemen PRD | Hasil |
> |---|---|
> | Header | nama alat + lokasi, badge ONLINE/OFFLINE (stale ≤30 s), "data terakhir X detik" yang berdetak tiap detik, chip `BUFFER n`, `CONFIG PENDING/DITOLAK` |
> | 5 kartu sensor | suhu must, suhu udara, RH, pH, alkohol (label **estimasi**, mg/L) — terverifikasi 5/5 |
> | `null` | kartu menampilkan `--` + "sensor tidak terbaca" + LED kuning (bukan 0) |
> | Sorotan ambang | memakai `config.thresholds` dari backend; ubah ambang di drawer → sorotan ikut berubah |
> | Grafik | 5 baris small-multiples, sumbu-X bersama, `connectNulls={false}`; 1J/6J/24J → raw/1m/5m; badge `RESOLUSI DITURUNKAN` bila `coarsened` |
> | Panel katup | mode AUTO/MANUAL, posisi OPEN/CLOSED, ambang buka/tutup, alasan transisi terakhir dari event `valve.changed` |
> | Konfirmasi katup | dialog "Buka katup sekarang?" sebelum kirim |
> | Drawer | kalibrasi pH (2 titik atau 1 titik + slope) + `ph_v` live + pH hitung, MQ-3 (R0/RL/Vcc + `mq3_v` live), 9 ambang, 7 parameter katup + purge |
> | Riwayat | tabel 5 kolom sensor + katup + buffered, **tanpa tombol CSV** (PRD §3.2) |
> | Footer | "1 SAMPEL / 10 S" (bukan 300 S) — **dihapus 30 Nov 2026**, lihat `CONVENTIONS.md` |
> | Fallback polling | WS diblokir → badge `POLL 10S`, data tetap segar, grafik tetap tampil |
> | Alat offline | tombol katup disabled + tooltip "Alat offline — perintah katup tidak dapat dikirim" |
> | Mobile 430 px | tanpa overflow horizontal (`scrollWidth == clientWidth`) |
>
> **Uji end-to-end lewat UI (alat nyata):**
>
> | Aksi | Hasil |
> |---|---|
> | Ubah "ambang tutup" 0,55 → 0,52 lalu Simpan | config **v56 applied**, drawer menampilkan "Config v56 diterapkan alat." |
> | Kirim ambang buka 0,2 (< tutup) | backend menolak, UI menampilkan `valve.open_threshold — harus > close_threshold`; config **tidak berubah** (v62 tetap) |
> | Klik Buka → konfirmasi | HTTP 200, telemetry berikutnya `{"state":"open","mode":"manual"}` |
> | Klik AUTO | kembali `auto`, katup tertutup |
>
> **Dua bug nyata yang ditemukan & diperbaiki saat uji ini:**
> 1. **Klien WS tidak pernah tersambung.** `io('/ws')` dibaca socket.io sebagai
>    *namespace*, bukan path — klien menembak `/socket.io/` dan badge selamanya
>    "MENYAMBUNG". Perbaikan: `io(url, { path: '/ws' })`, dengan dukungan
>    `VITE_WS_URL` berupa URL penuh maupun path.
> 2. **Race ACK vs respons HTTP.** `config/ack` lewat WS bisa tiba **sebelum**
>    `PUT /api/config` selesai; respons yang membawa `status:"pending"` lalu
>    menimpa status `applied` dan drawer terus menampilkan "Menunggu ACK alat…".
>    Perbaikan: status final per versi disimpan di ref, dan respons HTTP tidak
>    boleh menurunkan status versi yang sudah di-ACK.
>
> Catatan desain: lima metrik digambar sebagai **small multiples** (satu baris
> per metrik, sumbu-Y sendiri, sumbu-X bersama), bukan satu bidang dengan lima
> sumbu-Y. Skala °C 18–32, %RH 60–90, pH 3,8–5,5, dan mg/L 0–3 saling menimpa
> sehingga bentuk kurva hilang — versi lima-sumbu-di-satu-bidang sudah dicoba
> dan terbukti tidak terbaca. Dicatat di CONVENTIONS §10.

### M3.5 Kalibrasi dari dashboard
- [x] Tampilkan `ph_v` & `mq3_v` live
- [x] Simpan V1/pH1 dan V2/pH2 → hitung slope/offset
- [x] Peringatan bila `r0_kohm` null

**AC:** kalibrasi dikirim sebagai config dan di-ACK alat.

> **Lulus 28 Nov 2026.** `A2 live` (ph_v) dan `A3 live` (mq3_v) tampil dengan 4
> desimal dan ikut berubah tiap sampel 10 s. Drawer juga menampilkan |V1−V2| dan
> **pH hitung** memakai rumus PRD §10.1 dari nilai form, sehingga pengguna bisa
> memverifikasi slope sebelum menyimpan. `calibrated_at` diisi epoch detik saat
> menyimpan (bentuk yang benar-benar dibaca firmware, CONVENTIONS §10).
>
> Peringatan `r0_kohm` null tampil sebagai banner kuning di atas drawer:
> "R0 MQ-3 kosong — otomasi alkohol nonaktif, hanya purge cadangan yang berjalan."
> Nilai kalibrasi yang dikirim tetap divalidasi backend: |V1−V2| < 0,05 V ditolak
> dengan `calibration.ph.v2 — jarak |V1-V2| harus 0.05-3.0 V` (diuji lewat UI).

---

## M4 — Integrasi & Demo (Minggu 4)

**Tujuan:** sistem utuh, teruji, siap dipresentasikan.

**Dependency:** M3 selesai.

### M4.1 Integrasi
- [x] ESP32 nyata → broker → backend → dashboard
- [x] Firmware TLS: `WiFiClientSecure` + CA root, `MQTT_HOST=mqtt.iqbalaja.my.id`, `MQTT_PORT=8883`
- [x] Ukur ulang gap loop < 20 ms setelah TLS (handshake berjalan di task jaringan)
- [x] Hapus mock/seed dari jalur produksi
- [x] Data seed tetap tersedia sebagai fallback demo
- [ ] Kalibrasi & verifikasi sensor dengan alat ukur pembanding (menunggu buffer pH)
  > **Status 2 Des 2026:** kalibrasi pH dijalankan **satu titik** (buffer pH 7,
  > `v1 = 2,500 V`) + slope asumsi 0,179 V/pH. Akurasi absolut belum
  > terverifikasi dengan buffer 4,01/6,86 asli, jadi item ini tetap `[ ]`.
  > Uji pembanding berikutnya: rendam probe di buffer 4,01 lalu bandingkan
  > `ph` dashboard dengan 4,01 (target ±0,1).

**AC:** data alat nyata muncul ≤ 2 detik setelah publish.

> **LULUS 28 Nov 2026 23:06–23:15 WIB — dengan ALAT NYATA (firmware v1.2.0).**
>
> | Uji | Hasil terukur |
> |---|---|
> | Compile TLS | 1.139.346 B (86%) flash; non-TLS 1.046.586 B (79%) → **+92 KB** |
> | Heap boot → setelah TLS | 161.388 B → **114.612 B** (**−45.044 B**, sesuai perkiraan 35–45 KB) |
> | Waktu handshake TLS | **3.429 / 3.656 / 4.101 ms** (3 percobaan) |
> | Broker menerima | `as fermenter-01-513e38 (p4, c1, k30, u'fermenter-01')` |
> | Cipher | `negotiated TLSv1.2 cipher ECDHE-ECDSA-AES256-GCM-SHA384` |
> | Telemetry → DB | masuk, `recorded_at`→`received_at` ≈ **0,7 s** (di bawah AC 2 s) |
> | `config` PUT → ACK | v2 **applied**, `ph_max` 5,7 tersimpan di alat |
> | `command open` → ACK | HTTP 200, **655 ms**, `valve_state:"open"` |
> | `command auto` → ACK | HTTP 200, **661 ms**, `valve_state:"closed"` |
> | **Gap loop setelah TLS** | **11,06 ms** (sebelum TLS 11,03 ms) — 0 iterasi > 20 ms |
> | Broker di-restart | alat reconnect otomatis, **0 celah `seq`**, 0 duplikat, 0 invalid |
> | Firmware di DB | `firmware_version` = `1.2.0` |
>
> **1 record HILANG saat WiFi memburuk — dicatat apa adanya.**
> Pada sesi ukur gap, RSSI turun ke **−80 dBm**, koneksi putus, dan alat
> reconnect (`disconnected: session taken over` → `New client`). Satu record
> (`seq 29074`) tidak pernah sampai ke broker.
>
> | Fakta | Nilai |
> |---|---|
> | Record tersimpan sesi ini | 143 (143 `msg_id` unik, 0 duplikat) |
> | Record hilang | **1** (0,7%) |
> | `publish_failures` di firmware | **1** (terdeteksi, tidak senyap) |
> | `delivery_retries` | 2 |
> | Backend `invalid_payload` | 0 (bukan penolakan validasi) |
> | Observasi 5 menit tanpa gangguan | 30 record, **0 celah** |
>
> Penyebabnya residual risk QoS 0 yang sudah tercatat di CONVENTIONS §10:
> `publish()` mengembalikan `true` saat paket masuk socket, dan bila koneksi
> mati sebelum jendela konfirmasi 1,5 s lewat tetapi TCP belum menyadarinya,
> record sudah di-pop dari ring buffer. Mitigasi yang ada (pop tertunda +
> `msg_id` + dedupe) menurunkan kehilangan dari 15 record menjadi 1 pada
> gangguan singkat ini, **bukan nol**. Ini alasan M1.3 tetap `[~]` untuk QoS 1.
>
> **Celah `seq` 509/509/496 — bukan kehilangan data.** `seq` direservasi per
> blok 512 di NVS, jadi setiap reboot memulai blok baru dan menyisakan sisa blok
> sebelumnya (CONVENTIONS §10, M1.1). Sesi ini melakukan 3× reboot (1× reflash,
> 2× serial monitor). Dalam satu sesi tanpa reboot, celahnya **0** — dibuktikan
> pada uji reconnect broker di atas.
>
> **Verifikasi keamanan TLS — diuji dengan build sengaja salah, bukan diasumsikan:**
>
> | Skenario | Hasil serial |
> |---|---|
> | CA salah (PEM palsu) | `X509 - The CRT/CRL/CSR format is invalid` — gagal 85 ms, heap −1,3 KB |
> | `MQTT_HOST` = IP langsung `104.234.177.60` (CA benar) | `X509 - Certificate verification failed` — gagal 2.196 ms |
>
> Uji kedua membuktikan **verifikasi hostname aktif**: sertifikat sah dan CA
> benar, tetapi SAN tidak cocok dengan IP, jadi koneksi ditolak. Artinya
> `setInsecure()` tidak dipakai dan MITM tidak bisa menyamar sebagai broker.
> Kedua build uji sudah dihapus; firmware akhir dikembalikan ke hostname benar
> dan terbukti `online` lagi.
>
> **Kesimpulan gap loop:** TLS **tidak** menambah gap loop. Handshake berjalan
> di `networkTask` (core 0), dan loop core 1 hanya membaca snapshot. Selisih
> 0,03 ms berada di dalam noise pengukuran.
>
> **Catatan yang harus dibaca sebelum menyimpulkan akurasi sensor:**
> `ph_v` = 2,852 V dan `mq3_v` = 0,045 V pada sesi ini. `ethanol_mg_l` = `null`
> karena `mq3_v` di bawah ambang valid. pH 5,06 masih memakai koefisien contoh
> PRD, **bukan** hasil buffer asli — M0.4 poin kalibrasi pH tetap `[ ]`.
> Angka-angka ini membuktikan **transport**, bukan akurasi pengukuran.

> **Catatan TLS:** heap terukur 166 KB bebas, handshake TLS butuh ~35–45 KB sehingga aman.
> `MQTT_DEVICE_PASSWORD` di `.env` VPS **wajib sama** dengan `config.h` alat — ini penyebab
> kegagalan connect paling sering. Naikkan `FIRMWARE_VERSION` ke `1.2.0` saat mengubah ini.

> **Ambang sensor diselaraskan dengan literatur (3 Des 2026).** Suhu must
> 18/30 → **24/30 °C** dan pH 3,8/5,5 → **3,9/5,4**, mengikuti rujukan [1]–[3]
> di laporan akhir. Suhu udara, RH, dan ambang alkohol tetap asumsi/spesifik
> alat. `ph_max` alat yang sempat 5,7 (sisa uji M4.1) dikembalikan. Ambang ini
> hanya menyorot kartu dashboard, **tidak** menggerakkan katup. Rincian dan
> alasan: PRD §10.2 dan CONVENTIONS §10.

### M4.2 Pengujian
- [ ] Unit: konversi pH/MQ-3, state machine katup, validasi config, dedupe, downsampling
- [ ] Integrasi: MQTT → DB → WS; replay buffer; config ACK; command timeout; LWT offline
- [ ] Hardware: pH buffer 4,01/6,86 ±0,1; DS18B20 ±0,5 °C; DHT22 RH ±5 %
- [ ] Uji offline 30 menit dan 1 jam
- [ ] Power loss saat katup terbuka → katup tertutup
- [ ] 5 klien dashboard bersamaan
- [ ] **Risiko terbuka (2 Des 2026):** ukur SDA/SCL idle; pasang level shifter atau pindah ADS VDD ke 3,3 V + pembagi MQ-3 (`HARDWARE.md` §4)
- [ ] Verifikasi kalibrasi pH satu titik terhadap buffer 4,01 asli (target ±0,1)

**AC:** seluruh kriteria PRD §15 lulus atau tercatat sebagai known issue.

### M4.3 Deployment
- [x] Amankan akses VPS: **SSH key ed25519 baru** terpasang (`~/.ssh/kopi_vps_ed25519`, alias `kopi-vps`); password root **TIDAK** diubah atas permintaan pemilik
- [x] `ufw` aktif: izinkan 22/80/443/8883 saja
- [x] Install Docker Engine + Compose plugin (belum ada di VPS)
- [x] `.env` produksi: password acak, `CORS_ORIGIN=https://fermenter-kopi.iqbalaja.my.id`
- [x] Sertifikat TLS: `fermenter-kopi.iqbalaja.my.id`, `mqtt.iqbalaja.my.id`
- [x] Mosquitto listener 8883 TLS; 1883 **hanya** internal Docker (tanpa `ports:`)
- [x] `docker compose --profile app up -d --build`
- [x] Reverse proxy + HTTPS (Caddy)
- [x] Basic Auth (bila demo publik)
- [x] Backup `pg_dump` harian
- [x] Restart policy + log rotation
- [x] **Reboot VPS** membuktikan "jalan setelah reboot tanpa intervensi" (dibuktikan 28 Nov 2026 22:21 WIB)

**AC:** sistem jalan setelah reboot VPS tanpa intervensi manual.

> **LULUS 28 Nov 2026 22:21 WIB — termasuk AC reboot.**
> `systemctl reboot`; dalam 27 detik kelima container hidup kembali
> (`unless-stopped`), `/api/health` = `ok`/`database:up`/`mqtt connected`,
> dashboard 200, TLS 8883 `Verify return code: 0`, dan 1883/3000/5432/8080
> tetap tertutup. Tidak ada perintah manual setelah reboot. Rincian dan prosedur di
> [`docs/DEPLOY.md`](DEPLOY.md).
>
> | Bukti | Hasil |
> |---|---|
> | DNS 4 NS otoritatif + resolver publik | ketiga nama → `104.234.177.60` |
> | `ufw status` | deny incoming; 22/80/443/8883 allow |
> | Port dari laptop | 22, 80, 443, 8883 **OPEN**; 1883, 3000, 5432, 8080 **tertutup** |
> | Sertifikat | 1 cert, SAN 3 nama, valid s.d. 26 Feb 2027 |
> | TLS broker dari luar (CA publik) | `Verify return code: 0 (ok)`, TLS 1.3 |
> | `https://iqbalaja.my.id` | **401** tanpa kredensial, **200** dengan Basic Auth |
> | `https://www.iqbalaja.my.id` | **301** → apex |

> **Pindah domain 29 Nov 2026.** Dashboard sekarang di
> **`https://fermenter-kopi.iqbalaja.my.id`**; `iqbalaja.my.id` dan `www`
> sengaja tidak dilayani lagi (DNS menunjuk parking hosting), sesuai keputusan
> pemilik. Broker tetap `mqtt.iqbalaja.my.id` sehingga firmware tidak berubah.
>
> | Bukti | Hasil |
> |---|---|
> | DNS `fermenter-kopi` | `104.234.177.60` di 4 NS otoritatif + 1.1.1.1 |
> | Dashboard tanpa auth | **401** |
> | Dashboard + Basic Auth | **200**, `/api/health` = `ok`/`up`/`connected` |
> | Cert dashboard (Caddy) | CN `fermenter-kopi.iqbalaja.my.id`, s.d. 26 Feb 2027 |
> | Cert Mosquitto (certbot) | SAN `fermenter-kopi.*` + `mqtt.*` |
> | TLS 8883 dari internet | `Verify return code: 0`, TLS 1.3 |
> | Alat setelah SIGHUP broker | **tidak terputus**, telemetry terus masuk |
> | `certbot renew --dry-run` | sukses, `deploy-hook` terdeteksi |
>
> **Bug yang ditemukan dan diperbaiki saat pindah domain:**
> 1. `certbot certonly` **menghapus `renew_hook`** dari file renewal, sehingga
>    salinan cert Mosquitto tidak akan pernah diperbarui lagi. Diganti
>    `renewal-hooks/deploy/` yang tidak disentuh `certonly`.
> 2. `deploy-cert.sh` mencampur `CERT_NAME` dengan `SITE_DOMAIN`; setelah nama
>    domain berubah, skrip akan mencari `/etc/letsencrypt/live/fermenter-kopi…`
>    yang tidak ada. Keduanya kini dipisah.
> 3. `certbot renew` punya random sleep 182–303 s; cron harian bisa menumpuk.
>    Ditambah `--no-random-sleep-on-renew`.
> 4. Hook pertama yang saya tulis gagal (`COMPOSE_DIR` kosong) karena ekspansi
>    argumen terjadi sebelum prefix assignment. Diperbaiki + diuji langsung.
> | `/api/health` via HTTPS | `status:"ok"`, `database:"up"`, `mqtt.state:"connected"` |
> | Telemetry via TLS 8883 → DB → REST | 25 record, latensi ≈1 s, tampil di dashboard |
> | `config` retained → `config/ack` | v2 & v3 `applied` di DB lewat TLS |
> | `command` → `command/ack` | HTTP 200, ACK 150 ms, `valve_state:"open"` |
> | Backup | `kopi-*.sql.gz` 4 KB, header pg_dump valid, cron 02:30 WIB |
> | Restart policy & rotasi log | `unless-stopped`, `json-file 10m×5` untuk 5 container |
>
> **Dua bug nyata ditemukan dan diperbaiki saat deploy:**
> 1. `apps/api/Dockerfile` hanya menyalin `prisma/schema.prisma`, sehingga
>    `prisma migrate deploy` melaporkan "No migration found" dan API hidup
>    dengan tabel yang tidak ada. Sekarang seluruh folder `prisma/` disalin.
> 2. Pesan 404 dashboard menyuruh `npm run seed:demo` — tindakan yang dilarang
>    di produksi. Pesan diganti dan frontend memperlakukan 404 sebagai
>    "menunggu sampel pertama", bukan gangguan.
>
> **Belum dilakukan / menunggu keputusan:** password root tidak diganti
> (diminta tetap); reboot VPS; login password SSH masih aktif (key sudah ada).

> **Kondisi awal VPS (28 Nov 2026):** Ubuntu 24.04.3, 5,8 GB RAM, 50 GB bebas, Node 22.23.4
> sudah ada; **Docker/Podman, Nginx, Caddy, certbot belum ada**; `ufw` inactive; hanya port 22
> terbuka. DNS `@`, `www`, `mqtt` sudah mengarah ke `104.234.177.60`.
>
> **Jangan jalankan `seed:demo` di produksi.** Data sintetis akan bercampur dengan data alat —
> masalah ini sudah terjadi di M2.5 dan 8.640 baris seed harus dihapus manual. Seed hanya untuk
> cadangan demo, dijalankan sadar lalu dibersihkan.

### M4.4 Dokumentasi & demo
- [x] OpenAPI final di `/api/docs`
- [ ] Wiring diagram final (foto/diagram)
- [ ] SOP kalibrasi sesuai `docs/HARDWARE.md`
- [ ] Laporan pengujian
- [ ] `docs/DEMO.md` diverifikasi
- [ ] README diperbarui (status M4)

**AC:** demo 3 menit berjalan lancar dua kali berturut-turut.

> **OpenAPI selesai 7 Des 2026.** `GET /api/docs` menyajikan halaman HTML
> statis dan `GET /api/docs/json` spesifikasi OpenAPI 3.1, keduanya hanya
> terdaftar bila `NODE_ENV != production` (di VPS 404). Enam route REST
> didokumentasikan: `health`, `overview`, `readings`, `config` (GET/PUT),
> `valve`. Spesifikasi ditulis tangan di
> `apps/api/src/modules/docs/openapi.document.ts`, dengan 12 schema komponen
> (`ErrorBody`, `ReadingPoint`, `DeviceConfig`, dll).
>
> | Verifikasi | Hasil |
> |---|---|
> | `/api/docs` (dev) | 200 `text/html`, 6 operasi + 12 skema dirender |
> | `/api/docs/json` (dev) | 200, OpenAPI 3.1.0, 12 `$ref` semuanya resolve |
> | `/api/docs` & `/api/docs/json` (`NODE_ENV=production`) | **404**, `DocsController` tidak dimuat |
> | `GET /api/health` (produksi) | tetap 200 |
> | `npm run openapi:check` | "6 route cocok"; gagal saat satu path dihapus dari dokumen |
> | `npm run typecheck` / `npm run build` | bersih |
>
> Keputusan: spesifikasi **statis** (bukan digenerate dari DTO), penampil
> **HTML tanpa CDN/JavaScript**, contoh payload **generik**, dan **tanpa**
> lampiran file spec yang di-commit. Alasan lengkap di `CONVENTIONS.md` §10.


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
