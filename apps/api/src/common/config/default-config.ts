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
  calibrated_at: string | null;
}

export interface Mq3Calibration {
  r0_kohm: number | null;
  rl_kohm: number;
  vcc: number;
  a: number;
  b: number;
  calibrated_at: string | null;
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
 * Nilai awal demo. `r0_kohm` sengaja `null`: MQ-3 belum dikalibrasi resmi, dan
 * `null` berarti otomasi alkohol nonaktif (fallback purge tetap jalan).
 * Jangan diisi 0 — 0 bukan "belum dikalibrasi".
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
      r0_kohm: null,
      rl_kohm: 10.0,
      vcc: 5.0,
      a: 0.4,
      b: -1.43,
      calibrated_at: null,
      status: 'pending_burn_in',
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
