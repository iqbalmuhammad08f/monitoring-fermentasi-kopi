#pragma once

// ============================================================================
//  SENSORS — akuisisi non-blocking + validasi (PRD §10.1, FR-01)
// ----------------------------------------------------------------------------
//  ADS1115 dibaca INKREMENTAL: satu konversi per tick (≈7.8 ms @128 SPS),
//  bukan 5 konversi berurutan yang memblokir loop.
// ============================================================================

#include <Arduino.h>

#include "telemetry.h"

struct SensorSnapshot {
  float mustC = NAN;
  float airC = NAN;
  float humidityPct = NAN;
  float ph = NAN;        // null sampai kalibrasi 2 titik valid
  float ethanolMgL = NAN;
  float phV = NAN;
  float mq3V = NAN;
  float auxV0 = NAN;
  float auxV1 = NAN;
  uint8_t okMask = 0;
  // Validitas tegangan mentah (bukan hasil kalibrasi): dipakai untuk
  // membedakan "sensor rusak" dari "belum terkalibrasi".
  bool phVoltageOk = false;
  bool mq3VoltageOk = false;
  // Statistik kesehatan untuk serial/log.
  uint16_t dhtFailStreak = 0;
  uint16_t adsReinitCount = 0;
  bool adsPresent = false;
  bool dsPresent = false;
};

void sensorsBegin();
bool sensorsAdsPresent();

// DHT22 & DS18B20 dibaca di task sendiri (core 0).
// Alasan: DHT::read() dari library memakai timing-critical bit-banging dengan
// timeout 1 ms per pulsa. Saat sensor dicabut, satu pembacaan bisa memblokir
// ~77 ms. Itu melanggar AC M1.1 (loop < 20 ms), jadi tidak boleh di loop.
void sensorsStartTask();

// Catatan: tidak ada API sensor yang boleh dipanggil dari loop. Semua akuisisi
// (ADS1115, DHT22, DS18B20) berjalan di task sensor core 0; loop hanya membaca
// sensorsSnapshot() yang dilindungi portMUX.

// Snapshot terakhir (aman dibaca dari task lain).
SensorSnapshot sensorsSnapshot();

// Untuk kalibrasi manual: median 5 sampel channel pH (blocking ~40 ms, hanya
// dipanggil dari perintah serial, bukan loop rutin).
float sensorsReadPhVoltsBlocking();

// Diagnostik (perintah serial `ADSRAW`): tegangan pin A0..A3 apa adanya
// (sebelum pembagi) + count mentah hasil rekonstruksi dari tegangan.
// Tidak menyentuh I2C — dibaca dari snapshot task sensor core 0 — supaya
// tidak bertabrakan dengan akuisisi rutin (CONVENTIONS §5).
// `fullScale` diisi rentang gain aktif (6,144 V untuk TWOTHIRDS).
void sensorsReadAdsRaw(float volts[4], int16_t counts[4], float* fullScale);

// Override nilai alkohol untuk build dev (opsional, lihat docs/CONVENTIONS §10).
void sensorsSetSimulatedEthanol(float mgL, bool enabled);

// Uji dev: paksa kegagalan konversi ADS selama durationMs untuk memicu
// re-init I2C (M1.8).
void sensorsForceAdsFailures(uint32_t durationMs);
bool sensorsSimulatedEthanolEnabled();
float sensorsSimulatedEthanol();
