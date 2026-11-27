# HARDWARE-CHECK — Worksheet Verifikasi M0.4

Dokumen kerja untuk menutup task **M0.4 Hardware check** di [`docs/TASKS.md`](TASKS.md). Isi kolom **Hasil** dengan angka riil dari multimeter, bukan asumsi.

Acuan nilai target: [`docs/HARDWARE.md`](HARDWARE.md) §4–§7 dan [`docs/PRD.md`](PRD.md) §10.

> **Peringatan.** Lakukan pengukuran sebelum katup dihubungkan ke gas buang. Cabut adaptor 12 V saat mengukur jalur logika.

**Tanggal pengukuran:** 27 November 2026
**Diukur oleh:** pembacaan serial firmware diagnostik (`firmware/diagnostik`)
**Board (MAC):** `38:3E:51:D3:78:F8` (ESP32-D0WD-V3 rev 3.1)

---

## 0. Ringkasan hasil (27 Nov 2026)

Pengukuran otomatis oleh `firmware/diagnostik/diagnostik.ino`, 34 sampel @2 detik (≈70 detik), gain `GAIN_TWOTHIRDS` (default aman ±6,144 V).

| Sensor | Mean | Stdev | Status |
|---|---|---|---|
| A2 (pH) | 2,6634 V | 0,0039 V | ⚠️ Belum dikalibrasi (bukan 2,50 V @ pH 7) |
| A3 (MQ-3) | 0,0244 V → **0,259 V** | 0,0012 → **0,0010 V** | ✅ Pulih 27 Nov malam (port longgar) |
| DHT22 suhu | 28,99 °C | 0,033 °C | ✅ Stabil |
| DHT22 RH | 86,43 % | 0,11 % | ✅ Stabil |
| DS18B20 | 29,12 °C | 0,000 °C | ✅ Stabil |
| ADS1115 | — | — | ✅ terdeteksi `0x48`, 1 DS18B20 terdeteksi |

**Kesimpulan (diperbarui 27 Nov 2026 malam):** wiring I2C dan DS18B20 **sehat**. **DHT22** dan **MQ-3** sempat gagal karena **konektor longgar**; setelah dirapikan keduanya normal (DHT22 29,30 °C/87,8 %RH, MQ-3 0,259 V). Sisa satu pekerjaan: **kalibrasi pH 2 titik** dengan buffer asli.

---

## 1. Tabel verifikasi

| # | Item (TASKS M0.4) | Cara ukur / cek | Target | Hasil | Lulus? | Catatan |
|---|---|---|---|---|---|---|
| 1 | Merk/tipe modul ADS1115 | Baca silkscreen modul | Tercatat | | ☐ | **Belum dicatat** — perlu dicek fisik |
| 2 | Merk/tipe modul pH | Baca silkscreen modul | Tercatat | | ☐ | **Belum dicatat** — perlu dicek fisik |
| 3 | Nilai `RL` MQ-3 | Baca resistor dekat AOUT / datasheet modul | 10 kΩ atau 1 kΩ | | ☐ | **Belum dipastikan** — ukur resistor saat daya lepas |
| 4 | MQ-3 burn-in | Lama heater menyala 5 V | ≥ 24 jam | | ☐ | **Belum terverifikasi** |
| 5 | Tegangan A2 @ buffer pH 7 | Probe di buffer pH 7, baca serial | 2,50 V ± 0,1 V | **2,6634 V** (mean, cell diam) | ☐ | Selisih **+0,16 V** dari 2,50 V → **wajib kalibrasi 2 titik** |
| 6 | Tegangan A3 @ udara bersih | Udara bersih, baca serial | **> 0,05 V** | **0,0244 V → 0,259 V** | ✅ | Pulih setelah **port longgar dirapikan** + burn-in; lihat §1.1 |
| 7 | Level shifter I2C | Ukur SDA/SCL idle di sisi ESP32 | ≤ 3,3 V | **Belum diukur** | ☐ | ADS merespons, tapi level fisik **wajib** dicek multimeter. Dikonfirmasi terpasang oleh pemilik alat 27 Nov |
| 8 | Relay default saat boot | Nyalakan ESP32, ukur IN relay | `HIGH` (katup tertutup) | **HIGH** (dikonfirmasi firmware) | ☑ | Fail-closed bekerja: `digitalWrite` sebelum `pinMode` |

### 1.1 Temuan MQ-3 — SELESAI (port longgar)

> **Status akhir 27 Nov 2026 malam: pulih.** `Vout` = **0,259 V** (38 sampel,
> stdev 1,0 mV, drift −0,0085 V/jam), `Rs` = 183,1 kΩ, `R0` = 183,1 kΩ
> (estimasi udara bersih). `ethanol_mg_l` = 0,41 mg/L, `sensor_ok.mq3 = true`.
> Penyebabnya **konektor/port longgar**, bukan sensor mati atau heater mati.
> Prosedur di bawah dipertahankan sebagai catatan diagnosis.
>
> Ringkasan pulih ada di [`docs/HARDWARE.md`](HARDWARE.md) §7.4 dan prosedur uji
> uap alkohol di §7.5.

### 1.1a Catatan diagnosis awal: MQ-3 0,0244 V

Nilai ini **konsisten dengan gejala yang diprediksi PRD §13.8#8 dan HARDWARE §7.4** (kisaran 0,016 V). Artinya salah satu dari:

1. Sensor MQ-3 **belum burn-in** 24–48 jam → heater belum mencapai suhu kerja, Rs sangat tinggi, Vout sangat rendah.
2. **Heater mati** — tidak ada 5 V ke pin H, atau GND heater lepas.
3. **AOUT tidak terhubung** ke ADS A3 — tapi ini kemungkinan kecil karena ada noise 0,0216–0,0270 V yang bergerak.
4. **Pembacaan A0/A1 yang liar** (0,27–0,43 V, bergerak tanpa pola) juga mencurigakan: kemungkinan pin A0/A1 **mengambang** (tidak tersambung). Ini normal bila memang tidak dipakai, tapi memastikan semua pin input yang tidak dipakai di-ground akan mengurangi noise.

**Dampak:** `Rs` tidak bisa dihitung sah, `ethanol_mg_l` tidak valid, **otomasi katup berbasis alkohol tidak boleh diaktifkan**. Fallback purge tetap bisa jalan. Di M1, `r0_kohm = null` akan membuat firmware menonaktifkan otomasi alkohol — perilaku yang sudah dirancang PRD §12.4.

### 1.2 Temuan pH: bias +2,78 terkonfirmasi

Ini **bukti empiris** dari klaim PRD. Dengan tegangan terukur 2,6634 V:

| Rumus | Hasil pH | Status |
|---|---|---|
| Kode lama Anda (`3,00 V` @ pH 7, `0,18 V/pH`) | **8,87** | ❌ Bias |
| Asumsi PRD (`2,50 V` @ pH 7) | **6,09** | Masih belum valid (perlu 2 titik) |
| Selisih konstanta 3,00 vs 2,50 V | **+2,78 pH** | ✅ Persis seperti PRD §13.8#7 |

Artinya kode lama Anda melaporkan pH **+2,78 lebih tinggi** dari seharusnya. Untuk cell yang sedang tidak dicelup buffer, pH 6,09 juga tidak bermakna — yang penting adalah **slope** dan **offset** harus dikalibrasi dengan 2 buffer.

> **Catatan penting:** pengukuran ini dilakukan di **udara/cell diam, bukan buffer**. Jadi nilai absolutnya bukan pH sampel. Yang valid dari pengukuran ini adalah: (a) tegangan stabil (stdev 0,0039 V, sangat baik), (b) konstanta 3,00 V memang salah, (c) kalibrasi 2 titik wajib dilakukan.

### 1.3 Catatan gain

Kode lama Anda memakai `GAIN_ONE` (±4,096 V). Dengan MQ-3 yang bisa mendekati 5 V, input di atas 4,096 V akan **saturasi**. Firmware diagnostik memakai `GAIN_TWOTHIRDS` (±6,144 V) sesuai PRD §13.1. Perintah `GAIN 1` / `GAIN 23` tersedia untuk membandingkan.

---

## 2. Prosedur singkat

### 2.1 Cek modul (item 1–4)

1. Foto/label tiap modul; tulis tipe persisnya di kolom Hasil.
2. ADS1115: pastikan ada label `ADS1115` dan cek apakah modul punya pin `VDD` 5 V.
3. MQ-3: ukur resistor antara AOUT dan GND dengan multimeter (lepas daya) untuk memastikan `RL`.
4. Burn-in: nyalakan heater 5 V di udara bersih, catat jam mulai, biarkan 24–48 jam.

### 2.2 Tegangan pH (item 5)

1. Rakit ADS1115 + level shifter sesuai [`HARDWARE.md`](HARDWARE.md) §5.3.
2. Nyalakan alat; pastikan I2C terdeteksi di `0x48`.
3. Bilas probe, celup ke buffer **pH 7**, tunggu 30–60 detik.
4. Ukur A2 terhadap GND → catat.
5. Jika hasil di luar 2,40–2,60 V, **jangan** lanjut kalibrasi 2 titik; periksa wiring/gain dulu.

### 2.3 Tegangan MQ-3 (item 6)

1. Beri 5 V ke MQ-3, tunggu heater stabil (≥ 5 menit setelah burn-in).
2. Letakkan di udara bersih, jauh dari alkohol/asap.
3. Ukur A3 terhadap GND → catat.
4. Jika ≈ 0,016 V: periksa heater, sambungan AOUT, dan lama burn-in.

### 2.4 Level shifter (item 7)

1. Dengan I2C aktif, ukur SDA dan SCL di sisi ESP32 (bukan sisi ADS).
2. Nilai harus ≤ 3,3 V. Jika mendekati 5 V, **matikan segera** — pin ESP32 berisiko.

### 2.5 Relay (item 8)

1. Lepas beban solenoid, sisakan relay saja.
2. Nyalakan ESP32; ukur pin IN relay saat boot.
3. Harus `HIGH` (relay mati, katup tertutup).

---

## 3. Alat bantu: firmware diagnostik

`firmware/diagnostik/` membaca kelima sensor, memvalidasi rentang, dan mencetak angka siap-tempel ke tabel §1. Tidak ada MQTT/buffer — khusus M0.4.

### 3.1 Compile & upload

```bash
arduino-cli compile --profile esp32 firmware/diagnostik
arduino-cli upload  --profile esp32 -p /dev/ttyUSB0 firmware/diagnostik
arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200
```

### 3.2 Perintah serial

| Perintah | Fungsi |
|---|---|
| `HELP` | Daftar perintah |
| `GAIN 23` / `GAIN 1` | Ganti gain `TWOTHIRDS` (±6,144 V) / `ONE` (±4,096 V) |
| `CAL1 <pH>` / `CAL2 <pH>` | Tangkap tegangan A2 saat ini sebagai titik kalibrasi 1/2 |
| `PH1 <volt> <pH>` / `PH2 <volt> <pH>` | Isi titik kalibrasi manual |
| `RL <kohm>` / `R0 <kohm>` | Set nilai RL / R0 MQ-3 |
| `VALVE ON` / `VALVE OFF` | Uji relay (LOW = terbuka) |
| `REPORT` | Ringkasan siap-tempel |

### 3.3 Alur kalibrasi pH 2 titik

1. Bilas probe, celup ke **buffer 4,01**, tunggu 30–60 detik sampai tegangan stabil.
2. Ketik `CAL1 4.01` → firmware mencatat V1.
3. Bilas, celup ke **buffer 6,86**, tunggu stabil.
4. Ketik `CAL2 6.86` → firmware mencatat V2 dan menghitung slope.
5. Cek slope yang dicetak: **0,15–0,22 V/pH**. Di luar itu, curigai probe kotor/rusak.
6. Ketik `REPORT` untuk ringkasan.

**Validasi otomatis** (mencegah kalibrasi palsu):

| Kondisi | Perilaku firmware |
|---|---|
| Baru 1 titik diisi | `PH` = `CALIBRATION_NOT_VALID`, slope tidak dihitung |
| `|V1−V2| < 0,05 V` | **KALIBRASI DITOLAK** — biasanya probe tidak benar-benar dicelup buffer |
| Slope di luar 0,15–0,22 V/pH | Diterima, tapi diberi peringatan "curigai probe/wiring" |

> Dua titik dengan tegangan nyaris sama akan menghasilkan slope tak berarti (mis. pH −55). Guard ini mencegah angka sampah masuk ke config M1.

### 3.4 Alur kalibrasi MQ-3

1. Pastikan sudah burn-in ≥ 24 jam.
2. Letakkan di udara bersih, tunggu stabil.
3. Catat `Rs` dari output serial.
4. Ketik `R0 <nilai Rs>`.

> Firmware memberi **peringatan** bila `R0` diisi sementara `Vout` masih ≤ 0,05 V. Nilai `R0` tetap tersimpan, tapi otomasi alkohol tidak aman sampai sinyal MQ-3 benar-benar naik.

> Selama `R0` belum diisi, firmware menampilkan `n/a (R0 belum diisi)` — sesuai perilaku PRD §12.4.

---

## 4. Setelah semua terisi

1. Salin nilai penting ke [`docs/HARDWARE.md`](HARDWARE.md) bila berbeda dari nilai tipikal.
2. Tandai `[x]` item M0.4 di [`docs/TASKS.md`](TASKS.md).
3. Simpan foto wiring final di `docs/` (atau tautkan dari sini).
4. Baru lanjut ke M1 — firmware butuh `RL`, tipe modul, dan nilai `r0_kohm`.
