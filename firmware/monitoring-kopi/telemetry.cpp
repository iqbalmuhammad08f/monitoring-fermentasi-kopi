// ============================================================================
//  TELEMETRY — implementasi
// ============================================================================

#include "telemetry.h"

#include "net.h"

#include <Preferences.h>
#include <esp_system.h>
#include <math.h>
#include <time.h>

namespace {

constexpr const char* NVS_NAMESPACE = "kopi-seq";
constexpr const char* NVS_KEY_SEQ = "seq";

// Flush seq per blok, bukan per publish: NVS flash cepat aus bila ditulis tiap
// 10 detik (8640 tulis/hari), DAN setiap tulis flash mematikan cache instruksi
// di kedua core sehingga loop bisa tertahan ~20 ms. Blok besar membuat tulis
// terjadi sangat jarang (sekali ~85 menit pada 10 s/pesan).
constexpr uint32_t SEQ_RESERVE_BLOCK = 512;

Preferences g_prefs;
bool g_nvsReady = false;
uint32_t g_seq = 0;
uint32_t g_seqReservedUpTo = 0;
char g_bootId[8] = "000000";
volatile bool g_timeSynced = false;

// Flush dilakukan di task jaringan, bukan loop: tulis flash bisa memblokir
// ~20 ms dan akan melanggar AC loop < 20 ms.
volatile bool g_seqFlushPending = false;

void flushSeqNowUnsafe() {
  if (!g_nvsReady || !g_seqFlushPending) return;
  g_seqFlushPending = false;
  g_prefs.putUInt(NVS_KEY_SEQ, g_seqReservedUpTo);
}

// ---------------------------------------------------------------- kalender UTC
// Howard Hinnant civil_from_days — tanpa zona waktu lokal, aman di embedded.
void civilFromDays(int64_t z, int* year, unsigned* month, unsigned* day) {
  z += 719468;
  const int64_t era = (z >= 0 ? z : z - 146096) / 146097;
  const unsigned doe = (unsigned)(z - era * 146097);
  const unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  const int64_t y = (int64_t)yoe + era * 400;
  const unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  const unsigned mp = (5 * doy + 2) / 153;
  const unsigned d = doy - (153 * mp + 2) / 5 + 1;
  const unsigned m = mp < 10 ? mp + 3 : mp - 9;
  *year = (int)(y + (m <= 2));
  *month = m;
  *day = d;
}

int64_t daysFromCivil(int y, unsigned m, unsigned d) {
  y -= m <= 2;
  const int64_t era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned)(y - era * 400);
  const unsigned doy = (153 * (m > 2 ? m - 3 : m + 9) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + (int64_t)doe - 719468;
}

void writeFloat(JsonObject obj, const char* key, float value,
                uint8_t decimals) {
  if (isnan(value)) {
    obj[key] = nullptr;
    return;
  }
  // Bulatkan ke jumlah desimal tetap agar payload stabil dan kecil, mis.
  // 2.75685 menjadi 2.757. Menggunakan serialized(char*) dengan buffer lokal
  // TIDAK aman: pointer-nya bisa menunjuk alamat stack yang sama untuk semua
  // field sehingga semua nilai menjadi nilai terakhir.
  float scale = 1.0f;
  for (uint8_t i = 0; i < decimals; i++) scale *= 10.0f;
  obj[key] = roundf(value * scale) / scale;
}

}  // namespace

// ============================================================================
//  API
// ============================================================================

const char* valveReasonName(uint8_t reasonId) {
  switch (reasonId) {
    case REASON_BOOT_FAIL_CLOSED:
      return "boot_fail_closed";
    case REASON_BELOW_CLOSE_THRESHOLD:
      return "below_close_threshold";
    case REASON_ABOVE_OPEN_THRESHOLD:
      return "above_open_threshold";
    case REASON_MAX_OPEN_REACHED:
      return "max_open_reached";
    case REASON_SENSOR_INVALID:
      return "sensor_invalid";
    case REASON_FALLBACK_PURGE_START:
      return "fallback_purge_start";
    case REASON_FALLBACK_PURGE_END:
      return "fallback_purge_end";
    case REASON_MANUAL_OPEN:
      return "manual_open";
    case REASON_MANUAL_CLOSE:
      return "manual_close";
    case REASON_MANUAL_AUTO_EXPIRED:
      return "manual_auto_expired";
    case REASON_MANUAL_TIMEOUT:
      return "manual_timeout";
    default:
      return "none";
  }
}

void telemetryBegin() {
  const uint64_t mac = ESP.getEfuseMac();
  snprintf(g_bootId, sizeof(g_bootId), "%06lx", (unsigned long)(mac & 0xFFFFFF));

  g_nvsReady = g_prefs.begin(NVS_NAMESPACE, /*readOnly=*/false);
  if (g_nvsReady) {
    // NVS menyimpan batas blok yang sudah direservasi boot sebelumnya, jadi
    // seq tidak pernah mundur dan msg_id tetap unik lintas boot.
    g_seq = g_prefs.getUInt(NVS_KEY_SEQ, 0);
  }
  g_seqReservedUpTo = g_seq + SEQ_RESERVE_BLOCK;
  g_seqFlushPending = true;
  flushSeqNowUnsafe();  // aman: masih di setup(), sebelum loop berjalan

  Serial.printf("[SEQ] boot_id=%s seq mulai %lu (blok sampai %lu)\n", g_bootId,
                (unsigned long)g_seq, (unsigned long)g_seqReservedUpTo);
}

uint32_t telemetryNextSeq() {
  if (g_seq >= g_seqReservedUpTo) {
    g_seqReservedUpTo = g_seq + SEQ_RESERVE_BLOCK;
    g_seqFlushPending = true;  // ditulis oleh task jaringan
  }
  return ++g_seq;
}

void telemetryFlushPending() {
  if (!g_seqFlushPending) return;
  flushSeqNowUnsafe();
}

void telemetryBootId(char* out, size_t len) {
  snprintf(out, len, "%s", g_bootId);
}

void telemetryBuildMsgId(uint32_t seq, char* out, size_t len) {
  snprintf(out, len, "%s:%s:%06lu", DEVICE_ID, g_bootId, (unsigned long)seq);
}

int64_t telemetryNowEpoch() {
  if (!g_timeSynced) return 0;
  const time_t now = time(nullptr);
  return (int64_t)now;
}

bool telemetryTimeSynced() { return g_timeSynced; }

void telemetryMarkTimeSynced(bool synced) {
  // Sengaja tidak ditulis ke NVS: status waktu hanya bermakna untuk boot ini,
  // dan NVS dipakai bersama task loop (hindari tulis dari dua task).
  g_timeSynced = synced;
}

void formatIso8601(int64_t epochSec, char* out, size_t len) {
  if (epochSec <= 0) {
    snprintf(out, len, "1970-01-01T00:00:00.000Z");
    return;
  }
  const int64_t days = epochSec / 86400;
  const int64_t rem = epochSec % 86400;
  int year = 1970;
  unsigned month = 1;
  unsigned day = 1;
  civilFromDays(days, &year, &month, &day);
  const unsigned hh = (unsigned)(rem / 3600);
  const unsigned mm = (unsigned)((rem % 3600) / 60);
  const unsigned ss = (unsigned)(rem % 60);
  snprintf(out, len, "%04d-%02u-%02uT%02u:%02u:%02u.000Z", year, month, day, hh,
           mm, ss);
}

int64_t iso8601ToEpoch(const char* text) {
  if (!text) return 0;
  int year = 0, month = 0, day = 0, hh = 0, mm = 0, ss = 0;
  char zone[8] = {0};
  // Terima "YYYY-MM-DDTHH:MM:SSZ", "+07:00", dan varian dengan milidetik.
  const int matched = sscanf(text, "%4d-%2d-%2dT%2d:%2d:%2d%7s", &year, &month,
                             &day, &hh, &mm, &ss, zone);
  if (matched < 6) return 0;
  if (year < 2020 || month < 1 || month > 12 || day < 1 || day > 31) return 0;

  int64_t epoch = daysFromCivil(year, (unsigned)month, (unsigned)day) * 86400 +
                  (int64_t)hh * 3600 + (int64_t)mm * 60 + ss;
  // Offset zona opsional: +07:00 / -05:00 (UTC = lokal - offset).
  if (matched >= 7 && (zone[0] == '+' || zone[0] == '-')) {
    int oh = 0, om = 0;
    if (sscanf(zone + 1, "%2d:%2d", &oh, &om) == 2) {
      const int64_t offset = (int64_t)oh * 3600 + (int64_t)om * 60;
      epoch += (zone[0] == '+') ? -offset : offset;
    }
  }
  return epoch;
}

// ============================================================================
//  Serializer
// ============================================================================

size_t telemetryBuildJson(const TelemetryRecord& rec, bool buffered,
                          const HealthInfo& health, char* out, size_t outLen) {
  JsonDocument doc;
  char msgId[64];
  telemetryBuildMsgId(rec.seq, msgId, sizeof(msgId));

  char recordedAt[32];
  formatIso8601(rec.epoch, recordedAt, sizeof(recordedAt));

  doc["schema"] = 1;
  doc["msg_id"] = msgId;
  doc["device_id"] = DEVICE_ID;
  doc["recorded_at"] = recordedAt;
  doc["time_synced"] = rec.timeSynced;
  doc["buffered"] = buffered;
  doc["seq"] = rec.seq;
  doc["firmware"] = FIRMWARE_VERSION;

  JsonObject sensors = doc["sensors"].to<JsonObject>();
  writeFloat(sensors, "suhu_must_c", rec.mustC, 2);
  writeFloat(sensors, "suhu_udara_c", rec.airC, 2);
  writeFloat(sensors, "kelembaban_pct", rec.humidityPct, 1);
  writeFloat(sensors, "ph", rec.ph, 2);
  writeFloat(sensors, "ethanol_mg_l", rec.ethanolMgL, 2);

  JsonObject raw = doc["raw"].to<JsonObject>();
  writeFloat(raw, "ph_v", rec.phV, 3);
  writeFloat(raw, "mq3_v", rec.mq3V, 3);
  writeFloat(raw, "aux_v0", rec.auxV0, 3);
  writeFloat(raw, "aux_v1", rec.auxV1, 3);

  JsonObject valve = doc["valve"].to<JsonObject>();
  valve["state"] = valveStateName(rec.valveState);
  valve["mode"] = valveModeName(rec.valveMode);
  // changed_at hanya bermakna bila waktu sudah tersinkron.
  if (rec.valveReason != REASON_NONE) {
    if (rec.valveChangedAt > 0) {
      char changedAt[32];
      formatIso8601(rec.valveChangedAt, changedAt, sizeof(changedAt));
      valve["changed_at"] = changedAt;
    }
    valve["reason"] = valveReasonName(rec.valveReason);
    // Nilai yang memicu keputusan, dibulatkan seperti sensors.ethanol_mg_l.
    if (!isnan(rec.valveTriggerValue)) {
      writeFloat(valve, "trigger_value", rec.valveTriggerValue, 2);
    }
  }

  const RuntimeConfig cfg = configSnapshot();
  JsonObject h = doc["health"].to<JsonObject>();
  h["rssi"] = netRssi();
  h["uptime_s"] = rec.uptimeS;
  h["free_heap"] = ESP.getFreeHeap();
  h["buffer_pending"] = health.bufferPending;
  h["dropped_records"] = health.droppedRecords;
  h["publish_failures"] = health.publishFailures;
  h["delivery_retries"] = health.deliveryRetries;
  h["config_version"] = cfg.version;

  JsonObject ok = h["sensor_ok"].to<JsonObject>();
  ok["ds18b20"] = (rec.okMask & OK_DS18B20) != 0;
  ok["dht22"] = (rec.okMask & OK_DHT22) != 0;
  ok["ph"] = (rec.okMask & OK_PH) != 0;
  ok["mq3"] = (rec.okMask & OK_MQ3) != 0;

  const size_t written = serializeJson(doc, out, outLen);
  if (written >= outLen) {
    Serial.println(F("[ERR] payload telemetry melebihi buffer"));
    out[0] = '\0';
    return 0;
  }
  return written;
}

size_t telemetryBuildStatusJson(const char* status, char* out, size_t outLen) {
  JsonDocument doc;
  doc["schema"] = 1;
  doc["device_id"] = DEVICE_ID;
  doc["status"] = status;
  char at[32];
  formatIso8601(telemetryNowEpoch(), at, sizeof(at));
  doc["at"] = at;
  const size_t written = serializeJson(doc, out, outLen);
  return written < outLen ? written : 0;
}

size_t telemetryBuildValveEventJson(const char* from, const char* to,
                                    const char* reason, float triggerValue,
                                    bool simulated, int64_t atEpoch, char* out,
                                    size_t outLen) {
  JsonDocument doc;
  doc["schema"] = 1;
  doc["type"] = "valve.changed";
  doc["device_id"] = DEVICE_ID;
  doc["from"] = from;
  doc["to"] = to;
  doc["reason"] = reason;
  writeFloat(doc.as<JsonObject>(), "trigger_value", triggerValue, 2);
  if (simulated) doc["simulated"] = true;
  char at[32];
  formatIso8601(atEpoch, at, sizeof(at));
  doc["at"] = at;
  const size_t written = serializeJson(doc, out, outLen);
  return written < outLen ? written : 0;
}

namespace {
int g_resetReason = -1;
const char* g_resetReasonName = "TIDAK DIKETAHUI";
}  // namespace

void telemetrySetResetReason(int reason, const char* name) {
  g_resetReason = reason;
  g_resetReasonName = name ? name : "TIDAK DIKETAHUI";
}

int telemetryResetReason() { return g_resetReason; }
const char* telemetryResetReasonName() { return g_resetReasonName; }

size_t telemetryBuildBootEventJson(const HealthInfo& health, int resetReason,
                                   const char* resetReasonName, char* out,
                                   size_t outLen) {
  JsonDocument doc;
  doc["schema"] = 1;
  doc["type"] = "boot";
  doc["device_id"] = DEVICE_ID;
  doc["firmware"] = FIRMWARE_VERSION;
  // Sebab reset ikut dikirim agar brownout terlihat di log backend/dashboard,
  // tidak hanya saat kabel serial tercolok.
  doc["reset_reason"] = resetReason;
  doc["reset_reason_name"] = resetReasonName;
  doc["message"] = "boot fail-closed";
  doc["at"] = nullptr;  // waktu tidak diketahui dengan pasti
  doc["buffer_pending"] = health.bufferPending;
  doc["dropped_records"] = health.droppedRecords;
  doc["publish_failures"] = health.publishFailures;
  doc["delivery_retries"] = health.deliveryRetries;
  const size_t written = serializeJson(doc, out, outLen);
  return written < outLen ? written : 0;
}

size_t telemetryBuildHeartbeatJson(uint32_t uptimeS, const HealthInfo& health,
                                   char* out, size_t outLen) {
  JsonDocument doc;
  doc["schema"] = 1;
  doc["type"] = "heartbeat";
  doc["device_id"] = DEVICE_ID;
  char at[32];
  formatIso8601(telemetryNowEpoch(), at, sizeof(at));
  doc["at"] = at;
  doc["uptime_s"] = uptimeS;
  doc["free_heap"] = ESP.getFreeHeap();
  doc["rssi"] = netRssi();
  doc["buffer_pending"] = health.bufferPending;
  doc["dropped_records"] = health.droppedRecords;
  doc["publish_failures"] = health.publishFailures;
  doc["delivery_retries"] = health.deliveryRetries;
  doc["firmware"] = FIRMWARE_VERSION;
  const size_t written = serializeJson(doc, out, outLen);
  return written < outLen ? written : 0;
}

size_t telemetryBuildConfigAckJson(uint32_t version, bool applied,
                                   const char* reason, char* out, size_t outLen) {
  JsonDocument doc;
  doc["schema"] = 1;
  doc["device_id"] = DEVICE_ID;
  doc["version"] = version;
  doc["status"] = applied ? "applied" : "rejected";
  doc["reason"] = reason;
  char at[32];
  formatIso8601(telemetryNowEpoch(), at, sizeof(at));
  doc["applied_at"] = at;
  const size_t written = serializeJson(doc, out, outLen);
  return written < outLen ? written : 0;
}

size_t telemetryBuildCommandAckJson(const char* commandId, bool applied,
                                    const char* reason, uint8_t valveState,
                                    char* out, size_t outLen) {
  JsonDocument doc;
  doc["command_id"] = commandId;
  doc["status"] = applied ? "applied" : "rejected";
  char at[32];
  formatIso8601(telemetryNowEpoch(), at, sizeof(at));
  doc["applied_at"] = at;
  doc["valve_state"] = valveStateName(valveState);
  if (reason && reason[0]) {
    doc["error"] = reason;
  } else {
    doc["error"] = nullptr;
  }
  const size_t written = serializeJson(doc, out, outLen);
  return written < outLen ? written : 0;
}
