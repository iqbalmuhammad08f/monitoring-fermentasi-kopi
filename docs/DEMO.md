# DEMO — Persiapan & Skrip Presentasi

Target: demo end-to-end **< 3 menit** tanpa henti di tengah jalan, plus rencana cadangan kalau sensor/WiFi bermasalah.

---

## 1. Checklist H-1

### Sistem
- [ ] `docker compose ps` di VPS (semua `healthy`)
- [ ] Backend hidup: `curl -s https://fermenter-kopi.iqbalaja.my.id/api/health` → 200
- [ ] Frontend terbuka di `https://fermenter-kopi.iqbalaja.my.id`
- [ ] **Tidak** menjalankan `seed:demo` di produksi (data sintetis bercampur data alat)
- [ ] Log backend bersih dari error berulang

### Alat
- [ ] ESP32 menyala, LED menunjukkan status online
- [ ] Serial Monitor menampilkan publish tiap 10 detik
- [ ] `last_seen_at` di dashboard < 30 detik
- [ ] Semua 5 sensor mengirim nilai (bukan `null`)
- [ ] Katup dalam mode AUTO dan tertutup
- [ ] MQ-3 sudah burn-in dan R0 terisi (unit ini `rl_kohm` 1,0 kΩ, `r0_kohm` 18,31 kΩ)
- [ ] pH sudah dikalibrasi ≤ 2 minggu lalu (unit ini satu titik buffer 7, slope asumsi 0,179 V/pH)

### Jaringan
- [ ] WiFi lokasi stabil; catat RSSI
- [ ] `MQTT_HOST` di `config.h` benar: `mqtt.iqbalaja.my.id`, port **8883** (TLS)
- [ ] Broker bisa dijangkau dari lokasi: `mosquitto_pub -h mqtt.iqbalaja.my.id -p 8883 --cafile ...`
- [ ] Dashboard di `https://fermenter-kopi.iqbalaja.my.id` terbuka dari perangkat lain (bukan `localhost`)
- [ ] Cadangan: hotspot ponsel dengan SSID/password yang sama

> **Bila VPS tidak dipakai saat demo** (mis. demo di LAN), jalankan Compose di laptop dan
> arahkan `MQTT_HOST` ke IP host di LAN serta `MQTT_PORT` 1883. Jangan lupa reflash — nilai
> ini dikompilasi ke firmware, bukan disimpan di NVS.

### Presentasi
- [ ] Browser dalam mode incognito (tanpa cache lama), satu tab saja
- [ ] Zoom 110–125 % agar terbaca proyektor
- [ ] Zona waktu dashboard `Asia/Jakarta`
- [ ] Tab cadangan: screenshot dashboard live + grafik 24 jam
- [ ] Video cadangan 60 detik (rekam H-1)

---

## 2. Urutan demo (3 menit)

| Waktu | Aksi | Yang ditunjukkan |
|---|---|---|
| 0:00 | Buka dashboard | Badge **Online**, 5 kartu sensor, grafik bergerak |
| 0:20 | Tunjuk kartu & badge | Data tiap 10 detik, "data terakhir X detik lalu" |
| 0:40 | Ganti rentang grafik 1j → 6j → 24j | Histori & downsampling |
| 1:00 | Dekatkan kapas beralkohol ke MQ-3 | Nilai alkohol naik, tren terlihat |
| 1:20 | Tunggu 3 sampel | Katup **terbuka otomatis**, status `OPEN` + `AUTO` |
| 1:40 | Jauhkan kapas | Alkohol turun, katup tertutup otomatis |

> Pada unit 2 Des 2026 aktuator yang bergerak adalah **kipas DC** lewat relay,
> bukan solenoid. Istilah "katup" dipertahankan karena kontrak data
> (`valve.state`/`valve.mode`) tidak berubah. Sebut ini saat presentasi agar
> tidak dianggap alat tidak sesuai rancangan.
| 2:00 | Klik **Buka** manual → konfirmasi | Status `MANUAL` + `OPEN`, ACK diterima |
| 2:15 | Klik **AUTO** | Kembali ke mode otomatis |
| 2:30 | Buka drawer pengaturan | Kalibrasi pH, R0, ambang, parameter katup |
| 2:45 | Tutup drawer | Kembali ke dashboard, data masih live |

**Kalimat kunci saat katup terbuka:** "Keputusan buka/tutup dijalankan di firmware, jadi tetap aman walau internet putus. Backend hanya mengirim perintah dan mencatat."

---

## 3. Skrip narasi

> "Ini dashboard monitoring fermentasi kopi. Alat mengirim data tiap 10 detik lewat MQTT. Lima sensor: suhu must, suhu udara, kelembaban, pH, dan estimasi alkohol dari MQ-3."
>
> "Grafik bisa dilihat per 1 jam, 6 jam, atau 24 jam."
>
> "Sekarang saya dekatkan alkohol ke sensor. Nilai naik, dan setelah tiga sampel konfirmasi katup gas terbuka otomatis. Kalau nilai turun di bawah ambang bawah, katup menutup — ini hysteresis supaya tidak berkedip."
>
> "Saya juga bisa override manual. Klik Buka, alat mengonfirmasi, status jadi MANUAL. Tombol AUTO mengembalikan ke otomatis."
>
> "Kalibrasi pH dan ambang bisa diubah dari panel pengaturan dan langsung dikirim ke alat."
>
> "Kalau internet putus, alat menyimpan data satu jam di RAM dan mengirim ulang saat online."

---

## 4. Skenario cadangan

| Masalah | Tindakan cepat |
|---|---|
| Sensor MQ-3 tidak naik | Jelaskan lewat grafik histori + event katup; jangan mengaku live. Seed hanya untuk latihan di lokal |
| pH `null` | Tunjukkan badge sensor error sebagai bukti validasi bekerja |
| Alat offline | Cek `docker compose ps`, `MQTT_HOST`/`MQTT_PORT` di `config.h`, WiFi; tunjukkan grafik histori terakhir |
| Backend mati | `docker compose restart`, cek log; fallback screenshot |
| WebSocket putus | Dashboard tetap update via polling; tunjukkan badge koneksi |
| Katup tidak bergerak | Cek relay & catu 12 V; fallback jelaskan lewat event log |
| Proyektor tidak mendeteksi | Siapkan PDF screenshot + video 60 detik |
| Waktu habis | Lewati drawer pengaturan, fokus monitoring + katup |

Aturan: **jangan men-debug live lebih dari 20 detik.** Beralih ke cadangan dan lanjut.

---

## 5. Cek cepat sebelum demo

Alat harus hadir: data sintetis tidak boleh dicampur dengan data alat nyata di produksi.

```bash
# Cek status
docker compose ps
curl -s https://fermenter-kopi.iqbalaja.my.id/api/health

# Restart semua service (produksi)
docker compose --profile app restart

# Data demo SINTETIS — hanya bila alat tidak hadir, dan hapus setelahnya
# cd apps/api && npm run seed:reset
```

Untuk alat: tekan tombol EN pada ESP32 (reboot), lalu tunggu LED lambat (online).

---

## 6. Setelah demo

- Matikan katup manual, kembalikan AUTO.
- `docker compose down` hanya bila memang tidak dipakai (produksi: biarkan jalan).
- Catat kejadian tak terduga untuk perbaikan (`docs/TASKS.md` M4.4).
- Simpan log demo: `docker compose logs > demo-$(date +%F).log`.

---

## 7. Pertanyaan penguji yang sering muncul

| Pertanyaan | Jawaban singkat |
|---|---|
| Kenapa tanpa login? | Scope tugas difokuskan ke monitoring & katup; keamanan ditangani di reverse proxy (Basic Auth) |
| Bagaimana kalau internet mati? | Buffer RAM 1 jam di firmware, dikirim ulang saat online |
| Bagaimana kalau sensor rusak? | Nilai jadi `null`, badge sensor error, katup fail-closed + purge berkala |
| Apakah alkohol akurat? | Estimasi dari MQ-3, tidak selektif; label sudah "estimasi" |
| Kenapa logika katup di firmware? | Harus tetap bekerja saat broker/internet mati |
| Bisa multi-alat? | Skema siap 20 device, MVP 1 device |
| Data disimpan berapa lama? | Reading mentah 30 hari |
| Apa bukti kalibrasi? | Prosedur 2 titik di `docs/HARDWARE.md`, hasil dicatat |
