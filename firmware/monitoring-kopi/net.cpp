// ============================================================================
//  NET — implementasi (task jaringan core 0)
// ============================================================================

#include "net.h"

#include <ArduinoJson.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <math.h>
#include <time.h>

// PENTING: settings.h (yang memuat config.h) harus di-include DULU. Ia yang
// mendefinisikan MQTT_USE_TLS/MQTT_PORT; kalau `#if MQTT_USE_TLS` dievaluasi
// sebelum itu, nilainya terbaca 0 dan header TLS tidak ikut — compile bisa
// lolos secara kebetulan lewat include transitif, lalu gagal di build lain.
#include "settings.h"

#if MQTT_USE_TLS
#include <NetworkClientSecure.h>
#endif

#include "app-config.h"
#include "ca-roots.h"
#include "ring-buffer.h"
#include "telemetry.h"
#include "valve.h"

namespace {

constexpr uint8_t OUT_QUEUE_LEN = 12;
constexpr uint32_t WIFI_BACKOFF_MS[] = {1000, 2000, 5000, 10000, 30000};
constexpr uint8_t WIFI_BACKOFF_COUNT =
    sizeof(WIFI_BACKOFF_MS) / sizeof(WIFI_BACKOFF_MS[0]);
constexpr uint32_t MQTT_RETRY_MS = 5000;      // AC: reconnect <= 60 s
constexpr uint32_t NTP_RETRY_MS = 10000;
constexpr uint32_t NET_TASK_INTERVAL_MS = 20;
constexpr uint32_t TELEMETRY_BUF_LEN = 1024;

volatile NetState g_state = NET_BOOT;
volatile uint32_t g_reconnectCount = 0;
// Loop (core 1) tidak boleh menyentuh PubSubClient/WiFiClient: status online
// dibagikan lewat flag ini agar tidak ada data race antar core.
volatile bool g_online = false;
volatile uint32_t g_publishFailures = 0;
volatile uint32_t g_deliveryRetries = 0;

// ---------------------------------------------------------------- deferred pop
// PubSubClient hanya punya QoS 0: publish()==true berarti paket masuk socket,
// BUKAN broker menerima. Saat WiFi mulai putus, socket masih menerima tulisan
// beberapa saat lalu mati -> record sudah dibuang padahal paket hilang.
// Karena itu record baru di-pop setelah koneksi terbukti hidup selama jendela
// konfirmasi. Bila koneksi mati di dalam jendela, record dikirim ulang.
//
// Batas jujur: ini mitigasi, bukan jaminan QoS 1. Bila broker sudah menerima
// tetapi koneksi putus sebelum jendela lewat, record akan terkirim dua kali.
// Dedupe backend via msg_id menangani duplikat; kehilangan data lebih mahal.
constexpr uint32_t CONFIRM_WINDOW_MS = 1500;
constexpr uint8_t REPLAY_INFLIGHT_MAX = 4;

uint32_t g_inflightSentMs = 0;
uint8_t g_inflightCount = 0;
bool g_inflightActive = false;
uint32_t g_inflightFirstSeq = 0;  // seq record paling tua yang sedang in-flight
bool g_bootEventSent = false;
// RSSI dibaca hanya di task jaringan; loop memakai nilai cache ini agar tidak
// menyentuh API WiFi dari core lain.
volatile int8_t g_rssi = 0;

// ---------------------------------------------------------------- transport
// Objek transport DIBUAT DI SINI tetapi hanya DISENTUH oleh networkTask
// (core 0). Loop utama tidak pernah memanggil connect/read/write, sehingga
// handshake TLS (yang memakan puluhan sampai ratusan ms) tidak pernah
// memperpanjang gap loop.
#if MQTT_USE_TLS
NetworkClientSecure g_wifiClient;
#else
WiFiClient g_wifiClient;
#endif
PubSubClient g_mqtt(g_wifiClient);
QueueHandle_t g_outQueue = nullptr;

char g_topicTelemetry[TOPIC_FULL_MAX];
char g_topicEvent[TOPIC_FULL_MAX];
char g_topicStatus[TOPIC_FULL_MAX];
char g_topicConfig[TOPIC_FULL_MAX];
char g_topicConfigAck[TOPIC_FULL_MAX];
char g_topicCommand[TOPIC_FULL_MAX];
char g_topicCommandAck[TOPIC_FULL_MAX];

uint8_t g_wifiBackoffIndex = 0;
uint32_t g_wifiNextAttemptMs = 0;
uint32_t g_mqttNextAttemptMs = 0;
uint32_t g_ntpNextAttemptMs = 0;
bool g_ntpRequested = false;
bool g_mqttSubscribed = false;
bool g_onlinePublished = false;

// ---------------------------------------------------------------- topik
void buildTopics() {
  settings::buildTopic(g_topicTelemetry, sizeof(g_topicTelemetry), TOPIC_TELEMETRY);
  settings::buildTopic(g_topicEvent, sizeof(g_topicEvent), TOPIC_EVENT);
  settings::buildTopic(g_topicStatus, sizeof(g_topicStatus), TOPIC_STATUS);
  settings::buildTopic(g_topicConfig, sizeof(g_topicConfig), TOPIC_CONFIG);
  settings::buildTopic(g_topicConfigAck, sizeof(g_topicConfigAck), TOPIC_CONFIG_ACK);
  settings::buildTopic(g_topicCommand, sizeof(g_topicCommand), TOPIC_COMMAND);
  settings::buildTopic(g_topicCommandAck, sizeof(g_topicCommandAck), TOPIC_COMMAND_ACK);
}

const char* topicFor(uint8_t id) {
  switch (id) {
    case OUT_EVENT:
      return g_topicEvent;
    case OUT_CONFIG_ACK:
      return g_topicConfigAck;
    case OUT_COMMAND_ACK:
      return g_topicCommandAck;
    case OUT_STATUS:
      return g_topicStatus;
    default:
      return g_topicEvent;
  }
}

void setState(NetState next) {
  if (g_state == next) return;
  Serial.printf("[NET] state %s -> %s (mqtt conn=%d sub=%d)\n",
                netStateName(g_state), netStateName(next),
                (int)g_mqtt.connected(), (int)g_mqttSubscribed);
  g_state = next;
}

// ---------------------------------------------------------------- waktu
bool timeLooksValid() {
  return time(nullptr) > 1600000000;  // ~ Sep 2020
}

void requestNtp() {
  configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);
  g_ntpRequested = true;
  g_ntpNextAttemptMs = millis() + NTP_RETRY_MS;
  Serial.printf("[NTP] minta waktu ke %s / %s\n", NTP_SERVER_1, NTP_SERVER_2);
}

// ---------------------------------------------------------------- inbound MQTT
void handleConfigMessage(const char* payload, unsigned int len) {
  char err[96];
  uint32_t version = 0;
  const ConfigApplyResult result =
      configApplyJson(payload, len, err, sizeof(err), &version);

  OutMessage msg{};
  msg.topic = OUT_CONFIG_ACK;
  msg.retained = false;
  telemetryBuildConfigAckJson(version, result == CONFIG_APPLIED, err,
                              msg.payload, sizeof(msg.payload));
  netEnqueue(msg);

  Serial.printf("[CFG] %s versi %lu%s%s\n",
                result == CONFIG_APPLIED ? "applied" : "rejected",
                (unsigned long)version, err[0] ? " - " : "", err);
}

void handleCommandMessage(const char* payload, unsigned int len) {
  JsonDocument doc;
  const DeserializationError err = deserializeJson(doc, payload, len);
  if (err) {
    Serial.printf("[CMD] payload invalid: %s\n", err.c_str());
    return;
  }

  const char* commandId = doc["command_id"] | "";
  const char* type = doc["type"] | "";
  if (commandId[0] == '\0' || type[0] == '\0') {
    Serial.println(F("[CMD] command_id/type kosong, diabaikan"));
    return;
  }

  ValveCommandRequest req{};
  snprintf(req.commandId, sizeof(req.commandId), "%s", commandId);
  if (!strcmp(type, "valve_open")) {
    req.type = VALVE_CMD_OPEN;
  } else if (!strcmp(type, "valve_close")) {
    req.type = VALVE_CMD_CLOSE;
  } else if (!strcmp(type, "valve_auto")) {
    req.type = VALVE_CMD_AUTO;
  } else {
    Serial.printf("[CMD] tipe tidak dikenal: %s\n", type);
    OutMessage nack{};
    nack.topic = OUT_COMMAND_ACK;
    telemetryBuildCommandAckJson(commandId, false, "unknown_type",
                                 valveStatus().state, nack.payload,
                                 sizeof(nack.payload));
    netEnqueue(nack);
    return;
  }

  JsonVariantConst params = doc["params"];
  if (params["duration_s"].is<int>() || params["duration_s"].is<float>()) {
    req.durationS = (uint16_t)params["duration_s"].as<int>();
  }
  req.expiresAt = iso8601ToEpoch(doc["expires_at"] | "");

  if (!valveEnqueueCommand(req)) {
    OutMessage nack{};
    nack.topic = OUT_COMMAND_ACK;
    telemetryBuildCommandAckJson(commandId, false, "queue_full",
                                 valveStatus().state, nack.payload,
                                 sizeof(nack.payload));
    netEnqueue(nack);
    Serial.println(F("[CMD] antrean penuh"));
    return;
  }
  Serial.printf("[CMD] %s (%s) masuk antrean\n", commandId, type);
}

void onMqttMessage(char* topic, uint8_t* payload, unsigned int len) {
  // PubSubClient tidak menambahkan NUL; buat salinan terbatas yang aman.
  static char text[PAYLOAD_MAX];
  const unsigned int copyLen = len < sizeof(text) - 1 ? len : sizeof(text) - 1;
  memcpy(text, payload, copyLen);
  text[copyLen] = '\0';

  if (!strcmp(topic, g_topicConfig)) {
    handleConfigMessage(text, copyLen);
  } else if (!strcmp(topic, g_topicCommand)) {
    handleCommandMessage(text, copyLen);
  }
}

// ---------------------------------------------------------------- koneksi
bool wifiIsUp() { return WiFi.status() == WL_CONNECTED; }

// Satu percobaan diberi jendela asosiasi; ESP32 umumnya butuh 3-6 s untuk
// associate + DHCP. Backoff baru dihitung setelah jendela ini habis, agar
// percobaan tidak dipotong di tengah jalan (itu membuat boot lambat).
constexpr uint32_t WIFI_ATTEMPT_WINDOW_MS = 12000;

bool g_wifiAttemptActive = false;
uint32_t g_wifiAttemptStartedMs = 0;

void wifiTick(uint32_t nowMs) {
  if (wifiIsUp()) {
    g_rssi = (int8_t)WiFi.RSSI();
    if (g_wifiAttemptActive || g_wifiBackoffIndex != 0) {
      g_rssi = (int8_t)WiFi.RSSI();
    Serial.printf("[WIFI] terhubung, IP %s, RSSI %d dBm\n",
                    WiFi.localIP().toString().c_str(), (int)g_rssi);
    }
    g_wifiBackoffIndex = 0;
    g_wifiAttemptActive = false;
    return;
  }

  if (g_wifiAttemptActive) {
    if ((uint32_t)(nowMs - g_wifiAttemptStartedMs) < WIFI_ATTEMPT_WINDOW_MS) {
      return;  // masih dalam jendela asosiasi
    }
    // Percobaan gagal.
    g_wifiAttemptActive = false;
    Serial.printf("[WIFI] percobaan gagal (status %d), backoff berikutnya %lu ms\n",
                  (int)WiFi.status(),
                  (unsigned long)WIFI_BACKOFF_MS[g_wifiBackoffIndex]);
    if (g_wifiBackoffIndex < WIFI_BACKOFF_COUNT - 1) g_wifiBackoffIndex++;
    g_wifiNextAttemptMs = nowMs + WIFI_BACKOFF_MS[g_wifiBackoffIndex];
    WiFi.disconnect(true, false);
    return;
  }

  if ((int32_t)(nowMs - g_wifiNextAttemptMs) < 0) return;

  setState(NET_WIFI_CONNECTING);
  Serial.printf("[WIFI] menyambung ke SSID \"%s\"\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  // Kredensial berasal dari config.h (sudah di-flash sebagai bagian firmware).
  // Tanpa ini, stack WiFi menulis SSID/password ke NVS setiap begin(), dan
  // setiap tulis flash mematikan cache instruksi kedua core sehingga loop
  // tertahan ~23 ms - persis spike yang terukur saat uji.
  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  g_wifiAttemptActive = true;
  g_wifiAttemptStartedMs = nowMs;
}

void mqttDisconnect() {
  // Jangan kirim paket DISCONNECT saat WiFi putus: biarkan broker mendeteksi
  // timeout keepalive lalu menerbitkan LWT `offline` (retained). Ini yang
  // diuji pada M1.3/M1.8, bukan disconnect rapi.
  g_online = false;
  g_onlinePublished = false;
  g_mqttSubscribed = false;
  g_wifiClient.stop();
  if (wifiIsUp()) setState(NET_MQTT_CONNECTING);
}

bool mqttConnect() {
  if (g_mqtt.connected()) return true;

  char clientId[48];
  char bootId[8];
  telemetryBootId(bootId, sizeof(bootId));
  snprintf(clientId, sizeof(clientId), "%s-%s", DEVICE_ID, bootId);

  setState(NET_MQTT_CONNECTING);
  Serial.printf("[MQTT] connect %s:%d%s\n", MQTT_HOST, MQTT_PORT,
                MQTT_USE_TLS ? " (TLS)" : "");

  const char* user = MQTT_USERNAME[0] ? MQTT_USERNAME : nullptr;
  const char* pass = MQTT_PASSWORD[0] ? MQTT_PASSWORD : nullptr;

#if MQTT_USE_TLS
  // Heap SEBELUM handshake dicatat supaya bisa dibandingkan dengan heap setelah
  // terhubung. Handshake mbedTLS mengalokasikan buffer besar sementara; bila
  // sisa heap tidak cukup, kegagalan akan terlihat di sini, bukan berupa
  // reboot misterius.
  const uint32_t heapBefore = ESP.getFreeHeap();
  const uint32_t tlsStartMs = millis();
#endif

  const bool ok = g_mqtt.connect(
      clientId, user, pass,
      g_topicStatus, 1, /*willRetain=*/true, "offline");

#if MQTT_USE_TLS
  const uint32_t tlsElapsedMs = millis() - tlsStartMs;
  const uint32_t heapAfter = ESP.getFreeHeap();
#endif

  if (!ok) {
#if MQTT_USE_TLS
    // lastError() mengembalikan pesan mbedTLS yang sebenarnya, bukan hanya
    // kode angka PubSubClient. Tanpa ini, "state=-2" tidak memberi tahu apakah
    // penyebabnya CA salah, hostname tidak cocok, atau sertifikat kedaluwarsa.
    char tlsErr[160] = {0};
    g_wifiClient.lastError(tlsErr, sizeof(tlsErr));
    Serial.printf("[MQTT] gagal, state=%d, %lu ms, heap %lu->%lu (-%ld)\n",
                  g_mqtt.state(), (unsigned long)tlsElapsedMs,
                  (unsigned long)heapBefore, (unsigned long)heapAfter,
                  (long)heapBefore - (long)heapAfter);
    Serial.printf("[MQTT] tls: %s\n", tlsErr[0] ? tlsErr : "(tidak ada pesan)");
    // Socket TLS yang gagal harus ditutup eksplisit. Bila tidak, sisa sesi
    // mbedTLS menahan buffer dan percobaan berikutnya bisa gagal karena heap.
    g_wifiClient.stop();
#else
    Serial.printf("[MQTT] gagal, state=%d\n", g_mqtt.state());
#endif
    g_mqttNextAttemptMs = millis() + MQTT_RETRY_MS;
    return false;
  }

  g_mqttSubscribed = false;
  g_reconnectCount++;
#if MQTT_USE_TLS
  Serial.printf("[MQTT] terhubung TLS dalam %lu ms, heap %lu (-%ld sejak boot)\n",
                (unsigned long)tlsElapsedMs, (unsigned long)ESP.getFreeHeap(),
                (long)heapBefore - (long)ESP.getFreeHeap());
#else
  Serial.printf("[MQTT] terhubung (reconnect #%lu)\n",
                (unsigned long)g_reconnectCount);
#endif

  // Koneksi baru: pengiriman sebelumnya tidak terkonfirmasi. Record yang masih
  // ada di buffer dikirim ulang (duplikat mungkin, kehilangan tidak).
  if (g_inflightCount > 0) {
    g_deliveryRetries += g_inflightCount;
    Serial.printf("[MQTT] %u record belum terkonfirmasi, akan dikirim ulang\n",
                  (unsigned)g_inflightCount);
  }
  g_inflightCount = 0;
  g_inflightActive = false;
  g_bootEventSent = false;  // event boot dikirim setelah NTP pada koneksi ini

  g_onlinePublished = false;  // status online baru sah setelah NTP
  return true;
}

void publishOnlineStatus() {
  if (g_onlinePublished || !g_mqtt.connected()) return;
  if (!telemetryTimeSynced()) return;  // jangan kirim timestamp 1970

  char payload[192];
  if (telemetryBuildStatusJson("online", payload, sizeof(payload)) == 0) return;
  if (g_mqtt.publish(g_topicStatus, payload, /*retained=*/true)) {
    g_onlinePublished = true;
    Serial.println(F("[MQTT] status online (retained)"));
  }
}

void mqttSubscribeAll() {
  if (g_mqttSubscribed || !g_mqtt.connected()) return;
  g_mqtt.subscribe(g_topicConfig, 1);
  g_mqtt.subscribe(g_topicCommand, 1);
  g_mqttSubscribed = true;
  g_online = true;
  setState(NET_ONLINE);
  publishOnlineStatus();
  Serial.println(F("[MQTT] subscribe config + command, state ONLINE"));
}

void publishBootEventIfReady() {
  if (g_bootEventSent || !g_mqtt.connected() || !telemetryTimeSynced()) return;
  OutMessage msg{};
  msg.topic = OUT_EVENT;
  msg.retained = false;
  HealthInfo health;
  health.bufferPending = g_buffer.pending();
  health.droppedRecords = g_buffer.dropped();
  health.publishFailures = g_publishFailures;
  health.deliveryRetries = g_deliveryRetries;
  if (telemetryBuildBootEventJson(health, telemetryResetReason(),
                                  telemetryResetReasonName(), msg.payload,
                                  sizeof(msg.payload)) == 0) {
    return;
  }
  if (g_mqtt.publish(g_topicEvent, msg.payload, false)) {
    g_bootEventSent = true;
    Serial.println(F("[MQTT] event boot terkirim"));
  }
}

void publishQueuedMessages() {
  // Heartbeat/event membawa field `at`. Sebelum NTP nilainya 1970 sehingga
  // menyesatkan backend, jadi tahan sampai waktu valid. Status online juga
  // baru terbit setelah NTP, jadi antrean tidak menumpuk lama.
  if (!telemetryTimeSynced()) return;

  OutMessage msg;
  while (g_mqtt.connected() && xQueuePeek(g_outQueue, &msg, 0) == pdTRUE) {
    const char* topic = topicFor(msg.topic);
    if (!g_mqtt.publish(topic, msg.payload, msg.retained)) {
      // Jangan buang pesan: ACK/event harus sampai. Antrean tetap penuh dan
      // dicoba lagi pada tick berikutnya setelah koneksi pulih.
      g_publishFailures++;
      Serial.printf("[MQTT] publish gagal ke %s, pesan dipertahankan\n", topic);
      break;
    }
    xQueueReceive(g_outQueue, &msg, 0);  // baru buang setelah sukses
  }
}

void publishTelemetryTick(uint32_t nowMs) {
  static uint32_t lastReplayMs = 0;
  static char payload[TELEMETRY_BUF_LEN];

  if (!g_mqtt.connected()) return;
  // Jangan publish sebelum NTP: recorded_at 1970 akan mengacaukan urutan data
  // di backend. Record tetap menumpuk di buffer dan diputar setelah waktu valid.
  if (!telemetryTimeSynced()) return;
  if ((uint32_t)(nowMs - lastReplayMs) < REPLAY_INTERVAL_MS) return;

  // -------------------------------------------------------------- konfirmasi
  // Konfirmasi hanya sah bila koneksi masih hidup untuk seluruh jendela.
  // Bila koneksi sempat putus, g_inflightActive direset oleh mqttConnect()
  // dan record di bawah tetap ada di buffer untuk dikirim ulang.
  if (g_inflightActive && g_inflightCount > 0 &&
      (uint32_t)(nowMs - g_inflightSentMs) >= CONFIRM_WINDOW_MS) {
    if (g_mqtt.connected()) {
      // Pastikan record yang akan di-pop memang record yang dikirim. Bila
      // buffer sempat penuh dan drop-oldest, seq tertua sudah berbeda dan
      // mem-pop sebanyak g_inflightCount justru membuang data yang belum
      // pernah dikirim.
      TelemetryRecord oldest;
      if (g_buffer.peekOldest(&oldest) && oldest.seq == g_inflightFirstSeq) {
        for (uint8_t i = 0; i < g_inflightCount; i++) g_buffer.popOldest();
      }
    }
    g_inflightCount = 0;
    g_inflightActive = false;
  }

  if (g_inflightCount >= REPLAY_INFLIGHT_MAX) return;  // tunggu konfirmasi dulu

  // Offset melewati record yang masih menunggu konfirmasi.
  TelemetryRecord rec;
  if (!g_buffer.peekAt(g_inflightCount, &rec)) return;

  // Record yang dibuat sebelum NTP punya epoch 0. Saat diputar setelah waktu
  // valid, rekonstruksi dari uptime agar urutan tetap benar. Flag
  // time_synced tetap false: itu jujur menyatakan waktunya estimasi.
  if (rec.epoch == 0) {
    const int64_t nowEpoch = telemetryNowEpoch();
    const uint32_t nowUptime = millis() / 1000;
    if (nowEpoch > 0 && nowUptime >= rec.uptimeS) {
      rec.epoch = nowEpoch - (int64_t)(nowUptime - rec.uptimeS);
    }
  }

  const int64_t nowEpoch = telemetryNowEpoch();
  bool buffered;
  if (nowEpoch > 0 && rec.epoch > 0) {
    buffered = (nowEpoch - rec.epoch) * 1000 > (int64_t)REPLAY_AGE_BUFFERED_MS;
  } else {
    // Waktu belum sinkron: anggap buffered bila memang menumpuk.
    buffered = g_buffer.pending() > 1;
  }

  // Semua jalur memakai definisi yang sama: record yang belum dikonfirmasi
  // tetap dihitung pending.
  HealthInfo health;
  health.bufferPending = g_buffer.pending();
  health.droppedRecords = g_buffer.dropped();
  health.publishFailures = g_publishFailures;
  health.deliveryRetries = g_deliveryRetries;

  const size_t len = telemetryBuildJson(rec, buffered, health, payload,
                                        sizeof(payload));
  if (len == 0) {
    // Payload terlalu besar: jangan buang data, tapi jangan pula macet.
    Serial.println(F("[MQTT] serializer telemetry 0 byte, record dipertahankan"));
    lastReplayMs = nowMs;
    return;
  }

  if (g_mqtt.publish(g_topicTelemetry, payload, false)) {
    // Jangan pop di sini: tunggu jendela konfirmasi (lihat blok di atas).
    if (g_inflightCount == 0) {
      g_inflightActive = true;
      g_inflightSentMs = nowMs;
      g_inflightFirstSeq = rec.seq;
    }
    if (g_inflightCount < 255) g_inflightCount++;
    lastReplayMs = nowMs;
  } else {
    g_publishFailures++;
    lastReplayMs = nowMs;
  }
}

void networkTask(void* arg) {
  (void)arg;
  uint32_t lastMqttPing = 0;

  for (;;) {
    const uint32_t nowMs = millis();

    wifiTick(nowMs);

    if (wifiIsUp()) {
      if (!g_ntpRequested && !timeLooksValid()) {
        requestNtp();
      }
      if (g_ntpRequested && !telemetryTimeSynced() && timeLooksValid()) {
        telemetryMarkTimeSynced(true);
        // Jangan turunkan state bila MQTT sudah online: urutan subscribe bisa
        // mendahului NTP, dan menimpa ONLINE dengan MQTT_CONNECTING membuat
        // loop (pembaca netState()) melaporkan status yang salah.
        if (!g_online) setState(NET_MQTT_CONNECTING);
        Serial.println(F("[NTP] waktu tersinkron: epoch valid"));
      } else if (g_ntpRequested && !telemetryTimeSynced() &&
                 (int32_t)(nowMs - g_ntpNextAttemptMs) >= 0) {
        requestNtp();
      }

      if (!g_mqtt.connected()) {
        if ((int32_t)(nowMs - g_mqttNextAttemptMs) >= 0) {
          mqttConnect();
        }
      } else {
        g_mqtt.loop();
        mqttSubscribeAll();
        publishOnlineStatus();
        publishBootEventIfReady();
        publishQueuedMessages();
        publishTelemetryTick(nowMs);
        if ((uint32_t)(nowMs - lastMqttPing) > 5000) {
          lastMqttPing = nowMs;
        }
      }
    } else {
      if (g_mqtt.connected()) mqttDisconnect();
      if (telemetryTimeSynced() && g_ntpRequested) {
        // Waktu tetap dipakai walau WiFi putus; jangan reset flag.
      }
    }

    telemetryFlushPending();
    configFlushPending();
    vTaskDelay(pdMS_TO_TICKS(NET_TASK_INTERVAL_MS));
  }
}

}  // namespace

// ============================================================================
//  API
// ============================================================================

const char* netStateName(NetState state) {
  switch (state) {
    case NET_BOOT:
      return "BOOT";
    case NET_WIFI_CONNECTING:
      return "WIFI_CONNECTING";
    case NET_TIME_SYNC:
      return "TIME_SYNC";
    case NET_MQTT_CONNECTING:
      return "MQTT_CONNECTING";
    case NET_ONLINE:
      return "ONLINE";
    case NET_ERROR:
      return "ERROR";
    default:
      return "?";
  }
}

void netBegin() {
  buildTopics();
  g_outQueue = xQueueCreate(OUT_QUEUE_LEN, sizeof(OutMessage));

#if MQTT_USE_TLS
  // Satu buffer berisi DUA akar (X1+X2); mbedTLS mem-parse keduanya sebagai
  // anchor kepercayaan. String berada di flash (constexpr), bukan salinan RAM:
  // NetworkClientSecure hanya menyimpan POINTER ke CA, tidak menyalinnya.
  g_wifiClient.setCACert(certs::ISRG_ROOTS_PEM);
  // Default library 120 s terlalu panjang: broker yang tidak menjawab akan
  // menahan task jaringan sampai 2 menit dan menunda telemetry. 15 s cukup
  // untuk RTT < 1 s, dan tetap di dalam MQTT_RETRY_MS 5 s + backoff WiFi.
  g_wifiClient.setHandshakeTimeout(MQTT_TLS_HANDSHAKE_TIMEOUT_S);
  Serial.printf("[NET] TLS aktif, CA %u byte, handshake timeout %u s\n",
                (unsigned)strlen(certs::ISRG_ROOTS_PEM),
                (unsigned)MQTT_TLS_HANDSHAKE_TIMEOUT_S);
#else
  Serial.println(F("[NET] TLS nonaktif (MQTT_USE_TLS=0) — hanya untuk LAN/dev"));
#endif

  g_mqtt.setServer(MQTT_HOST, MQTT_PORT);
  g_mqtt.setBufferSize(MQTT_BUFFER_SIZE);
  g_mqtt.setKeepAlive(MQTT_KEEPALIVE_S);
  g_mqtt.setSocketTimeout(MQTT_SOCKET_TIMEOUT_S);
  g_mqtt.setCallback(onMqttMessage);

  Serial.printf("[NET] broker %s:%d, device %s\n", MQTT_HOST, MQTT_PORT,
                DEVICE_ID);
  Serial.printf("[NET] topik telemetry %s\n", g_topicTelemetry);
}

void netStartTask() {
  // Stack 8 KB cukup untuk WiFiClient polos, TIDAK untuk mbedTLS: handshake
  // memakai rantai sertifikat (leaf + 3 CA) dan buffer record. 12 KB dipilih
  // setelah mengukur heap pada build TLS; kegagalan stack muncul sebagai
  // panic "Stack canary watchpoint triggered (kopi-net)" yang sulit dilacak.
  xTaskCreatePinnedToCore(networkTask, "kopi-net", 12288, nullptr, 1, nullptr,
                          /*core=*/0);
}

NetState netState() { return g_state; }
bool netIsOnline() { return g_online && g_state == NET_ONLINE; }
uint32_t netReconnectCount() { return g_reconnectCount; }
uint32_t netPublishFailures() { return g_publishFailures; }
uint32_t netDeliveryRetries() { return g_deliveryRetries; }
int8_t netRssi() { return g_rssi; }

bool netEnqueue(const OutMessage& msg) {
  if (!g_outQueue) return false;
  return xQueueSend(g_outQueue, &msg, 0) == pdTRUE;
}

void netDrainValveFeedback() {
  ValveCommandResult result;
  while (valvePollCommandResult(&result)) {
    OutMessage msg{};
    msg.topic = OUT_COMMAND_ACK;
    msg.retained = false;
    telemetryBuildCommandAckJson(result.commandId, result.applied,
                                 result.error, result.valveState, msg.payload,
                                 sizeof(msg.payload));
    netEnqueue(msg);

    if (result.duplicate) {
      Serial.printf("[CMD] ACK duplikat untuk %s..\n", result.commandId);
    }
  }
}
