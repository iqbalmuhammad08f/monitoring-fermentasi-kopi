/**
 * Config default perangkat (PRD §10.2 + bentuk payload PRD §12.4).
 *
 * Bentuk objek ini adalah kontrak yang dikirim ke topik `.../config` dan
 * dikembalikan `GET /api/config`. Firmware menerima config PARSIAL: hanya blok
 * yang dikirim yang menimpa nilai lama (merge semantik), jadi backend selalu
 * menyimpan objek penuh dan mengirim objek penuh + `version`.
 */

export interface PhCalibration {
  v1: number | null;
  ph1: number | null;
  v2: number | null;
  ph2: number | null;
  /**
   * Epoch detik UTC (integer), BUKAN string ISO.
   *
   * Firmware v1.1 mem-parse field ini dengan
   * `v["calibrated_at"].is<int64_t>()`; string ISO akan diabaikan dan
   * disimpan sebagai null, sehingga jejak waktu kalibrasi hilang. PRD §12.4
   * mencontohkan ISO-8601, jadi perilaku firmware ini dicatat sebagai
   * penyimpangan kontrak di CONVENTIONS §10.
   */
  calibrated_at: number | null;
}

export interface Mq3Calibration {
  r0_kohm: number | null;
  rl_kohm: number;
  vcc: number;
  a: number;
  b: number;
  /** Epoch detik UTC (integer). Lihat catatan di `PhCalibration`. */
  calibrated_at: number | null;
  status: string;
}

export interface Thresholds {
  suhu_must_min: number;
  suhu_must_max: number;
  suhu_udara_min: number;
  suhu_udara_max: number;
  kelembaban_min: number;
  kelembaban_max: number;
  ph_min: number;
  ph_max: number;
  ethanol_high: number;
}

export interface FallbackPurge {
  enabled: boolean;
  interval_s: number;
  duration_s: number;
}

export interface ValveConfig {
  mode: 'auto' | 'manual';
  open_threshold: number;
  close_threshold: number;
  open_confirm_samples: number;
  close_confirm_samples: number;
  max_open_s: number;
  min_closed_s: number;
  manual_override_max_min: number;
  fallback_purge: FallbackPurge;
}

export interface HardwareConfig {
  ads1115_vdd: number;
  ads1115_gain: string;
  i2c_level_shifter: boolean;
  ph_divider_ratio: number;
  mq3_divider_ratio: number;
}

export interface DeviceConfigPayload {
  schema: number;
  version: number;
  publish_interval_s: number;
  heartbeat_s: number;
  hardware: HardwareConfig;
  calibration: {
    ph: PhCalibration;
    mq3: Mq3Calibration;
  };
  thresholds: Thresholds;
  valve: ValveConfig;
}

/**
 * Nilai awal demo.
 *
 * `rl_kohm` = **1,0 kΩ** dan `r0_kohm` = **18,31 kΩ**: hasil ukur ulang
 * resistor modul MQ-3 pada 2 Des 2026 (multimeter, daya lepas) dan `Rs` udara
 * bersih yang dihitung ulang dengan RL tersebut. Sebelumnya dipakai asumsi
 * RL 10 kΩ yang membuat R0 terbaca 183,1 kΩ — sepuluh kali terlalu besar.
 * `ratio = Rs/R0` dan estimasi `ethanol_mg_l` **tidak berubah** karena RL
 * saling menghapus di pembilang dan penyebut; yang berubah hanya skala Rs/R0.
 *
 * Sengaja BUKAN `null`: `null` berarti otomasi alkohol nonaktif, sedangkan pada
 * alat ini otomasi aktif. Jangan diisi 0 — 0 bukan "belum dikalibrasi".
 *
 * Kalibrasi pH: titik 1 adalah hasil nyata buffer pH 7 (2,500 V). Titik 2
 * **diturunkan** dari slope asumsi 0,179 V/pH (2,500 + 0,179 = 2,679 V untuk
 * pH 6,00) karena buffer 4,01/6,86 belum tersedia. Slope asumsi ini harus
 * dicatat sebagai batasan akurasi (CONVENTIONS §10, 2 Des 2026).
 */
export const DEFAULT_CONFIG: DeviceConfigPayload = {
  schema: 1,
  version: 1,
  publish_interval_s: 10,
  heartbeat_s: 30,
  hardware: {
    ads1115_vdd: 5.0,
    ads1115_gain: 'TWOTHIRDS',
    // Rangkaian aktual memakai ADS1115 VDD 5 V TANPA level shifter (2 Des
    // 2026). Lihat peringatan risiko di docs/HARDWARE.md §4.
    i2c_level_shifter: false,
    ph_divider_ratio: 1.0,
    mq3_divider_ratio: 1.0,
  },
  calibration: {
    ph: {
      v1: 2.5,
      ph1: 7.0,
      v2: 2.679,
      ph2: 6.0,
      calibrated_at: null,
    },
    mq3: {
      // Rs udara bersih terukur 18,31 kΩ dengan RL 1,0 kΩ (HARDWARE §7.3),
      // ditandai estimasi. BUKAN null: null berarti otomasi alkohol nonaktif.
      r0_kohm: 18.31,
      rl_kohm: 1.0,
      vcc: 5.0,
      a: 0.4,
      b: -1.43,
      calibrated_at: 1795793346,
      status: 'estimated_air_clean',
    },
  },
  thresholds: {
    // Suhu must 24/30: irisan [2] (proses 20-30 °C, kritis > 30 °C) dan [3]
    // (terkontrol 24-32 °C). pH 3,9/5,4: rentang lendir teramati, awal
    // 5,29-5,41 dan akhir 3,90-4,50 [1]. Detail: docs/PRD.md §10.2.
    suhu_must_min: 24,
    suhu_must_max: 30,
    suhu_udara_min: 18,
    suhu_udara_max: 32,
    kelembaban_min: 60,
    kelembaban_max: 90,
    ph_min: 3.9,
    ph_max: 5.4,
    ethanol_high: 2.0,
  },
  valve: {
    mode: 'auto',
    open_threshold: 1.0,
    close_threshold: 0.6,
    open_confirm_samples: 3,
    close_confirm_samples: 3,
    max_open_s: 120,
    min_closed_s: 60,
    manual_override_max_min: 60,
    fallback_purge: {
      enabled: true,
      interval_s: 600,
      duration_s: 30,
    },
  },
};

export function createDefaultConfig(version = 1): DeviceConfigPayload {
  return { ...structuredClone(DEFAULT_CONFIG), version };
}
