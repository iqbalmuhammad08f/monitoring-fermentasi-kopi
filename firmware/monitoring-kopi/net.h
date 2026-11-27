#pragma once

// ============================================================================
//  NET — WiFi, NTP, MQTT (M1.3) + replay buffer (M1.4)
// ----------------------------------------------------------------------------
//  Seluruh I/O jaringan berjalan di task sendiri (core 0). Loop utama (core 1)
//  tidak pernah memanggil WiFi/MQTT, sehingga AC "loop < 20 ms" dapat diukur
//  tanpa kompromi. Komunikasi lewat antrean FreeRTOS.
// ============================================================================

#include <Arduino.h>

#include "telemetry.h"

enum NetState : uint8_t {
  NET_BOOT = 0,
  NET_WIFI_CONNECTING,
  NET_TIME_SYNC,
  NET_MQTT_CONNECTING,
  NET_ONLINE,
  NET_ERROR,
};

enum OutTopicId : uint8_t {
  OUT_EVENT = 0,
  OUT_CONFIG_ACK,
  OUT_COMMAND_ACK,
  OUT_STATUS,
};

struct OutMessage {
  uint8_t topic;   // OutTopicId
  bool retained;
  char payload[448];
};

void netBegin();
void netStartTask();
NetState netState();
bool netIsOnline();
uint32_t netReconnectCount();
int8_t netRssi();  // cache dari task jaringan, aman dipanggil dari loop

// Metrik pengiriman. QoS 0 tidak menjamin data sampai, jadi kehilangan harus
// terukur dan terlihat di health telemetry, bukan tersembunyi.
uint32_t netPublishFailures();
uint32_t netDeliveryRetries();
const char* netStateName(NetState state);

// Kirim pesan keluar dari task mana pun. Return false bila antrean penuh.
bool netEnqueue(const OutMessage& msg);

// Panggil dari loop setelah valveTick untuk menerbitkan ACK perintah manual
// dan event transisi katup.
void netDrainValveFeedback();
