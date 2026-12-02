#pragma once

// ============================================================================
//  DHT22 — driver minimal dengan kunci interrupt berbatas waktu
// ----------------------------------------------------------------------------
//  SALINAN dari firmware/monitoring-kopi/dht22.h. Sketch cek-sensor sengaja
//  mandiri (tidak mengimpor modul produksi), jadi perbaikan driver harus
//  disalin ke kedua folder. Jangan mengubah hanya di satu tempat.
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
//    - mengunci interrupt HANYA selama frame 40 bit (<=12 ms, terukur ~6 ms),
//      bukan seluruh 41 pulsa dengan timeout 1 ms per pulsa seperti library;
//    - memakai `esp_timer_get_time()` (64-bit, mikrodetik) untuk mengukur lebar
//      pulsa;
//    - mengukur lebar LOW dan HIGH tiap bit lalu membandingkannya (cara library
//      DHT), bukan memakai ambang absolut yang mudah salah saat jitter;
//    - menolak lebih awal bila pin tampak mengambang (selalu HIGH).
//
//  Kenapa interrupt perlu dikunci meski hanya sesaat: di firmware produksi
//  pembacaan berjalan di core 0, satu core dengan WiFi + TLS + MQTT. Tanpa
//  penguncian, preemption menggeser tepi pulsa dan ~50% frame gagal checksum
//  (terukur 29 Nov 2026), sedangkan driver yang sama 100% OK di cek-sensor
//  yang tanpa WiFi. Kunci berbatas waktu ini tidak memicu INT_WDT.
//
//  Konsekuensi: pulsa 26-28 us (bit 0) dan 70 us (bit 1) dibedakan dengan
//  membandingkan lebar LOW vs HIGH, bukan ambang absolut. Selama frame
//  interrupt dikunci sehingga tidak ada tepi yang bergeser.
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
 * Baca DHT22 sekali. Mengunci interrupt maksimal TOTAL_BUDGET_US (~12 ms,
 * terukur ~6 ms) dan tidak pernah memblokir lebih lama dari itu.
 *
 * @param pin GPIO data DHT22 (butuh pull-up 4k7-10k ke 3V3).
 * @param out hasil pembacaan; `humidityPct`/`temperatureC` hanya bermakna bila
 *            fungsi mengembalikan true.
 * @return true bila 40 bit terbaca DAN checksum cocok.
 */
bool read(uint8_t pin, Reading* out);

}  // namespace dht22
