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
 * `r0_kohm` memakai **183,1 kΩ**, nilai nyata yang terukur setelah burn-in dan
 * sudah dipakai alat sejak config v33 (diverifikasi lewat `CFG` 28 Nov 2026).
 * Sengaja BUKAN `null`: `null` berarti otomasi alkohol nonaktif, sedangkan pada
 * alat ini otomasi aktif. Jangan diisi 0 — 0 bukan "belum dikalibrasi".
 *
 * Kalibrasi pH masih memakai angka contoh PRD (3,04 V & 2,53 V) karena probe
 * belum dikalibrasi dengan buffer asli; ganti lewat panel pengaturan (M3).
 */
export const DEFAULT_CONFIG: DeviceConfigPayload = {
  schema: 1,
  version: 1,
  publish_interval_s: 10,
  heartbeat_s: 30,
  hardware: {
    ads1115_vdd: 5.0,
    ads1115_gain: 'TWOTHIRDS',
    i2c_level_shifter: true,
    ph_divider_ratio: 1.0,
    mq3_divider_ratio: 1.0,
  },
  calibration: {
    ph: {
      v1: 3.04,
      ph1: 4.01,
      v2: 2.53,
      ph2: 6.86,
      calibrated_at: null,
    },
    mq3: {
      // 183,1 kΩ = Rs udara bersih terukur setelah burn-in (HARDWARE §7.3),
      // ditandai estimasi. BUKAN null: null berarti otomasi alkohol nonaktif,
      // dan alat nyata sudah memakai nilai ini sejak config v33.
      r0_kohm: 183.1,
      rl_kohm: 10.0,
      vcc: 5.0,
      a: 0.4,
      b: -1.43,
      calibrated_at: 1795793346,
      status: 'estimated_air_clean',
    },
  },
  thresholds: {
    suhu_must_min: 18,
    suhu_must_max: 30,
    suhu_udara_min: 18,
    suhu_udara_max: 32,
    kelembaban_min: 60,
    kelembaban_max: 90,
    ph_min: 3.8,
    ph_max: 5.5,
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
