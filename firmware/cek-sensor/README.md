# CEK SENSOR — alat uji & kalibrasi lapangan

Sketch mandiri untuk memeriksa wiring dan mengkalibrasi sensor di alat nyata.
Berbeda dari [`firmware/diagnostik/`](../diagnostik/) yang dipakai untuk
worksheet M0.4, sketch ini dipakai berulang saat alat sudah dirakit:

- membaca ADS1115 A0–A3, pH, MQ-3, DHT22, DS18B20, dan relay;
- menangkap kalibrasi pH (`CAL1`/`CAL2`, atau `PH1`/`PH2` untuk mode satu
  titik + slope asumsi) dan MQ-3 `R0`;
- mencetak statistik beberapa sampel (`TEST`) untuk melihat stabilitas;
- menghasilkan JSON siap kirim ke `PUT /api/config` dan snippet `config.h`.

Sketch ini **tidak** memakai WiFi/MQTT, **tidak** menulis NVS, dan tidak
mengubah firmware produksi. Kalibrasi yang dilakukan lewat serial hilang saat
reboot; simpan hasilnya dengan menempelkan output `REPORT` ke `config.h` atau
mengirim JSON-nya sebagai config.

## Build & upload

```bash
cd firmware/cek-sensor
cp config.h.example config.h   # opsional; tanpa config.h dipakai default PRD
arduino-cli compile --profile esp32 .
arduino-cli upload  --profile esp32 -p /dev/ttyUSB0 .
python3 ../../tools/serial-monitor.py 60
```

`config.h` sudah masuk `.gitignore` (`firmware/**/config.h`). Jangan commit.

## Pin & konfigurasi

Semua nilai ada di `config.h.example`:

| Kelompok | Default |
|---|---|
| Pin | DHT22=15, DS18B20=16, relay=17, SDA=21, SCL=22 |
| ADS1115 | alamat `0x48`, gain `TWOTHIRDS` (±6,144 V) |
| Kanal | A0/A1 aux, A2 pH, A3 MQ-3 |
| Sampling | 2000 ms, median 5 sampel |
| Pembagi | `PH_DIVIDER_RATIO` / `MQ3_DIVIDER_RATIO` = 1.0 |
| pH | `PH_CAL_V1`/`PH_CAL_PH1` dan `PH_CAL_V2`/`PH_CAL_PH2` |
| MQ-3 | `MQ3_RL_KOHM` (**1,0 kΩ** unit ini), `MQ3_R0_KOHM` (18,31 kΩ), `MQ3_VCC`, `MQ3_A`, `MQ3_B` |
| Relay | aktif LOW (`VALVE_ACTIVE_LOW 1`) |

## Perintah serial

| Perintah | Fungsi |
|---|---|
| `HELP` / `?` | Daftar perintah |
| `STATUS` | Ringkasan pembacaan terakhir |
| `REPORT` | Ringkasan + JSON config + snippet `config.h` |
| `GAIN 23\|1` | Gain `TWOTHIRDS` (±6,144 V) / `ONE` (±4,096 V) |
| `CAL1 <pH>` | Tangkap A2 sekarang sebagai titik 1 (memulai sesi baru) |
| `CAL2 <pH>` | Tangkap A2 sekarang sebagai titik 2 |
| `PH1 <volt> <pH>` | Isi titik 1 manual (titik 2 tidak dihapus) |
| `PH2 <volt> <pH>` | Isi titik 2 manual |
| `R0 <kohm>` / `RL <kohm>` | Set nilai MQ-3 |
| `VALVE ON\|OFF` | Uji relay (LOW = katup terbuka) |
| `TEST [n]` | Ambil `n` sampel (default 10) + mean/stdev/min/max |
| `I2C` | Scan bus I2C; ADS1115 harus muncul di `0x48` |
| `RESET` | Kembali ke nilai `config.h`/default |

## Alur kalibrasi pH

**Dua titik (paling akurat):**

1. Bilas probe, celup ke buffer **4,01**, tunggu 30–60 detik.
2. Ketik `CAL1 4.01`.
3. Bilas, celup ke buffer **6,86**, tunggu stabil.
4. Ketik `CAL2 6.86`.
5. Periksa slope: target **0,15–0,22 V/pH**. Di luar itu sketch memberi
   peringatan, tetapi tetap menerima kalibrasi.
6. Ketik `REPORT`, ganti nilai `#define PH_CAL_*` di `config.h`.

**Satu titik + slope asumsi (dipakai unit ini, 2 Des 2026):**

Sketch ini tetap menuntut dua titik agar `REPORT` menghasilkan JSON yang valid.
Isi titik kedua secara manual dengan nilai turunan:

1. Celup probe ke buffer **pH 7**, tunggu stabil, baca A2 (unit ini 2,500 V).
2. Ketik `PH1 2.500 7.00`.
3. Hitung titik 2: `V2 = V1 + 0,179 × 1,00 = 2,679 V`, `pH2 = 6,00`.
4. Ketik `PH2 2.679 6.00`.
5. `REPORT` akan mencetak slope 0,179 V/pH. Titik 2 **bukan** hasil ukur —
   catat batasan ini saat melaporkan akurasi.

Kalibrasi ditolak bila hanya satu titik, `|V1−V2| < 0,05 V`, `|V1−V2| > 3,0 V`,
atau pH kedua titik sama.

## Alur kalibrasi MQ-3

1. Pastikan heater sudah burn-in ≥ 24 jam.
2. Letakkan sensor di udara bersih, tunggu stabil.
3. Pastikan `RL` sesuai modul — unit ini **1,0 kΩ** (bukan 10 kΩ).
4. Catat `Rs` dari output serial (unit ini ±18,3 kΩ).
5. Ketik `R0 <nilai Rs>`.
6. Ketik `REPORT`, ganti nilai `#define MQ3_R0_KOHM` di `config.h`.

Bila `Vout` masih ≤ 0,05 V, sketch memberi peringatan bahwa otomasi alkohol
belum aman. Selama `R0` 0, nilai etanol ditampilkan `null`.

## Contoh `REPORT`

```text
--- CFG_PATCH (PUT /api/config) ---
{"hardware":{"ads1115_gain":"TWOTHIRDS","ph_divider_ratio":1.0000,"mq3_divider_ratio":1.0000},"calibration":{"ph":{"v1":2.5000,"ph1":7.00,"v2":2.6790,"ph2":6.00},"mq3":{"r0_kohm":18.3100,"rl_kohm":1.0000,"vcc":5.0000,"a":0.4000,"b":-1.4300}}}

--- config.h ---
#define PH_CAL_V1 2.5000f
#define PH_CAL_PH1 7.00f
#define PH_CAL_V2 2.6790f
#define PH_CAL_PH2 6.00f
#define MQ3_R0_KOHM 18.3100f
#define MQ3_RL_KOHM 1.0000f
...
```

JSON sengaja parsial (tanpa `version`/`schema`) agar cocok dengan semantik
merge firmware dan DTO `PUT /api/config`.

## Catatan

- `dht22.cpp`/`dht22.h` adalah salinan dari firmware produksi. Bila driver di
  `firmware/monitoring-kopi/` berubah, salin juga ke folder ini.
- Driver ini mengukur lebar LOW **dan** HIGH lalu membandingkannya (bukan
  ambang absolut). Di produksi interrupt dikunci hanya selama frame 40 bit
  (<=12 ms) karena task sensor berbagi core 0 dengan WiFi/TLS/MQTT; tanpa itu
  ~50% frame gagal checksum. Di sketch ini penguncian tidak berpengaruh.
- Relay diset `HIGH` sebelum `pinMode` agar fail-closed saat boot.
- `TEST` berjalan non-blocking; selama tes, output periodik diganti progres
  `[TEST] sampel n/N`.
