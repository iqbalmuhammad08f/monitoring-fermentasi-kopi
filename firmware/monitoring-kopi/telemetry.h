#pragma once

// ============================================================================
//  TELEMETRY — record ringkas, msg_id/seq NVS, ISO-8601, serializer JSON
// ----------------------------------------------------------------------------
//  Field JSON WAJIB sama persis dengan PRD §12.2/§12.4. Jangan diterjemahkan.
// ============================================================================

#include <Arduino.h>
#include <ArduinoJson.h>

#include "app-config.h"
#include "settings.h"

// ---------------------------------------------------------------- flag sensor
enum SensorOkBit : uint8_t {
  OK_DS18B20 = 0x01,
  OK_DHT22 = 0x02,
  OK_PH = 0x04,
  OK_MQ3 = 0x08,
};

// ---------------------------------------------------------------- alasan transisi
// Disimpan sebagai id (bukan pointer) agar record buffer tetap valid saat replay.
enum ValveReasonId : uint8_t {
  REASON_NONE = 0,
  REASON_BOOT_FAIL_CLOSED,
  REASON_BELOW_CLOSE_THRESHOLD,
  REASON_ABOVE_OPEN_THRESHOLD,
  REASON_MAX_OPEN_REACHED,
  REASON_SENSOR_INVALID,
  REASON_FALLBACK_PURGE_START,
  REASON_FALLBACK_PURGE_END,
  REASON_MANUAL_OPEN,
  REASON_MANUAL_CLOSE,
  REASON_MANUAL_AUTO_EXPIRED,
  REASON_MANUAL_TIMEOUT,
  REASON_COUNT
};

const char* valveReasonName(uint8_t reasonId);

// ---------------------------------------------------------------- satu record
// Disimpan di ring buffer sebagai struct, bukan JSON, agar 360 record muat RAM.
struct TelemetryRecord {
  uint32_t seq = 0;
  int64_t epoch = 0;  // 0 = waktu belum tersinkron saat capture
  uint32_t uptimeS = 0;
  uint8_t valveState = VALVE_STATE_CLOSED;
  uint8_t valveMode = VALVE_MODE_AUTO;
  uint8_t valveReason = REASON_NONE;
  int64_t valveChangedAt = 0;
  float valveTriggerValue = NAN;
  float mustC = NAN;
  float airC = NAN;
  float humidityPct = NAN;
  float ph = NAN;
  float ethanolMgL = NAN;
  float phV = NAN;
  float mq3V = NAN;
  float auxV0 = NAN;
  float auxV1 = NAN;
  uint8_t okMask = 0;
  bool timeSynced = false;
};

// ---------------------------------------------------------------- health tambahan
struct HealthInfo {
  uint16_t bufferPending = 0;
  uint32_t droppedRecords = 0;
  // QoS 0: publish() hanya berarti "masuk socket", bukan "diterima broker".
  // Dua penghitung ini membuat kehilangan data terukur, bukan tak terlihat.
  uint32_t publishFailures = 0;   // publish() langsung gagal
  uint32_t deliveryRetries = 0;   // record dikirim ulang karena koneksi putus
};

// ---------------------------------------------------------------- API
void telemetryBegin();  // siapkan NVS seq + boot id

uint32_t telemetryNextSeq();
// Dipanggil dari task jaringan: menulis reservasi seq ke NVS bila perlu.
void telemetryFlushPending();
void telemetryBootId(char* out, size_t len);
void telemetryBuildMsgId(uint32_t seq, char* out, size_t len);

int64_t telemetryNowEpoch();  // detik UTC; 0 bila belum sync
bool telemetryTimeSynced();
void telemetryMarkTimeSynced(bool synced);

void formatIso8601(int64_t epochSec, char* out, size_t len);
int64_t iso8601ToEpoch(const char* text);

// Serializer. Semua menulis ke buffer tetap; tidak ada String dinamis.
size_t telemetryBuildJson(const TelemetryRecord& rec, bool buffered,
                          const HealthInfo& health, char* out, size_t outLen);
size_t telemetryBuildStatusJson(const char* status, char* out, size_t outLen);
size_t telemetryBuildValveEventJson(const char* from, const char* to,
                                    const char* reason, float triggerValue,
                                    bool simulated, int64_t atEpoch, char* out,
                                    size_t outLen);
size_t telemetryBuildHeartbeatJson(uint32_t uptimeS, const HealthInfo& health,
                                   char* out, size_t outLen);
// Sebab reset dicatat di setup() lalu dipakai saat event boot dikirim oleh
// task jaringan (core 0) — nilai tidak berubah setelah boot, jadi aman dibaca
// lintas core tanpa sinkronisasi tambahan.
void telemetrySetResetReason(int reason, const char* name);
int telemetryResetReason();
const char* telemetryResetReasonName();

size_t telemetryBuildBootEventJson(const HealthInfo& health, int resetReason,
                                   const char* resetReasonName, char* out,
                                   size_t outLen);
size_t telemetryBuildConfigAckJson(uint32_t version, bool applied,
                                   const char* reason, char* out, size_t outLen);
size_t telemetryBuildCommandAckJson(const char* commandId, bool applied,
                                    const char* reason, uint8_t valveState,
                                    char* out, size_t outLen);
