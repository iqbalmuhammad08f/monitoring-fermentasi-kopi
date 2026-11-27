# HARDWARE-CHECK — Worksheet Verifikasi M0.4

Dokumen kerja untuk menutup task **M0.4 Hardware check** di [`docs/TASKS.md`](TASKS.md). Isi kolom **Hasil** dengan angka riil dari multimeter, bukan asumsi.

Acuan nilai target: [`docs/HARDWARE.md`](HARDWARE.md) §4–§7 dan [`docs/PRD.md`](PRD.md) §10.

> **Peringatan.** Lakukan pengukuran sebelum katup dihubungkan ke gas buang. Cabut adaptor 12 V saat mengukur jalur logika.

**Tanggal pengukuran:** ______
**Diukur oleh:** ______
**Board (MAC):** `38:3E:51:D3:78:F8` (ESP32-D0WD-V3 rev 3.1)

---

## 1. Tabel verifikasi

| # | Item (TASKS M0.4) | Cara ukur / cek | Target | Hasil | Lulus? | Catatan |
|---|---|---|---|---|---|---|
| 1 | Merk/tipe modul ADS1115 | Baca silkscreen modul | Tercatat | | ☐ | Ada regulator/level shifter onboard? |
| 2 | Merk/tipe modul pH | Baca silkscreen modul | Tercatat | | ☐ | Output 0–5 V? |
| 3 | Nilai `RL` MQ-3 | Baca resistor dekat AOUT / datasheet modul | 10 kΩ atau 1 kΩ | | ☐ | Menentukan rumus `Rs` |
| 4 | MQ-3 burn-in | Lama heater menyala 5 V | ≥ 24 jam | | ☐ | Jangan kalibrasi sebelum selesai |
| 5 | Tegangan A2 @ buffer pH 7 | Multimeter di A2–GND, probe di buffer pH 7 | 2,50 V ± 0,1 V | | ☐ | Tunggu 30–60 s sampai stabil |
| 6 | Tegangan A3 @ udara bersih | Multimeter di A3–GND | **> 0,05 V**, bukan 0,016 V | | ☐ | 0,016 V = belum burn-in / heater mati / AOUT lepas |
| 7 | Level shifter I2C | Ukur SDA/SCL idle di sisi ESP32 | ≤ 3,3 V | | ☐ | ADS VDD 5 V **wajib** level shifter |
| 8 | Relay default saat boot | Nyalakan ESP32, ukur IN relay | `HIGH` (katup tertutup) | | ☐ | Fail-closed |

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

## 3. Setelah semua terisi

1. Salin nilai penting ke [`docs/HARDWARE.md`](HARDWARE.md) bila berbeda dari nilai tipikal.
2. Tandai `[x]` item M0.4 di [`docs/TASKS.md`](TASKS.md).
3. Simpan foto wiring final di `docs/` (atau tautkan dari sini).
4. Baru lanjut ke M1 — firmware butuh `RL`, tipe modul, dan nilai `r0_kohm`.
