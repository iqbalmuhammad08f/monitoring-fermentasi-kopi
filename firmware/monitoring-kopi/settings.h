#pragma once

// ============================================================================
//  SETTINGS — pemuatan config.h + nilai default non-rahasia
// ----------------------------------------------------------------------------
//  Aturan repo (docs/CONVENTIONS.md §5):
//   - Pin & interval tidak boleh tersebar di .ino.
//   - config.h berisi rahasia (WiFi/MQTT) dan TIDAK di-commit.
//
//  config.h dimuat lebih dulu, sehingga boleh menimpa nilai apa pun di bawah.
//  Semua nilai non-rahasia punya default di sini sehingga sketch tetap dapat
//  di-compile hanya dengan menambahkan config.h. Bila config.h tidak ada,
//  compiler berhenti dengan pesan yang jelas.
// ============================================================================

#include <Arduino.h>

// ================================================================ config.h (rahasia)
#if __has_include("config.h")
#include "config.h"
#else
#error "config.h belum ada. Salin firmware/monitoring-kopi/config.h.example menjadi config.h lalu isi WIFI_SSID, WIFI_PASSWORD, MQTT_HOST."
#endif

#ifndef WIFI_SSID
#error "WIFI_SSID belum didefinisikan di config.h"
#endif
#ifndef MQTT_HOST
#error "MQTT_HOST belum didefinisikan di config.h"
#endif

// ================================================================ versi build
// v1.1.0 → v1.2.0 (M4.1): MQTT TLS 8883 + CA root ISRG tersemat.
// v1.2.1 (29 Nov 2026): driver DHT22 sendiri (tanpa noInterrupts) — memperbaiki
//   INT_WDT yang membuat alat reboot sendiri 5x dalam 8 menit.
// v1.2.2 (4 Des 2026): sensor_ok diturunkan dari nilai final + perintah ADSRAW
//   + log min/max mq3_v per agregat (diagnostik tegangan MQ-3 negatif).
#ifndef FIRMWARE_VERSION
#define FIRMWARE_VERSION "1.2.2"
#endif

// Build dev mengaktifkan perintah serial SIM (injeksi alkohol virtual) dan
// perintah kalibrasi. Build production: -DKOPI_DEV_FEATURES=0
#ifndef KOPI_DEV_FEATURES
#define KOPI_DEV_FEATURES 1
#endif

// ===== Hardware analog =====
// Rangkaian 2 Des 2026: ADS1115 VDD 5 V, SDA/SCL langsung ke ESP32 (tanpa
// level shifter BSS138). Nilai 1 hanya untuk dokumentasi config; firmware
// tidak mengubah perilaku berdasarkan flag ini. Risiko pin ESP32 ada di
// docs/HARDWARE.md §4 — baca sebelum menyalakan alat dalam waktu lama.
#ifndef ADS_I2C_LEVEL_SHIFTER
#define ADS_I2C_LEVEL_SHIFTER 0
#endif

// ================================================================ pin (PRD §13.1)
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

// ================================================================ interval
#ifndef SAMPLE_INTERVAL_MS
#define SAMPLE_INTERVAL_MS 2000
#endif
#ifndef PUBLISH_INTERVAL_MS
#define PUBLISH_INTERVAL_MS 10000
#endif
#ifndef HEARTBEAT_INTERVAL_MS
#define HEARTBEAT_INTERVAL_MS 30000
#endif
#ifndef VALVE_EVAL_INTERVAL_MS
#define VALVE_EVAL_INTERVAL_MS 1000
#endif
#ifndef CONSOLE_POLL_INTERVAL_MS
#define CONSOLE_POLL_INTERVAL_MS 50
#endif

// ================================================================ buffer & replay
#ifndef BUFFER_CAPACITY
#define BUFFER_CAPACITY 360  // 1 jam @ 10 detik
#endif
#ifndef REPLAY_INTERVAL_MS
#define REPLAY_INTERVAL_MS 200  // maks 5 pesan/detik saat replay
#endif
#ifndef REPLAY_AGE_BUFFERED_MS
#define REPLAY_AGE_BUFFERED_MS 15000  // umur record > ini => buffered=true
#endif

// ================================================================ MQTT
// Port diturunkan dari MQTT_USE_TLS bila config.h tidak menyebutkannya:
// TLS selalu 8883, plaintext selalu 1883. Menulis port manual yang tidak cocok
// dengan mode transport adalah kesalahan konfigurasi yang paling sering terjadi
// (broker TLS menolak klien plaintext dengan "Protocol error").
#ifndef MQTT_USE_TLS
#define MQTT_USE_TLS 1
#endif

#ifndef MQTT_PORT
#if MQTT_USE_TLS
#define MQTT_PORT 8883
#else
#define MQTT_PORT 1883
#endif
#endif

// Batas waktu handshake TLS. Library default 120 s — terlalu lama untuk alat
// yang harus tetap mengirim telemetry; 15 s memberi ruang untuk RTT buruk
// tanpa menahan task jaringan bermenit-menit.
#ifndef MQTT_TLS_HANDSHAKE_TIMEOUT_S
#define MQTT_TLS_HANDSHAKE_TIMEOUT_S 15
#endif
#ifndef MQTT_TOPIC_PREFIX
#define MQTT_TOPIC_PREFIX "kopi/v1"
#endif
#ifndef MQTT_BUFFER_SIZE
#define MQTT_BUFFER_SIZE 2048  // payload config ~1 KB, PRD maks 4 KB
#endif
#ifndef MQTT_KEEPALIVE_S
#define MQTT_KEEPALIVE_S 30
#endif
// Timeout baca/tulis socket. Saat TLS, nilai ini juga membatasi berapa lama
// satu publish boleh menunggu ACK TCP sebelum dianggap gagal. 5 s dipertahankan
// karena terukur cukup pada link 4G/WiFi rumahan; handshake punya timeout
// sendiri (MQTT_TLS_HANDSHAKE_TIMEOUT_S).
#ifndef MQTT_SOCKET_TIMEOUT_S
#define MQTT_SOCKET_TIMEOUT_S 5
#endif

// ================================================================ NTP
#ifndef NTP_SERVER_1
#define NTP_SERVER_1 "pool.ntp.org"
#endif
#ifndef NTP_SERVER_2
#define NTP_SERVER_2 "time.google.com"
#endif

// ================================================================ watchdog
#ifndef WATCHDOG_TIMEOUT_S
#define WATCHDOG_TIMEOUT_S 30
#endif

// ================================================================ identitas default
#ifndef DEVICE_ID
#define DEVICE_ID "fermenter-01"
#endif
#ifndef MQTT_USERNAME
#define MQTT_USERNAME ""
#endif
#ifndef MQTT_PASSWORD
#define MQTT_PASSWORD ""
#endif

// ================================================================ topik turunan
#define TOPIC_TELEMETRY "telemetry"
#define TOPIC_EVENT "event"
#define TOPIC_STATUS "status"
#define TOPIC_CONFIG "config"
#define TOPIC_CONFIG_ACK "config/ack"
#define TOPIC_COMMAND "command"
#define TOPIC_COMMAND_ACK "command/ack"

#define TOPIC_FULL_MAX 96
#define PAYLOAD_MAX 1024

namespace settings {

inline void buildTopic(char* out, size_t outLen, const char* suffix) {
  snprintf(out, outLen, "%s/%s/%s", MQTT_TOPIC_PREFIX, DEVICE_ID, suffix);
}

}  // namespace settings
