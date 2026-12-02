import type { DeviceConfigPayload } from '../../common/config/default-config';
import type { ApiErrorDetail } from '../../common/errors/api-error';

/**
 * Validasi config backend — CERMIN aturan firmware (`app-config.cpp`,
 * `configApplyJson`). Urutan dan batas angka sengaja sama supaya config yang
 * diterima backend tidak mungkin ditolak alat karena alasan yang bisa dicegah
 * lebih awal (AC M3.2: invalid ditolak backend, PRD FR-07).
 *
 * Bila firmware berubah, file ini WAJIB diperbarui bersamaan; perbedaan
 * membuat dashboard menampilkan "pending" yang berakhir "rejected".
 */

export interface ConfigValidationIssue {
  field: string;
  issue: string;
}

export interface ConfigValidationResult {
  ok: boolean;
  issues: ConfigValidationIssue[];
}

function isNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validateConfig(cfg: DeviceConfigPayload): ConfigValidationResult {
  const issues: ConfigValidationIssue[] = [];
  const add = (field: string, issue: string): void => {
    issues.push({ field, issue });
  };

  const valve = cfg.valve;
  const th = cfg.thresholds;
  const mq3 = cfg.calibration.mq3;
  const ph = cfg.calibration.ph;

  // ---------------------------------------------------------------- katup
  if (!isNum(valve.close_threshold) || valve.close_threshold <= 0) {
    add('valve.close_threshold', 'harus > 0');
  }
  if (!isNum(valve.open_threshold) || !isNum(valve.close_threshold) || valve.open_threshold <= valve.close_threshold) {
    add('valve.open_threshold', 'harus > close_threshold');
  }
  if (!isNum(valve.max_open_s) || valve.max_open_s < 10 || valve.max_open_s > 3600) {
    add('valve.max_open_s', 'harus 10..3600 detik');
  }
  if (!isNum(valve.min_closed_s) || valve.min_closed_s < 10 || valve.min_closed_s > 3600) {
    add('valve.min_closed_s', 'harus 10..3600 detik');
  }
  if (!isNum(valve.open_confirm_samples) || valve.open_confirm_samples < 1 || valve.open_confirm_samples > 60) {
    add('valve.open_confirm_samples', 'harus 1..60');
  }
  if (!isNum(valve.close_confirm_samples) || valve.close_confirm_samples < 1 || valve.close_confirm_samples > 60) {
    add('valve.close_confirm_samples', 'harus 1..60');
  }
  if (!isNum(valve.manual_override_max_min) || valve.manual_override_max_min < 1 || valve.manual_override_max_min > 1440) {
    add('valve.manual_override_max_min', 'harus 1..1440 menit');
  }
  const purge = valve.fallback_purge;
  if (!isNum(purge.interval_s) || purge.interval_s < 60 || purge.interval_s > 86400) {
    add('valve.fallback_purge.interval_s', 'harus 60..86400 detik');
  }
  if (!isNum(purge.duration_s) || purge.duration_s < 1 || purge.duration_s > purge.interval_s) {
    add('valve.fallback_purge.duration_s', 'harus 1..interval_s');
  }
  if (isNum(purge.duration_s) && isNum(valve.max_open_s) && purge.duration_s > valve.max_open_s) {
    // Katup tidak boleh terbuka > max_open_s; purge lebih lama akan dipotong
    // diam-diam, jadi ditolak (cermin firmware).
    add('valve.fallback_purge.duration_s', 'tidak boleh melebihi max_open_s');
  }

  // ------------------------------------------------------------- interval
  if (!isNum(cfg.publish_interval_s) || cfg.publish_interval_s < 2 || cfg.publish_interval_s > 3600) {
    add('publish_interval_s', 'harus 2..3600 detik');
  }
  if (!isNum(cfg.heartbeat_s) || cfg.heartbeat_s < 5 || cfg.heartbeat_s > 3600) {
    add('heartbeat_s', 'harus 5..3600 detik');
  }

  // ------------------------------------------------------------- ambang
  if (!isNum(th.suhu_must_min) || !isNum(th.suhu_must_max) || th.suhu_must_min >= th.suhu_must_max) {
    add('thresholds.suhu_must_min', 'harus < suhu_must_max');
  }
  if (!isNum(th.suhu_udara_min) || !isNum(th.suhu_udara_max) || th.suhu_udara_min >= th.suhu_udara_max) {
    add('thresholds.suhu_udara_min', 'harus < suhu_udara_max');
  }
  if (!isNum(th.kelembaban_min) || !isNum(th.kelembaban_max) || th.kelembaban_min >= th.kelembaban_max) {
    add('thresholds.kelembaban_min', 'harus < kelembaban_max');
  }
  if (!isNum(th.ph_min) || !isNum(th.ph_max) || th.ph_min >= th.ph_max) {
    add('thresholds.ph_min', 'harus < ph_max');
  }
  if (!isNum(th.ethanol_high) || th.ethanol_high <= 0) {
    add('thresholds.ethanol_high', 'harus > 0');
  }

  // ------------------------------------------------------------- MQ-3
  if (!isNum(mq3.rl_kohm) || mq3.rl_kohm <= 0) {
    add('calibration.mq3.rl_kohm', 'harus > 0');
  }
  if (!isNum(mq3.vcc) || mq3.vcc <= 0) {
    add('calibration.mq3.vcc', 'harus > 0');
  }
  if (mq3.r0_kohm !== null && (!isNum(mq3.r0_kohm) || mq3.r0_kohm <= 0)) {
    add('calibration.mq3.r0_kohm', 'harus > 0 atau null');
  }

  // ------------------------------------------------------------- pH 2 titik
  // Kalibrasi parsial (satu titik) SAH disimpan sebagai "belum terkalibrasi"
  // — sama seperti firmware. Yang ditolak hanya dua titik yang terisi tetapi
  // jaraknya tak berarti.
  const bothPoints = isNum(ph.v1) && isNum(ph.v2) && ph.v1 > 0 && ph.v2 > 0;
  if (bothPoints) {
    const dv = Math.abs(ph.v1! - ph.v2!);
    const dph = isNum(ph.ph1) && isNum(ph.ph2) ? Math.abs(ph.ph1 - ph.ph2) : null;
    if (ph.v1! < 0.1 || ph.v2! < 0.1) {
      add('calibration.ph.v1', 'kedua titik harus > 0.1 V');
    } else if (dv < 0.05 || dv > 3.0) {
      add('calibration.ph.v2', 'jarak |V1-V2| harus 0.05-3.0 V');
    }
    // Cermin firmware: label pH yang sama menghasilkan slope tak berarti
    // (mis. satu titik + slope asumsi yang titik keduanya disalin apa adanya).
    if (dph !== null && dph < 0.01) {
      add('calibration.ph.ph2', 'pH titik 1 dan 2 tidak boleh sama');
    }
  }
  const phLabels = [ph.ph1, ph.ph2].filter((v): v is number => isNum(v));
  if (phLabels.some((v) => v < 0 || v > 14)) {
    add('calibration.ph.ph1', 'pH harus 0..14');
  }

  return { ok: issues.length === 0, issues };
}

export function toDetails(issues: ConfigValidationIssue[]): ApiErrorDetail[] {
  return issues.map((i) => ({ field: i.field, issue: i.issue }));
}
