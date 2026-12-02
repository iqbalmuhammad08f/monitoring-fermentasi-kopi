// ============================================================================
//  APP-CONFIG — implementasi
// ============================================================================

#include "app-config.h"

#include <Preferences.h>
#include <math.h>

namespace {

constexpr const char* NVS_NAMESPACE = "kopi-cfg";
constexpr const char* NVS_KEY_CONFIG = "cfg";
constexpr size_t CONFIG_JSON_MAX = 1536;  // hasil normalisasi, jauh di bawah batas NVS

Preferences g_prefs;
RuntimeConfig g_config;
portMUX_TYPE g_configMux = portMUX_INITIALIZER_UNLOCKED;
bool g_nvsReady = false;

// ---------------------------------------------------------------- util validasi
bool finiteIn(float value, float lo, float hi) {
  return isfinite(value) && value >= lo && value <= hi;
}

bool phCalibrationUsable(const PhCalibration& cal) {
  if (!isfinite(cal.v1) || !isfinite(cal.v2)) return false;
  // Kedua titik WAJIB terisi. Tanpa cek ini, v2=0 (belum diisi) menghasilkan
  // |V1-V2| ~2.9 V yang lolos rentang dan dianggap kalibrasi valid.
  if (cal.v1 < 0.1f || cal.v2 < 0.1f) return false;
  if (!isfinite(cal.ph1) || cal.ph1 < 0.0f || cal.ph1 > 14.0f) return false;
  if (!isfinite(cal.ph2) || cal.ph2 < 0.0f || cal.ph2 > 14.0f) return false;
  const float dv = fabsf(cal.v1 - cal.v2);
  const float dph = fabsf(cal.ph1 - cal.ph2);
  // Dua titik yang nyaris sama (tegangan ATAU label pH) menghasilkan slope tak
  // berarti (HARDWARE-CHECK §3.3).
  if (dv < 0.05f || dv > 3.0f) return false;
  return dph >= 0.01f;
}

// ---------------------------------------------------------------- JSON <-> struct
void readPhCalibration(JsonVariantConst v, PhCalibration* out) {
  if (!v.is<JsonObjectConst>()) {
    // Kalibrasi dihapus => kembali "belum terkalibrasi".
    out->valid = false;
    out->v1 = out->v2 = 0.0f;
    out->calibratedAtEpoch = 0;
    return;
  }
  // Titik yang TIDAK dikirim harus dikosongkan. Mewariskan v2 lama saat hanya
  // v1 dikirim (kasus CAL1) mencampur dua sesi kalibrasi dan menghasilkan
  // slope palsu yang lolos validasi.
  const bool hasV1 = v["v1"].is<float>() || v["v1"].is<int>();
  const bool hasV2 = v["v2"].is<float>() || v["v2"].is<int>();
  out->v1 = hasV1 ? v["v1"].as<float>() : 0.0f;
  out->v2 = hasV2 ? v["v2"].as<float>() : 0.0f;
  if (v["ph1"].is<float>() || v["ph1"].is<int>()) out->ph1 = v["ph1"].as<float>();
  if (v["ph2"].is<float>() || v["ph2"].is<int>()) out->ph2 = v["ph2"].as<float>();
  out->calibratedAtEpoch = v["calibrated_at"].is<int64_t>()
                               ? v["calibrated_at"].as<int64_t>()
                               : 0;
  out->valid = phCalibrationUsable(*out);
}

void readMq3Calibration(JsonVariantConst v, Mq3Calibration* out) {
  if (!v.is<JsonObjectConst>()) {
    out->r0Valid = false;
    out->r0Kohm = 0.0f;
    return;
  }
  // PRD §12.4: r0_kohm == null berarti belum dikalibrasi => otomasi nonaktif.
  JsonVariantConst r0 = v["r0_kohm"];
  out->r0Valid = (r0.is<float>() || r0.is<int>()) && r0.as<float>() > 0.0f;
  out->r0Kohm = out->r0Valid ? r0.as<float>() : 0.0f;
  if (v["rl_kohm"].is<float>() || v["rl_kohm"].is<int>()) out->rlKohm = v["rl_kohm"].as<float>();
  if (v["vcc"].is<float>() || v["vcc"].is<int>()) out->vcc = v["vcc"].as<float>();
  if (v["a"].is<float>() || v["a"].is<int>()) out->a = v["a"].as<float>();
  if (v["b"].is<float>() || v["b"].is<int>()) out->b = v["b"].as<float>();
  out->calibratedAtEpoch = v["calibrated_at"].is<int64_t>()
                               ? v["calibrated_at"].as<int64_t>()
                               : 0;
}

void readThresholds(JsonVariantConst v, ThresholdConfig* out) {
  if (!v.is<JsonObjectConst>()) return;
  const struct {
    const char* key;
    float* dst;
  } fields[] = {
      {"suhu_must_min", &out->suhuMustMin},
      {"suhu_must_max", &out->suhuMustMax},
      {"suhu_udara_min", &out->suhuUdaraMin},
      {"suhu_udara_max", &out->suhuUdaraMax},
      {"kelembaban_min", &out->kelembabanMin},
      {"kelembaban_max", &out->kelembabanMax},
      {"ph_min", &out->phMin},
      {"ph_max", &out->phMax},
      {"ethanol_high", &out->ethanolHigh},
  };
  for (const auto& f : fields) {
    JsonVariantConst val = v[f.key];
    if (val.is<float>() || val.is<int>()) *f.dst = val.as<float>();
  }
}

void readValve(JsonVariantConst v, ValveConfig* out) {
  if (!v.is<JsonObjectConst>()) return;
  if (v["mode"].is<const char*>()) {
    const uint8_t mode = valveModeFromName(v["mode"].as<const char*>());
    if (mode <= VALVE_MODE_MANUAL) out->mode = mode;
  }
  const struct {
    const char* key;
    float* dst;
  } floats[] = {
      {"open_threshold", &out->openThreshold},
      {"close_threshold", &out->closeThreshold},
  };
  for (const auto& f : floats) {
    JsonVariantConst val = v[f.key];
    if (val.is<float>() || val.is<int>()) *f.dst = val.as<float>();
  }
  const struct {
    const char* key;
    uint16_t* dst;
  } u16s[] = {
      {"open_confirm_samples", &out->openConfirmSamples},
      {"close_confirm_samples", &out->closeConfirmSamples},
      {"max_open_s", &out->maxOpenS},
      {"min_closed_s", &out->minClosedS},
      {"manual_override_max_min", &out->manualOverrideMaxMin},
  };
  for (const auto& f : u16s) {
    JsonVariantConst val = v[f.key];
    if (val.is<int>() || val.is<float>()) *f.dst = (uint16_t)val.as<int>();
  }
  JsonVariantConst purge = v["fallback_purge"];
  if (purge.is<JsonObjectConst>()) {
    if (purge["enabled"].is<bool>()) out->fallbackPurgeEnabled = purge["enabled"].as<bool>();
    if (purge["interval_s"].is<int>() || purge["interval_s"].is<float>())
      out->fallbackPurgeIntervalS = (uint16_t)purge["interval_s"].as<int>();
    if (purge["duration_s"].is<int>() || purge["duration_s"].is<float>())
      out->fallbackPurgeDurationS = (uint16_t)purge["duration_s"].as<int>();
  }
}

void writePhCalibration(JsonObject obj, const PhCalibration& cal) {
  obj["v1"] = cal.v1;
  obj["ph1"] = cal.ph1;
  obj["v2"] = cal.v2;
  obj["ph2"] = cal.ph2;
  if (cal.calibratedAtEpoch > 0) {
    obj["calibrated_at"] = cal.calibratedAtEpoch;
  } else {
    obj["calibrated_at"] = nullptr;
  }
}

void writeMq3Calibration(JsonObject obj, const Mq3Calibration& cal) {
  if (cal.r0Valid) {
    obj["r0_kohm"] = cal.r0Kohm;
  } else {
    obj["r0_kohm"] = nullptr;
  }
  obj["rl_kohm"] = cal.rlKohm;
  obj["vcc"] = cal.vcc;
  obj["a"] = cal.a;
  obj["b"] = cal.b;
  if (cal.calibratedAtEpoch > 0) {
    obj["calibrated_at"] = cal.calibratedAtEpoch;
  } else {
    obj["calibrated_at"] = nullptr;
  }
}

void configToJson(const RuntimeConfig& cfg, JsonDocument& doc) {
  doc["schema"] = 1;
  doc["version"] = cfg.version;
  doc["publish_interval_s"] = cfg.publishIntervalS;
  doc["heartbeat_s"] = cfg.heartbeatS;

  JsonObject hw = doc["hardware"].to<JsonObject>();
  hw["ads1115_vdd"] = cfg.adsVdd;
  hw["ads1115_gain"] = "TWOTHIRDS";
  hw["i2c_level_shifter"] = (ADS_I2C_LEVEL_SHIFTER != 0);
  hw["ph_divider_ratio"] = cfg.phDividerRatio;
  hw["mq3_divider_ratio"] = cfg.mq3DividerRatio;

  JsonObject cal = doc["calibration"].to<JsonObject>();
  writePhCalibration(cal["ph"].to<JsonObject>(), cfg.ph);
  writeMq3Calibration(cal["mq3"].to<JsonObject>(), cfg.mq3);

  JsonObject th = doc["thresholds"].to<JsonObject>();
  th["suhu_must_min"] = cfg.thresholds.suhuMustMin;
  th["suhu_must_max"] = cfg.thresholds.suhuMustMax;
  th["suhu_udara_min"] = cfg.thresholds.suhuUdaraMin;
  th["suhu_udara_max"] = cfg.thresholds.suhuUdaraMax;
  th["kelembaban_min"] = cfg.thresholds.kelembabanMin;
  th["kelembaban_max"] = cfg.thresholds.kelembabanMax;
  th["ph_min"] = cfg.thresholds.phMin;
  th["ph_max"] = cfg.thresholds.phMax;
  th["ethanol_high"] = cfg.thresholds.ethanolHigh;

  JsonObject valve = doc["valve"].to<JsonObject>();
  valve["mode"] = valveModeName(cfg.valve.mode);
  valve["open_threshold"] = cfg.valve.openThreshold;
  valve["close_threshold"] = cfg.valve.closeThreshold;
  valve["open_confirm_samples"] = cfg.valve.openConfirmSamples;
  valve["close_confirm_samples"] = cfg.valve.closeConfirmSamples;
  valve["max_open_s"] = cfg.valve.maxOpenS;
  valve["min_closed_s"] = cfg.valve.minClosedS;
  valve["manual_override_max_min"] = cfg.valve.manualOverrideMaxMin;
  JsonObject purge = valve["fallback_purge"].to<JsonObject>();
  purge["enabled"] = cfg.valve.fallbackPurgeEnabled;
  purge["interval_s"] = cfg.valve.fallbackPurgeIntervalS;
  purge["duration_s"] = cfg.valve.fallbackPurgeDurationS;
}

// Salin field yang ada di `src` ke `dst` (dipakai saat memuat dari NVS).
void jsonToConfig(JsonDocument& doc, RuntimeConfig* out) {
  if (doc["version"].is<int>() || doc["version"].is<unsigned>())
    out->version = doc["version"].as<uint32_t>();
  if (doc["publish_interval_s"].is<int>() || doc["publish_interval_s"].is<float>())
    out->publishIntervalS = (uint16_t)doc["publish_interval_s"].as<int>();
  if (doc["heartbeat_s"].is<int>() || doc["heartbeat_s"].is<float>())
    out->heartbeatS = (uint16_t)doc["heartbeat_s"].as<int>();

  JsonVariantConst hw = doc["hardware"];
  if (hw["ads1115_vdd"].is<float>() || hw["ads1115_vdd"].is<int>())
    out->adsVdd = hw["ads1115_vdd"].as<float>();
  if (hw["ph_divider_ratio"].is<float>() || hw["ph_divider_ratio"].is<int>())
    out->phDividerRatio = hw["ph_divider_ratio"].as<float>();
  if (hw["mq3_divider_ratio"].is<float>() || hw["mq3_divider_ratio"].is<int>())
    out->mq3DividerRatio = hw["mq3_divider_ratio"].as<float>();

  // Merge semantik: hanya blok yang BENAR-BENAR ADA di payload yang menimpa.
  // Tanpa cek containsKey(), config parsial (mis. hanya valve) akan menghapus
  // kalibrasi pH/R0 yang sudah tersimpan.
  JsonVariantConst calibration = doc["calibration"];
  if (calibration.is<JsonObjectConst>()) {
    if (calibration.containsKey("ph")) {
      readPhCalibration(calibration["ph"], &out->ph);
    }
    if (calibration.containsKey("mq3")) {
      readMq3Calibration(calibration["mq3"], &out->mq3);
    }
  }
  readThresholds(doc["thresholds"], &out->thresholds);
  readValve(doc["valve"], &out->valve);
}

// Ditulis oleh task jaringan; CAL lokal berjalan di loop dan tidak boleh
// menulis flash (bisa memblokir ~20 ms).
volatile bool g_savePending = false;
RuntimeConfig g_pendingConfig;

bool saveToNvs(const RuntimeConfig& cfg) {
  if (!g_nvsReady) return false;
  JsonDocument doc;
  configToJson(cfg, doc);
  char buf[CONFIG_JSON_MAX];
  const size_t n = serializeJson(doc, buf, sizeof(buf));
  if (n == 0 || n >= sizeof(buf)) return false;
  return g_prefs.putString(NVS_KEY_CONFIG, buf) == n;
}

}  // namespace

// ============================================================================
//  API publik
// ============================================================================

const char* valveModeName(uint8_t mode) {
  return mode == VALVE_MODE_MANUAL ? "manual" : "auto";
}

const char* valveStateName(uint8_t state) {
  return state == VALVE_STATE_OPEN ? "open" : "closed";
}

uint8_t valveModeFromName(const char* name) {
  if (!name) return VALVE_MODE_AUTO;
  if (!strcasecmp(name, "manual")) return VALVE_MODE_MANUAL;
  return VALVE_MODE_AUTO;
}

void configBegin() {
  g_config = RuntimeConfig();  // default PRD §10.2 + status belum terkalibrasi

  g_nvsReady = g_prefs.begin(NVS_NAMESPACE, /*readOnly=*/false);
  if (g_nvsReady) {
    String stored = g_prefs.getString(NVS_KEY_CONFIG, "");
    if (stored.length() > 0) {
      JsonDocument doc;
      if (deserializeJson(doc, stored) == DeserializationError::Ok) {
        jsonToConfig(doc, &g_config);
      }
    }
  }

  // Jangan pernah membawa nilai kalibrasi sampah dari NVS.
  g_config.ph.valid = phCalibrationUsable(g_config.ph) && g_config.ph.v1 > 0.0f;
  if (!g_config.ph.valid) {
    // Default pabrik adalah "belum terkalibrasi", bukan angka contoh PRD.
    g_config.ph.v1 = 0.0f;
    g_config.ph.v2 = 0.0f;
  }
  if (!(g_config.mq3.r0Valid && g_config.mq3.r0Kohm > 0.0f)) {
    g_config.mq3.r0Valid = false;
    g_config.mq3.r0Kohm = 0.0f;
  }
}

RuntimeConfig configSnapshot() {
  RuntimeConfig copy;
  portENTER_CRITICAL(&g_configMux);
  copy = g_config;
  portEXIT_CRITICAL(&g_configMux);
  return copy;
}

void configFlushPending() {
  if (!g_savePending) return;
  g_savePending = false;
  saveToNvs(g_pendingConfig);
}

const char* configActiveJson() {
  static char buf[CONFIG_JSON_MAX];
  JsonDocument doc;
  configToJson(configSnapshot(), doc);
  serializeJson(doc, buf, sizeof(buf));
  return buf;
}

const char* configDefaultJson() {
  static RuntimeConfig dflt;
  static JsonDocument doc;
  doc.clear();
  configToJson(dflt, doc);
  static char buf[CONFIG_JSON_MAX];
  serializeJson(doc, buf, sizeof(buf));
  return buf;
}

ConfigApplyResult configApplyJson(const char* json, size_t len, char* errOut,
                                  size_t errOutLen, uint32_t* appliedVersion) {
  if (errOut && errOutLen) errOut[0] = '\0';
  if (appliedVersion) *appliedVersion = 0;
  if (!json || len == 0) {
    snprintf(errOut, errOutLen, "payload kosong");
    return CONFIG_REJECTED;
  }

  JsonDocument doc;
  const DeserializationError err = deserializeJson(doc, json, len);
  if (err) {
    snprintf(errOut, errOutLen, "JSON tidak valid: %s", err.c_str());
    return CONFIG_REJECTED;
  }
  if (!doc.is<JsonObject>()) {
    snprintf(errOut, errOutLen, "config harus berupa objek JSON");
    return CONFIG_REJECTED;
  }

  RuntimeConfig next = configSnapshot();
  jsonToConfig(doc, &next);

  // -------------------------------------------------------------- validasi (PRD §10.2)
  const ValveConfig& v = next.valve;
  if (!finiteIn(v.closeThreshold, 0.0f, 1000.0f) || v.closeThreshold <= 0.0f) {
    snprintf(errOut, errOutLen, "close_threshold harus > 0");
    return CONFIG_REJECTED;
  }
  if (!finiteIn(v.openThreshold, 0.0f, 1000.0f) || v.openThreshold <= v.closeThreshold) {
    snprintf(errOut, errOutLen, "open_threshold harus > close_threshold");
    return CONFIG_REJECTED;
  }
  if (v.maxOpenS < 10 || v.maxOpenS > 3600) {
    snprintf(errOut, errOutLen, "max_open_s harus 10..3600");
    return CONFIG_REJECTED;
  }
  if (v.minClosedS < 10 || v.minClosedS > 3600) {
    snprintf(errOut, errOutLen, "min_closed_s harus 10..3600");
    return CONFIG_REJECTED;
  }
  if (v.openConfirmSamples < 1 || v.openConfirmSamples > 60) {
    snprintf(errOut, errOutLen, "open_confirm_samples harus 1..60");
    return CONFIG_REJECTED;
  }
  if (v.closeConfirmSamples < 1 || v.closeConfirmSamples > 60) {
    snprintf(errOut, errOutLen, "close_confirm_samples harus 1..60");
    return CONFIG_REJECTED;
  }
  if (v.manualOverrideMaxMin < 1 || v.manualOverrideMaxMin > 1440) {
    snprintf(errOut, errOutLen, "manual_override_max_min harus 1..1440");
    return CONFIG_REJECTED;
  }
  if (v.fallbackPurgeIntervalS < 60 || v.fallbackPurgeIntervalS > 86400) {
    snprintf(errOut, errOutLen, "fallback_purge.interval_s harus 60..86400");
    return CONFIG_REJECTED;
  }
  if (v.fallbackPurgeDurationS < 1 || v.fallbackPurgeDurationS > v.fallbackPurgeIntervalS) {
    snprintf(errOut, errOutLen, "fallback_purge.duration_s harus 1..interval_s");
    return CONFIG_REJECTED;
  }
  if (v.fallbackPurgeDurationS > v.maxOpenS) {
    // Katup tidak boleh terbuka > max_open_s (AC M1.5). Konfigurasi yang
    // meminta purge lebih lama akan dipotong diam-diam, jadi tolak di sini.
    snprintf(errOut, errOutLen,
             "fallback_purge.duration_s tidak boleh melebihi max_open_s");
    return CONFIG_REJECTED;
  }
  if (next.publishIntervalS < 2 || next.publishIntervalS > 3600) {
    snprintf(errOut, errOutLen, "publish_interval_s harus 2..3600");
    return CONFIG_REJECTED;
  }
  if (next.heartbeatS < 5 || next.heartbeatS > 3600) {
    snprintf(errOut, errOutLen, "heartbeat_s harus 5..3600");
    return CONFIG_REJECTED;
  }
  if (!finiteIn(next.thresholds.suhuMustMin, -40.0f, 80.0f) ||
      !finiteIn(next.thresholds.suhuMustMax, -40.0f, 80.0f) ||
      next.thresholds.suhuMustMin >= next.thresholds.suhuMustMax) {
    snprintf(errOut, errOutLen, "suhu_must_min harus < suhu_must_max");
    return CONFIG_REJECTED;
  }
  if (!finiteIn(next.thresholds.phMin, 0.0f, 14.0f) ||
      !finiteIn(next.thresholds.phMax, 0.0f, 14.0f) ||
      next.thresholds.phMin >= next.thresholds.phMax) {
    snprintf(errOut, errOutLen, "ph_min harus < ph_max");
    return CONFIG_REJECTED;
  }
  if (!finiteIn(next.thresholds.kelembabanMin, 0.0f, 100.0f) ||
      !finiteIn(next.thresholds.kelembabanMax, 0.0f, 100.0f) ||
      next.thresholds.kelembabanMin >= next.thresholds.kelembabanMax) {
    snprintf(errOut, errOutLen, "kelembaban_min harus < kelembaban_max");
    return CONFIG_REJECTED;
  }
  if (next.mq3.rlKohm <= 0.0f || next.mq3.vcc <= 0.0f) {
    snprintf(errOut, errOutLen, "rl_kohm dan vcc MQ-3 harus > 0");
    return CONFIG_REJECTED;
  }
  // Kalibrasi parsial (baru satu titik) boleh disimpan sebagai status "belum
  // terkalibrasi". Tetapi bila KEDUA titik sudah ada dan jaraknya < 0.05 V,
  // tolak: slope-nya tak berarti dan probe biasanya belum dicelup buffer.
  const bool bothPointsPresent =
      isfinite(next.ph.v1) && isfinite(next.ph.v2) && next.ph.v1 > 0.0f &&
      next.ph.v2 > 0.0f;
  const bool phNodePresent = doc["calibration"]["ph"].is<JsonObjectConst>();
  if (phNodePresent && bothPointsPresent && !phCalibrationUsable(next.ph)) {
    snprintf(errOut, errOutLen,
             "kalibrasi pH tidak valid: |V1-V2| harus 0.05-3.0 V dan kedua "
             "titik > 0.1 V");
    return CONFIG_REJECTED;
  }
  if (!next.mq3.r0Valid) {
    next.mq3.r0Kohm = 0.0f;  // null eksplisit: otomasi alkohol nonaktif
  }

  // -------------------------------------------------------------- terapkan
  portENTER_CRITICAL(&g_configMux);
  g_config = next;
  portEXIT_CRITICAL(&g_configMux);

  g_pendingConfig = next;
  g_savePending = true;
  if (appliedVersion) *appliedVersion = next.version;

  Serial.printf("[CFG] diterapkan versi %lu (pH %s, r0 %s)\n",
                (unsigned long)next.version,
                next.ph.valid ? "terkalibrasi" : "belum",
                next.mq3.r0Valid ? "terisi" : "null");
  return CONFIG_APPLIED;
}
