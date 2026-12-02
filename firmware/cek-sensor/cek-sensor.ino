// ============================================================================
//  CEK SENSOR — Monitoring Fermentasi Kopi
// ----------------------------------------------------------------------------
//  Sketch mandiri untuk memverifikasi wiring dan mengkalibrasi sensor di alat
//  nyata. Tidak memakai WiFi/MQTT, tidak menulis NVS, dan tidak menyentuh
//  firmware produksi di firmware/monitoring-kopi/.
//
//  Sensor:
//    - ADS1115 A0/A1 (aux), A2 (pH), A3 (MQ-3)
//    - DHT22 (suhu + kelembapan udara), driver sendiri tanpa noInterrupts()
//    - DS18B20 (suhu must), OneWire
//    - Relay katup (fail-closed saat boot)
//
//  Perintah serial:
//    HELP                  daftar perintah
//    STATUS                ringkasan pembacaan terakhir
//    REPORT                ringkasan + JSON config + snippet config.h
//    GAIN 23|1             gain TWOTHIRDS (±6,144 V) / ONE (±4,096 V)
//    CAL1 <pH> / CAL2 <pH> tangkap tegangan A2 sebagai titik kalibrasi
//    PH1 <volt> <pH>       isi titik kalibrasi 1 manual
//    PH2 <volt> <pH>       isi titik kalibrasi 2 manual
//    R0 <kohm> / RL <kohm> set nilai MQ-3
//    VALVE ON|OFF          uji relay
//    TEST [n]              ambil n sampel (default 10) + statistik
//    I2C                   scan bus I2C (ADS1115 harus 0x48)
//    RESET                 kembali ke nilai config.h/default
//
//  Build:
//    arduino-cli compile --profile esp32 firmware/cek-sensor
//    arduino-cli upload  --profile esp32 -p /dev/ttyUSB0 firmware/cek-sensor
//    python3 tools/serial-monitor.py 60
// ============================================================================

#include <Adafruit_ADS1X15.h>
#include <DallasTemperature.h>
#include <OneWire.h>
#include <Wire.h>
#include <ctype.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "dht22.h"

// ---------------------------------------------------------------- config.h
// config.h bersifat opsional: tanpa file itu sketch memakai default PRD.
#if __has_include("config.h")
#include "config.h"
#define CEK_SENSOR_CONFIG_PRESENT 1
#else
#define CEK_SENSOR_CONFIG_PRESENT 0
#endif

// ---------------------------------------------------------------- default pin
#ifndef PIN_DHT22
#define PIN_DHT22 15
#endif
#ifndef PIN_DS18B20
#define PIN_DS18B20 16
#endif
#ifndef PIN_VALVE
#define PIN_VALVE 17
#endif
#ifndef PIN_I2C_SDA
#define PIN_I2C_SDA 21
#endif
#ifndef PIN_I2C_SCL
#define PIN_I2C_SCL 22
#endif
#ifndef PIN_LED_STATUS
#define PIN_LED_STATUS 2
#endif

// ---------------------------------------------------------------- default ADS
#ifndef ADS1115_ADDR
#define ADS1115_ADDR 0x48
#endif
#ifndef ADS1115_GAIN_TWOTHIRDS
#define ADS1115_GAIN_TWOTHIRDS 1
#endif
#ifndef ADS_CH_AUX0
#define ADS_CH_AUX0 0
#endif
#ifndef ADS_CH_AUX1
#define ADS_CH_AUX1 1
#endif
#ifndef ADS_CH_PH
#define ADS_CH_PH 2
#endif
#ifndef ADS_CH_MQ3
#define ADS_CH_MQ3 3
#endif

// ---------------------------------------------------------------- sampling
#ifndef SAMPLE_INTERVAL_MS
#define SAMPLE_INTERVAL_MS 2000
#endif
#if SAMPLE_INTERVAL_MS < 2000
#error "SAMPLE_INTERVAL_MS minimal 2000 ms (DHT22 butuh jeda >=2 detik)"
#endif
#ifndef MEDIAN_N
#define MEDIAN_N 5
#endif
#if MEDIAN_N < 1
#error "MEDIAN_N minimal 1"
#endif

// ---------------------------------------------------------------- divider
#ifndef PH_DIVIDER_RATIO
#define PH_DIVIDER_RATIO 1.0f
#endif
#ifndef MQ3_DIVIDER_RATIO
#define MQ3_DIVIDER_RATIO 1.0f
#endif

// ---------------------------------------------------------------- kalibrasi
#ifndef PH_CAL_V1
#define PH_CAL_V1 0.0f
#endif
#ifndef PH_CAL_PH1
#define PH_CAL_PH1 4.01f
#endif
#ifndef PH_CAL_V2
#define PH_CAL_V2 0.0f
#endif
#ifndef PH_CAL_PH2
#define PH_CAL_PH2 6.86f
#endif
#ifndef MQ3_RL_KOHM
// 1,0 kΩ = hasil ukur modul MQ-3 unit ini (2 Des 2026). Jangan kembalikan ke
// 10 kΩ tanpa mengukur ulang: R0 menskala linear dengan RL.
#define MQ3_RL_KOHM 1.0f
#endif
#ifndef MQ3_R0_KOHM
#define MQ3_R0_KOHM 0.0f
#endif
#ifndef MQ3_VCC
#define MQ3_VCC 5.0f
#endif
#ifndef MQ3_A
#define MQ3_A 0.4f
#endif
#ifndef MQ3_B
#define MQ3_B -1.43f
#endif
#ifndef VALVE_ACTIVE_LOW
#define VALVE_ACTIVE_LOW 1
#endif

// ---------------------------------------------------------------- batas valid
static const float PH_V_MIN = 0.1f;
static const float PH_V_MAX = 3.5f;
static const float MQ3_V_MIN = 0.05f;
static const float TEMP_MIN_C = -10.0f;
static const float TEMP_MAX_C = 60.0f;
static const float RH_MIN_PCT = 0.0f;
static const float RH_MAX_PCT = 100.0f;

// ---------------------------------------------------------------- objek
Adafruit_ADS1X15 g_ads;
OneWire g_oneWire(PIN_DS18B20);
DallasTemperature g_ds(&g_oneWire);

// ---------------------------------------------------------------- state kalibrasi
struct PhCal {
  float v1 = 0.0f;
  float ph1 = PH_CAL_PH1;
  float v2 = 0.0f;
  float ph2 = PH_CAL_PH2;
  bool set1 = false;
  bool set2 = false;
  bool valid = false;
};
PhCal g_cal;

struct Mq3Cal {
  float r0K = MQ3_R0_KOHM;
  float rlK = MQ3_RL_KOHM;
  float vcc = MQ3_VCC;
  float a = MQ3_A;
  float b = MQ3_B;
};
Mq3Cal g_mq3;

// ---------------------------------------------------------------- state runtime
bool g_adsOk = false;
bool g_dsPresent = false;
bool g_gainTwoThirds = (ADS1115_GAIN_TWOTHIRDS != 0);
bool g_dhtOk = false;
bool g_valveOpen = false;
bool g_ledOn = false;
uint16_t g_dhtFailStreak = 0;

dht22::Reading g_dht{};

float g_lastAux0 = NAN;
float g_lastAux1 = NAN;
float g_lastPhV = NAN;
float g_lastMq3V = NAN;
float g_lastPh = NAN;
float g_lastEtOH = NAN;
float g_lastMust = NAN;

uint32_t g_lastSampleMs = 0;
uint32_t g_lastAdsAttemptMs = 0;
uint32_t g_dsRequestedMs = 0;
uint32_t g_dsLastScanMs = 0;
uint32_t g_ledLastToggleMs = 0;

// ---------------------------------------------------------------- statistik TEST
struct Stat {
  uint16_t n = 0;
  double sum = 0.0;
  double sumSq = 0.0;
  float minV = NAN;
  float maxV = NAN;

  void add(float v) {
    if (!isfinite(v)) return;
    if (n == 0) {
      minV = maxV = v;
    } else {
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    n++;
    sum += v;
    sumSq += (double)v * (double)v;
  }

  float mean() const { return n ? (float)(sum / n) : NAN; }

  float stdev() const {
    if (n < 2) return NAN;
    const double m = sum / n;
    double var = (sumSq - n * m * m) / (n - 1);
    if (var < 0.0) var = 0.0;
    return (float)sqrt(var);
  }
};

struct TestRun {
  bool active = false;
  uint16_t target = 10;
  uint16_t count = 0;
  uint32_t nextMs = 0;
  Stat phV;
  Stat mq3V;
  Stat must;
  Stat air;
  Stat rh;
  Stat ph;
  Stat etoh;
  Stat aux0;
  Stat aux1;
};
TestRun g_test;

// ============================================================================
//  Utilitas
// ============================================================================
static bool phVoltageOk(float v) { return isfinite(v) && v >= PH_V_MIN && v <= PH_V_MAX; }

static bool mq3VoltageOk(float v) { return isfinite(v) && v > MQ3_V_MIN && v < g_mq3.vcc; }

static const char* gainName() {
  return g_gainTwoThirds ? "TWOTHIRDS (±6.144V)" : "ONE (±4.096V)";
}

static const char* gainId() { return g_gainTwoThirds ? "TWOTHIRDS" : "ONE"; }

static float gainFs() { return g_gainTwoThirds ? 6.144f : 4.096f; }

static void setGain(bool twoThirds) {
  g_gainTwoThirds = twoThirds;
  g_ads.setGain(twoThirds ? GAIN_TWOTHIRDS : GAIN_ONE);
}

static void printJsonFloat(float v, uint8_t decimals) {
  if (!isfinite(v)) {
    Serial.print(F("null"));
    return;
  }
  Serial.printf("%.*f", (int)decimals, (double)v);
}

// Median N sampel channel ADS. Satu konversi @128SPS ≈ 7,8 ms.
static float readMedianVolts(uint8_t channel) {
  if (!g_adsOk) return NAN;
  float s[MEDIAN_N];
  for (uint8_t i = 0; i < MEDIAN_N; i++) {
    const int16_t raw = g_ads.readADC_SingleEnded(channel);
    s[i] = g_ads.computeVolts(raw);
  }
  // insertion sort; N kecil (default 5)
  for (uint8_t i = 1; i < MEDIAN_N; i++) {
    const float key = s[i];
    int8_t j = (int8_t)i - 1;
    while (j >= 0 && s[j] > key) {
      s[j + 1] = s[j];
      j--;
    }
    s[j + 1] = key;
  }
  return s[MEDIAN_N / 2];
}

// pH 2 titik — aturan sama dengan firmware produksi.
static float phFromTwoPoint(float volts) {
  if (!g_cal.valid) return NAN;
  const float denom = g_cal.v1 - g_cal.v2;
  if (fabsf(denom) < 1e-6f) return NAN;
  const float ph = g_cal.ph1 + (g_cal.v1 - volts) * (g_cal.ph2 - g_cal.ph1) / denom;
  return isfinite(ph) ? constrain(ph, 0.0f, 14.0f) : NAN;
}

// Rumus lama pengguna, untuk membandingkan bias (PRD §13.8 butir 7).
static float phFromLegacy(float volts) {
  return 7.0f + ((3.00f - volts) / 0.18f);
}

// Rs dari pembagi tegangan — PRD §10.1.
static float mq3RsKohm(float volts) {
  if (!(volts > MQ3_V_MIN) || !(volts < g_mq3.vcc)) return NAN;
  return ((g_mq3.vcc - volts) / volts) * g_mq3.rlK;
}

static float ethanolMgL(float volts) {
  if (!(g_mq3.r0K > 0.0f)) return NAN;
  const float rs = mq3RsKohm(volts);
  if (!isfinite(rs)) return NAN;
  const float ratio = rs / g_mq3.r0K;
  if (!(ratio > 0.0f)) return NAN;
  const float mgL = g_mq3.a * powf(ratio, g_mq3.b);
  return isfinite(mgL) ? mgL : NAN;
}

// ---------------------------------------------------------------- kalibrasi
static bool validateCalib() {
  g_cal.valid = false;

  if (!g_cal.set1 || !g_cal.set2) {
    Serial.printf("   kalibrasi: titik 1 %s, titik 2 %s\n",
                  g_cal.set1 ? "OK" : "belum", g_cal.set2 ? "OK" : "belum");
    Serial.println(F("   isi dua titik (buffer 4.01 & 6.86) sebelum slope dihitung."));
    return false;
  }
  if (!(g_cal.v1 > 0.1f) || !(g_cal.v2 > 0.1f)) {
    Serial.printf("!! KALIBRASI DITOLAK: kedua tegangan harus > 0.1 V (v1=%.4f v2=%.4f).\n",
                  g_cal.v1, g_cal.v2);
    return false;
  }

  const float dv = fabsf(g_cal.v1 - g_cal.v2);
  if (dv < 0.05f || dv > 3.0f) {
    Serial.printf("!! KALIBRASI DITOLAK: |V1-V2| = %.4f V (harus 0.05-3.0 V).\n", dv);
    Serial.println(F("!! Pastikan probe benar-benar dicelup buffer 4,01 dan 6,86."));
    return false;
  }

  const float dph = fabsf(g_cal.ph1 - g_cal.ph2);
  if (dph < 0.01f) {
    Serial.println(F("!! KALIBRASI DITOLAK: pH titik 1 dan 2 sama."));
    return false;
  }

  g_cal.valid = true;
  const float slope = dv / dph;
  Serial.printf("   kalibrasi VALID: |V1-V2| = %.4f V -> %.4f V/pH", dv, slope);
  if (slope < 0.15f || slope > 0.22f) {
    Serial.println(F("  (LUAR 0.15-0.22, curigai probe/wiring)"));
  } else {
    Serial.println(F("  (dalam rentang wajar)"));
  }
  return true;
}

static void loadDefaults() {
  g_cal.v1 = PH_CAL_V1;
  g_cal.ph1 = PH_CAL_PH1;
  g_cal.v2 = PH_CAL_V2;
  g_cal.ph2 = PH_CAL_PH2;
  g_cal.set1 = (PH_CAL_V1 > 0.0f);
  g_cal.set2 = (PH_CAL_V2 > 0.0f);
  g_cal.valid = false;

  g_mq3.r0K = MQ3_R0_KOHM;
  g_mq3.rlK = MQ3_RL_KOHM;
  g_mq3.vcc = MQ3_VCC;
  g_mq3.a = MQ3_A;
  g_mq3.b = MQ3_B;

  setGain(ADS1115_GAIN_TWOTHIRDS != 0);
}

// ============================================================================
//  I2C / ADS1115 / DS18B20
// ============================================================================
static void scanI2C() {
  Serial.print(F("I2C      :"));
  uint8_t found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf(" 0x%02X", addr);
      found++;
    }
  }
  if (found == 0) Serial.print(F(" (tidak ada device)"));
  Serial.println();
}

static bool tryInitAds(uint32_t now, bool force) {
  if (!force && (uint32_t)(now - g_lastAdsAttemptMs) < 5000) return g_adsOk;
  g_lastAdsAttemptMs = now;
  g_ads.setDataRate(RATE_ADS1115_128SPS);
  setGain(g_gainTwoThirds);
  g_adsOk = g_ads.begin(ADS1115_ADDR);
  if (g_adsOk) {
    Serial.printf("[ADS] terdeteksi @0x%02X, gain %s\n", ADS1115_ADDR, gainName());
  }
  return g_adsOk;
}

static void updateDs(uint32_t now) {
  if (!g_dsPresent) {
    if ((uint32_t)(now - g_dsLastScanMs) < 5000) return;
    g_dsLastScanMs = now;
    g_ds.begin();
    g_ds.setWaitForConversion(false);
    g_dsPresent = (g_ds.getDeviceCount() > 0);
    if (g_dsPresent) {
      g_ds.requestTemperatures();
      g_dsRequestedMs = now;
    }
    return;
  }

  // Resolusi 12-bit butuh ~750 ms; beri margin.
  if ((uint32_t)(now - g_dsRequestedMs) < 800) return;

  const float t = g_ds.getTempCByIndex(0);
  if (t == DEVICE_DISCONNECTED_C) {
    g_dsPresent = false;
    g_lastMust = NAN;
    g_dsLastScanMs = now;
    return;
  }

  g_lastMust = t;
  g_ds.requestTemperatures();
  g_dsRequestedMs = now;
}

static void updateLed(uint32_t now) {
  if ((uint32_t)(now - g_ledLastToggleMs) < 1000) return;
  g_ledLastToggleMs = now;
  g_ledOn = !g_ledOn;
  digitalWrite(PIN_LED_STATUS, g_ledOn ? HIGH : LOW);
}

// ============================================================================
//  Sampling
// ============================================================================
static void sampleOnce(uint32_t now) {
  g_lastSampleMs = now;

  if (!g_adsOk) tryInitAds(now, false);

  if (g_adsOk) {
    g_lastAux0 = readMedianVolts(ADS_CH_AUX0);
    g_lastAux1 = readMedianVolts(ADS_CH_AUX1);

    const float phRaw = readMedianVolts(ADS_CH_PH);
    const float mqRaw = readMedianVolts(ADS_CH_MQ3);

    g_lastPhV = isfinite(phRaw) ? phRaw * PH_DIVIDER_RATIO : NAN;
    g_lastMq3V = isfinite(mqRaw) ? mqRaw * MQ3_DIVIDER_RATIO : NAN;

    g_lastPh = phVoltageOk(g_lastPhV) ? phFromTwoPoint(g_lastPhV) : NAN;
    g_lastEtOH = mq3VoltageOk(g_lastMq3V) ? ethanolMgL(g_lastMq3V) : NAN;
  } else {
    g_lastAux0 = g_lastAux1 = NAN;
    g_lastPhV = g_lastMq3V = NAN;
    g_lastPh = g_lastEtOH = NAN;
  }

  dht22::Reading r{};
  const bool dhtOk = dht22::read(PIN_DHT22, &r);
  g_dht = r;
  g_dhtOk = dhtOk;
  if (dhtOk) {
    g_dhtFailStreak = 0;
  } else if (g_dhtFailStreak < 65535) {
    g_dhtFailStreak++;
  }
}

// ============================================================================
//  Tampilan
// ============================================================================
static void printLive(uint32_t now) {
  Serial.println(F("------------------------------------------------------"));
  Serial.printf("uptime %lu s | gain %s | relay %s | ADS %s | DS %s | DHT %s\n",
                (unsigned long)(now / 1000), gainName(),
                g_valveOpen ? "OPEN" : "CLOSED", g_adsOk ? "OK" : "GAGAL",
                g_dsPresent ? "OK" : "GAGAL", g_dhtOk ? "OK" : "GAGAL");

  if (!g_adsOk) {
    Serial.println(F("ADS1115 : TIDAK TERDETEKSI"));
    Serial.println(F("  -> cek SDA=21, SCL=22, VDD, GND, ADDR->GND (0x48)"));
    Serial.println(F("  -> bila ADS VDD=5V: WAJIB level shifter BSS138 di sisi ESP32"));
  } else {
    Serial.printf("A0 %7.4f V | A1 %7.4f V\n", g_lastAux0, g_lastAux1);

    // pH
    Serial.print(F("A2 pH   "));
    if (isfinite(g_lastPhV)) Serial.printf("%7.4f V", g_lastPhV);
    else Serial.print(F("   null"));
    Serial.print(F(" | "));
    if (!g_cal.valid) {
      Serial.print(F("kalibrasi 2 titik belum valid"));
    } else if (isfinite(g_lastPh) && phVoltageOk(g_lastPhV)) {
      Serial.printf("2titik %6.2f | lama %7.2f", g_lastPh,
                    phFromLegacy(g_lastPhV));
    } else {
      Serial.print(F("2titik null"));
    }
    Serial.printf(" | %s\n", phVoltageOk(g_lastPhV) ? "tegangan valid" : "INVALID -> null");
    if (!g_cal.valid && phVoltageOk(g_lastPhV)) {
      Serial.printf("        pembanding rumus lama: pH %.2f (bias +2.78)\n",
                    phFromLegacy(g_lastPhV));
    }

    // MQ-3
    if (!isfinite(g_lastMq3V)) {
      Serial.println(F("A3 MQ-3 : tidak terbaca"));
    } else if (g_lastMq3V <= MQ3_V_MIN) {
      Serial.printf("A3 MQ-3 %7.4f V | DI BAWAH 0.05V -> cek heater/burn-in/AOUT\n",
                    g_lastMq3V);
    } else {
      const float rs = mq3RsKohm(g_lastMq3V);
      const float ratio = (isfinite(rs) && g_mq3.r0K > 0.0f) ? rs / g_mq3.r0K : NAN;
      Serial.printf("A3 MQ-3 %7.4f V | Rs ", g_lastMq3V);
      if (isfinite(rs)) Serial.printf("%8.2f kOhm", rs);
      else Serial.print(F("    null"));
      Serial.print(F(" | ratio "));
      if (isfinite(ratio)) Serial.printf("%7.3f", ratio);
      else Serial.print(F("   null"));
      Serial.print(F(" | EtOH "));
      if (isfinite(g_lastEtOH)) Serial.printf("%8.2f mg/L\n", g_lastEtOH);
      else Serial.println(F("    null"));
    }

    if (isfinite(g_lastMq3V) && g_lastMq3V > gainFs() - 0.05f) {
      Serial.println(F("        !! SATURASI: tegangan mentok di batas gain."));
      Serial.println(F("        !! Kirim 'GAIN 23' lalu bandingkan. MQ-3 5V butuh TWOTHIRDS."));
    }
  }

  // DHT22
  if (g_dhtOk) {
    Serial.printf("DHT22   : %.2f C | %.2f %%RH | %u bit | %.2f ms\n",
                  g_dht.temperatureC, g_dht.humidityPct, g_dht.bitsRead,
                  g_dht.durationUs / 1000.0f);
  } else {
    Serial.printf("DHT22   : GAGAL | %u bit | cksum %s | pin %s | %.2f ms\n",
                  g_dht.bitsRead, g_dht.checksumOk ? "OK" : "SALAH",
                  g_dht.pinFloating ? "MENGAMBANG" : "OK",
                  g_dht.durationUs / 1000.0f);
    if (g_dht.pinFloating) {
      Serial.println(F("          tidak ada balasan — cek kabel data & pull-up 10k ke 3V3"));
    } else if (g_dht.bitsRead == 40 && !g_dht.checksumOk) {
      Serial.printf("          raw %02X %02X %02X %02X %02X\n", g_dht.raw[0],
                    g_dht.raw[1], g_dht.raw[2], g_dht.raw[3], g_dht.raw[4]);
    }
    Serial.printf("          gagal berturut-turut: %u\n", g_dhtFailStreak);
  }

  // DS18B20
  if (g_dsPresent) {
    if (isfinite(g_lastMust)) {
      Serial.printf("DS18B20 : %.2f C\n", g_lastMust);
    } else {
      Serial.println(F("DS18B20 : menunggu konversi..."));
    }
  } else {
    Serial.println(F("DS18B20 : TIDAK TERDETEKSI — cek GPIO16 & pull-up 4.7k"));
  }
}

static void printConfigSnippet() {
  Serial.println(F("--- config.h ---"));
  Serial.printf("#define PH_CAL_V1 %.4ff\n", g_cal.set1 ? g_cal.v1 : 0.0f);
  Serial.printf("#define PH_CAL_PH1 %.2ff\n", g_cal.ph1);
  Serial.printf("#define PH_CAL_V2 %.4ff\n", g_cal.set2 ? g_cal.v2 : 0.0f);
  Serial.printf("#define PH_CAL_PH2 %.2ff\n", g_cal.ph2);
  Serial.printf("#define MQ3_R0_KOHM %.4ff\n", g_mq3.r0K);
  Serial.printf("#define MQ3_RL_KOHM %.4ff\n", g_mq3.rlK);
  Serial.printf("#define MQ3_VCC %.4ff\n", g_mq3.vcc);
  Serial.printf("#define MQ3_A %.4ff\n", g_mq3.a);
  Serial.printf("#define MQ3_B %.4ff\n", g_mq3.b);
  Serial.printf("#define ADS1115_GAIN_TWOTHIRDS %d\n", g_gainTwoThirds ? 1 : 0);
  Serial.printf("#define PH_DIVIDER_RATIO %.4ff\n", (double)PH_DIVIDER_RATIO);
  Serial.printf("#define MQ3_DIVIDER_RATIO %.4ff\n", (double)MQ3_DIVIDER_RATIO);
}

static void printReport(uint32_t now) {
  Serial.println(F("================ REPORT ================"));
  printLive(now);

  Serial.println(F("--- CFG_PATCH (PUT /api/config) ---"));
  Serial.print(F("{\"hardware\":{\"ads1115_gain\":\""));
  Serial.print(gainId());
  Serial.print(F("\",\"ph_divider_ratio\":"));
  printJsonFloat(PH_DIVIDER_RATIO, 4);
  Serial.print(F(",\"mq3_divider_ratio\":"));
  printJsonFloat(MQ3_DIVIDER_RATIO, 4);
  Serial.print(F("},\"calibration\":{\"ph\":{\"v1\":"));
  printJsonFloat(g_cal.set1 ? g_cal.v1 : NAN, 4);
  Serial.print(F(",\"ph1\":"));
  printJsonFloat(g_cal.ph1, 2);
  Serial.print(F(",\"v2\":"));
  printJsonFloat(g_cal.set2 ? g_cal.v2 : NAN, 4);
  Serial.print(F(",\"ph2\":"));
  printJsonFloat(g_cal.ph2, 2);
  Serial.print(F("},\"mq3\":{\"r0_kohm\":"));
  printJsonFloat(g_mq3.r0K > 0.0f ? g_mq3.r0K : NAN, 4);
  Serial.print(F(",\"rl_kohm\":"));
  printJsonFloat(g_mq3.rlK, 4);
  Serial.print(F(",\"vcc\":"));
  printJsonFloat(g_mq3.vcc, 4);
  Serial.print(F(",\"a\":"));
  printJsonFloat(g_mq3.a, 4);
  Serial.print(F(",\"b\":"));
  printJsonFloat(g_mq3.b, 4);
  Serial.println(F("}}}"));

  printConfigSnippet();
  Serial.println(F("Catatan: kalibrasi serial tidak disimpan ke NVS."));
  Serial.println(F("Ganti nilai terkait di config.h, atau kirim JSON ke PUT /api/config."));
}

// ---------------------------------------------------------------- statistik
static const char* rangeStatus(const Stat& s, float lo, float hi,
                               const char* bad) {
  if (s.n == 0) return "TIDAK ADA";
  if (s.minV < lo || s.maxV > hi) return bad;
  return "OK";
}

static const char* mq3Status() {
  if (g_test.mq3V.n == 0) return "TIDAK ADA";
  if (g_test.mq3V.minV <= MQ3_V_MIN) return "RENDAH";
  if (g_test.mq3V.maxV > gainFs() - 0.05f) return "SATURASI";
  return "OK";
}

static const char* phStatus() {
  if (g_test.ph.n > 0) return "OK";
  return g_cal.valid ? "TIDAK VALID" : "BELUM KALIBRASI";
}

static const char* etohStatus() {
  if (g_test.etoh.n > 0) return "OK";
  return g_mq3.r0K > 0.0f ? "TIDAK VALID" : "R0 KOSONG";
}

static void printStatRow(const char* name, const Stat& s, uint8_t decimals,
                         const char* status) {
  Serial.printf("%-10s", name);
  if (s.n == 0) {
    Serial.printf(" %8s %8s %8s %8s  %s\n", "-", "-", "-", "-", status);
    return;
  }
  Serial.printf(" %8.*f ", (int)decimals, (double)s.mean());
  if (s.n >= 2) {
    Serial.printf("%8.*f ", (int)decimals, (double)s.stdev());
  } else {
    Serial.printf("%8s ", "-");
  }
  Serial.printf("%8.*f %8.*f  %s\n", (int)decimals, (double)s.minV,
                (int)decimals, (double)s.maxV, status);
}

static void addTestStats() {
  g_test.phV.add(g_lastPhV);
  g_test.mq3V.add(g_lastMq3V);
  g_test.must.add(g_lastMust);
  g_test.air.add(g_dhtOk ? g_dht.temperatureC : NAN);
  g_test.rh.add(g_dhtOk ? g_dht.humidityPct : NAN);
  g_test.ph.add(g_lastPh);
  g_test.etoh.add(g_lastEtOH);
  g_test.aux0.add(g_lastAux0);
  g_test.aux1.add(g_lastAux1);
}

static void finishTest(uint32_t now) {
  g_test.active = false;
  Serial.println(F("--- HASIL TEST ---"));
  Serial.printf("%-10s %8s %8s %8s %8s  %s\n", "sensor", "mean", "stdev",
                "min", "max", "status");
  printStatRow("must_c", g_test.must, 2,
               rangeStatus(g_test.must, TEMP_MIN_C, TEMP_MAX_C, "LUAR RENTANG"));
  printStatRow("air_c", g_test.air, 2,
               rangeStatus(g_test.air, TEMP_MIN_C, TEMP_MAX_C, "LUAR RENTANG"));
  printStatRow("rh_pct", g_test.rh, 2,
               rangeStatus(g_test.rh, RH_MIN_PCT, RH_MAX_PCT, "LUAR RENTANG"));
  printStatRow("ph_v", g_test.phV, 4,
               rangeStatus(g_test.phV, PH_V_MIN, PH_V_MAX, "LUAR RENTANG"));
  printStatRow("ph", g_test.ph, 2, phStatus());
  printStatRow("mq3_v", g_test.mq3V, 4, mq3Status());
  printStatRow("etoh_mg_l", g_test.etoh, 2, etohStatus());
  printStatRow("aux0_v", g_test.aux0, 4,
               g_test.aux0.n > 0 ? "OK" : "TIDAK ADA");
  printStatRow("aux1_v", g_test.aux1, 4,
               g_test.aux1.n > 0 ? "OK" : "TIDAK ADA");
  Serial.printf("%u sampel @%u ms\n", g_test.target, SAMPLE_INTERVAL_MS);
  g_lastSampleMs = now;
}

static void startTest(uint16_t n) {
  if (n < 1) n = 1;
  if (n > 100) n = 100;
  g_test = TestRun{};
  g_test.target = n;
  g_test.active = true;
  g_test.nextMs = millis();
  Serial.printf("--- TEST %u sampel @%u ms (perkiraan %lu s) ---\n", n,
                SAMPLE_INTERVAL_MS,
                (unsigned long)((uint32_t)n * SAMPLE_INTERVAL_MS / 1000UL));
}

// ============================================================================
//  Perintah serial
// ============================================================================
static char g_cmdBuf[96];
static uint8_t g_cmdLen = 0;

static void setValve(bool open) {
  g_valveOpen = open;
  const bool levelHigh = VALVE_ACTIVE_LOW ? !open : open;
  digitalWrite(PIN_VALVE, levelHigh ? HIGH : LOW);
}

static void printHelp() {
  Serial.println(F("--- PERINTAH CEK SENSOR ---"));
  Serial.println(F("  STATUS            ringkasan pembacaan terakhir"));
  Serial.println(F("  REPORT            ringkasan + JSON config + snippet config.h"));
  Serial.println(F("  GAIN 23|1         gain TWOTHIRDS / GAIN_ONE"));
  Serial.println(F("  CAL1 <pH>         tangkap A2 sekarang sebagai titik 1"));
  Serial.println(F("  CAL2 <pH>         tangkap A2 sekarang sebagai titik 2"));
  Serial.println(F("  PH1 <volt> <pH>   isi titik kalibrasi 1 manual"));
  Serial.println(F("  PH2 <volt> <pH>   isi titik kalibrasi 2 manual"));
  Serial.println(F("  R0 <kohm>         set R0 MQ-3"));
  Serial.println(F("  RL <kohm>         set RL MQ-3"));
  Serial.println(F("  VALVE ON|OFF      uji relay (LOW = katup terbuka)"));
  Serial.println(F("  TEST [n]          ambil n sampel + statistik (default 10)"));
  Serial.println(F("  I2C               scan bus I2C"));
  Serial.println(F("  RESET             kembali ke nilai config.h/default"));
  Serial.println(F("  HELP              daftar ini"));
}

static void handleCommand(char* line) {
  char cmd[16] = {0};
  uint8_t i = 0;
  while (line[i] && line[i] != ' ' && i < sizeof(cmd) - 1) {
    cmd[i] = (char)toupper((unsigned char)line[i]);
    i++;
  }
  const char* rest = line[i] ? line + i + 1 : "";

  if (!strcmp(cmd, "HELP") || !strcmp(cmd, "?")) {
    printHelp();
  } else if (!strcmp(cmd, "STATUS")) {
    printLive(millis());
  } else if (!strcmp(cmd, "REPORT")) {
    printReport(millis());
  } else if (!strcmp(cmd, "GAIN")) {
    if (!rest[0]) {
      Serial.println(F("Format: GAIN 23|1"));
      return;
    }
    setGain(atof(rest) > 10.0f);
    Serial.printf("Gain diset ke %s\n", gainName());
    if (!g_gainTwoThirds) {
      Serial.println(F("  Ingat: MQ-3 yang mendekati 5V HANYA terbaca benar di TWOTHIRDS."));
    }
  } else if (!strcmp(cmd, "CAL1") || !strcmp(cmd, "CAL2")) {
    if (!rest[0]) {
      Serial.println(F("Format: CAL1 <pH>  (mis. CAL1 4.01)"));
      return;
    }
    char* end = nullptr;
    const float p = strtof(rest, &end);
    if (end == rest || !(p >= 0.0f && p <= 14.0f)) {
      Serial.println(F("Format: CAL1 <pH>  (pH 0..14)"));
      return;
    }
    if (!g_adsOk) {
      Serial.println(F("ADS1115 tidak terdeteksi; tidak bisa menangkap tegangan."));
      return;
    }
    const float raw = readMedianVolts(ADS_CH_PH);
    if (!isfinite(raw)) {
      Serial.println(F("Gagal membaca ADS1115."));
      return;
    }
    const float v = raw * PH_DIVIDER_RATIO;
    if (!strcmp(cmd, "CAL1")) {
      // Mulai sesi baru: titik 2 lama dibuang agar tidak tercampur.
      g_cal.v1 = v;
      g_cal.ph1 = p;
      g_cal.set1 = true;
      g_cal.set2 = false;
      g_cal.v2 = 0.0f;
    } else {
      g_cal.v2 = v;
      g_cal.ph2 = p;
      g_cal.set2 = true;
    }
    Serial.printf("%s ditangkap: %.4f V @ pH %.2f\n", cmd, v, p);
    validateCalib();
  } else if (!strcmp(cmd, "PH1") || !strcmp(cmd, "PH2")) {
    char* end = nullptr;
    const float v = strtof(rest, &end);
    const float p = (end && *end) ? strtof(end, nullptr) : NAN;
    if (end == rest || !isfinite(v) || !isfinite(p) || !(v > 0.0f) ||
        !(p >= 0.0f && p <= 14.0f)) {
      Serial.println(F("Format: PH1 <volt> <pH>  (mis. PH1 3.040 4.01)"));
      return;
    }
    if (!strcmp(cmd, "PH1")) {
      // Berbeda dari CAL1: PH1 adalah input manual, jadi titik 2 tidak
      // dibuang. Gunakan CAL1 atau RESET untuk memulai sesi baru.
      g_cal.v1 = v;
      g_cal.ph1 = p;
      g_cal.set1 = true;
    } else {
      g_cal.v2 = v;
      g_cal.ph2 = p;
      g_cal.set2 = true;
    }
    Serial.printf("%s = %.4f V @ pH %.2f\n", cmd, v, p);
    validateCalib();
  } else if (!strcmp(cmd, "R0")) {
    const float v = atof(rest);
    if (!rest[0] || !isfinite(v) || !(v > 0.0f)) {
      Serial.println(F("Format: R0 <kohm>  (mis. R0 183.1)"));
      return;
    }
    g_mq3.r0K = v;
    Serial.printf("R0 = %.3f kOhm\n", g_mq3.r0K);
    if (!isfinite(g_lastMq3V)) {
      Serial.println(F("!! PERINGATAN: Vout MQ-3 belum terbaca; cek ADS/AOUT."));
    } else if (g_lastMq3V <= MQ3_V_MIN) {
      Serial.printf("!! PERINGATAN: Vout MQ-3 %.4f V masih <= %.2f V.\n",
                    g_lastMq3V, MQ3_V_MIN);
      Serial.println(F("!! Otomasi alkohol TIDAK aman sampai Vout naik (burn-in/heater/AOUT)."));
    } else {
      Serial.println(F("   Otomasi alkohol aktif."));
    }
  } else if (!strcmp(cmd, "RL")) {
    const float v = atof(rest);
    if (!rest[0] || !isfinite(v) || !(v > 0.0f)) {
      Serial.println(F("Format: RL <kohm>  (mis. RL 10)"));
      return;
    }
    g_mq3.rlK = v;
    Serial.printf("RL = %.3f kOhm\n", g_mq3.rlK);
  } else if (!strcmp(cmd, "VALVE")) {
    char sub[8] = {0};
    sscanf(rest, "%7s", sub);
    for (char* c = sub; *c; c++) *c = (char)toupper((unsigned char)*c);
    if (!strcmp(sub, "ON")) {
      setValve(true);
      Serial.printf("Katup TERBUKA (GPIO%d=%s)\n", PIN_VALVE,
                    VALVE_ACTIVE_LOW ? "LOW" : "HIGH");
    } else if (!strcmp(sub, "OFF")) {
      setValve(false);
      Serial.printf("Katup TERTUTUP (GPIO%d=%s)\n", PIN_VALVE,
                    VALVE_ACTIVE_LOW ? "HIGH" : "LOW");
    } else {
      Serial.println(F("Format: VALVE ON|OFF"));
    }
  } else if (!strcmp(cmd, "TEST")) {
    uint16_t n = 10;
    if (rest[0]) {
      const long v = atol(rest);
      if (v > 0) n = (uint16_t)v;
    }
    startTest(n);
  } else if (!strcmp(cmd, "I2C")) {
    scanI2C();
  } else if (!strcmp(cmd, "RESET")) {
    loadDefaults();
    Serial.println(F("RESET: nilai runtime kembali ke config.h/default."));
    validateCalib();
  } else if (cmd[0]) {
    Serial.printf("Perintah tidak dikenal: %s\n", cmd);
    printHelp();
  }
}

static void pollSerial() {
  while (Serial.available() > 0) {
    const char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (g_cmdLen > 0) {
        g_cmdBuf[g_cmdLen] = '\0';
        handleCommand(g_cmdBuf);
        g_cmdLen = 0;
      }
    } else if (g_cmdLen < sizeof(g_cmdBuf) - 1) {
      g_cmdBuf[g_cmdLen++] = c;
    } else {
      g_cmdLen = 0;  // buang baris kepanjangan
    }
  }
}

// ============================================================================
//  Setup & loop
// ============================================================================
void setup() {
  Serial.begin(115200);
  delay(200);  // hanya saat boot

  // Relay dulu: set level SEBELUM pinMode agar tidak ada glitch saat boot.
  digitalWrite(PIN_VALVE, VALVE_ACTIVE_LOW ? HIGH : LOW);
  pinMode(PIN_VALVE, OUTPUT);
  g_valveOpen = false;

  pinMode(PIN_LED_STATUS, OUTPUT);
  digitalWrite(PIN_LED_STATUS, LOW);

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.setTimeOut(10);

  loadDefaults();

  g_ads.setDataRate(RATE_ADS1115_128SPS);
  g_adsOk = g_ads.begin(ADS1115_ADDR);
  g_lastAdsAttemptMs = millis();

  g_ds.begin();
  g_ds.setWaitForConversion(false);
  g_dsPresent = (g_ds.getDeviceCount() > 0);
  if (g_dsPresent) g_ds.requestTemperatures();
  g_dsRequestedMs = millis();
  g_dsLastScanMs = millis();

  Serial.println();
  Serial.println(F("======================================================"));
  Serial.println(F(" CEK SENSOR — Monitoring Fermentasi Kopi"));
  Serial.println(F("======================================================"));
  Serial.printf("config.h : %s\n",
                CEK_SENSOR_CONFIG_PRESENT ? "ADA" : "TIDAK ADA (default PRD)");
  Serial.printf("Pin      : DHT22=%u DS18B20=%u VALVE=%u SDA=%u SCL=%u\n",
                PIN_DHT22, PIN_DS18B20, PIN_VALVE, PIN_I2C_SDA, PIN_I2C_SCL);
  if (g_adsOk) {
    Serial.printf("ADS1115  : OK @0x%02X, gain %s\n", ADS1115_ADDR, gainName());
  } else {
    Serial.println(F("ADS1115  : TIDAK TERDETEKSI"));
    Serial.println(F("  -> cek SDA=21, SCL=22, VDD, GND, ADDR->GND (0x48)"));
    Serial.println(F("  -> bila ADS VDD=5V: WAJIB level shifter BSS138 di sisi ESP32"));
  }
  Serial.printf("DS18B20  : %s (%d device)\n", g_dsPresent ? "OK" : "TIDAK TERDETEKSI",
                (int)g_ds.getDeviceCount());
  Serial.printf("Relay    : GPIO%u = %s (fail-closed)\n", PIN_VALVE,
                VALVE_ACTIVE_LOW ? "HIGH" : "LOW");
  scanI2C();
  validateCalib();
  Serial.println(F("Ketik HELP untuk daftar perintah."));
  Serial.println();

  // Sampling pertama langsung, tanpa menunggu interval penuh.
  g_lastSampleMs = millis() - SAMPLE_INTERVAL_MS;
}

void loop() {
  const uint32_t now = millis();

  pollSerial();
  updateLed(now);
  updateDs(now);

  if (g_test.active) {
    if ((int32_t)(now - g_test.nextMs) >= 0) {
      sampleOnce(now);
      addTestStats();
      g_test.count++;
      Serial.printf("[TEST] sampel %u/%u\n", g_test.count, g_test.target);
      if (g_test.count >= g_test.target) {
        finishTest(now);
      } else {
        g_test.nextMs = now + SAMPLE_INTERVAL_MS;
      }
    }
    return;
  }

  if ((uint32_t)(now - g_lastSampleMs) >= SAMPLE_INTERVAL_MS) {
    sampleOnce(now);
    printLive(now);
  }
}
