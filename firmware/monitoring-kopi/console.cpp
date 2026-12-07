// ============================================================================
//  CONSOLE — implementasi
// ============================================================================

#include "console.h"

#include "dht22.h"

#include <math.h>

#include "app-config.h"
#include "net.h"
#include "ring-buffer.h"
#include "sensors.h"
#include "settings.h"
#include "telemetry.h"
#include "valve.h"

namespace {

constexpr uint8_t LINE_BUF_MAX = 96;

char g_line[LINE_BUF_MAX];
uint8_t g_lineLen = 0;

// "null" untuk NaN, selain itu angka dengan desimal tetap.
void formatFloat(char* out, size_t len, float value, uint8_t decimals) {
  if (isnan(value)) {
    snprintf(out, len, "null");
    return;
  }
  snprintf(out, len, "%.*f", (int)decimals, (double)value);
}

char buf12[12];

// Label kondisi tegangan MQ-3 untuk STATUS. Negatif = offset GND / heater,
// bukan masalah RL: RL tidak pernah membuat Vout < 0 (lihat HARDWARE.md §7.6).
static const char* mq3VoltageLabel(float volts) {
  if (isnan(volts)) return "TIDAK ADA";
  if (volts <= 0.0f) return "NEGATIF — cek GND & 5 V";
  if (volts <= 0.05f) return "RENDAH — cek heater/AOUT";
  return "OK";
}

void printStatus() {
  const RuntimeConfig cfg = configSnapshot();
  const SensorSnapshot s = sensorsSnapshot();
  const ValveStatus v = valveStatus();

  Serial.println(F("--- STATUS ---"));
  Serial.printf("uptime %lu s | heap %lu | RSSI %d dBm | net %s\n",
                (unsigned long)(millis() / 1000),
                (unsigned long)ESP.getFreeHeap(), (int)netRssi(),
                netStateName(netState()));
  // Status diturunkan dari nilai snapshot, bukan okMask: okMask hanya dihitung
  // saat membentuk record telemetry (di loop), jadi selalu 0 di sini.
  const bool dhtOk = !isnan(s.airC) && !isnan(s.humidityPct);
  Serial.printf("ADS %s | DS18B20 %s | DHT22 %s (fail %u) | pH %s | MQ3 %s\n",
                s.adsPresent ? "OK" : "GAGAL",
                s.dsPresent ? "OK" : "GAGAL", dhtOk ? "OK" : "GAGAL",
                s.dhtFailStreak,
                isnan(s.ph) ? "null" : "terkalibrasi",
                mq3VoltageLabel(s.mq3V));
  // Format manual ke buffer tetap: tidak ada String dinamis (CONVENTIONS §5).
  char mustText[12], airText[12], rhText[12], phText[12], etohText[12];
  char phVText[12], mq3VText[12];
  formatFloat(buf12, sizeof(buf12), s.mustC, 2);
  snprintf(mustText, sizeof(mustText), "%s", buf12);
  formatFloat(buf12, sizeof(buf12), s.airC, 2);
  snprintf(airText, sizeof(airText), "%s", buf12);
  formatFloat(buf12, sizeof(buf12), s.humidityPct, 1);
  snprintf(rhText, sizeof(rhText), "%s", buf12);
  formatFloat(buf12, sizeof(buf12), s.ph, 2);
  snprintf(phText, sizeof(phText), "%s", buf12);
  formatFloat(buf12, sizeof(buf12), s.ethanolMgL, 2);
  snprintf(etohText, sizeof(etohText), "%s", buf12);
  formatFloat(buf12, sizeof(buf12), s.phV, 4);
  snprintf(phVText, sizeof(phVText), "%s", buf12);
  formatFloat(buf12, sizeof(buf12), s.mq3V, 4);
  snprintf(mq3VText, sizeof(mq3VText), "%s", buf12);

  Serial.printf("must %s | udara %s C | RH %s %%\n", mustText, airText, rhText);
  Serial.printf("ph_v %s V | pH %s | mq3_v %s V | etOH %s mg/L\n", phVText,
                isnan(s.ph) ? "null" : phText, mq3VText,
                isnan(s.ethanolMgL) ? "null" : etohText);
  Serial.printf("katup %s | mode %s | buffer %u | dropped %lu | cfg v%lu\n",
                valveStateText(v.state), valveModeName(v.mode),
                g_buffer.pending(), (unsigned long)g_buffer.dropped(),
                (unsigned long)cfg.version);
}

void printCalibrationGuide() {
  Serial.println(F("--- KALIBRASI pH 2 TITIK ---"));
  Serial.println(F("1. Bilas probe, celup ke buffer 4,01, tunggu 30-60 s"));
  Serial.println(F("2. Ketik: CAL1 4.01"));
  Serial.println(F("3. Bilas, celup ke buffer 6,86, tunggu stabil"));
  Serial.println(F("4. Ketik: CAL2 6.86"));
  Serial.println(F("5. Periksa slope 0.15-0.22 V/pH"));
  Serial.println(F("Config juga bisa dikirim via MQTT kopi/v1/<id>/config"));
}

// Diagnostik `ADSRAW`: cetak tegangan pin A0..A3 + count mentah. Tujuannya
// membandingkan angka firmware dengan multimeter pada titik ukur yang sama.
// MQ-3 di A3: kalau multimeter (AO ↔ GND modul) 0,259 V tapi di sini negatif,
// penyebabnya beda potensial GND, bukan sensor/RL (HARDWARE.md §7.4).
void printAdsRaw() {
  float volts[4];
  int16_t counts[4];
  float fullScale = 0;
  sensorsReadAdsRaw(volts, counts, &fullScale);

  const RuntimeConfig cfg = configSnapshot();
  Serial.println(F("--- ADS RAW (gain TWOTHIRDS, 1 LSB = 187,5 uV) ---"));
  Serial.printf("%-4s %10s %10s  %s\n", "kanal", "volt", "count", "catatan");
  const char* notes[4] = {"aux A0", "aux A1", "pH  (A2)", "MQ-3 (A3)"};
  for (uint8_t i = 0; i < 4; i++) {
    Serial.printf("A%-3u %10.4f %10d  %s\n", (unsigned)i, (double)volts[i],
                  (int)counts[i], notes[i]);
  }

  const bool mqNegative = !isnan(volts[3]) && volts[3] <= 0.0f;
  const bool mqLow = !isnan(volts[3]) && volts[3] > 0.0f && volts[3] <= 0.05f;
  Serial.printf("FS gain %.3f V | divider pH %.3f x | divider MQ3 %.3f x\n",
                (double)fullScale, (double)cfg.phDividerRatio,
                (double)cfg.mq3DividerRatio);
  if (mqNegative) {
    Serial.println(F("!! A3 NEGATIF: multimeter AO-MQ3 vs GND-MODUL vs GND-ADS."));
    Serial.println(F("   Bila AO-GNDMODUL normal tetapi AO-GNDADS negatif -> offset GND."));
    Serial.println(F("   RL tidak pernah membuat Vout < 0; jangan ubah RL karena ini."));
  } else if (mqLow) {
    Serial.println(F("!! A3 <= 0.05 V: heater/daya MQ-3 atau AOUT. Cek 5 V & burn-in."));
  } else {
    Serial.println(F("A3 di atas ambang valid (0.05 V)."));
  }
}

void handleCal(const char* rest, uint8_t point) {
  // `rest` sudah berupa argumen murni (cmd dipisah di handleCommand), jadi
  // jangan di-sscanf lagi: itu akan mengambil token pertama yang salah.
  const float phTarget = atof(rest);
  if (!(phTarget >= 0.0f && phTarget <= 14.0f)) {
    Serial.println(F("Format: CAL1 <pH>  (mis. CAL1 4.01)"));
    return;
  }
  const float volts = sensorsReadPhVoltsBlocking();
  if (isnan(volts)) {
    Serial.println(F("Gagal baca ADS1115 (sensor tidak terdeteksi)"));
    return;
  }

  const RuntimeConfig before = configSnapshot();
  char json[320];
  if (point == 1) {
    // Mulai sesi kalibrasi baru: v2 dikosongkan agar tidak tercampur dengan
    // sesi sebelumnya.
    snprintf(json, sizeof(json),
             "{\"version\":%lu,\"calibration\":{\"ph\":{\"v1\":%.4f,"
             "\"ph1\":%.2f,\"v2\":null}}}",
             (unsigned long)(before.version + 1), volts, phTarget);
  } else {
    snprintf(json, sizeof(json),
             "{\"version\":%lu,\"calibration\":{\"ph\":{\"v1\":%.4f,"
             "\"ph1\":%.2f,\"v2\":%.4f,\"ph2\":%.2f}}}",
             (unsigned long)(before.version + 1), before.ph.v1, before.ph.ph1,
             volts, phTarget);
  }

  // Terapkan sebagai config lokal (sama persis jalur MQTT) lalu simpan NVS.
  char err[96];
  uint32_t version = 0;
  const ConfigApplyResult res =
      configApplyJson(json, strlen(json), err, sizeof(err), &version);
  const PhCalibration cal = configSnapshot().ph;
  Serial.printf("CAL%u: %.4f V @ pH %.2f -> %s%s%s\n", point, volts, phTarget,
                res == CONFIG_APPLIED ? "OK" : "DITOLAK",
                err[0] ? " (" : "", err[0] ? err : "");
  if (res == CONFIG_APPLIED) {
    Serial.printf("   status kalibrasi: %s (v1=%.4f v2=%.4f)\n",
                  cal.valid ? "VALID" : "belum lengkap/valid",
                  cal.v1, cal.v2);
  }
  if (res != CONFIG_APPLIED) {
    Serial.println(F("Butuh dua titik dengan selisih >= 0.05 V. Ulangi dengan buffer berbeda."));
  }
  printStatus();
}

void handleCommand(char* line) {
  char cmd[16] = {0};
  uint8_t i = 0;
  while (line[i] && line[i] != ' ' && i < sizeof(cmd) - 1) {
    cmd[i] = (char)toupper((unsigned char)line[i]);
    i++;
  }
  const char* rest = line[i] ? line + i + 1 : "";

  if (!strcmp(cmd, "HELP") || !strcmp(cmd, "?")) {
    consolePrintHelp();
  } else if (!strcmp(cmd, "STATUS")) {
    printStatus();
  } else if (!strcmp(cmd, "ADSRAW")) {
    printAdsRaw();
  } else if (!strcmp(cmd, "CFG")) {
    Serial.printf("%s\n", configActiveJson());
  } else if (!strcmp(cmd, "VALVE")) {
    char sub[8] = {0};
    sscanf(rest, "%7s", sub);
    for (char* c = sub; *c; c++) *c = (char)toupper((unsigned char)*c);
    ValveCommandRequest req{};
    snprintf(req.commandId, sizeof(req.commandId), "serial-%lu",
             (unsigned long)millis());
    if (!strcmp(sub, "ON")) {
      req.type = VALVE_CMD_OPEN;
    } else if (!strcmp(sub, "OFF")) {
      req.type = VALVE_CMD_CLOSE;
    } else if (!strcmp(sub, "AUTO")) {
      req.type = VALVE_CMD_AUTO;
    } else {
      Serial.println(F("Format: VALVE ON|OFF|AUTO"));
      return;
    }
    Serial.println(valveEnqueueCommand(req) ? "Perintah katup masuk antrean"
                                            : "Antrean penuh");
#if KOPI_DEV_FEATURES
  } else if (!strcmp(cmd, "SIM")) {
    char sub[16] = {0};
    sscanf(rest, "%15s", sub);
    for (char* c = sub; *c; c++) *c = (char)toupper((unsigned char)*c);
    if (!sub[0] || !strcmp(sub, "OFF")) {
      sensorsSetSimulatedEthanol(NAN, false);
      valveSetSimulated(false);
      Serial.println(F("SIM OFF: nilai alkohol kembali dari sensor nyata"));
    } else {
      const float mgL = atof(sub);
      if (mgL < 0.0f || mgL > 100.0f) {
        Serial.println(F("Format: SIM <mgL> | SIM OFF"));
        return;
      }
      sensorsSetSimulatedEthanol(mgL, true);
      valveSetSimulated(true);
      Serial.printf("SIM ON: ethanol virtual %.2f mg/L (aktif s/d SIM OFF)\n",
                    mgL);
    }
  } else if (!strcmp(cmd, "DHTTEST")) {
    // Menera driver DHT22 sendiri: berapa lama pembacaan, apakah pin
    // mengambang, dan berapa bit yang terbaca. Tidak memblokir > 6 ms.
    for (uint8_t i = 0; i < 5; i++) {
      dht22::Reading r{};
      const bool ok = dht22::read(PIN_DHT22, &r);
      Serial.printf("[DHTTEST] %s %lu us bit=%u cksum=%d pin%s%.2f C / %.1f %%\n",
                    ok ? "OK  " : "GAGAL", (unsigned long)r.durationUs,
                    (unsigned)r.bitsRead, (int)r.checksumOk,
                    r.pinFloating ? "MENGGANTUNG " : "OK ",
                    (double)r.temperatureC, (double)r.humidityPct);
      Serial.printf("          raw %02X %02X %02X %02X %02X (sum %02X vs %02X)\n",
                    r.raw[0], r.raw[1], r.raw[2], r.raw[3], r.raw[4],
                    (uint8_t)(r.raw[0] + r.raw[1] + r.raw[2] + r.raw[3]),
                    r.raw[4]);
      delay(2100);  // hormati MIN_INTERVAL DHT22
    }
  } else if (!strcmp(cmd, "ADSTEST")) {
    // Timeout konversi 40 ms, butuh 3 error berturut => jendela 1 s cukup.
    sensorsForceAdsFailures(1000);
    Serial.println(F("ADSTEST: paksa gagal konversi 1 s -> re-init I2C"));
  } else if (!strcmp(cmd, "CAL1") || !strcmp(cmd, "CAL2")) {
    handleCal(rest, cmd[3] == '1' ? 1 : 2);
#endif
  } else if (!strcmp(cmd, "SLOPE")) {
    const RuntimeConfig cfg = configSnapshot();
    if (!cfg.ph.valid) {
      Serial.println(F("Kalibrasi pH belum valid (isi CAL1 & CAL2)"));
      return;
    }
    const float dv = fabsf(cfg.ph.v1 - cfg.ph.v2);
    Serial.printf("V1=%.4f (pH %.2f) | V2=%.4f (pH %.2f) | |dV|=%.4f V | %.4f V/pH\n",
                  cfg.ph.v1, cfg.ph.ph1, cfg.ph.v2, cfg.ph.ph2, dv,
                  dv / fabsf(cfg.ph.ph1 - cfg.ph.ph2));
  } else if (cmd[0]) {
    Serial.printf("Perintah tidak dikenal: %s\n", cmd);
    consolePrintHelp();
  }
}

}  // namespace

void consoleBegin() {
  Serial.setTimeout(20);
  g_lineLen = 0;
}

void consolePoll() {
  while (Serial.available() > 0) {
    const char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (g_lineLen > 0) {
        g_line[g_lineLen] = '\0';
        handleCommand(g_line);
        g_lineLen = 0;
      }
    } else if (g_lineLen < LINE_BUF_MAX - 1) {
      g_line[g_lineLen++] = c;
    } else {
      g_lineLen = 0;  // buang baris kepanjangan
    }
  }
}

void consolePrintHelp() {
  Serial.println(F("--- PERINTAH ---"));
  Serial.println(F("  STATUS            ringkasan sensor, katup, buffer, koneksi"));
  Serial.println(F("  ADSRAW            tegangan pin A0-A3 + count (bandingkan multimeter)"));
  Serial.println(F("  CFG               cetak config aktif (JSON)"));
  Serial.println(F("  SLOPE             cek slope kalibrasi pH"));
  Serial.println(F("  VALVE ON|OFF|AUTO uji katup (antrean yang sama dgn MQTT)"));
#if KOPI_DEV_FEATURES
  Serial.println(F("  SIM <mgL>|OFF     injeksi alkohol virtual (build DEV)"));
  Serial.println(F("  CAL1 <pH>         tangkap A2 sebagai titik 1 (mis. CAL1 4.01)"));
  Serial.println(F("  CAL2 <pH>         tangkap A2 sebagai titik 2 (mis. CAL2 6.86)"));
  Serial.println(F("  ADSTEST           paksa bus error ADS (uji re-init I2C)"));
  Serial.println(F("  DHTTEST           tera driver DHT22 (lama baca, pin mengambang)"));
  Serial.println(F("  (SIM/CAL hanya ada di build dev, lihat KOPI_DEV_FEATURES)"));
#endif
  Serial.println(F("  HELP              daftar ini"));
}

void consolePrintStatus() { printStatus(); }

void consoleReportGap(uint32_t maxGapUs, uint32_t nowMs) {
  Serial.printf("[LOOP] gap maks %.2f ms sejak boot (uptime %lu s, heap %lu)\n",
                maxGapUs / 1000.0f, (unsigned long)(nowMs / 1000),
                (unsigned long)ESP.getFreeHeap());
}
