#pragma once

// ============================================================================
//  VALVE — state machine katup (PRD §10.3, FR-05, FR-06)
// ----------------------------------------------------------------------------
//  Logika katup HANYA di firmware (CONVENTIONS §5). Semua state hanya diubah
//  dari task loop; perintah manual masuk lewat antrean agar tidak ada race.
// ============================================================================

#include <Arduino.h>

#include "app-config.h"
#include "telemetry.h"

struct ValveStatus {
  uint8_t state = VALVE_STATE_CLOSED;
  uint8_t mode = VALVE_MODE_AUTO;
  uint8_t reason = REASON_BOOT_FAIL_CLOSED;
  int64_t changedAtEpoch = 0;
  // Nilai pemicu transisi terakhir (mg/L). NaN untuk aksi manual/purge.
  // Dipakai agar telemetry pada detik transisi membawa angka yang benar-benar
  // memicu keputusan, bukan nilai agregat berikutnya.
  float lastTriggerValue = NAN;
  bool purgeActive = false;
  bool simulated = false;
};

enum ValveCommandType : uint8_t {
  VALVE_CMD_OPEN = 0,
  VALVE_CMD_CLOSE = 1,
  VALVE_CMD_AUTO = 2,
};

struct ValveCommandRequest {
  char commandId[48];
  uint8_t type;
  uint16_t durationS;   // 0 = pakai max_open_s / sampai AUTO
  int64_t expiresAt;    // 0 = tanpa batas
};

void valveBegin();  // fail-closed: GPIO17 HIGH sebelum pinMode

// Panggil tiap 1 s. `measurement` adalah agregat terbaru; `newMeasurement`
// true hanya sekali saat agregat baru dibuat, sehingga konfirmasi N sampel
// mengikuti irama publish (10 s), bukan irama evaluasi 1 s.
void valveTick(uint32_t nowMs, const TelemetryRecord* measurement,
               bool newMeasurement);

ValveStatus valveStatus();
const char* valveStateText(uint8_t state);

// Antre perintah manual dari task jaringan. Return false bila antrean penuh.
bool valveEnqueueCommand(const ValveCommandRequest& req);

// Hasil eksekusi perintah, untuk ACK. Return false bila tidak ada hasil baru.
struct ValveCommandResult {
  char commandId[48];
  bool applied;
  const char* error;   // pointer statis, boleh nullptr
  uint8_t valveState;
  bool duplicate;
};
bool valvePollCommandResult(ValveCommandResult* out);

// Event transisi diteruskan ke task jaringan untuk publish `event`.
using ValveTransitionHandler = void (*)(const char* from, const char* to,
                                        const char* reason, float triggerValue,
                                        bool simulated, int64_t atEpoch);
void valveSetTransitionHandler(ValveTransitionHandler handler);

// Tandai keputusan saat ini berasal dari injeksi simulasi (build dev).
void valveSetSimulated(bool simulated);
