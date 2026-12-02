// ============================================================================
//  DIAGNOSTIK HARDWARE — Monitoring Fermentasi Kopi
// ----------------------------------------------------------------------------
//  Tujuan: mengisi lembar kerja docs/HARDWARE-CHECK.md (task M0.4) dengan
//  angka ukur nyata, sekaligus mendeteksi 7 masalah umum pada wiring.
//
//  BUKAN firmware produksi. Firmware v1.1 ada di M1.
//
//  Compile & upload:
//    arduino-cli compile --fqbn esp32:esp32:esp32 firmware/diagnostik
//    arduino-cli upload  --fqbn esp32:esp32:esp32 -p /dev/ttyUSB0 firmware/diagnostik
//    arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200
//
//  Perintah serial (ketik lalu Enter):
//    HELP              tampilkan daftar perintah
//    GAIN 23 | GAIN 1  gain TWOTHIRDS (6.144V) / GAIN_ONE (4.096V)
//    R0 <kohm>         set R0 MQ-3, mis. "R0 9.8"
//    RL <kohm>         set RL MQ-3, mis. "RL 1" (unit ini 1,0 kΩ)
//    PH1 <volt> <pH>   titik kalibrasi 1, mis. "PH1 2.500 7.00"
//    PH2 <volt> <pH>   titik kalibrasi 2, mis. "PH2 2.679 6.00" (turunan slope)
//    CAL1 <pH>         tangkap tegangan A2 saat ini sebagai titik 1
//    CAL2 <pH>         tangkap tegangan A2 saat ini sebagai titik 2
//    VALVE ON|OFF      uji relay (LOW = katup terbuka)
//    REPORT            cetak ringkasan siap-tempel worksheet
// ============================================================================

#include <Wire.h>
#include <Adafruit_ADS1X15.h>
#include <DHT.h>
#include <OneWire.h>
#include <DallasTemperature.h>

// ---------------------------------------------------------------- pin (PRD §13.1)
#define PIN_DHT22        15
#define DHTTYPE          DHT22
#define PIN_DS18B20      16
#define PIN_VALVE        17
#define PIN_I2C_SDA      21
#define PIN_I2C_SCL      22

// ---------------------------------------------------------------- sampling
static const uint32_t SAMPLE_INTERVAL_MS = 2000;
static const uint8_t  MEDIAN_N           = 5;

// ---------------------------------------------------------------- batas validitas (PRD §10.1)
static const float PH_V_MIN   = 0.1f;
static const float PH_V_MAX   = 3.5f;
static const float MQ3_V_MIN  = 0.05f;

// ---------------------------------------------------------------- objek
Adafruit_ADS1115 ads;
DHT dht(PIN_DHT22, DHTTYPE);
OneWire oneWire(PIN_DS18B20);
DallasTemperature ds(&oneWire);

// ---------------------------------------------------------------- state
struct Calib {
  // Titik 1 = buffer pH 7 hasil ukur unit ini (2,500 V); titik 2 diturunkan
  // dari slope asumsi 0,179 V/pH. Ganti dengan buffer asli bila tersedia.
  float v1 = 2.500f, ph1 = 7.00f;
  float v2 = 2.679f, ph2 = 6.00f;
  bool  captured = false;
} cal;

struct Mq3Cal {
  float r0K = 0.0f;       // 0 = belum dikalibrasi
  // Unit ini terukur 1,0 kΩ (2 Des 2026), bukan 10 kΩ.
  float rlK = 1.0f;
  float vcc = 5.0f;
  float a = 0.4f;
  float b = -1.43f;
} mq3;

uint32_t lastSampleMs = 0;
bool     valveOpen    = false;
bool     adsOk        = false;
bool     dsOk         = false;

// Nilai terakhir (dipakai perintah REPORT/CAL)
float lastPhV = NAN, lastPh = NAN, lastMq3V = NAN, lastEtOH = NAN;

// ============================================================================
//  Utilitas
// ============================================================================
static int cmpFloat(const void* a, const void* b) {
  float fa = *(const float*)a, fb = *(const float*)b;
  return (fa > fb) - (fa < fb);
}

// ---------------------------------------------------------------- validasi kalibrasi
// Menolak kalibrasi degenerate: dua titik yang tegangannya nyaris sama akan
// menghasilkan slope tak berarti (mis. pH -55). Lebar minimum 0,05 V antar titik.
static const float CAL_MIN_DV   = 0.05f;   // V antar titik
static const float CAL_SLOPE_LO = 0.15f;   // V/pH, batas bawah wajar (PRD HARDWARE §6.4)
static const float CAL_SLOPE_HI = 0.22f;   // V/pH, batas atas wajar

static bool calValid  = false;
static bool cal1Set   = false;   // apakah titik 1 sudah diisi pengguna
static bool cal2Set   = false;   // apakah titik 2 sudah diisi pengguna

// Kembalikan true bila titik kalibrasi masuk akal.
static bool validateCalib() {
  if (!cal1Set || !cal2Set) {
    calValid = false;
    Serial.printf("   titik 1 %s, titik 2 %s\n",
                  cal1Set ? "OK" : "belum", cal2Set ? "OK" : "belum");
    Serial.println(F("   isi dua titik (buffer 4.01 & 6.86) sebelum slope dihitung."));
    return false;
  }
  float dv = fabsf(cal.v1 - cal.v2);
  if (dv < CAL_MIN_DV) {
    Serial.printf("!! KALIBRASI DITOLAK: V1 dan V2 hanya beda %.4f V (min %.2f V).\n", dv, CAL_MIN_DV);
    Serial.println(F("!! Pastikan probe benar-benar dicelup buffer 4,01 dan 6,86."));
    calValid = false;
    return false;
  }
  float vPerPh = dv / fabsf(cal.ph1 - cal.ph2);
  calValid = true;
  Serial.printf("   |V1-V2| = %.4f V -> %.4f V/pH", dv, vPerPh);
  if (vPerPh < CAL_SLOPE_LO || vPerPh > CAL_SLOPE_HI) {
    Serial.printf("  (LUAR rentang wajar %.2f-%.2f, curigai probe/wiring)\n", CAL_SLOPE_LO, CAL_SLOPE_HI);
  } else {
    Serial.println(F("  (dalam rentang wajar)"));
  }
  return true;
}

// Median N sampel, tanpa delay(). Satu konversi ADS1115 @128SPS ≈ 7.8 ms.
static float readMedianVolts(uint8_t ch) {
  float s[MEDIAN_N];
  for (uint8_t i = 0; i < MEDIAN_N; i++) {
    int16_t raw = ads.readADC_SingleEnded(ch);
    s[i] = ads.computeVolts(raw);
  }
  qsort(s, MEDIAN_N, sizeof(float), cmpFloat);
  return s[MEDIAN_N / 2];
}

static int16_t readRaw(uint8_t ch) { return ads.readADC_SingleEnded(ch); }

// pH 2 titik — PRD §10.1
static float phFromTwoPoint(float v) {
  if (!calValid) return NAN;
  float denom = cal.v1 - cal.v2;
  if (fabsf(denom) < 1e-6f) return NAN;
  return cal.ph1 + (cal.v1 - v) * (cal.ph2 - cal.ph1) / denom;
}

// Rumus lama pengguna, untuk membandingkan bias (PRD §13.8 butir 7)
static float phFromLegacy(float v) {
  return 7.0f + ((3.00f - v) / 0.18f);
}

// Rs dari pembagi tegangan — PRD §10.1
static float mq3RsKohm(float vout) {
  if (vout <= MQ3_V_MIN || vout >= mq3.vcc) return NAN;
  return ((mq3.vcc - vout) / vout) * mq3.rlK;
}

static float ethanolMgL(float vout) {
  float rs = mq3RsKohm(vout);
  if (isnan(rs) || mq3.r0K <= 0.0f) return NAN;
  return mq3.a * powf(rs / mq3.r0K, mq3.b);
}

// Gain → nama + full-scale
static const char* gainName() {
  return (ads.getGain() == GAIN_TWOTHIRDS) ? "TWOTHIRDS (±6.144V)" : "ONE (±4.096V)";
}
static float gainFs() { return (ads.getGain() == GAIN_TWOTHIRDS) ? 6.144f : 4.096f; }

// ============================================================================
//  Perintah serial (non-blocking, buffer baris)
// ============================================================================
static char cmdBuf[64];
static uint8_t cmdLen = 0;

static void printHelp() {
  Serial.println(F("--- PERINTAH ---"));
  Serial.println(F("  GAIN 23|1        gain TWOTHIRDS / GAIN_ONE"));
  Serial.println(F("  R0 <kohm>        set R0 MQ-3"));
  Serial.println(F("  RL <kohm>        set RL MQ-3"));
  Serial.println(F("  PH1 <volt> <pH>  set titik kalibrasi 1"));
  Serial.println(F("  PH2 <volt> <pH>  set titik kalibrasi 2"));
  Serial.println(F("  CAL1 <pH>        tangkap A2 sekarang sebagai titik 1"));
  Serial.println(F("  CAL2 <pH>        tangkap A2 sekarang sebagai titik 2"));
  Serial.println(F("  VALVE ON|OFF     uji relay"));
  Serial.println(F("  REPORT           ringkasan worksheet"));
  Serial.println(F("  HELP             daftar ini"));
}

static void handleCommand(char* line) {
  // uppercase-kan perintah saja (argumen tetap)
  char cmd[16] = {0};
  uint8_t i = 0;
  while (line[i] && line[i] != ' ' && i < sizeof(cmd) - 1) {
    cmd[i] = (char)toupper((unsigned char)line[i]);
    i++;
  }
  const char* rest = line[i] ? line + i + 1 : "";

  if (!strcmp(cmd, "HELP") || !strcmp(cmd, "?")) {
    printHelp();
  } else if (!strcmp(cmd, "GAIN")) {
    float g = atof(rest);
    if (g > 10.0f) { ads.setGain(GAIN_TWOTHIRDS); }
    else           { ads.setGain(GAIN_ONE); }
    Serial.printf("Gain diset ke %s\n", gainName());
    Serial.println(F("  Ingat: MQ-3 yang mendekati 5V HANYA terbaca benar di TWOTHIRDS."));
  } else if (!strcmp(cmd, "R0")) {
    float v = atof(rest);
    if (v > 0.0f) {
      mq3.r0K = v;
      Serial.printf("R0 = %.3f kOhm\n", mq3.r0K);
      // R0 saja tidak cukup: sinyal MQ-3 juga harus di atas ambang valid.
      if (lastMq3V <= MQ3_V_MIN) {
        Serial.printf("!! PERINGATAN: Vout MQ-3 %.4f V masih <= %.2f V.\n",
                      lastMq3V, MQ3_V_MIN);
        Serial.println(F("!! Otomasi alkohol TIDAK aman sampai Vout naik (burn-in/heater/AOUT)."));
      } else {
        Serial.println(F("   Otomasi alkohol aktif."));
      }
    } else {
      Serial.println(F("R0 harus > 0"));
    }
  } else if (!strcmp(cmd, "RL")) {
    float v = atof(rest);
    if (v > 0.0f) { mq3.rlK = v; Serial.printf("RL = %.3f kOhm\n", mq3.rlK); }
  } else if (!strcmp(cmd, "PH1") || !strcmp(cmd, "PH2")) {
    char* end = nullptr;
    float v = strtof(rest, &end);
    float p = (end && *end) ? strtof(end, nullptr) : NAN;
    if (isnan(p) || v <= 0.0f) { Serial.println(F("Format: PH1 <volt> <pH>")); return; }
    if (!strcmp(cmd, "PH1")) { cal.v1 = v; cal.ph1 = p; cal1Set = true; }
    else                     { cal.v2 = v; cal.ph2 = p; cal2Set = true; }
    Serial.printf("%s = %.4f V @ pH %.2f\n", cmd, v, p);
    validateCalib();
  } else if (!strcmp(cmd, "CAL1") || !strcmp(cmd, "CAL2")) {
    float p = atof(rest);
    if (p <= 0.0f) { Serial.println(F("Format: CAL1 <pH>")); return; }
    float v = readMedianVolts(2);
    if (!strcmp(cmd, "CAL1")) { cal.v1 = v; cal.ph1 = p; cal1Set = true; }
    else                     { cal.v2 = v; cal.ph2 = p; cal2Set = true; }
    Serial.printf("%s ditangkap: %.4f V @ pH %.2f\n", cmd, v, p);
    validateCalib();
  } else if (!strcmp(cmd, "VALVE")) {
    char sub[8] = {0};
    sscanf(rest, "%7s", sub);
    for (char* c = sub; *c; c++) *c = (char)toupper((unsigned char)*c);
    if (!strcmp(sub, "ON")) {
      digitalWrite(PIN_VALVE, LOW);
      valveOpen = true;
      Serial.println(F("Katup TERBUKA (GPIO17=LOW)"));
    } else if (!strcmp(sub, "OFF")) {
      digitalWrite(PIN_VALVE, HIGH);
      valveOpen = false;
      Serial.println(F("Katup TERTUTUP (GPIO17=HIGH)"));
    } else {
      Serial.println(F("Format: VALVE ON|OFF"));
    }
  } else if (!strcmp(cmd, "REPORT")) {
    Serial.printf("GAIN=%s\n", gainName());
    if (!calValid) {
      Serial.println(F("PH=CALIBRATION_NOT_VALID (isi 2 titik buffer)"));
    } else {
      Serial.printf("PH1=%.4f,PH2=%.4f,PH_AT_%.4f=%.2f\n", cal.v1, cal.v2, lastPhV, lastPh);
    }
    Serial.printf("MQ3_V=%.4f,RS=%.3f,R0=%.3f,ETHANOL=%.3f\n",
                  lastMq3V, mq3RsKohm(lastMq3V), mq3.r0K, lastEtOH);
  } else if (cmd[0]) {
    Serial.printf("Perintah tidak dikenal: %s\n", cmd);
    printHelp();
  }
}

static void pollSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (cmdLen > 0) {
        cmdBuf[cmdLen] = '\0';
        handleCommand(cmdBuf);
        cmdLen = 0;
      }
    } else if (cmdLen < sizeof(cmdBuf) - 1) {
      cmdBuf[cmdLen++] = c;
    } else {
      cmdLen = 0;  // buang baris kepanjangan
    }
  }
}

// ============================================================================
//  Setup
// ============================================================================
void setup() {
  Serial.begin(115200);
  delay(200);  // hanya saat boot

  // Relay dulu: set level SEBELUM pinMode agar tidak ada glitch saat boot.
  digitalWrite(PIN_VALVE, HIGH);
  pinMode(PIN_VALVE, OUTPUT);

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  ads.setGain(GAIN_TWOTHIRDS);  // default aman untuk input 0-5V
  ads.setDataRate(RATE_ADS1115_128SPS);
  adsOk = ads.begin(0x48);

  dht.begin();
  ds.begin();
  ds.setWaitForConversion(false);
  dsOk = (ds.getDeviceCount() > 0);
  ds.requestTemperatures();

  Serial.println();
  Serial.println(F("======================================================"));
  Serial.println(F(" DIAGNOSTIK HARDWARE — Monitoring Fermentasi Kopi"));
  Serial.println(F("======================================================"));
  if (adsOk) {
    Serial.printf("ADS1115 : OK @0x48, gain %s\n", gainName());
  } else {
    Serial.println(F("ADS1115 : TIDAK TERDETEKSI"));
    Serial.println(F("  -> cek SDA=21, SCL=22, VDD, GND, ADDR->GND (0x48)"));
    Serial.println(F("  -> bila ADS VDD=5V: WAJIB level shifter BSS138"));
  }
  Serial.printf("DS18B20 : %s (%d device)\n", dsOk ? "OK" : "TIDAK TERDETEKSI",
                (int)ds.getDeviceCount());
  Serial.println(F("DHT22   : (dibaca tiap siklus, butuh jeda >=2s)"));
  Serial.printf("Relay   : GPIO%d = HIGH (katup tertutup, fail-closed)\n", PIN_VALVE);
  Serial.println(F("------------------------------------------------------"));
  Serial.println(F("Ketik HELP untuk daftar perintah."));
  Serial.println();
}

// ============================================================================
//  Loop
// ============================================================================
void loop() {
  pollSerial();

  uint32_t now = millis();
  if (now - lastSampleMs < SAMPLE_INTERVAL_MS) return;
  lastSampleMs = now;

  if (!adsOk) {
    adsOk = ads.begin(0x48);
    if (!adsOk) return;
  }

  // -------------------------------------------------------------- analog
  int16_t raw0 = readRaw(0), raw1 = readRaw(1);
  float v0 = ads.computeVolts(raw0), v1 = ads.computeVolts(raw1);

  lastPhV  = readMedianVolts(2);
  lastMq3V = readMedianVolts(3);

  lastPh = phFromTwoPoint(lastPhV);
  float phLegacy = phFromLegacy(lastPhV);
  lastEtOH = ethanolMgL(lastMq3V);

  float rs = mq3RsKohm(lastMq3V);
  float ratio = (isnan(rs) || mq3.r0K <= 0) ? NAN : rs / mq3.r0K;

  // -------------------------------------------------------------- suhu/RH
  float rh = dht.readHumidity();
  float tAir = dht.readTemperature();
  if (isnan(rh) || isnan(tAir)) {
    delay(20);
    rh = dht.readHumidity();
    tAir = dht.readTemperature();
  }

  float tMust = NAN;
  if (ds.getDeviceCount() > 0) {
    float t = ds.getTempCByIndex(0);
    if (t != DEVICE_DISCONNECTED_C) tMust = t;
    ds.requestTemperatures();
    if (t == DEVICE_DISCONNECTED_C) dsOk = false;
  } else {
    dsOk = false;
  }

  // -------------------------------------------------------------- cetak
  Serial.println(F("------------------------------------------------------"));
  Serial.printf("Uptime %.0f s | Gain %s | Relay %s\n",
                now / 1000.0f, gainName(), valveOpen ? "OPEN" : "CLOSED");
  Serial.printf("A0 %6d %7.4f V   A1 %6d %7.4f V\n", raw0, v0, raw1, v1);

  // pH
  bool phValid = (lastPhV >= PH_V_MIN && lastPhV <= PH_V_MAX);
  if (!calValid) {
    Serial.printf("A2 pH   %7.4f V | kalibrasi 2 titik belum valid | %s\n",
                  lastPhV, phValid ? "tegangan valid" : "INVALID -> null");
    Serial.println(F("        pakai CAL1 <pH> lalu CAL2 <pH> (buffer 4.01 & 6.86)"));
  } else {
    Serial.printf("A2 pH   %7.4f V | 2titik %6.2f | lama %7.2f | %s\n",
                  lastPhV, lastPh, phLegacy, phValid ? "valid" : "INVALID -> null");
  }
  if (phValid && !calValid) {
    Serial.printf("        pembanding rumus lama (3.00V): pH %.2f (bias +2.78)\n", phLegacy);
  }

  // MQ-3
  bool satur = (lastMq3V > gainFs() - 0.05f);
  if (lastMq3V <= MQ3_V_MIN) {
    Serial.printf("A3 MQ-3 %7.4f V | DI BAWAH 0.05V -> Cek AOUT/heater/burn-in\n", lastMq3V);
  } else {
    Serial.printf("A3 MQ-3 %7.4f V | Rs %8.2f kOhm | ratio %7.3f | EtOH %s",
                  lastMq3V, rs, ratio,
                  isnan(lastEtOH) ? "  n/a (R0 belum diisi)" : "");
    if (!isnan(lastEtOH)) Serial.printf("%8.2f mg/L\n", lastEtOH);
    else Serial.println();
  }
  if (satur) {
    Serial.println(F("        !! SATURASI: tegangan mentok di batas gain."));
    Serial.println(F("        !! Kirim 'GAIN 23' lalu bandingkan. MQ-3 5V butuh TWOTHIRDS."));
  }

  // DHT22
  if (isnan(rh) || isnan(tAir)) {
    Serial.println(F("DHT22   : GAGAL (cek pull-up 10k di GPIO15, jeda >=2s)"));
  } else {
    Serial.printf("DHT22   : %.2f C | %.2f %%RH\n", tAir, rh);
  }

  // DS18B20
  if (isnan(tMust)) {
    Serial.println(F("DS18B20 : TIDAK TERDETEKSI (cek GPIO16 & pull-up 4.7k)"));
  } else {
    Serial.printf("DS18B20 : %.2f C\n", tMust);
  }
}
