// ============================================================================
//  MONITORING FERMENTASI KOPI — firmware v1.2 (M1 + TLS M4.1)
// ----------------------------------------------------------------------------
//  Scheduler non-blocking berbasis millis():
//    sampling sensor      : 2 s   (ADS1115 dibaca bertahap, tak memblokir)
//    pembuatan agregat    : publish_interval_s (default 10 s)
//    evaluasi katup       : 1 s   (konfirmasi sampel ikut agregat 10 s)
//    heartbeat            : 30 s
//  Semua I/O jaringan di task terpisah (core 0); loop ini tidak pernah
//  memanggil WiFi/MQTT/TLS sehingga tetap < 20 ms. Sejak v1.2.0 transport
//  memakai TLS (WiFiClientSecure + ISRG Root X1/X2), dan handshake berjalan
//  di task jaringan — bukan di loop.
//
//  Logika katup hanya di sini (CONVENTIONS §5). Fail-closed saat boot/error.
//
//  Build: arduino-cli compile --profile esp32 --build-path /tmp/kopi-tls \
//           firmware/monitoring-kopi
// ============================================================================

#include <esp_task_wdt.h>
#include <math.h>

#if defined(ESP32) || defined(ESP_PLATFORM)
#include <esp_system.h>
#endif

#include "app-config.h"
#include "console.h"
#include "net.h"
#include "ring-buffer.h"
#include "sensors.h"
#include "settings.h"
#include "telemetry.h"
#include "valve.h"

// ---------------------------------------------------------------- global
RingBuffer g_buffer;

namespace {

// ---------------------------------------------------------------- agregasi
// Rata-rata 10 detik dari sampel 2 detik. Nilai invalid (NaN) diabaikan saat
// menjumlah, tetapi sensor_ok hanya true bila ada minimal satu nilai valid.
struct Accumulator {
  uint16_t count = 0;
  uint16_t validMust = 0, validAir = 0, validRh = 0;
  float sumMust = 0, sumAir = 0, sumRh = 0;
  float sumPhV = 0, sumMq3V = 0, sumAux0 = 0, sumAux1 = 0;
  uint16_t validPhV = 0, validMq3V = 0;
  // Min/max tegangan MQ-3 dalam satu jendela agregat. Dipakai HANYA untuk
  // diagnostik serial: offset GND atau kontak heater yang intermiten bisa
  // hilang di rata-rata 10 s, tetapi tetap terlihat di min/max.
  float minMq3V = NAN;
  float maxMq3V = NAN;

  void add(const SensorSnapshot& s) {
    count++;
    if (!isnan(s.mustC)) {
      sumMust += s.mustC;
      validMust++;
    }
    if (!isnan(s.airC)) {
      sumAir += s.airC;
      validAir++;
    }
    if (!isnan(s.humidityPct)) {
      sumRh += s.humidityPct;
      validRh++;
    }
    if (!isnan(s.phV)) {
      sumPhV += s.phV;
      validPhV++;
    }
    if (!isnan(s.mq3V)) {
      sumMq3V += s.mq3V;
      validMq3V++;
      if (isnan(minMq3V) || s.mq3V < minMq3V) minMq3V = s.mq3V;
      if (isnan(maxMq3V) || s.mq3V > maxMq3V) maxMq3V = s.mq3V;
    }
    if (!isnan(s.auxV0)) sumAux0 += s.auxV0;
    if (!isnan(s.auxV1)) sumAux1 += s.auxV1;
  }

  float mean(float sum, uint16_t n) { return n ? sum / n : NAN; }

  void reset() { *this = Accumulator(); }
};

Accumulator g_acc;

// ---------------------------------------------------------------- timing
uint32_t g_lastSampleMs = 0;
uint32_t g_lastPublishMs = 0;
uint32_t g_lastHeartbeatMs = 0;
uint32_t g_lastValveMs = 0;
uint32_t g_lastConsoleMs = 0;
uint32_t g_lastGapReportMs = 0;

// ---------------------------------------------------------------- metrik AC M1.1
uint32_t g_loopMaxGapUs = 0;
uint32_t g_loopLastUs = 0;
uint32_t g_gapOver20ms = 0;
uint32_t g_loopIterations = 0;
bool g_loopFirstIteration = true;

// ---------------------------------------------------------------- LED
uint32_t g_ledLastToggle = 0;
bool g_ledOn = false;

// ---------------------------------------------------------------- jam
uint32_t g_nowMs = 0;

// ---------------------------------------------------------------- event transisi
// Callback ini dipanggil dari loop (valveTick). Payload disusun lalu masuk
// antrean task jaringan; tidak ada I/O jaringan di jalur ini.
void onValveTransition(const char* from, const char* to, const char* reason,
                       float triggerValue, bool simulated, int64_t atEpoch) {
  OutMessage msg{};
  msg.topic = OUT_EVENT;
  msg.retained = false;
  telemetryBuildValveEventJson(from, to, reason, triggerValue, simulated,
                               atEpoch, msg.payload, sizeof(msg.payload));
  netEnqueue(msg);
}

// ---------------------------------------------------------------- LED status
// cepat = connecting, lambat = online, mati = error kritis.
void updateLed(uint32_t nowMs) {
  if (netState() == NET_ERROR) {
    digitalWrite(PIN_LED_STATUS, LOW);
    return;
  }
  const bool online = netIsOnline();
  const uint16_t periodMs = online ? 1000 : 120;
  if ((uint32_t)(nowMs - g_ledLastToggle) >= periodMs) {
    g_ledLastToggle = nowMs;
    g_ledOn = !g_ledOn;
    digitalWrite(PIN_LED_STATUS, g_ledOn ? HIGH : LOW);
  }
}

// ---------------------------------------------------------------- agregat -> record
// Isi rata-rata sensor dari akumulator 10 detik.
void fillAverages(TelemetryRecord* rec) {
  rec->mustC = g_acc.mean(g_acc.sumMust, g_acc.validMust);
  rec->airC = g_acc.mean(g_acc.sumAir, g_acc.validAir);
  rec->humidityPct = g_acc.mean(g_acc.sumRh, g_acc.validRh);
  rec->phV = g_acc.mean(g_acc.sumPhV, g_acc.validPhV);
  rec->mq3V = g_acc.mean(g_acc.sumMq3V, g_acc.validMq3V);
  rec->auxV0 = g_acc.mean(g_acc.sumAux0, g_acc.count);
  rec->auxV1 = g_acc.mean(g_acc.sumAux1, g_acc.count);
}

// Hitung nilai turunan dari rata-rata TEGANGAN, bukan rata-rata hasil konversi:
// konversi pH linear tapi MQ-3 memakai pangkat, jadi rata-rata tegangan benar.
void deriveValues(TelemetryRecord* rec) {
  const SensorSnapshot last = sensorsSnapshot();
  const RuntimeConfig cfg = configSnapshot();

  if (!isnan(rec->phV) && cfg.ph.valid) {
    const float denom = cfg.ph.v1 - cfg.ph.v2;
    if (fabsf(denom) > 1e-6f) {
      const float ph = cfg.ph.ph1 +
                       (cfg.ph.v1 - rec->phV) * (cfg.ph.ph2 - cfg.ph.ph1) / denom;
      rec->ph = constrain(ph, 0.0f, 14.0f);
    }
  }

  if (!isnan(rec->mq3V) && cfg.mq3.r0Valid && rec->mq3V > 0.05f &&
      rec->mq3V < cfg.mq3.vcc) {
    const float rs = ((cfg.mq3.vcc - rec->mq3V) / rec->mq3V) * cfg.mq3.rlKohm;
    rec->ethanolMgL = cfg.mq3.a * powf(rs / cfg.mq3.r0Kohm, cfg.mq3.b);
  }

  // Injeksi simulasi (build dev) mengganti HANYA nilai alkohol, dan event
  // ditandai `simulated` agar tidak tertukar dengan data sensor nyata.
  if (KOPI_DEV_FEATURES && sensorsSimulatedEthanolEnabled()) {
    rec->ethanolMgL = sensorsSimulatedEthanol();
  }

  // sensor_ok mengikuti AC M1.2: false bila field yang dikirim null.
  //
  // PENTING: flag diturunkan dari NILAI FINAL record, bukan dari hitungan
  // sampel per 2 s. Sebelumnya `validEth++` per sampel bisa true sementara
  // rata-rata tegangan agregat jatuh di bawah ambang (mis. baseline MQ-3
  // bergoyang ±0,26 V lalu sempat negatif), sehingga payload bisa berisi
  // `ethanol_mg_l` non-null dengan `sensor_ok.mq3 = false` atau sebaliknya.
  // Telemetry adalah sumber kebenaran dashboard, jadi flag harus konsisten
  // dengan angka yang benar-benar dikirim.
  rec->okMask = 0;
  if (!isnan(rec->mustC) && last.dsPresent) rec->okMask |= OK_DS18B20;
  if (!isnan(rec->airC) && !isnan(rec->humidityPct)) rec->okMask |= OK_DHT22;
  if (!isnan(rec->ph)) rec->okMask |= OK_PH;
  // MQ-3 dinilai dari tegangan mentah yang valid (bukan dari ethanolMgL),
  // supaya SIM tidak membuat sensor yang mati terlihat sehat.
  if (!isnan(rec->mq3V) && rec->mq3V > 0.05f && rec->mq3V < cfg.mq3.vcc) {
    rec->okMask |= OK_MQ3;
  }
}

// ---------------------------------------------------------------- publish
void createAggregate(uint32_t nowMs) {
  // Urutan penting: evaluasi katup DULU, baru bentuk record.
  // Sebelumnya record dibentuk lebih dulu sehingga record pada detik transisi
  // membawa state lama (etOH 1.17 mg/L tetapi state "closed" padahal event
  // open terjadi pada detik yang sama).
  const uint32_t seq = telemetryNextSeq();

  TelemetryRecord measurement;
  measurement.seq = seq;
  measurement.epoch = telemetryNowEpoch();
  measurement.timeSynced = telemetryTimeSynced();
  measurement.uptimeS = g_nowMs / 1000;
  fillAverages(&measurement);
  deriveValues(&measurement);

  valveTick(nowMs, &measurement, /*newMeasurement=*/true);
  g_lastValveMs = nowMs;

  // State katup dibaca SETELAH valveTick(), jadi record ini membawa keputusan
  // yang dibuat untuk agregat ini.
  const ValveStatus valve = valveStatus();
  TelemetryRecord rec;
  rec.seq = seq;
  rec.epoch = measurement.epoch;
  rec.timeSynced = measurement.timeSynced;
  rec.uptimeS = measurement.uptimeS;
  rec.mustC = measurement.mustC;
  rec.airC = measurement.airC;
  rec.humidityPct = measurement.humidityPct;
  rec.ph = measurement.ph;
  rec.ethanolMgL = measurement.ethanolMgL;
  rec.phV = measurement.phV;
  rec.mq3V = measurement.mq3V;
  rec.auxV0 = measurement.auxV0;
  rec.auxV1 = measurement.auxV1;
  rec.okMask = measurement.okMask;
  rec.valveState = valve.state;
  rec.valveMode = valve.mode;
  rec.valveReason = valve.reason;
  rec.valveChangedAt = valve.changedAtEpoch;
  rec.valveTriggerValue = valve.lastTriggerValue;

  const bool dropped = g_buffer.push(rec);
  if (dropped) {
    Serial.printf("[BUF] penuh, record tertua dibuang (dropped=%lu)\n",
                  (unsigned long)g_buffer.dropped());
  }

  // Diagnostik MQ-3 per agregat. Rata-rata 10 s bisa menyembunyikan offset
  // GND atau kontak heater yang intermiten (gejala −0,038 V pada 4 Des 2026),
  // karena sampel negatif singkat tercampur dengan baseline normal. Cetak
  // hanya bila ada yang mencurigakan agar log tidak banjir tiap 10 s.
  if (!isnan(g_acc.minMq3V) &&
      (g_acc.minMq3V < 0.05f || (g_acc.maxMq3V - g_acc.minMq3V) > 0.15f)) {
    Serial.printf("[MQ3] jendela agregat min %.4f V max %.4f V rata2 %.4f V"
                  " — cek GND modul vs GND ADS + jalur 5 V heater\n",
                  (double)g_acc.minMq3V, (double)g_acc.maxMq3V,
                  (double)g_acc.mean(g_acc.sumMq3V, g_acc.validMq3V));
  }

  g_acc.reset();

  if (g_buffer.pending() >= BUFFER_CAPACITY) {
    Serial.printf("[BUF] %u record menunggu (maks %u)\n", g_buffer.pending(),
                  (unsigned)BUFFER_CAPACITY);
  }
}

// ---------------------------------------------------------------- health
// Satu definisi buffer_pending untuk semua jalur: jumlah record yang benar-benar
// menunggu di ring buffer. Telemetry & heartbeat memakai nilai yang sama
// (sebelumnya heartbeat kelebihan 1 karena menghitung sebelum push).
void fillHealth(HealthInfo* health) {
  health->bufferPending = g_buffer.pending();
  health->droppedRecords = g_buffer.dropped();
  health->publishFailures = netPublishFailures();
  health->deliveryRetries = netDeliveryRetries();
}

// ---------------------------------------------------------------- heartbeat
void sendHeartbeat() {
  // Heartbeat bukan telemetry: pesan kecil ke topik event agar urutan reading
  // tidak terganggu tetapi kondisi alat tetap terlihat.
  char payload[PAYLOAD_MAX];
  HealthInfo health;
  fillHealth(&health);
  const size_t len = telemetryBuildHeartbeatJson(g_nowMs / 1000, health,
                                                 payload, sizeof(payload));
  if (len > 0) {
    OutMessage msg{};
    msg.topic = OUT_EVENT;
    msg.retained = false;
    snprintf(msg.payload, sizeof(msg.payload), "%s", payload);
    netEnqueue(msg);
  }

  Serial.printf("[HB] uptime %lu s | heap %lu | buffer %u | fail %lu | retry %lu | RSSI %d\n",
                (unsigned long)(g_nowMs / 1000),
                (unsigned long)ESP.getFreeHeap(), health.bufferPending,
                (unsigned long)health.publishFailures,
                (unsigned long)health.deliveryRetries, (int)netRssi());
}

}  // namespace

// ============================================================================
//  setup
// ============================================================================
void setup() {
  Serial.begin(115200);

  // -------------------------------------------------------------- fail-closed
  // Tulis level relay SEBELUM pinMode agar tidak ada glitch LOW saat boot.
  digitalWrite(PIN_VALVE, HIGH);
  pinMode(PIN_VALVE, OUTPUT);
  digitalWrite(PIN_VALVE, HIGH);

  pinMode(PIN_LED_STATUS, OUTPUT);
  digitalWrite(PIN_LED_STATUS, LOW);

  delay(150);  // hanya saat boot, bukan jalur loop

  Serial.println();
  Serial.printf("=== MONITORING KOPI v%s — device %s ===\n", FIRMWARE_VERSION,
                DEVICE_ID);

  // -------------------------------------------------------------- sebab reset
  // Dicetak SEBELUM inisialisasi apa pun: bila alat reboot sendiri di lapangan,
  // baris ini yang membedakan daya vs software. Tanpa ini, diagnosis reboot
  // hanya bisa menebak (pernah terjadi: status dashboard offline berjam-jam
  // sementara penyebab sebenarnya brownout, bukan firmware).
  //
  // Arti nilai (esp_reset_reason):
  //   POWERON_RESET (1) / BROWNOUT (15)  -> catu daya tidak stabil, periksa
  //                                         adaptor, kabel, atau jumper 5 V
  //   TASK_WDT (4) / INT_WDT (5)         -> loop/jaringan memblokir > 30 s
  //   PANIC (3)                          -> exception software (bug)
  //   SW_RESET (12) / DEEPSLEEP (8)      -> restart yang disengaja
  const esp_reset_reason_t resetReason = esp_reset_reason();
  const char* resetName = "TIDAK DIKETAHUI";
  switch (resetReason) {
    case ESP_RST_POWERON:   resetName = "POWERON (daya baru masuk)"; break;
    case ESP_RST_BROWNOUT:  resetName = "BROWNOUT (tegangan drop!)"; break;
    case ESP_RST_PANIC:     resetName = "PANIC (exception software)"; break;
    case ESP_RST_INT_WDT:   resetName = "INT_WDT (interrupt macet)"; break;
    case ESP_RST_TASK_WDT:  resetName = "TASK_WDT (loop > 30 s)"; break;
    case ESP_RST_WDT:       resetName = "WDT lain"; break;
    case ESP_RST_SW:        resetName = "SW_RESET (disengaja)"; break;
    case ESP_RST_DEEPSLEEP: resetName = "DEEPSLEEP"; break;
    case ESP_RST_EXT:       resetName = "EXT (pin reset)"; break;
    default:                resetName = "TIDAK DIKETAHUI"; break;
  }
  Serial.printf("[BOOT] reset terakhir: %d (%s)\n", (int)resetReason, resetName);
  telemetrySetResetReason((int)resetReason, resetName);

  configBegin();
  telemetryBegin();
  g_buffer.begin();
  sensorsBegin();
  valveBegin();
  consoleBegin();
  netBegin();

  valveSetTransitionHandler(onValveTransition);

  // -------------------------------------------------------------- watchdog 30 s
  // Arduino core sudah menginisialisasi TWDT (default 5 s). Panggil reconfigure
  // lebih dulu agar tidak memicu log error "TWDT already initialized".
  esp_task_wdt_config_t wdtConfig = {};
  wdtConfig.timeout_ms = WATCHDOG_TIMEOUT_S * 1000;
  wdtConfig.idle_core_mask = (1 << 0);  // net task core 0 tetap memberi yield
  wdtConfig.trigger_panic = true;
  esp_err_t wdtErr = esp_task_wdt_reconfigure(&wdtConfig);
  if (wdtErr == ESP_ERR_INVALID_STATE) {
    wdtErr = esp_task_wdt_init(&wdtConfig);
  }
  if (wdtErr == ESP_OK) {
    esp_task_wdt_add(nullptr);  // pantau task loop ini
    Serial.printf("[WDT] aktif %d s\n", WATCHDOG_TIMEOUT_S);
  } else {
    Serial.printf("[WDT] gagal init: %d\n", (int)wdtErr);
  }

  sensorsStartTask();
  netStartTask();

  // Event boot tidak dikirim di sini: saat boot NTP belum jalan sehingga
  // `at` akan menjadi 1970. Antrean jaringan mengirimkannya tepat setelah NTP
  // sinkron (lihat net.cpp). Ini menjaga agar tidak ada timestamp palsu.

  const uint32_t nowMs = millis();
  g_lastSampleMs = nowMs;
  g_lastPublishMs = nowMs;
  g_lastHeartbeatMs = nowMs;
  g_lastValveMs = nowMs;
  g_loopLastUs = micros();

  consolePrintHelp();
  Serial.printf("[BOOT] heap %lu | buffer %u record | publish %u s\n",
                (unsigned long)ESP.getFreeHeap(), (unsigned)BUFFER_CAPACITY,
                (unsigned)PUBLISH_INTERVAL_MS / 1000);
}

// ============================================================================
//  loop — tidak boleh ada operasi yang memblokir > 20 ms
// ============================================================================
void loop() {
  // -------------------------------------------------------------- ukur gap loop
  const uint32_t iterStartUs = micros();
  const uint32_t gapUs = iterStartUs - g_loopLastUs;
  g_loopLastUs = iterStartUs;
  if (g_loopFirstIteration) {
    // Gap pertama mencakup transisi setup()->loop() (termasuk print core),
    // bukan perilaku loop. Jangan dihitung agar metrik AC M1.1 bermakna.
    g_loopFirstIteration = false;
  } else {
    if (gapUs > g_loopMaxGapUs) {
      g_loopMaxGapUs = gapUs;
      if (gapUs > 20000) {
        Serial.printf("[LOOP] gap %.2f ms pada uptime %lu ms\n",
                      gapUs / 1000.0f, (unsigned long)(g_nowMs));
      }
    }
    if (gapUs > 20000) g_gapOver20ms++;
  }
  g_loopIterations++;

  g_nowMs = millis();

  esp_task_wdt_reset();

  // -------------------------------------------------------------- serial (non-blocking)
  consolePoll();

  // -------------------------------------------------------------- sampling 2 s
  // Akuisisi berjalan di task sensor (core 0). Loop hanya mengambil snapshot,
  // sehingga tidak ada akses I2C/OneWire/DHT di jalur ini.
  if ((uint32_t)(g_nowMs - g_lastSampleMs) >= SAMPLE_INTERVAL_MS) {
    g_lastSampleMs = g_nowMs;
    g_acc.add(sensorsSnapshot());
  }

  // -------------------------------------------------------------- publish 10 s
  const RuntimeConfig cfg = configSnapshot();
  const uint32_t publishIntervalMs = (uint32_t)cfg.publishIntervalS * 1000UL;
  if ((uint32_t)(g_nowMs - g_lastPublishMs) >= publishIntervalMs) {
    g_lastPublishMs = g_nowMs;
    createAggregate(g_nowMs);
  }

  // -------------------------------------------------------------- evaluasi katup 1 s
  // Batas keamanan (max_open_s, manual timeout, purge) berjalan tiap detik.
  // Konfirmasi sampel hanya dihitung saat agregat baru dibuat (createAggregate).
  if ((uint32_t)(g_nowMs - g_lastValveMs) >= VALVE_EVAL_INTERVAL_MS) {
    g_lastValveMs = g_nowMs;
    valveTick(g_nowMs, nullptr, /*newMeasurement=*/false);
  }

  // -------------------------------------------------------------- ACK & event
  netDrainValveFeedback();

  // -------------------------------------------------------------- heartbeat 30 s
  const uint32_t heartbeatMs = (uint32_t)cfg.heartbeatS * 1000UL;
  if ((uint32_t)(g_nowMs - g_lastHeartbeatMs) >= heartbeatMs) {
    g_lastHeartbeatMs = g_nowMs;
    sendHeartbeat();
  }

  // -------------------------------------------------------------- LED
  updateLed(g_nowMs);

  // -------------------------------------------------------------- laporan gap tiap 60 s
  if ((uint32_t)(g_nowMs - g_lastGapReportMs) >= 60000) {
    g_lastGapReportMs = g_nowMs;
    consoleReportGap(g_loopMaxGapUs, g_nowMs);
    if (g_gapOver20ms > 0) {
      Serial.printf("[LOOP] !! %lu iterasi > 20 ms\n",
                    (unsigned long)g_gapOver20ms);
    }
  }

  // Loop tanpa yield akan berputar puluhan ribu kali/detik. yield() memberi
  // kesempatan task idle/ jaringan tanpa menambah latensi ke tick scheduler,
  // sehingga gap tetap < 1 ms (vTaskDelay(1) justru menambah ~1-2 ms).
  yield();
}
