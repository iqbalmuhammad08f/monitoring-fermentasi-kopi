# HARDWARE-CHECK — Worksheet Verifikasi M0.4

Dokumen kerja untuk menutup task **M0.4 Hardware check** di [`docs/TASKS.md`](TASKS.md). Isi kolom **Hasil** dengan angka riil dari multimeter, bukan asumsi.

Acuan nilai target: [`docs/HARDWARE.md`](HARDWARE.md) §4–§7 dan [`docs/PRD.md`](PRD.md) §10.

> **Peringatan.** Lakukan pengukuran sebelum katup dihubungkan ke gas buang. Cabut rel 5 V saat mengukur jalur logika. Rangkaian ini **tidak memakai 12 V** — aktuatornya kipas DC 5 V.

**Tanggal pengukuran:** 27 November 2026 (diperbarui 2 Desember 2026)
**Diukur oleh:** pembacaan serial firmware diagnostik (`firmware/diagnostik`) + multimeter
**Board (MAC):** `38:3E:51:D3:78:F8` (ESP32-D0WD-V3 rev 3.1)

---

## 0. Ringkasan hasil (diperbarui 4 Des 2026)

Pengukuran otomatis oleh `firmware/diagnostik/diagnostik.ino`, 34 sampel @2 detik (≈70 detik), gain `GAIN_TWOTHIRDS` (default aman ±6,144 V). Nilai `RL` dan kalibrasi pH diperbarui 2 Des 2026. Temuan MQ-3 negatif 4 Des 2026 ditambahkan di §1.5 (masih terbuka sampai diukur).

| Sensor | Mean | Stdev | Status |
|---|---|---|---|
| A2 (pH) | 2,6634 V (cell diam) → **2,500 V** (buffer pH 7) | 0,0039 V | ✅ Titik 1 kalibrasi; titik 2 turunan slope 0,179 V/pH |
| A3 (MQ-3) | 0,0244 V → **0,259 V**, lalu **−0,038 V** (4 Des) | 0,0012 → **0,0010 V** | ⚠️ Baseline pulih 27 Nov, tetapi sempat negatif 4 Des — dugaan offset GND, §1.5 |
| DHT22 suhu | 28,99 °C | 0,033 °C | ✅ Stabil |
| DHT22 RH | 86,43 % | 0,11 % | ✅ Stabil |
| DS18B20 | 29,12 °C | 0,000 °C | ✅ Stabil; pull-up sudah dipasang |
| ADS1115 | — | — | ✅ **J&BT I2C ADS1115 ADC-PGA** @ `0x48`; VDD 5 V **tanpa level shifter** |

**Kesimpulan:** wiring I2C dan DS18B20 **sehat**. **DHT22** dan **MQ-3** sempat gagal karena **konektor longgar**; setelah dirapikan keduanya normal. pH sudah dikalibrasi **satu titik** (buffer 7) + slope asumsi. Tiga hal masih terbuka: **akurasi pH** (butuh buffer 4,01/6,86 asli), **keamanan pin I2C** (VDD 5 V tanpa shifter, §1.4), dan **offset GND MQ-3** (§1.5, ukur dulu sebelum menyalahkan `RL`).

---

## 1. Tabel verifikasi

| # | Item (TASKS M0.4) | Cara ukur / cek | Target | Hasil | Lulus? | Catatan |
|---|---|---|---|---|---|---|
| 1 | Merk/tipe modul ADS1115 | Baca silkscreen modul | Tercatat | **J&BT I2C ADS1115 ADC-PGA**, chip `B179` | ☑ | Foto 2 Des 2026; breakout biru 10 pin, jumper VDD di sisi pin |
| 2 | Merk/tipe modul pH | Baca silkscreen modul | Tercatat | **Belum dicatat** — hanya diketahui output analog 2,5 V @ pH 7 | ☐ | Perlu foto silkscreen; tidak memblokir karena kalibrasi memakai tegangan terukur |
| 3 | Nilai `RL` MQ-3 | Baca resistor dekat AOUT / datasheet modul | 10 kΩ atau 1 kΩ | **1,0 kΩ** (multimeter, daya lepas; diukur ulang 2 Des 2026) | ☑ | Bukan 10 kΩ. `Rs`/`R0` diskalakan ulang → 18,31 kΩ |
| 4 | MQ-3 burn-in | Lama heater menyala 5 V | ≥ 24 jam | **≥ 24 jam** (27 Nov) + menyala terus sejak itu | ☑ | `Vout` 0,0244 → 0,259 V, stdev 1 mV |
| 5 | Tegangan A2 @ buffer pH 7 | Probe di buffer pH 7, baca serial | 2,50 V ± 0,1 V | **2,500 V** setelah konfigurasi `PH_CAL_V1` di `cek-sensor` | ☑ | Titik 1 kalibrasi; pH2/V2 diturunkan dari slope asumsi 0,179 V/pH |
| 6 | Tegangan A3 @ udara bersih | Udara bersih, baca serial | **> 0,05 V** | **0,0244 V → 0,259 V** | ☑ | Pulih setelah **port longgar dirapikan** + burn-in; lihat §1.1 |
| 7 | Level shifter I2C | Ukur SDA/SCL idle di sisi ESP32 | ≤ 3,3 V | **Tidak dipakai** (keputusan pemilik, 2 Des 2026) | ☐ | ADS VDD **5 V** langsung ke GPIO21/22 → **risiko pin ESP32 rusak**; lihat §1.4 |
| 8 | Relay default saat boot | Nyalakan ESP32, ukur IN relay | `HIGH` (katup tertutup) | **HIGH** (dikonfirmasi firmware) | ☑ | Fail-closed bekerja: `digitalWrite` sebelum `pinMode` |

### 1.1 Temuan MQ-3 — SELESAI (port longgar)

> **Status akhir 27 Nov 2026 malam: pulih.** `Vout` = **0,259 V** (38 sampel,
> stdev 1,0 mV, drift −0,0085 V/jam). **RL modul terukur 1,0 kΩ** (2 Des 2026),
> sehingga `Rs` = `R0` = **18,31 kΩ** — bukan 183,1 kΩ yang dulu dihitung dengan
> asumsi RL 10 kΩ. `ethanol_mg_l` = 0,41 mg/L, `sensor_ok.mq3 = true`.
> Penyebab kegagalan awal **konektor/port longgar**, bukan sensor mati atau
> heater mati. Prosedur di bawah dipertahankan sebagai catatan diagnosis.
>
> Ringkasan pulih ada di [`docs/HARDWARE.md`](HARDWARE.md) §7.4 dan prosedur uji
> uap alkohol di §7.5.

### 1.4 Level shifter I2C — keputusan 2 Des 2026 (BELUM AMAN)

Rangkaian aktual **tidak memakai level shifter**: ADS1115 diberi VDD **5 V** dan
SDA/SCL tersambung langsung ke GPIO21/22 ESP32.

Ini bertentangan dengan [`HARDWARE.md`](HARDWARE.md) §4. Modul ADS1115 menarik
SDA/SCL ke VDD lewat pull-up internalnya, jadi pin I2C akan berada di **5 V**
sedangkan ESP32 tidak 5 V tolerant (batas absolut 3,6 V).

| Fakta | Nilai |
|---|---|
| VDD ADS1115 (terukur pemilik) | 5 V lewat expansion board |
| Level shifter | tidak dipasang |
| Tegangan SDA/SCL idle | **belum diukur multimeter** |
| Risiko | pin GPIO21/22 rusak permanen |

**Rekomendasi (pilih satu):**

1. Pasang level shifter BSS138 4-channel pada SDA/SCL (cara PRD §13.1); atau
2. Pindahkan VDD ADS1115 ke **3,3 V** — aman tanpa shifter, tetapi
   input maksimum turun ke 3,3 V sehingga **MQ-3 butuh pembagi 2:1** dan
   `mq3_divider_ratio` menjadi 2.0.

Sampai salah satu dilakukan, alat sebaiknya tidak dinyalakan berjam-jam dan
tidak dipakai demo panjang.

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

### 1.5 MQ-3 −0,038 V (4 Des 2026) — BELUM SELESAI

**Gejala.** Dashboard menampilkan `A3 live` **−0,038 V** padahal semua pin dicek
terhubung dan uji uap alkohol berhasil (naik ke 0,635 V). Pada saat lain nilai
kembali normal → **intermiten**.

**Bukan `RL`.** Pembagi pasif `Vout = Vcc × RL / (Rs + RL)` selalu ≥ 0, dan `RL`
tidak dipakai menghitung `mq3_v` maupun batas validitasnya. `RL` hanya
mengubah skala `Rs`/`R0`. Lihat [`HARDWARE.md`](HARDWARE.md) §7.6.

**Dugaan utama:** beda potensial ground antara GND modul MQ-3 dan GND ADS
(heater ±150 mA menaikkan GND modul bila kontaknya buruk), atau 5 V heater
drop. Kandidat lain: konektor A3 intermiten, konfigurasi ADS korup karena I2C
5 V tanpa level shifter (§1.4).

**Isi tabel ini saat mengukur** (multimeter DC, alat menyala, saat nilai negatif
muncul). Kosongkan yang belum diukur — jangan menebak.

| Titik ukur | Target | Hasil | Lulus? |
|---|---|---|---|
| VCC modul ↔ GND modul | 4,9–5,1 V | — | ☐ |
| AO ↔ GND modul | ≈ 0,26 V | — | ☐ |
| **AO ↔ GND ADS** | ≈ baris di atas | — | ☐ |
| GND modul ↔ GND ADS | < 10 mV | — | ☐ |
| A3 → GND ADS (pin dilepas) | 0,000 ± 0,005 V | — | ☐ |
| `ADSRAW` (serial) vs multimeter | selisih < 5 mV | — | ☐ |
| Log serial: `[ADS] re-init` | tidak ada | — | ☐ |

**Perbaikan yang akan dicoba (belum dilakukan):** ground bintang di titik catu,
kabel heater langsung ke catu, cek kontinuitas rel breadboard, ground-kan A0/A1.
Setelah itu ulangi tabel di atas dan uji uap alkohol §7.5.

**Batas keputusan:** bila setelah grounding diperbaiki `min mq3_v` tetap
< 0,05 V, baru pertimbangkan mengganti `RL` fisik ke 10 kΩ **bersama**
`r0_kohm = 183,1` (bukan hanya salah satu).

---

## 2. Prosedur singkat

### 2.1 Cek modul (item 1–4)

1. Foto/label tiap modul; tulis tipe persisnya di kolom Hasil.
2. ADS1115: pastikan ada label `ADS1115` dan cek apakah modul punya pin `VDD` 5 V.
3. MQ-3: ukur resistor antara AOUT dan GND dengan multimeter (lepas daya) untuk memastikan `RL`.
4. Burn-in: nyalakan heater 5 V di udara bersih, catat jam mulai, biarkan 24–48 jam.

### 2.2 Tegangan pH (item 5)

1. Rakit ADS1115 sesuai [`HARDWARE.md`](HARDWARE.md) §5.3 (tanpa level shifter
   punya konsekuensi sendiri — lihat §1.4).
2. Nyalakan alat; pastikan I2C terdeteksi di `0x48`.
3. Bilas probe, celup ke buffer **pH 7**, tunggu 30–60 detik.
4. Ukur A2 terhadap GND → catat. Unit ini: **2,500 V**.
5. Nilai ini menjadi `PH_CAL_V1` dengan `ph1 = 7.00`; titik kedua diturunkan
   dari slope asumsi (lihat §3.3).

### 2.3 Tegangan MQ-3 (item 6)

1. Beri 5 V ke MQ-3, tunggu heater stabil (≥ 5 menit setelah burn-in).
2. Letakkan di udara bersih, jauh dari alkohol/asap.
3. Ukur A3 terhadap GND → catat.
4. Jika ≈ 0,016 V: periksa heater, sambungan AOUT, dan lama burn-in.
5. Jika **negatif**: jangan ubah `RL`. Ukur AO terhadap GND **modul** lalu
   terhadap GND **ADS** — selisih keduanya menunjukkan offset ground
   (prosedur lengkap di §1.5 dan `HARDWARE.md` §7.6).
6. Firmware produksi: kirim `ADSRAW` lewat serial untuk mencetak A0–A3 + count;
   bandingkan dengan multimeter pada titik ukur yang sama.

### 2.4 Level shifter (item 7)

**Tidak dipakai pada rangkaian 2 Des 2026.** Bila ADS1115 VDD tetap 5 V, ukur
SDA/SCL di sisi ESP32 dengan I2C aktif. Nilai harus ≤ 3,3 V; jika mendekati
5 V, **matikan segera** dan pasang level shifter (lihat §1.4).

### 2.5 Relay (item 8)

1. Lepas beban kipas, sisakan relay saja.
2. Nyalakan ESP32; ukur pin IN relay saat boot.
3. Harus `HIGH` (relay mati, kipas mati = jalur gas buang tertutup).

---

## 3. Alat bantu: firmware diagnostik

`firmware/diagnostik/` membaca kelima sensor, memvalidasi rentang, dan mencetak angka siap-tempel ke tabel §1. Tidak ada MQTT/buffer — khusus M0.4.

> Untuk pengecekan berulang setelah alat dirakit, gunakan
> [`firmware/cek-sensor/`](../firmware/cek-sensor/README.md). Sketch itu punya
> `TEST` (statistik beberapa sampel), `I2C` (scan bus), `REPORT` (JSON config +
> snippet `config.h`), serta perintah kalibrasi yang sama. Tidak menulis NVS.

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

### 3.3 Alur kalibrasi pH — dua titik atau satu titik

**Mode A — dua titik (buffer asli, paling akurat):**

1. Bilas probe, celup ke **buffer 4,01**, tunggu 30–60 detik sampai tegangan stabil.
2. Ketik `CAL1 4.01` → firmware mencatat V1.
3. Bilas, celup ke **buffer 6,86**, tunggu stabil.
4. Ketik `CAL2 6.86` → firmware mencatat V2 dan menghitung slope.
5. Cek slope yang dicetak: **0,15–0,22 V/pH**. Di luar itu, curigai probe kotor/rusak.
6. Ketik `REPORT` untuk ringkasan.

**Mode B — satu titik + slope asumsi (dipakai unit ini, 2 Des 2026):**

Dipakai karena hanya buffer **pH 7** yang tersedia. Titik 1 adalah pengukuran
nyata; titik 2 **diturunkan** dengan slope asumsi agar kontrak dua titik
terpenuhi.

| Langkah | Nilai |
|---|---|
| Celup probe di buffer pH 7, catat A2 | `V1 = 2,500 V`, `pH1 = 7,00` |
| Slope asumsi (titik tengah 0,15–0,22) | `0,179 V/pH` |
| Titik 2 turunan (`V1 + slope × 1 pH`) | `V2 = 2,679 V`, `pH2 = 6,00` |

Kirim lewat dashboard (mode **Satu titik (buffer pH 7)** di drawer pengaturan)
atau langsung:

```json
{"calibration":{"ph":{"v1":2.5,"ph1":7.0,"v2":2.679,"ph2":6.0}}}
```

> **Batasan yang wajib disebut di laporan:** akurasi absolut hanya sebaik asumsi
> slope. Kalau probe sebenarnya 0,17 atau 0,19 V/pH, error di sekitar pH 4 bisa
> mencapai ±0,3–0,5 pH. Titik 2 bukan hasil ukur dan jangan dilaporkan sebagai
> buffer 6,00. Ini tercatat di `CONVENTIONS.md` §10 (2 Des 2026).

**Validasi otomatis** (mencegah kalibrasi palsu):

| Kondisi | Perilaku firmware |
|---|---|
| Baru 1 titik diisi | `PH` = `CALIBRATION_NOT_VALID`, slope tidak dihitung |
| `|V1−V2| < 0,05 V` | **KALIBRASI DITOLAK** — biasanya probe tidak benar-benar dicelup buffer |
| `pH1 == pH2` | **KALIBRASI DITOLAK** — slope tak terdefinisi |
| Slope di luar 0,15–0,22 V/pH | Diterima, tapi diberi peringatan "curigai probe/wiring" |

> Dua titik dengan tegangan nyaris sama akan menghasilkan slope tak berarti (mis. pH −55). Guard ini mencegah angka sampah masuk ke config M1.

### 3.4 Alur kalibrasi MQ-3

1. Pastikan sudah burn-in ≥ 24 jam.
2. Letakkan di udara bersih, tunggu stabil.
3. Catat `Rs` dari output serial (dengan `RL` modul yang benar — unit ini **1,0 kΩ**).
4. Ketik `R0 <nilai Rs>`.

> Firmware memberi **peringatan** bila `R0` diisi sementara `Vout` masih ≤ 0,05 V. Nilai `R0` tetap tersimpan, tapi otomasi alkohol tidak aman sampai sinyal MQ-3 benar-benar naik.

> Selama `R0` belum diisi, firmware menampilkan `n/a (R0 belum diisi)` — sesuai perilaku PRD §12.4.

---

## 4. Setelah semua terisi

1. Salin nilai penting ke [`docs/HARDWARE.md`](HARDWARE.md) bila berbeda dari nilai tipikal.
2. Tandai `[x]` item M0.4 di [`docs/TASKS.md`](TASKS.md).
3. Simpan foto wiring final di `docs/` (atau tautkan dari sini).
4. Baru lanjut ke M1 — firmware butuh `RL`, tipe modul, dan nilai `r0_kohm`.
