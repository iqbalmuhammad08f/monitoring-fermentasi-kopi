/**
 * Validasi tegangan MENTAH MQ-3 (`raw.mq3_v`) untuk panel pengaturan.
 *
 * Sumber kebenaran kontrak: PRD §10.1 — MQ-3 valid bila
 * `0,05 V < V < Vcc`. Firmware sudah menerapkan aturan ini
 * (`sensors.cpp`: `MQ3_V_MIN`), tetapi drawer hanya menampilkan angka.
 * Akibatnya pengguna melihat `-0,038 V` tanpa tahu artinya dan menduga
 * masalahnya kalibrasi `RL`.
 *
 * `RL` TIDAK pernah membuat tegangan negatif: rangkaiannya pembagi pasif
 * `Vout = Vcc × RL / (Rs + RL)` sehingga hasilnya selalu ≥ 0. Nilai negatif
 * berarti ADS1115 melihat pin sedikit di bawah GND-nya sendiri — biasanya
 * beda potensial ground (heater MQ-3 ±150 mA) atau jalur 5 V yang drop.
 * Karena itu teks bantuan mengarah ke GND/wiring, bukan ke R0/RL.
 *
 * `sensor_ok` firmware tidak disimpan di tabel `readings`, jadi status ini
 * diturunkan dari tegangan yang memang tersedia di dashboard.
 */

export type Mq3Level = 'ok' | 'warn' | 'danger'

export interface Mq3VoltageState {
  level: Mq3Level
  /** Label pendek untuk baris "A3 live". */
  label: string
  /** Penjelasan satu baris; null saat tegangan sehat. */
  hint: string | null
}

/** Ambang minimum firmware (`MQ3_V_MIN` di sensors.cpp / PRD §10.1). */
export const MQ3_V_MIN = 0.05
/** Vcc default modul bila config belum termuat. */
export const MQ3_VCC_DEFAULT = 5

export function mq3VoltageState(
  volts: number | null,
  vcc: number | null = MQ3_VCC_DEFAULT,
): Mq3VoltageState {
  if (volts === null || !Number.isFinite(volts)) {
    return {
      level: 'warn',
      label: 'tidak terbaca',
      hint: 'Belum ada nilai MQ-3 pada sampel terakhir. Cek ADS1115 dan kabel A3.',
    }
  }

  if (volts <= 0) {
    return {
      level: 'danger',
      label: 'negatif',
      hint: 'Pin A3 di bawah GND ADS. Ukur AO vs GND modul lalu AO vs GND ADS; beda hasil = offset ground. RL bukan penyebabnya.',
    }
  }

  if (volts <= MQ3_V_MIN) {
    return {
      level: 'danger',
      label: 'di bawah ambang',
      hint: 'Di bawah 0,05 V. Periksa 5 V ke heater MQ-3, sambungan AOUT, dan lama burn-in.',
    }
  }

  const limit = vcc ?? MQ3_VCC_DEFAULT
  if (volts >= limit) {
    return {
      level: 'danger',
      label: 'saturasi',
      hint: 'Tegangan mendekati/melewati Vcc. Periksa short atau pembagi yang salah.',
    }
  }

  // Baseline bersih unit ini ≈ 0,26 V dengan RL 1,0 kΩ. Di bawah 0,15 V
  // sinyal masih valid tetapi sangat dekat ke ambang — beri peringatan dini.
  if (volts < 0.15) {
    return {
      level: 'warn',
      label: 'margin tipis',
      hint: 'Masih valid, tetapi dekat ambang 0,05 V. Cek kontak GND/heater sebelum kalibrasi ulang.',
    }
  }

  return { level: 'ok', label: 'valid', hint: null }
}
