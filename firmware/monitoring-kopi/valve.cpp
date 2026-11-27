// ============================================================================
//  VALVE — implementasi
// ----------------------------------------------------------------------------
//  Fail-closed: setiap transisi ke CLOSED langsung menulis GPIO17 HIGH.
//  Konfirmasi sampel dihitung dari agregat publish (10 s), bukan sampling 2 s.
// ============================================================================

#include "valve.h"

#include <math.h>

namespace {

constexpr uint8_t COMMAND_HISTORY = 16;
constexpr uint8_t COMMAND_QUEUE_LEN = 4;
constexpr uint8_t RESULT_QUEUE_LEN = 4;

struct CommandHistoryEntry {
  char id[48];
  bool applied;
  const char* error;
  uint8_t state;
};

// ---------------------------------------------------------------- state utama
uint8_t g_state = VALVE_STATE_CLOSED;
uint8_t g_mode = VALVE_MODE_AUTO;
uint8_t g_reason = REASON_BOOT_FAIL_CLOSED;
int64_t g_changedAt = 0;
float g_lastTriggerValue = NAN;
bool g_simulated = false;

uint16_t g_openStreak = 0;
uint16_t g_closeStreak = 0;
uint32_t g_openedAtMs = 0;
uint32_t g_closedAtMs = 0;
bool g_everOpened = false;

// Fallback purge
bool g_purgeActive = false;
uint32_t g_purgeStartedMs = 0;
uint32_t g_lastPurgeMs = 0;

// Status terakhir MQ-3, dipakai juga pada tick 1 s yang tidak membawa agregat
// baru (agar purge tidak salah menganggap sensor invalid di antara publish).
bool g_lastEthanolUsable = false;
float g_lastEthanolValue = NAN;

// Manual mode
uint32_t g_manualUntilMs = 0;
uint32_t g_manualOpenUntilMs = 0;

// Antrean perintah dari task jaringan
ValveCommandRequest g_queue[COMMAND_QUEUE_LEN];
volatile uint8_t g_queueHead = 0;
volatile uint8_t g_queueTail = 0;
// Antrean diisi dari task jaringan (core 0) dan dikuras dari loop (core 1).
portMUX_TYPE g_queueMux = portMUX_INITIALIZER_UNLOCKED;

// Idempotensi
CommandHistoryEntry g_history[COMMAND_HISTORY];
uint8_t g_historyCount = 0;
uint8_t g_historyNext = 0;
uint32_t g_historySeq[COMMAND_HISTORY];

ValveCommandResult g_results[RESULT_QUEUE_LEN];
volatile uint8_t g_resultHead = 0;
volatile uint8_t g_resultTail = 0;
portMUX_TYPE g_resultMux = portMUX_INITIALIZER_UNLOCKED;

ValveTransitionHandler g_transitionHandler = nullptr;

void driveValve(uint8_t state) {
  // Relay low-trigger: LOW = terbuka, HIGH = tertutup.
  digitalWrite(PIN_VALVE, state == VALVE_STATE_OPEN ? LOW : HIGH);
}

void pushResult(const char* id, bool applied, const char* error, uint8_t state,
                bool duplicate) {
  portENTER_CRITICAL(&g_resultMux);
  ValveCommandResult& r = g_results[g_resultTail];
  snprintf(r.commandId, sizeof(r.commandId), "%s", id);
  r.applied = applied;
  r.error = error;
  r.valveState = state;
  r.duplicate = duplicate;
  g_resultTail = (g_resultTail + 1) % RESULT_QUEUE_LEN;
  if (g_resultTail == g_resultHead) {
    g_resultHead = (g_resultHead + 1) % RESULT_QUEUE_LEN;
  }
  portEXIT_CRITICAL(&g_resultMux);
}

// Cari command_id di riwayat; RIWAYAT hanya 16 entri terakhir (memori terbatas).
int8_t findHistory(const char* id) {
  for (uint8_t i = 0; i < g_historyCount; i++) {
    if (strncmp(g_history[i].id, id, sizeof(g_history[i].id)) == 0) {
      if (g_history[i].id[0] == '\0') continue;
      return (int8_t)i;
    }
  }
  return -1;
}

void recordHistory(const char* id, bool applied, const char* error,
                   uint8_t state) {
  CommandHistoryEntry& e = g_history[g_historyNext];
  snprintf(e.id, sizeof(e.id), "%s", id);
  e.applied = applied;
  e.error = error;
  e.state = state;
  g_historyNext = (g_historyNext + 1) % COMMAND_HISTORY;
  if (g_historyCount < COMMAND_HISTORY) g_historyCount++;
}

// nowMs WAJIB sama dengan waktu yang dipakai pemanggil valveTick. Memakai
// millis() di sini menyebabkan underflow pada cek max_open_s di tick yang sama.
void emitTransition(uint32_t nowMs, uint8_t newState, uint8_t reason,
                   float triggerValue) {
  const uint8_t oldState = g_state;
  g_reason = reason;
  g_changedAt = telemetryNowEpoch();
  g_lastTriggerValue = triggerValue;

  if (oldState == newState) {
    // Tidak ada transisi fisik; jangan kirim event palsu.
    return;
  }

  g_state = newState;
  driveValve(newState);

  if (newState == VALVE_STATE_OPEN) {
    g_openedAtMs = nowMs;
    g_everOpened = true;
    g_openStreak = 0;
  } else {
    g_closedAtMs = nowMs;
    g_closeStreak = 0;
    g_openStreak = 0;
  }

  // Alasan berbasis alkohol mencetak nilai pemicu; aksi manual, purge, dan
  // batas keamanan tidak punya nilai mg/L sehingga bagian itu dilewati.
  if (!isnan(triggerValue)) {
    Serial.printf("[VALVE] %s -> %s (%s, %.2f mg/L)%s\n",
                  valveStateText(oldState), valveStateText(newState),
                  valveReasonName(reason), triggerValue,
                  g_simulated ? " [SIM]" : "");
  } else {
    Serial.printf("[VALVE] %s -> %s (%s)%s\n", valveStateText(oldState),
                  valveStateText(newState), valveReasonName(reason),
                  g_simulated ? " [SIM]" : "");
  }

  if (g_transitionHandler) {
    g_transitionHandler(valveStateText(oldState), valveStateText(newState),
                        valveReasonName(reason), triggerValue, g_simulated,
                        g_changedAt);
  }
}

void enterManual(uint32_t nowMs, const RuntimeConfig& cfg) {
  g_mode = VALVE_MODE_MANUAL;
  g_manualUntilMs = nowMs + (uint32_t)cfg.valve.manualOverrideMaxMin * 60000UL;
}

void executeCommand(const ValveCommandRequest& req, uint32_t nowMs) {
  const RuntimeConfig cfg = configSnapshot();

  const int8_t hist = findHistory(req.commandId);
  if (hist >= 0) {
    const CommandHistoryEntry& e = g_history[hist];
    pushResult(e.id, e.applied, e.error, e.state, /*duplicate=*/true);
    Serial.printf("[VALVE] perintah %s.. duplikat, tidak dieksekusi ulang\n",
                  req.commandId);
    return;
  }

  // expires_at: epoch 0 berarti firmware belum punya waktu valid.
  if (req.expiresAt > 0) {
    const int64_t nowEpoch = telemetryNowEpoch();
    if (nowEpoch > 0 && nowEpoch > req.expiresAt) {
      static const char EXPIRED[] = "expired";
      recordHistory(req.commandId, false, EXPIRED, g_state);
      pushResult(req.commandId, false, EXPIRED, g_state, false);
      Serial.printf("[VALVE] perintah %s.. kadaluarsa\n", req.commandId);
      return;
    }
  }

  bool applied = true;
  const char* error = "";

  switch (req.type) {
    case VALVE_CMD_OPEN: {
      enterManual(nowMs, cfg);
      uint32_t durationS = req.durationS > 0 ? req.durationS : cfg.valve.maxOpenS;
      if (durationS > cfg.valve.maxOpenS) durationS = cfg.valve.maxOpenS;
      g_manualOpenUntilMs = nowMs + durationS * 1000UL;
      emitTransition(nowMs, VALVE_STATE_OPEN, REASON_MANUAL_OPEN, NAN);
      break;
    }
    case VALVE_CMD_CLOSE:
      enterManual(nowMs, cfg);
      g_manualOpenUntilMs = 0;
      emitTransition(nowMs, VALVE_STATE_CLOSED, REASON_MANUAL_CLOSE, NAN);
      break;
    case VALVE_CMD_AUTO:
      g_mode = VALVE_MODE_AUTO;
      g_manualUntilMs = 0;
      g_manualOpenUntilMs = 0;
      g_openStreak = 0;
      g_closeStreak = 0;
      emitTransition(nowMs, VALVE_STATE_CLOSED, REASON_MANUAL_AUTO_EXPIRED, NAN);
      g_reason = REASON_MANUAL_AUTO_EXPIRED;
      break;
    default:
      applied = false;
      error = "unknown_type";
      break;
  }

  recordHistory(req.commandId, applied, error, g_state);
  pushResult(req.commandId, applied, error, g_state, false);
}

}  // namespace

// ============================================================================
//  API
// ============================================================================

const char* valveStateText(uint8_t state) {
  return state == VALVE_STATE_OPEN ? "open" : "closed";
}

void valveSetTransitionHandler(ValveTransitionHandler handler) {
  g_transitionHandler = handler;
}

void valveSetSimulated(bool simulated) { g_simulated = simulated; }

void valveBegin() {
  // Fail-closed: tulis level SEBELUM pinMode agar tidak ada glitch LOW.
  digitalWrite(PIN_VALVE, HIGH);
  pinMode(PIN_VALVE, OUTPUT);
  digitalWrite(PIN_VALVE, HIGH);

  g_state = VALVE_STATE_CLOSED;
  g_mode = VALVE_MODE_AUTO;
  g_reason = REASON_BOOT_FAIL_CLOSED;
  g_changedAt = 0;
  g_closedAtMs = millis();
  g_purgeActive = false;
  g_lastPurgeMs = millis();
  g_everOpened = false;
  g_manualUntilMs = 0;
  g_manualOpenUntilMs = 0;
  g_openStreak = 0;
  g_closeStreak = 0;
  for (uint8_t i = 0; i < COMMAND_HISTORY; i++) g_history[i].id[0] = '\0';
  g_historyCount = 0;
  g_historyNext = 0;
  g_queueHead = g_queueTail = 0;
  g_resultHead = g_resultTail = 0;

  Serial.printf("[VALVE] boot fail-closed: GPIO%d=HIGH\n", PIN_VALVE);
}

ValveStatus valveStatus() {
  ValveStatus s;
  s.state = g_state;
  s.mode = g_mode;
  s.reason = g_reason;
  s.changedAtEpoch = g_changedAt;
  s.lastTriggerValue = g_lastTriggerValue;
  s.purgeActive = g_purgeActive;
  s.simulated = g_simulated;
  return s;
}

bool valveEnqueueCommand(const ValveCommandRequest& req) {
  bool ok = false;
  portENTER_CRITICAL(&g_queueMux);
  const uint8_t next = (g_queueTail + 1) % COMMAND_QUEUE_LEN;
  if (next != g_queueHead) {
    g_queue[g_queueTail] = req;
    g_queueTail = next;
    ok = true;
  }
  portEXIT_CRITICAL(&g_queueMux);
  return ok;
}

bool valvePollCommandResult(ValveCommandResult* out) {
  bool ok = false;
  portENTER_CRITICAL(&g_resultMux);
  if (g_resultHead != g_resultTail) {
    *out = g_results[g_resultHead];
    g_resultHead = (g_resultHead + 1) % RESULT_QUEUE_LEN;
    ok = true;
  }
  portEXIT_CRITICAL(&g_resultMux);
  return ok;
}

void valveTick(uint32_t nowMs, const TelemetryRecord* measurement,
               bool newMeasurement) {
  const RuntimeConfig cfg = configSnapshot();
  bool allowAutomatic = true;

  // -------------------------------------------------------------- perintah manual
  for (;;) {
    ValveCommandRequest req;
    bool haveWork = false;
    portENTER_CRITICAL(&g_queueMux);
    if (g_queueHead != g_queueTail) {
      req = g_queue[g_queueHead];
      g_queueHead = (g_queueHead + 1) % COMMAND_QUEUE_LEN;
      haveWork = true;
    }
    portEXIT_CRITICAL(&g_queueMux);
    if (!haveWork) break;
    executeCommand(req, nowMs);
  }

  // Kembali ke AUTO setelah manual_override_max_min.
  if (g_mode == VALVE_MODE_MANUAL && g_manualUntilMs > 0 &&
      (int32_t)(nowMs - g_manualUntilMs) >= 0) {
    g_mode = VALVE_MODE_AUTO;
    g_manualUntilMs = 0;
    g_manualOpenUntilMs = 0;
    Serial.println(F("[VALVE] manual berakhir, kembali AUTO"));
    emitTransition(nowMs, VALVE_STATE_CLOSED, REASON_MANUAL_AUTO_EXPIRED, NAN);
    g_reason = REASON_MANUAL_AUTO_EXPIRED;
  }

  // Buka manual dengan durasi terbatas.
  if (g_mode == VALVE_MODE_MANUAL && g_state == VALVE_STATE_OPEN &&
      g_manualOpenUntilMs > 0 && (int32_t)(nowMs - g_manualOpenUntilMs) >= 0) {
    g_manualOpenUntilMs = 0;
    emitTransition(nowMs, VALVE_STATE_CLOSED, REASON_MANUAL_TIMEOUT, NAN);
  }

  // -------------------------------------------------------------- batas keamanan
  // Berlaku untuk AUTO maupun MANUAL: katup tidak pernah terbuka > max_open_s.
  if (g_state == VALVE_STATE_OPEN) {
    const uint32_t maxOpenMs = (uint32_t)cfg.valve.maxOpenS * 1000UL;
    if ((uint32_t)(nowMs - g_openedAtMs) >= maxOpenMs) {
      emitTransition(nowMs, VALVE_STATE_CLOSED, REASON_MAX_OPEN_REACHED, NAN);
    }
  }

  if (g_mode == VALVE_MODE_MANUAL) {
    allowAutomatic = false;
  }

  // -------------------------------------------------------------- snapshot otomasi
  // Nilai alkohol hanya diperbarui saat ada agregat baru; tick 1 s memakai
  // nilai terakhir. Ini mencegah purge berkedip di antara publish.
  if (newMeasurement && measurement) {
    g_lastEthanolValue = measurement->ethanolMgL;
    g_lastEthanolUsable = !isnan(measurement->ethanolMgL);
  }

  // -------------------------------------------------------------- purge fallback
  // r0_kohm == null => ethanol NaN => otomasi nonaktif, purge tetap jalan
  // (PRD §12.4).
  const bool ethanolUsable = g_lastEthanolUsable;

  if (!allowAutomatic) {
    return;
  }

  const bool purgeWanted = cfg.valve.fallbackPurgeEnabled && !ethanolUsable;

  if (!purgeWanted) {
    if (g_purgeActive) {
      g_purgeActive = false;
      g_lastPurgeMs = nowMs;
      if (g_state == VALVE_STATE_OPEN) {
        emitTransition(nowMs, VALVE_STATE_CLOSED, REASON_FALLBACK_PURGE_END, NAN);
      }
    }
  } else if (!g_purgeActive) {
    const uint32_t intervalMs =
        (uint32_t)cfg.valve.fallbackPurgeIntervalS * 1000UL;
    if ((uint32_t)(nowMs - g_lastPurgeMs) >= intervalMs) {
      g_purgeActive = true;
      g_purgeStartedMs = nowMs;
      emitTransition(nowMs, VALVE_STATE_OPEN, REASON_FALLBACK_PURGE_START, NAN);
    }
  } else {
    // Jangan pernah melebihi max_open_s, bahkan untuk config lama di NVS.
    const uint16_t purgeDurS =
        cfg.valve.fallbackPurgeDurationS < cfg.valve.maxOpenS
            ? cfg.valve.fallbackPurgeDurationS
            : cfg.valve.maxOpenS;
    const uint32_t durationMs = (uint32_t)purgeDurS * 1000UL;
    if ((uint32_t)(nowMs - g_purgeStartedMs) >= durationMs) {
      g_purgeActive = false;
      g_lastPurgeMs = nowMs;
      if (g_state == VALVE_STATE_OPEN) {
        emitTransition(nowMs, VALVE_STATE_CLOSED, REASON_FALLBACK_PURGE_END, NAN);
      }
    }
  }

  if (!ethanolUsable) {
    // Sensor invalid di luar jendela purge => tutup.
    if (g_state == VALVE_STATE_OPEN && !g_purgeActive) {
      emitTransition(nowMs, VALVE_STATE_CLOSED, REASON_SENSOR_INVALID, NAN);
    }
    g_openStreak = 0;
    g_closeStreak = 0;
    return;
  }

  if (g_purgeActive) {
    // Purge sedang berjalan; jangan tabrakan dengan otomasi alkohol.
    return;
  }

  // -------------------------------------------------------------- otomasi alkohol
  // Konfirmasi hanya dihitung saat ada agregat baru (tiap publish interval).
  if (!newMeasurement || isnan(g_lastEthanolValue)) return;

  const float value = g_lastEthanolValue;

  if (value >= cfg.valve.openThreshold) {
    if (g_openStreak < 0xFFFF) g_openStreak++;
  } else {
    g_openStreak = 0;
  }
  if (value <= cfg.valve.closeThreshold) {
    if (g_closeStreak < 0xFFFF) g_closeStreak++;
  } else {
    g_closeStreak = 0;
  }

  if (g_state == VALVE_STATE_CLOSED &&
      g_openStreak >= cfg.valve.openConfirmSamples) {
    const uint32_t minClosedMs = (uint32_t)cfg.valve.minClosedS * 1000UL;
    const bool cooldownPassed =
        !g_everOpened || (uint32_t)(nowMs - g_closedAtMs) >= minClosedMs;
    if (cooldownPassed) {
      emitTransition(nowMs, VALVE_STATE_OPEN, REASON_ABOVE_OPEN_THRESHOLD, value);
    }
  } else if (g_state == VALVE_STATE_OPEN &&
             g_closeStreak >= cfg.valve.closeConfirmSamples) {
    emitTransition(nowMs, VALVE_STATE_CLOSED, REASON_BELOW_CLOSE_THRESHOLD, value);
  }
}
