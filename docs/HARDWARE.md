# HARDWARE — BOM, Wiring & Kalibrasi

Dokumen ini jadi acuan tunggal saat merakit dan men-debug alat. Semua nilai mengikuti [`docs/PRD.md`](PRD.md) §10 dan §13.

> **Peringatan keselamatan.** Katup mengalirkan gas buang fermentasi. Jangan pernah menonaktifkan relief valve mekanis. Jika ragu, tutup katup secara manual dan cabut daya.

---

## 1. Bill of Materials

| # | Komponen | Spesifikasi | Qty | Catatan |
|---|---|---|---|---|
| 1 | ESP32 DevKit V1 | 30 pin, 4 MB flash | 1 | Sudah tersedia |
| 2 | Sensor suhu DS18B20 | Probe waterproof | 1 | Ditempel/dicelup ke must |
| 3 | Sensor DHT22 / AM2302 | Suhu + RH | 1 | Di udara sekitar tangki |
| 4 | Modul probe pH | Output analog 0–5 V | 1 | Butuh buffer 4,01 & 6,86 |
| 5 | Sensor MQ-3 | Alkohol/gas | 1 | Butuh burn-in 24–48 jam |
| 6 | ADS1115 | 16-bit ADC, I2C | 1 | VDD 5 V (lihat §4) |
| 7 | Level shifter I2C | BSS138 4-channel | 1 | **Wajib** bila ADS VDD 5 V |
| 8 | Modul relay 1 channel | 5 V, optocoupler, low-trigger | 1 | Menggerakkan solenoid |
| 9 | Solenoid valve | 12 V DC, normally-closed | 1 | Katup gas buang |
| 10 | Adaptor 12 V | ≥ 1 A | 1 | Untuk solenoid |
| 11 | Adaptor 5 V | ≥ 2 A | 1 | Untuk ESP32 + sensor |
| 12 | Dioda flyback | 1N4007 / 1N5819 | 1 | Paralel solenoid |
| 13 | Resistor pull-up | 4,7 kΩ (DS18B20), 10 kΩ (DHT22) | 2 | |
| 14 | Resistor | 10 kΩ | 1 | Pull-up relay/level bila perlu |
| 15 | Kapasitor | 1000 µF / 16 V | 1 | Buffer catu 5 V |
| 16 | Breadboard + jumper | — | 1 set | |
| 17 | Larutan buffer pH | 4,01 dan 6,86 | 2 | Sekali pakai, simpan tertutup |
| 18 | Larutan KCl | 3 M | 1 | Penyimpanan probe pH |
| 19 | Gelas ukur / cup | 50 ml | 3 | Bilas + 2 buffer |

**Alat bantu:** multimeter, solder + timah, tang potong, termometer pembanding, higrometer pembanding.

---

## 2. Peta pin

| Fungsi | GPIO | Mode | Catatan |
|---|---|---|---|
| DHT22 data | 15 | Input | Pull-up 10 kΩ ke 3,3 V |
| DS18B20 data | 16 | Input/Output | Pull-up 4,7 kΩ ke 3,3 V |
| Relay / katup | 17 | Output | Low-trigger; default HIGH = tertutup |
| I2C SDA | 21 | I/O | Ke ADS1115 langsung (tanpa level shifter) — lihat §4 |
| I2C SCL | 22 | I/O | Ke ADS1115 langsung (tanpa level shifter) — lihat §4 |
| LED status | 2 | Output | Onboard |
| ADS1115 A0 | — | Analog in | Diagnostik opsional |
| ADS1115 A1 | — | Analog in | Diagnostik opsional |
| ADS1115 A2 | — | Analog in | **pH** (2,5–3,1 V) |
| ADS1115 A3 | — | Analog in | **MQ-3** (0–5 V) |

Alamat I2C ADS1115: `0x48` (ADDR → GND).

---

## 3. Diagram blok

```mermaid
flowchart TB
    subgraph Daya["Catu Daya"]
        P5["Adaptor 5 V / 2 A"]
        P12["Adaptor 12 V / 1 A"]
    end

    subgraph ESP["ESP32 DevKit"]
        G15["GPIO15"]
        G16["GPIO16"]
        G17["GPIO17"]
        SDA["GPIO21 SDA"]
        SCL["GPIO22 SCL"]
    end

    DHT["DHT22"] --> G15
    DS["DS18B20"] --> G16
    G17 --> RLY["Relay module"]
    RLY --> FAN["Kipas / katup 12 V"]
    P12 --> FAN

    SDA --> ADS["ADS1115 (VDD 5 V)<br/>aktual: tanpa shifter"]
    SCL --> ADS
    P5 --> ADS
    PH["Modul pH"] --> ADS
    MQ["MQ-3"] --> ADS
    P5 --> PH
    P5 --> MQ
    P5 --> ESP
    P5 --> RLY
```

---

## 4. ADS1115: VDD 5 V vs 3,3 V

Modul ADS1115 yang dipakai memiliki **VDD 5 V**. Ini menimbulkan dua konsekuensi:

1. **Pin I2C menarik ke 5 V.** ESP32 tidak 5 V tolerant.
2. **Range input lebih lebar**, bagus untuk MQ-3 yang bisa mendekati 5 V.

### Opsi A — tetap VDD 5 V (dipakai di PRD)

- Pasang **level shifter BSS138** pada SDA/SCL.
- Sisi LV = 3,3 V (ESP32), sisi HV = 5 V (ADS).
- Set gain `GAIN_TWOTHIRDS` (±6,144 V) agar input 5 V tidak saturasi.

### Opsi B — pindahkan VDD ADS ke 3,3 V

- Tanpa level shifter.
- Input maksimum 3,3 V → **MQ-3 wajib pembagi tegangan 2:1** (dua resistor 10 kΩ).
- Gain `GAIN_ONE` (±4,096 V).
- pH (2,5–3,1 V) masih aman.

Jangan mencampur: VDD 5 V tanpa level shifter = risiko pin ESP32 rusak.

### Konfigurasi library

```cpp
ads.setGain(GAIN_TWOTHIRDS);   // Opsi A
// ads.setGain(GAIN_ONE);      // Opsi B
```

### Keadaan rangkaian aktual (2 Des 2026)

Rangkaian yang dipakai saat ini **VDD 5 V tanpa level shifter** — kombinasi yang
dilarang oleh aturan di atas.

```text
expansion (5V/GND) ── breadboard ── ADS1115 VDD/GND
ADS1115 SDA/SCL ───────────────── ESP32 GPIO21/22   ← tanpa shifter, 5 V
```

Modul ADS1115 menarik SDA/SCL ke VDD lewat pull-up internal, jadi kedua pin
berada di **5 V** saat idle. Batas absolut GPIO ESP32 adalah 3,6 V.

| Fakta | Nilai |
|---|---|
| `ads1115_vdd` di config | 5.0 |
| `i2c_level_shifter` di config | **false** (sejak 2 Des 2026) |
| Tegangan SDA/SCL idle terukur | **belum diukur** |
| Dampak | pin GPIO21/22 berisiko rusak permanen; kegagalannya bisa muncul sebagai I2C mati mendadak |

**Pilih salah satu sebelum alat dipakai lama atau dipakai demo:**

1. Pasang level shifter BSS138 (Opsi A) — tidak ada perubahan firmware.
2. Pindah VDD ADS ke 3,3 V (Opsi B) — tambahkan pembagi 2:1 di AOUT MQ-3 dan
   set `mq3_divider_ratio: 2.0` lewat config; pH tidak perlu pembagi.

Sampai itu dilakukan, catat status ini sebagai **risiko terbuka** di laporan.

---

## 5. Wiring detail

### 5.1 DHT22

| DHT22 | Ke |
|---|---|
| VCC (pin 1) | 3,3 V |
| DATA (pin 2) | GPIO15 + pull-up 10 kΩ ke 3,3 V |
| NC (pin 3) | — |
| GND (pin 4) | GND |

Jeda antar pembacaan minimal 2 detik.

### 5.2 DS18B20

| DS18B20 | Ke |
|---|---|
| VDD (merah) | 3,3 V |
| DATA (kuning) | GPIO16 + pull-up 4,7 kΩ ke 3,3 V |
| GND (hitam) | GND |

Probe waterproof dimasukkan ke must. Hindari kabel terekat ke logam panas.

### 5.3 ADS1115 (wiring aktual: tanpa level shifter)

| ADS1115 | Ke |
|---|---|
| VDD | 5 V (expansion board) — **risiko, lihat §4** |
| GND | GND (common dengan ESP32) |
| SDA | GPIO21 **langsung** |
| SCL | GPIO22 **langsung** |
| ADDR | GND (0x48) |
| A2 | Output modul pH (PO) |
| A3 | Output MQ-3 (AO) |

Modul: **J&BT I2C ADS1115 ADC-PGA** (chip `B179`), gain `GAIN_TWOTHIRDS`.

Bila memilih memasang level shifter (Opsi A), sisipkan BSS138 seperti tabel
berikut:

| Level shifter | Ke |
|---|---|
| LV | 3,3 V |
| GND (LV) | GND |
| LV1 | GPIO22 (SCL) |
| LV2 | GPIO21 (SDA) |
| HV | 5 V |
| GND (HV) | GND |
| HV1 | ADS SCL |
| HV2 | ADS SDA |

**GND harus common** antara ESP32, ADS, sensor, dan catu 5 V.

### 5.4 Modul pH

| Modul pH | Ke |
|---|---|
| V+ | 5 V lewat breadboard |
| G (GND) | GND |
| PO (AOUT) | ADS A2 — **langsung**, tanpa pembagi |
| BNC | Probe pH |

Output terukur **2,500 V pada pH 7** (bukan 3,00 V). Di rentang fermentasi
(pH 3,8–5,5) output sekitar 2,5–3,3 V. Masih di bawah batas 3,5 V firmware,
jadi aman untuk ADS VDD 5 V maupun 3,3 V.

### 5.5 MQ-3

| MQ-3 | Ke |
|---|---|
| VCC | 5 V lewat breadboard |
| GND | GND |
| AO (AOUT) | ADS A3 — **langsung**, tanpa pembagi (gain TWOTHIRDS) |
| DOUT | Tidak dipakai |

- Heater mengonsumsi ±150 mA; beri waktu burn-in 24–48 jam.
- `RL` modul unit ini **1,0 kΩ** (bukan 10 kΩ) — lihat §7.1.
- Jika memakai Opsi B (ADS VDD 3,3 V), tambahkan pembagi 2:1 di AO.

### 5.6 Relay + solenoid

| Relay | Ke |
|---|---|
| VCC | 5 V |
| GND | GND |
| IN | GPIO17 |
| COM | 12 V + |
| NO | Solenoid + |
| Solenoid − | 12 V − (GND adaptor 12 V) |

- Relay **low-trigger**: `LOW` = aktif = katup terbuka.
- Default pin `HIGH` saat boot = katup tertutup (fail-closed).
- **Dioda flyback** 1N4007 paralel dengan solenoid (katoda ke +12 V).
- GND adaptor 12 V **tidak** disatukan dengan GND logika kecuali relay optocoupler memerlukannya; ikuti modul.

### 5.7 Topologi rangkaian aktual (2 Des 2026)

Urutan perakitan yang dipakai pemilik alat. Expansion board menyediakan 5 V/GND
dan pin GPIO; breadboard menjadi titik sambung.

| Dari | Ke | Keterangan |
|---|---|---|
| Expansion `5V`/`GND` | Breadboard `+`/`−` | rel daya |
| Breadboard `+`/`−` | ADS1115 `VDD`/`GND` | **VDD 5 V**, tanpa level shifter |
| Breadboard `D22`/`D21` | ADS1115 `SCL`/`SDA` | langsung ke GPIO22/21 |
| Modul pH `V+`/`G`/`PO` | Breadboard `+`/`−` / ADS `A2` | PO langsung, tanpa pembagi |
| MQ-3 `VCC`/`GND`/`AO` | Breadboard `+`/`−` / ADS `A3` | AO langsung, tanpa pembagi |
| DHT22 `+`/`−`/`OUT` | Expansion `+`/`−`/`D15` | pull-up 10 kΩ |
| DS18B20 `merah`/`hitam`/`kuning` | Breadboard `+`/`−` / Expansion `D16` | pull-up 4,7 kΩ **sudah dipasang** |
| Relay `VCC`/`GND`/`IN1`/`COM` | Breadboard `+`/`−`/`D17`/`+` | low-trigger |
| Kipas `merah`/`hitam` | Relay `NO` / Breadboard `−` | beban 12 V |

> **Beban yang dikendalikan adalah kipas, bukan solenoid.** Firmware dan
> dokumentasi memakai istilah "katup", tetapi aktuator lapangan saat ini kipas
> DC. Logika fail-closed tetap sama: relay `HIGH` saat boot = kipas mati.

Dua hal yang tidak tertutup oleh tabel ini dan harus diselesaikan sebelum alat
dipakai lama: (a) VDD 5 V tanpa shifter (§4), (b) dioda flyback pada beban
induktif — kipas DC juga induktif walau lebih ringan daripada solenoid.

---

## 6. Kalibrasi pH

### 6.1 Kenapa 2 titik

Modul pH tidak linear sempurna dan offset-nya bergeser setelah wiring berubah. Dua titik buffer mengoreksi slope dan offset sekaligus.

Rumus:

```
pH = pH1 + (V1 - V) * (pH2 - pH1) / (V1 - V2)
```

### 6.2 Persiapan

1. Pastikan ADS1115 terpasang dan gain `GAIN_TWOTHIRDS` (lihat §4 soal shifter).
2. Nyalakan alat, sambungkan Serial Monitor 115200.
3. Siapkan air suling (atau air mineral), buffer 4,01, buffer 6,86, dan tisu lembut.
4. Jangan menuang buffer bekas kembali ke botol.

### 6.3 Prosedur dua titik (paling akurat)

1. Bilas probe dengan air suling, keringkan dengan tisu.
2. Celupkan probe ke buffer **4,01**. Aduk perlahan, tunggu 30–60 detik.
3. Catat tegangan A2 saat stabil → **V1**. Nilai pH1 = 4,01.
4. Bilas probe, keringkan.
5. Celupkan ke buffer **6,86**. Tunggu 30–60 detik.
6. Catat tegangan A2 → **V2**. Nilai pH2 = 6,86.
7. Masukkan V1/V2 ke panel pengaturan (atau `config.h` pada M1).
8. Uji dengan buffer pH 7 (opsional): harus terbaca 7,00 ± 0,1.

Contoh (nilai tipikal, **ganti dengan hasil ukur**):

| Buffer | pH | Tegangan |
|---|---|---|
| 4,01 | 4,01 | 3,04 V |
| 6,86 | 6,86 | 2,53 V |
| 7,00 | 7,00 | 2,50 V |

### 6.3a Prosedur satu titik + slope asumsi (dipakai 2 Des 2026)

Dipakai bila hanya buffer pH 7 yang tersedia. Titik 1 adalah hasil ukur nyata;
titik 2 **bukan** hasil ukur, melainkan diturunkan dari slope asumsi supaya
kontrak dua titik tetap terpenuhi.

| Langkah | Nilai |
|---|---|
| Celup probe di buffer pH 7, tunggu stabil, catat A2 | `V1 = 2,500 V`, `pH1 = 7,00` |
| Pilih slope asumsi (titik tengah 0,15–0,22) | `0,179 V/pH` |
| Titik 2 turunan: `V1 + slope × 1 pH` | `V2 = 2,679 V`, `pH2 = 6,00` |

Kirim lewat drawer pengaturan (centang **Satu titik (buffer pH 7)**) atau:

```json
{"calibration":{"ph":{"v1":2.5,"ph1":7.0,"v2":2.679,"ph2":6.0}}}
```

**Batasan:** akurasi absolut hanya sebaik asumsi slope. Error 0,01 V/pH pada
kemiringan sudah menggeser pembacaan sekitar 0,25 pH di ujung bawah rentang
fermentasi. Titik 2 turunan jangan dilaporkan sebagai buffer 6,00. Catatan
keputusan ada di `CONVENTIONS.md` §10.

### 6.4 Setelah kalibrasi

- Simpan probe di larutan KCl 3 M, jangan biarkan kering.
- Kalibrasi ulang setiap kali wiring/gain ADS berubah, atau tiap 2–4 minggu.
- Jika slope di luar 0,15–0,22 V/pH, curigai probe kotor/rusak.
- Setelah buffer 4,01 & 6,86 tersedia, **ganti** kalibrasi satu titik dengan dua
  titik asli; titik turunan tidak perlu dipertahankan.

### 6.5 Gejala & arti

| Gejala | Arti |
|---|---|
| pH 4,0 terbaca ~6,78 | Konstanta lama `3,00 V` @ pH 7 masih dipakai |
| Tegangan tidak berubah saat probe dicelup | Probe/BNC/AOUT bermasalah |
| Tegangan > 3,5 V atau < 0,1 V | Di luar rentang valid → firmware kirim `null` |

**Hasil pengukuran 27 Nov 2026 (unit ini):** A2 = **2,6634 V** (mean 34 sampel, stdev 0,0039 V) saat probe di cell diam, **bukan** buffer. Stabilitas sangat baik. Dengan konstanta lama `3,00 V` @ pH 7, nilai ini terbaca **pH 8,87** — membuktikan bias +2,78 yang disebut PRD §13.8#7. Kalibrasi 2 titik dengan buffer 4,01 dan 6,86 **wajib** sebelum nilai pH dipakai. Selisih 0,16 V dari target 2,50 V juga perlu diperiksa (offset modul atau wiring).

---

## 7. Kalibrasi MQ-3 (R0)

### 7.1 Dasar

```
Rs = ((Vcc - Vout) / Vout) * RL
ratio = Rs / R0
ethanol_mg_l = a * pow(ratio, b)
```

- `a = 0.4`, `b = -1.43` (kurva datasheet modul; verifikasi bila perlu).
- `RL` modul unit ini **1,0 kΩ** (terukur multimeter 2 Des 2026). Nilai ini
  **bukan** default 10 kΩ — jangan menyalin angka dari modul lain.
- `R0` adalah resistansi sensor di udara referensi, bukan angka placeholder.

### 7.2 Burn-in

1. Beri 5 V ke VCC dan GND, biarkan heater menyala **24–48 jam** di udara bersih.
2. Jangan kalibrasi sebelum burn-in selesai; pembacaan akan drift.
3. Pantau arus heater ±150 mA.

### 7.3 Prosedur R0

1. Setelah burn-in, letakkan sensor di udara bersih (bebas alkohol/asap).
2. Catat `Vout` rata-rata (minimal 30 sampel).
3. Hitung `Rs` dengan `RL` modul Anda.
4. Tentukan `R0` sesuai definisi datasheet pada konsentrasi referensi. Untuk tugas ini, gunakan `R0 = Rs` di udara bersih dan **tandai sebagai estimasi**.
5. Isi `r0_kohm` di panel pengaturan.

### 7.4 Tanda masalah

| Gejala | Kemungkinan |
|---|---|
| `Vout` ≈ 0,016 V | Belum burn-in, heater mati, atau AOUT tidak terhubung |
| `Vout` selalu ≈ Vcc | Sensor jenuh / short |
| Nilai alkohol liar | `R0`/`RL` salah atau sensor tidak selektif |

**Hasil pengukuran 27 Nov 2026 (unit ini):** pembacaan pertama `Vout` = **0,0244 V** (mean 34 sampel, stdev 0,0012 V) — di bawah ambang valid 0,05 V, masuk kategori gejala pertama.

**Pemulihan (27 Nov 2026, malam).** Penyebabnya **port/konektor longgar**, bukan sensor mati. Setelah dirapikan dan heater menyala lebih lama:

| Statistik (38 sampel @10 s) | Nilai |
|---|---|
| `Vout` median | **0,2590 V** |
| stdev | 0,0010 V (0,4%) |
| drift | −0,0085 V/jam |
| `RL` modul (multimeter, 2 Des 2026) | **1,0 kΩ** |
| `Rs` | **18,31 kΩ** |
| `R0` dipakai (estimasi udara bersih) | **18,31 kΩ** |

`R0` dikirim sebagai config (`r0_kohm: 18.31`, `rl_kohm: 1.0`,
`status: estimated_air_clean`) dan tersimpan di NVS. `ethanol_mg_l` di udara
bersih = **0,41 mg/L** (teoretis 0,40), `sensor_ok.mq3 = true`, fallback purge
berhenti otomatis.

> **Koreksi 2 Des 2026.** Angka `183,1 kΩ` yang dipakai sejak 27 Nov berasal
> dari asumsi `RL = 10 kΩ`. Setelah `RL` diukur langsung (1,0 kΩ), `Rs` dan
> `R0` harus dibagi sepuluh. **Estimasi alkohol dan semua ambang tegangan tidak
> berubah**, karena `RL` muncul di `Rs` dan `R0` sekaligus sehingga saling
> menghapus pada `ratio = Rs/R0`. Yang berubah hanya skala `Rs`.

Ambang hasil kalibrasi ini:

| Ambang | `mq3_v` minimum |
|---|---|
| tutup 0,6 mg/L | 0,338 V |
| buka 1,0 mg/L | **0,470 V** |
| badge tinggi 2,0 mg/L | 0,720 V |

MQ-3 **tidak selektif**: alkohol, aseton, LPG, asap, dan kelembaban ikut memengaruhi. Dashboard wajib memberi label **estimasi**.

### 7.5 Uji uap alkohol (verifikasi ambang nyata)

Tujuan: membuktikan katup benar-benar membuka saat alkohol naik dan menutup
saat turun — satu-satunya bagian M1.5 yang tidak bisa dibuktikan dengan injeksi
`SIM`.

**Alat:** alkohol 70% (isopropil/etanol), kapas kecil, kain/tisu, stopwatch,
serial monitor (`python3 tools/serial-monitor.py 300`) + subscriber
`kopi/v1/fermenter-01/event`.

**Prasyarat:** `r0_kohm` terisi, `sensor_ok.mq3 = true`, katup **tertutup**,
mode **AUTO**, dan `STATUS` menunjukkan `etOH ≈ 0,4 mg/L`.

**Prosedur:**

1. Catat baseline `mq3_v` selama 60 s (harus ≈ 0,26 V).
2. Basahi kain dengan alkohol, letakkan di **kapas** — jangan meneteskan cairan
   langsung ke sensor (heater panas bisa memercik/menyala).
3. Dekatkan kapas ke lubang sensor, jarak **5–10 cm**. Jangan menyentuh PCB.
4. Amati serial:
   - `mq3_v` harus naik melewati **0,338 V** (sinyal) lalu **0,470 V** (buka).
   - Setelah 3 agregat (≈30 s) melewati 0,470 V → event
     `valve.changed` `closed → open`, `reason: above_open_threshold`.
5. Jauhkan kapas. `mq3_v` harus turun di bawah **0,338 V**.
6. Setelah 3 agregat (≈30 s) di bawah 0,338 V → event `open → closed`,
   `reason: below_close_threshold`.
7. Jika katup tetap terbuka → `max_open_s` 120 s akan memaksa tutup
   (`reason: max_open_reached`). Itu **bukan** kegagalan, tetapi tanda ambang
   terlalu rendah atau sensor kurang sensitif.

**Yang dicatat:** waktu naik/turun `mq3_v`, nilai puncak, waktu tiap transisi,
dan apakah ada osilasi (target ≤ 2 transisi/menit).

**Hasil uji 28 Nov 2026 (unit ini) — LULUS:**

| Fase | `mq3_v` | `ethanol_mg_l` | Keputusan |
|---|---|---|---|
| baseline (udara bersih) | 0,234 V | 0,34 | closed |
| uap didekatkan | **0,815 V** | 2,46 | closed (konfirmasi 1) |
| masih uap | 0,708 V | 1,94 | closed (konfirmasi 3) |
| **transisi 16:17:15** | 0,519 V | 1,17 | **open** `above_open_threshold` |
| uap dijauhkan | 0,297 V | 0,49 | open |
| **transisi 16:17:55** | 0,288 V | 0,47 | **closed** `below_close_threshold` |

Durasi terbuka **40 detik**, ditutup oleh ambang (bukan `max_open_s`), hanya
**2 transisi** — memenuhi AC "tidak ada osilasi > 2×/menit".

Puncak 0,815 V adalah **3,5× baseline**: sensitivitas MQ-3 pada unit ini jauh
lebih baik dari yang diduga saat nilainya 0,024 V. Kegagalan awal murni
**konektor longgar**, bukan sensor lemah.

**Kalibrasi ulang R0:** bila `Vout` udara bersih bergeser > 20% dari 0,259 V,
hitung ulang `R0` dan kirim ulang lewat config MQTT (jangan hardcode).

**Bahaya:** jauhkan dari api; alkohol mudah terbakar. Lakukan di ruang
berventilasi. Jangan meneteskan alkohol ke solenoid/relay.

---

## 8. Keselamatan

| Risiko | Mitigasi |
|---|---|
| Gas menumpuk | Relief valve mekanis + `max_open_s` 120 detik |
| Katup macet terbuka | Fail-closed saat boot/error; uji 100 siklus |
| Solenoid rusak | Dioda flyback; jangan lepas saat menyala |
| Pin ESP32 rusak | Level shifter I2C; input analog ≤ VDD + 0,3 V. **Rangkaian 2 Des 2026 belum memakai shifter** — lihat §4 |
| Brownout saat relay aktif | Catu 5 V ≥ 2 A + kapasitor 1000 µF |
| Korsleting 12 V | Sekring 1 A pada jalur solenoid |
| Probe pH kering | Simpan di KCl; probe kering jadi lambat/rusak |

Saat pengujian katup, arahkan outlet gas ke area berventilasi dan jauhkan dari api.

---

## 9. Checklist sebelum alat dinyalakan

- [ ] GND ESP32, ADS, sensor, dan catu 5 V tersambung common
- [ ] **Level shifter terpasang bila ADS VDD 5 V** — pada rangkaian 2 Des 2026
      **BELUM**, jadi pin GPIO21/22 berisiko; selesaikan §4 lebih dulu
- [ ] ADS1115 terdeteksi di `0x48`
- [ ] Pull-up DHT22 10 kΩ dan DS18B20 4,7 kΩ terpasang
- [ ] Dioda flyback solenoid terpasang dengan polaritas benar
- [ ] Relay default HIGH (katup tertutup) saat ESP32 boot
- [ ] Tidak ada pin 5 V yang menempel ke GPIO ESP32
- [ ] Probe pH di KCl, bukan kering
- [ ] MQ-3 sudah burn-in ≥ 24 jam

---

## 10. Referensi

- Datasheet ADS1115 (Texas Instruments)
- Datasheet MQ-3 (Hanwei)
- Datasheet DHT22 / AM2302
- Datasheet DS18B20 (Maxim)
- [`docs/PRD.md`](PRD.md) §10 (konversi & ambang), §13 (spesifikasi firmware)
