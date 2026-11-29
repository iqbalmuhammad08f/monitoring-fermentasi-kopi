#pragma once

// ============================================================================
//  DHT22 — driver minimal, TANPA mematikan interrupt
// ----------------------------------------------------------------------------
//  Kenapa tidak memakai `DHT::read()` dari library DHT sensor library 1.4.7:
//
//  Library itu membungkus pembacaan 41 pulsa dengan `InterruptLock`, yang di
//  ESP32 menjadi `noInterrupts()`. Setiap pulsa punya timeout 1 ms, jadi saat
//  pin DHT22 mengambang/noise (kabel panjang, dekat relay) waktu interrupt
//  dimatikan bisa mencapai 41 ms — dan di dalamnya masih ada akses
//  `digitalRead()` per iterasi. Dengan core 0 juga menjalankan WiFi + MQTT +
//  TLS, kombinasi itu memicu:
//
//      Guru Meditation Error: Core 0 panic'ed (Interrupt wdt timeout on CPU0)
//      Backtrace: DHT::expectPulse -> DHT::read -> slowSensorTask
//
//  Itu terbukti di lapangan (29 Nov 2026): alat reboot sendiri 5x dalam 8
//  menit, selalu setelah pembacaan DHT22 gagal.
//
//  Driver ini:
//    - TIDAK memanggil noInterrupts() sama sekali;
//    - memakai `esp_timer_get_time()` (64-bit, mikrodetik) untuk mengukur lebar
//      pulsa, sehingga interrupt yang datang di tengah tidak merusak hasil;
//    - membatasi TOTAL pembacaan ~3 ms, bukan 41 x 1 ms;
//    - menolak lebih awal bila pin tampak mengambang (selalu HIGH).
//
//  Konsekuensi: pembacaan tidak rewel soal jitter. Protokol DHT22 memakai pulsa
//  26-28 us (bit 0) dan 70 us (bit 1) — pembedaannya ~40 us, jauh di atas
//  resolusi esp_timer (1 us) dan di atas gangguan interrupt WiFi (~50-100 us
//  sesekali, yang hanya menggeser satu tepi, bukan seluruh bit).
// ============================================================================

#include <Arduino.h>

namespace dht22 {

struct Reading {
  float humidityPct;
  float temperatureC;
  /** Bit yang berhasil dibaca (0..40); 40 = lengkap. */
  uint8_t bitsRead;
  /** Checksum protokol cocok. */
  bool checksumOk;
  /** Lama pembacaan total (mikrodetik) — untuk log/uji AC. */
  uint32_t durationUs;
  /** Pin terlihat mengambang (selalu HIGH) sehingga tidak dicoba. */
  bool pinFloating;
  /** 5 byte mentah terakhir, untuk diagnosis checksum. */
  uint8_t raw[5];
};

/**
 * Baca DHT22 sekali. Tidak pernah memblokir lebih dari ~3 ms.
 *
 * @param pin GPIO data DHT22 (butuh pull-up 4k7-10k ke 3V3).
 * @param out hasil pembacaan; `humidityPct`/`temperatureC` hanya bermakna bila
 *            fungsi mengembalikan true.
 * @return true bila 40 bit terbaca DAN checksum cocok.
 */
bool read(uint8_t pin, Reading* out);

}  // namespace dht22
