// ============================================================================
//  SENSORS — implementasi
// ----------------------------------------------------------------------------
//  ADS1115 dibaca satu konversi per pemanggilan sensorsStep() sehingga loop
//  tidak pernah menunggu 5 konversi sekaligus. Siklus penuh = 4 kanal x 5
//  sampel = 20 konversi (~160 ms @128 SPS), jauh di bawah interval 2 s.
// ============================================================================

#include "sensors.h"

#include <Adafruit_ADS1X15.h>
#include <DallasTemperature.h>
#include <OneWire.h>

#include "dht22.h"
#include <Wire.h>
#include <math.h>

namespace {

constexpr uint8_t ADS_ADDR = 0x48;
constexpr uint8_t MEDIAN_N = 5;
constexpr uint8_t ADS_CHANNELS = 4;          // A0..A3
constexpr uint16_t ADS_CONV_TIMEOUT_MS = 40; // > 7.8 ms @128SPS
constexpr uint16_t ADS_MIN_POLL_MS = 8;      // jangan polling register lebih cepat
constexpr uint8_t ADS_BUS_ERR_LIMIT = 3;
constexpr uint16_t ADS_REINIT_BACKOFF_MS = 5000;
constexpr uint16_t DS_CONVERSION_MS = 800;   // resolusi 12-bit butuh 750 ms
constexpr uint16_t DHT_INTERVAL_MS = 2100;    // DHT22 butuh >= 2 s antar sampel
constexpr uint32_t I2C_CLOCK_HZ = 100000;
constexpr uint16_t I2C_TIMEOUT_MS = 10;      // default 50 ms terlalu lama

// Batas validitas PRD §10.1
constexpr float PH_V_MIN = 0.1f;
constexpr float PH_V_MAX = 3.5f;
constexpr float MQ3_V_MIN = 0.05f;
constexpr float TEMP_MIN_C = -10.0f;
constexpr float TEMP_MAX_C = 60.0f;
constexpr float RH_MIN_PCT = 0.0f;
constexpr float RH_MAX_PCT = 100.0f;

Adafruit_ADS1115 g_ads;
OneWire g_oneWire(PIN_DS18B20);
DallasTemperature g_ds(&g_oneWire);

portMUX_TYPE g_mux = portMUX_INITIALIZER_UNLOCKED;
SensorSnapshot g_snapshot;

// ---------------------------------------------------------------- ADS state
enum AdsPhase : uint8_t { ADS_CONVERTING, ADS_IDLE };
AdsPhase g_adsPhase = ADS_CONVERTING;
uint8_t g_adsChannel = 0;
uint8_t g_adsSample = 0;
uint32_t g_adsStartMs = 0;
float g_adsSamples[ADS_CHANNELS][MEDIAN_N];
uint8_t g_adsBusErrors = 0;
uint16_t g_adsReinitCount = 0;
uint32_t g_adsLastInitMs = 0;
bool g_adsCycleReady = false;  // minimal satu siklus penuh sudah terkumpul

// ---------------------------------------------------------------- DS18B20 state
bool g_dsPending = false;
uint32_t g_dsRequestedMs = 0;

// ---------------------------------------------------------------- DHT state
uint32_t g_dhtLastAttemptMs = 0;
bool g_dhtLastOk = false;
// Diagnostik driver DHT22 sendiri: lama pembacaan & status pin mengambang.
// Dipakai log serial supaya masalah kabel terlihat tanpa menebak.
uint32_t g_dhtLastDurationUs = 0;
bool g_dhtPinFloating = false;

// ---------------------------------------------------------------- simulasi
bool g_simEnabled = false;
float g_simEthanol = NAN;

// Uji dev: paksa kegagalan konversi selama jendela waktu tertentu agar cukup
// untuk melewati batas 3 bus error (AC M1.8). Tidak aktif di production.
uint32_t g_forceAdsFailUntilMs = 0;

float medianOf(float* values, uint8_t n) {
  for (uint8_t i = 1; i < n; i++) {  // insertion sort, n = 5
    const float key = values[i];
    int8_t j = (int8_t)i - 1;
    while (j >= 0 && values[j] > key) {
      values[j + 1] = values[j];
      j--;
    }
    values[j + 1] = key;
  }
  return values[n / 2];
}

bool initAds() {
  g_ads.setGain(GAIN_TWOTHIRDS);
  g_ads.setDataRate(RATE_ADS1115_128SPS);
  const bool ok = g_ads.begin(ADS_ADDR);
  g_adsLastInitMs = millis();
  return ok;
}

void publishSnapshot(const SensorSnapshot& next) {
  portENTER_CRITICAL(&g_mux);
  g_snapshot = next;
  portEXIT_CRITICAL(&g_mux);
}

// ---------------------------------------------------------------- konversi PRD §10.1
float phFromTwoPoint(const PhCalibration& cal, float volts) {
  if (!cal.valid) return NAN;  // belum terkalibrasi => null, bukan angka karangan
  const float denom = cal.v1 - cal.v2;
  if (fabsf(denom) < 1e-6f) return NAN;
  float ph = cal.ph1 + (cal.v1 - volts) * (cal.ph2 - cal.ph1) / denom;
  if (!isfinite(ph)) return NAN;
  return constrain(ph, 0.0f, 14.0f);
}

float mq3RsKohm(const Mq3Calibration& cal, float volts) {
  if (!(volts > MQ3_V_MIN) || !(volts < cal.vcc)) return NAN;
  return ((cal.vcc - volts) / volts) * cal.rlKohm;
}

float ethanolFromVolts(const Mq3Calibration& cal, float volts) {
  if (!cal.r0Valid || !(cal.r0Kohm > 0.0f)) return NAN;  // PRD §12.4
  const float rs = mq3RsKohm(cal, volts);
  if (isnan(rs)) return NAN;
  const float ratio = rs / cal.r0Kohm;
  if (!(ratio > 0.0f)) return NAN;
  const float mgL = cal.a * powf(ratio, cal.b);
  return isfinite(mgL) ? mgL : NAN;
}

void recomputeAnalog(SensorSnapshot* snap) {
  const RuntimeConfig cfg = configSnapshot();

  float ph[MEDIAN_N], mq[MEDIAN_N], a0[MEDIAN_N], a1[MEDIAN_N];
  for (uint8_t i = 0; i < MEDIAN_N; i++) {
    ph[i] = g_adsSamples[2][i];
    mq[i] = g_adsSamples[3][i];
    a0[i] = g_adsSamples[0][i];
    a1[i] = g_adsSamples[1][i];
  }

  const float phVolts = medianOf(ph, MEDIAN_N) * cfg.phDividerRatio;
  const float mqVolts = medianOf(mq, MEDIAN_N) * cfg.mq3DividerRatio;

  snap->phV = phVolts;  // selalu dikirim untuk panel kalibrasi
  snap->mq3V = mqVolts;
  snap->auxV0 = medianOf(a0, MEDIAN_N);  // diagnostik, bukan keputusan
  snap->auxV1 = medianOf(a1, MEDIAN_N);

  snap->phVoltageOk = (phVolts >= PH_V_MIN && phVolts <= PH_V_MAX);
  // MQ-3 valid bila di atas ambang PRD §10.1 dan di bawah Vcc modul.
  snap->mq3VoltageOk = (mqVolts > MQ3_V_MIN && mqVolts < cfg.mq3.vcc);

  snap->ph = snap->phVoltageOk ? phFromTwoPoint(cfg.ph, phVolts) : NAN;
  // ethanol null bila R0 belum diisi (belum terkalibrasi) walau tegangan valid.
  snap->ethanolMgL = ethanolFromVolts(cfg.mq3, mqVolts);
}

// ---------------------------------------------------------------- satu langkah ADS
// Return true bila ada satu nilai sampel baru masuk.
// Polling register config dibatasi >= 8 ms agar bus I2C tidak dibanjiri
// (satu konversi 128 SPS = 7.8 ms). Tanpa batas ini loop melakukan ribuan
// transaksi I2C per detik dan mengganggu pembacaan DHT22.
bool adsStep(uint32_t nowMs) {
  if (g_adsPhase == ADS_CONVERTING) {
    if ((uint32_t)(nowMs - g_adsStartMs) < ADS_MIN_POLL_MS) return false;

    bool complete = g_ads.conversionComplete();
#if KOPI_DEV_FEATURES
    if (g_forceAdsFailUntilMs != 0 &&
        (int32_t)(g_forceAdsFailUntilMs - nowMs) > 0) {
      complete = false;  // perlakukan seperti bus error
    }
#endif
    const bool timeout = (uint32_t)(nowMs - g_adsStartMs) > ADS_CONV_TIMEOUT_MS;
    if (!complete && !timeout) return false;

    if (!complete) {
      if (++g_adsBusErrors >= ADS_BUS_ERR_LIMIT) {
        g_adsBusErrors = 0;
        if (nowMs - g_adsLastInitMs >= ADS_REINIT_BACKOFF_MS) {
          // Re-init bus hanya di sini: saat error, bukan di jalur normal.
          Wire.end();
          Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, I2C_CLOCK_HZ);
          Wire.setTimeOut(I2C_TIMEOUT_MS);
          g_adsReinitCount++;
          const bool ok = initAds();
          Serial.printf("[ADS] re-init I2C #%u -> %s\n", g_adsReinitCount,
                        ok ? "OK" : "GAGAL");
          if (!ok) {
            SensorSnapshot snap = sensorsSnapshot();
            snap.adsPresent = false;
            snap.adsReinitCount = g_adsReinitCount;
            publishSnapshot(snap);
          }
        }
      }
      g_adsPhase = ADS_IDLE;
      return false;
    }

    g_adsBusErrors = 0;
    const int16_t raw = g_ads.getLastConversionResults();
    g_adsSamples[g_adsChannel][g_adsSample] = g_ads.computeVolts(raw);
    g_adsSample++;
    if (g_adsSample >= MEDIAN_N) {
      g_adsSample = 0;
      g_adsChannel++;
      if (g_adsChannel >= ADS_CHANNELS) {
        g_adsChannel = 0;
        g_adsCycleReady = true;
      }
    }
  }

  // Mulai konversi berikutnya (juga menjadi jalan keluar dari ADS_IDLE).
  g_ads.startADCReading(MUX_BY_CHANNEL[g_adsChannel], /*continuous=*/false);
  g_adsStartMs = nowMs;
  g_adsPhase = ADS_CONVERTING;
  return true;
}

}  // namespace

// ============================================================================
//  API
// ============================================================================

void sensorsBegin() {
  // Hanya siapkan state; semua akses I2C dilakukan di task sensor (core 0).
  for (uint8_t c = 0; c < ADS_CHANNELS; c++) {
    for (uint8_t i = 0; i < MEDIAN_N; i++) g_adsSamples[c][i] = NAN;
  }
  Serial.println(F("[SENSOR] ADS1115 + DHT22 + DS18B20 di task sensor core 0"));
}

bool sensorsAdsPresent() {
  SensorSnapshot s = sensorsSnapshot();
  return s.adsPresent;
}

// Satu langkah ADS1115. Dipanggil HANYA dari task sensor (core 0): re-init
// I2C dapat memblokir hingga ~10 ms per transaksi, jadi tidak boleh di loop.
bool adsServiceStep(uint32_t nowMs) {
  bool changed = false;
  // -------------------------------------------------------------- ADS1115
  if (!g_snapshot.adsPresent) {
    if (nowMs - g_adsLastInitMs >= ADS_REINIT_BACKOFF_MS) {
      const bool ok = initAds();
      if (ok) {
        SensorSnapshot snap = sensorsSnapshot();
        snap.adsPresent = true;
        snap.adsReinitCount = g_adsReinitCount;
        publishSnapshot(snap);
        Serial.println(F("[ADS] terdeteksi kembali"));
        changed = true;
      }
    }
  } else {
    adsStep(nowMs);
    if (g_adsCycleReady) {
      g_adsCycleReady = false;
      SensorSnapshot snap = sensorsSnapshot();
      recomputeAnalog(&snap);
      snap.adsPresent = true;
      snap.adsReinitCount = g_adsReinitCount;
      publishSnapshot(snap);
      changed = true;
    }
  }

  return changed;
}

SensorSnapshot sensorsSnapshot() {
  SensorSnapshot copy;
  portENTER_CRITICAL(&g_mux);
  copy = g_snapshot;
  portEXIT_CRITICAL(&g_mux);
  return copy;
}

float sensorsReadPhVoltsBlocking() {
  // Nama dipertahankan agar pemanggil tidak berubah, tetapi implementasinya
  // tidak lagi memblokir: memakai median 5 sampel terakhir. Saat kalibrasi
  // probe dicelup 30-60 s, sehingga nilai ini sudah stabil dan representatif.
  // Ini menghindari akses ADS1115 dari core 1 yang bisa menahan bus.
  const SensorSnapshot snap = sensorsSnapshot();
  return snap.phVoltageOk || !isnan(snap.phV) ? snap.phV : NAN;
}

void sensorsForceAdsFailures(uint32_t durationMs) {
  g_forceAdsFailUntilMs = millis() + durationMs;
}

void sensorsReadAdsRaw(float volts[4], int16_t counts[4], float* fullScale) {
  // Gain TWOTHIRDS (±6,144 V) dipakai tetap di initAds(); 32768 count = 6,144 V.
  // PH/MQ3 di snapshot sudah dikali divider ratio, jadi dibagi lagi di sini
  // supaya yang tercetak adalah tegangan PIN, sesuai yang dibaca multimeter.
  const SensorSnapshot snap = sensorsSnapshot();
  const RuntimeConfig cfg = configSnapshot();
  const float phPin = cfg.phDividerRatio > 0.0f ? snap.phV / cfg.phDividerRatio : NAN;
  const float mqPin = cfg.mq3DividerRatio > 0.0f ? snap.mq3V / cfg.mq3DividerRatio : NAN;
  const float raw[4] = {snap.auxV0, snap.auxV1, phPin, mqPin};
  const float scale = 6.144f;
  for (uint8_t i = 0; i < 4; i++) {
    volts[i] = raw[i];
    counts[i] = isfinite(raw[i])
                    ? (int16_t)lroundf(raw[i] / scale * 32768.0f)
                    : 0;
  }
  if (fullScale) *fullScale = scale;
}

void sensorsSetSimulatedEthanol(float mgL, bool enabled) {
  g_simEnabled = enabled;
  g_simEthanol = enabled ? mgL : NAN;
}

bool sensorsSimulatedEthanolEnabled() { return g_simEnabled; }
float sensorsSimulatedEthanol() { return g_simEthanol; }

// ============================================================================
//  Task sensor (core 0): ADS1115 + DS18B20 + DHT22
// ============================================================================
void sensorsBeginAds() {
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, I2C_CLOCK_HZ);
  Wire.setTimeOut(I2C_TIMEOUT_MS);
  {
    SensorSnapshot snap = sensorsSnapshot();
    snap.adsPresent = initAds();
    snap.adsReinitCount = g_adsReinitCount;
    publishSnapshot(snap);
  }
  if (!sensorsAdsPresent()) {
    Serial.println(F("[ADS] tidak terdeteksi @0x48 (cek SDA=21/SCL=22/ADDR=GND)"));
  }
}

namespace {

void slowSensorTask(void* arg) {
  (void)arg;
  // ADS1115 juga di sini: konversi + re-init I2C tidak boleh di jalur loop.
  sensorsBeginAds();
  g_ds.begin();
  g_ds.setWaitForConversion(false);
  {
    SensorSnapshot snap = sensorsSnapshot();
    snap.dsPresent = (g_ds.getDeviceCount() > 0);
    publishSnapshot(snap);
  }
  if (g_ds.getDeviceCount() > 0) {
    g_ds.requestTemperatures();
    g_dsPending = true;
    g_dsRequestedMs = millis();
  }

  for (;;) {
    const uint32_t nowMs = millis();
    adsServiceStep(nowMs);  // ~1 konversi per tick 5 ms
    bool changed = false;
  // -------------------------------------------------------------- DS18B20
  if (g_dsPending && (nowMs - g_dsRequestedMs) >= DS_CONVERSION_MS) {
    const float t = g_ds.getTempCByIndex(0);
    g_dsPending = false;
    SensorSnapshot snap = sensorsSnapshot();
    if (t == DEVICE_DISCONNECTED_C || !isfinite(t) || t < TEMP_MIN_C ||
        t > TEMP_MAX_C) {
      snap.mustC = NAN;
      snap.dsPresent = false;
      Serial.println(F("[DS18B20] invalid/null (probe dicabut atau rusak)"));
    } else {
      snap.mustC = t;
      snap.dsPresent = true;
    }
    publishSnapshot(snap);
    changed = true;
  }

  if (!g_dsPending) {
    if (g_ds.getDeviceCount() > 0) {
      g_ds.requestTemperatures();  // async: tidak menunggu 750 ms
      g_dsPending = true;
      g_dsRequestedMs = nowMs;
    } else {
      // Deteksi ulang probe yang dipasang kembali; murah dan jarang.
      static uint32_t lastProbe = 0;
      if (nowMs - lastProbe >= 10000) {
        lastProbe = nowMs;
        g_ds.begin();
        if (g_ds.getDeviceCount() > 0) {
          g_ds.setWaitForConversion(false);
          SensorSnapshot snap = sensorsSnapshot();
          snap.dsPresent = true;
          publishSnapshot(snap);
          Serial.println(F("[DS18B20] terdeteksi kembali"));
          changed = true;
        }
      }
    }
  }

  // -------------------------------------------------------------- DHT22
  // DHT22 butuh >= 2 s antar sampel. Dipakai 2100 ms, bukan SAMPLE_INTERVAL_MS
  // (2000 ms): tanpa margin, percobaan bisa jatuh di 1999 ms dan ditolak sensor.
  if (nowMs - g_dhtLastAttemptMs >= DHT_INTERVAL_MS) {
    g_dhtLastAttemptMs = nowMs;
    // Driver sendiri (dht22.cpp): tanpa `noInterrupts()` gaya library DHT,
    // tetapi mengunci interrupt HANYA selama frame 40 bit (<=12 ms, terukur
    // ~6 ms). Diperlukan karena task ini berbagi core 0 dengan WiFi/TLS/MQTT:
    // preemption di tengah bit-banging membalik bit dan merusak checksum
    // (~50% frame gagal, 29 Nov 2026). Library DHT 1.4.7 mengunci hingga
    // 41 ms dengan timeout 1 ms per pulsa dan memicu INT_WDT (TASKS M1.8).
    dht22::Reading r{};
    const bool dhtOk = dht22::read(PIN_DHT22, &r);
    const float rh = dhtOk ? r.humidityPct : NAN;
    const float t = dhtOk ? r.temperatureC : NAN;
    const bool rhOk = isfinite(rh) && rh >= RH_MIN_PCT && rh <= RH_MAX_PCT;
    const bool tOk = isfinite(t) && t >= TEMP_MIN_C && t <= TEMP_MAX_C;
    g_dhtLastDurationUs = r.durationUs;
    g_dhtPinFloating = r.pinFloating;

    SensorSnapshot snap = sensorsSnapshot();
    if (rhOk && tOk) {
      snap.humidityPct = rh;
      snap.airC = t;
      snap.dhtFailStreak = 0;
      if (!g_dhtLastOk) Serial.println(F("[DHT22] OK"));
    } else {
      snap.humidityPct = NAN;
      snap.airC = NAN;
      if (snap.dhtFailStreak < 0xFFFF) snap.dhtFailStreak++;
      // Retry otomatis pada siklus >= 2 s berikutnya.
      if (snap.dhtFailStreak == 1 || (snap.dhtFailStreak % 30) == 0) {
        // Sertakan alasan supaya kegagalan bisa didiagnosis dari serial:
        // bit kurang = timeout, checksum salah = frame rusak, pin mengambang =
        // tidak ada jawaban sama sekali. Tanpa ini semua kegagalan tampak sama
        // dan diagnosis berputar ke wiring padahal masalahnya timing.
        Serial.printf("[DHT22] gagal %u x, %lu us, bit=%u %s\n",
                      snap.dhtFailStreak, (unsigned long)g_dhtLastDurationUs,
                      (unsigned)r.bitsRead,
                      r.pinFloating
                          ? "PIN MENGGANTUNG"
                          : (r.bitsRead < 40 ? "TIMEOUT" : "CKSUM SALAH"));
        if (r.bitsRead > 0) {
          Serial.printf("        raw %02X %02X %02X %02X %02X (jumlah %02X vs %02X)\n",
                        r.raw[0], r.raw[1], r.raw[2], r.raw[3], r.raw[4],
                        (uint8_t)(r.raw[0] + r.raw[1] + r.raw[2] + r.raw[3]),
                        r.raw[4]);
        }
        Serial.printf("        retry >= %u ms\n", DHT_INTERVAL_MS);
      }
    }
    g_dhtLastOk = (rhOk && tOk);
    publishSnapshot(snap);
    changed = true;
  }

    (void)changed;  // snapshot sudah dipublikasikan di dalam blok
    vTaskDelay(pdMS_TO_TICKS(4));
  }
}

}  // namespace

void sensorsStartTask() {
  xTaskCreatePinnedToCore(slowSensorTask, "kopi-sensor", 4096, nullptr, 1,
                          nullptr, /*core=*/0);
}
