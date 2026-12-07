#pragma once

// ============================================================================
//  APP-CONFIG — config runtime dari NVS / MQTT (PRD §12.4)
// ----------------------------------------------------------------------------
//  Satu sumber kebenaran: JSON. Default = JSON bawaan, config dari broker
//  divalidasi lalu disimpan apa adanya ke NVS. Parser hanya satu tempat.
//
//  Semua akses lintas task memakai configSnapshot() agar tidak ada float yang
//  terbaca setengah jadi saat task jaringan menerapkan config baru.
// ============================================================================

#include <Arduino.h>
#include <ArduinoJson.h>

#include "settings.h"

// ---------------------------------------------------------------- mode & state
enum ValveModeId : uint8_t { VALVE_MODE_AUTO = 0, VALVE_MODE_MANUAL = 1 };
enum ValveStateId : uint8_t { VALVE_STATE_CLOSED = 0, VALVE_STATE_OPEN = 1 };

// ---------------------------------------------------------------- kalibrasi
struct PhCalibration {
  bool valid = false;      // dua titik lengkap & masuk akal
  float v1 = 0.0f;
  float ph1 = 4.01f;
  float v2 = 0.0f;
  float ph2 = 6.86f;
  int64_t calibratedAtEpoch = 0;
};

struct Mq3Calibration {
  bool r0Valid = false;    // false => otomasi alkohol NONAKTIF (PRD §12.4)
  float r0Kohm = 0.0f;
  // Modul MQ-3 unit ini terukur RL = 1,0 kΩ (multimeter, daya lepas, 2 Des
  // 2026). Sebelumnya 10 kΩ dipakai sebagai asumsi dan membuat R0 terbaca
  // 183,1 kΩ — sepuluh kali terlalu besar. Nilai ini hasil ukur, bukan
  // kekeliruan; ubah hanya bila resistor fisiknya benar-benar diganti, dan
  // ganti r0Kohm bersamaan. Lihat docs/HARDWARE.md §7.1.
  float rlKohm = 1.0f;
  float vcc = 5.0f;
  float a = 0.4f;
  float b = -1.43f;
  int64_t calibratedAtEpoch = 0;
};

struct ThresholdConfig {
  // Suhu must: irisan literatur — proses 20-30 °C ([2]), terkontrol 24-32 °C
  // ([3]), kritis > 30 °C ([2]). 24/30 dipakai agar peringatan atas sejalan
  // dengan ambang kritis, bukan dengan batas atas percobaan inokulasi.
  float suhuMustMin = 24.0f;
  float suhuMustMax = 30.0f;
  // Suhu & RH udara: TIDAK ada rujukan literatur yang dipakai laporan.
  // Nilai ini asumsi konteks lingkungan, bukan acuan proses.
  float suhuUdaraMin = 18.0f;
  float suhuUdaraMax = 32.0f;
  float kelembabanMin = 60.0f;
  float kelembabanMax = 90.0f;
  // pH lendir: awal 5,29-5,41 dan akhir 3,90-4,50 ([1]). Batas 3,9/5,4
  // membatasi peringatan ke rentang proses yang benar-benar teramati.
  float phMin = 3.9f;
  float phMax = 5.4f;
  float ethanolHigh = 2.0f;
};

struct ValveConfig {
  uint8_t mode = VALVE_MODE_AUTO;
  float openThreshold = 1.0f;
  float closeThreshold = 0.6f;
  uint16_t openConfirmSamples = 3;
  uint16_t closeConfirmSamples = 3;
  uint16_t maxOpenS = 120;
  uint16_t minClosedS = 60;
  uint16_t manualOverrideMaxMin = 60;
  bool fallbackPurgeEnabled = true;
  uint16_t fallbackPurgeIntervalS = 600;
  uint16_t fallbackPurgeDurationS = 30;
};

struct RuntimeConfig {
  uint32_t version = 0;
  uint16_t publishIntervalS = 10;
  uint16_t heartbeatS = 30;
  float adsVdd = 5.0f;
  float phDividerRatio = 1.0f;
  float mq3DividerRatio = 1.0f;
  PhCalibration ph;
  Mq3Calibration mq3;
  ThresholdConfig thresholds;
  ValveConfig valve;
};

enum ConfigApplyResult : uint8_t { CONFIG_APPLIED = 0, CONFIG_REJECTED = 1 };

// ---------------------------------------------------------------- API
void configBegin();  // muat default + NVS (dipanggil sekali di setup)

RuntimeConfig configSnapshot();

// Terapkan JSON config dari broker. Menulis alasan penolakan ke errOut.
// Saat sukses, config langsung aktif (tanpa restart) dan disimpan ke NVS.
ConfigApplyResult configApplyJson(const char* json, size_t len, char* errOut,
                                  size_t errOutLen, uint32_t* appliedVersion);

// Default PRD §10.2 dalam bentuk JSON.
const char* configDefaultJson();

// Config AKTIF dalam bentuk JSON (untuk perintah serial CFG).
const char* configActiveJson();

// Dipanggil dari task jaringan: menyimpan config yang menunggu ke NVS.
void configFlushPending();

const char* valveModeName(uint8_t mode);
const char* valveStateName(uint8_t state);
uint8_t valveModeFromName(const char* name);
