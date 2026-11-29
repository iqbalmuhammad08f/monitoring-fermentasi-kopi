// ============================================================================
//  DHT22 — driver minimal tanpa mematikan interrupt (lihat dht22.h)
// ============================================================================

#include "dht22.h"

#include <esp_timer.h>

namespace dht22 {
namespace {

// Protokol DHT22:
//   host menarik LOW >= 1 ms (start), lalu melepas.
//   sensor menjawab: 80 us LOW + 80 us HIGH, lalu 40 bit.
//   tiap bit: 50 us LOW + (26-28 us = 0 | 70 us = 1) HIGH.
constexpr uint32_t START_LOW_US = 1100;   // datasheet: >= 1 ms
constexpr uint32_t REPLY_TIMEOUT_US = 200; // 80 us nominal + margin
constexpr uint32_t BIT_TIMEOUT_US = 120;   // 70 us (bit 1) + margin
// Batas keseluruhan. 40 bit x (50+70) us = 4,8 ms nominal; 6 ms memberi
// ruang tanpa pernah mendekati timeout interrupt WDT (300 ms).
constexpr uint32_t TOTAL_BUDGET_US = 6000;

inline int64_t nowUs() { return esp_timer_get_time(); }

/** Tunggu sampai pin mencapai `level`; kembalikan lama tunggu atau -1. */
inline int64_t waitFor(uint8_t pin, uint8_t level, uint32_t limitUs) {
  const int64_t start = nowUs();
  while (digitalRead(pin) != level) {
    if ((uint32_t)(nowUs() - start) > limitUs) return -1;
  }
  return nowUs() - start;
}

}  // namespace

bool read(uint8_t pin, Reading* out) {
  Reading r{};
  r.humidityPct = NAN;
  r.temperatureC = NAN;
  r.bitsRead = 0;
  r.checksumOk = false;
  r.durationUs = 0;
  r.pinFloating = false;

  const int64_t startedUs = nowUs();

  // ---------------------------------------------------------------- pre-check
  // Idle line DHT22 adalah HIGH (pull-up). Bila pin LOW terus, kemungkinan
  // korsleting ke GND — jangan lanjut. Pemeriksaan ini yang mencegah kita
  // membuang waktu pada kasus kabel rusak.
  pinMode(pin, INPUT_PULLUP);
  if (digitalRead(pin) == LOW) {
    if (out) *out = r;
    return false;
  }

  // ------------------------------------------------------------ start signal
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
  delayMicroseconds(START_LOW_US);
  pinMode(pin, INPUT_PULLUP);  // lepas, pull-up menarik HIGH

  // Sensor menjawab dengan menarik LOW 80 us, lalu HIGH 80 us. Bila tidak ada
  // jawaban dalam REPLY_TIMEOUT_US, pin "mengambang": lansung keluar, TIDAK
  // mencoba membaca 40 bit yang pasti gagal.
  if (waitFor(pin, LOW, REPLY_TIMEOUT_US) < 0) {
    r.pinFloating = true;
    r.durationUs = (uint32_t)(nowUs() - startedUs);
    if (out) *out = r;
    return false;
  }
  if (waitFor(pin, HIGH, REPLY_TIMEOUT_US) < 0) {
    r.durationUs = (uint32_t)(nowUs() - startedUs);
    if (out) *out = r;
    return false;
  }

  // ------------------------------------------------------------- 40 bits data
  uint8_t data[5] = {0, 0, 0, 0, 0};
  for (uint8_t i = 0; i < 40; i++) {
    // Setiap bit dimulai dengan LOW ~50 us.
    if (waitFor(pin, LOW, BIT_TIMEOUT_US) < 0) break;
    const int64_t highUs = waitFor(pin, HIGH, BIT_TIMEOUT_US);
    if (highUs < 0) break;

    // Ukur lebar HIGH: > 45 us berarti bit 1.
    if (highUs > 45) {
      data[i / 8] |= (uint8_t)(1u << (7 - (i % 8)));
    }
    r.bitsRead++;

    // Anggaran total: keluar lebih awal daripada menahan CPU terlalu lama.
    if ((uint32_t)(nowUs() - startedUs) > TOTAL_BUDGET_US) break;
  }

  r.durationUs = (uint32_t)(nowUs() - startedUs);

  if (r.bitsRead != 40) {
    if (out) *out = r;
    return false;
  }

  // Deteksi "bus mengambang": DHT22 yang benar tidak pernah mengirim 40 bit
  // semuanya 1 (raw FF FF FF FF FF). Pola itu berarti tidak ada sensor yang
  // menjawab dan pull-up menahan line HIGH — kabel putus/lepas, bukan data.
  // Tanpa deteksi ini kegagalan dilaporkan sebagai "checksum salah" yang
  // menyesatkan ke arah bug software.
  bool allOnes = true;
  for (uint8_t i = 0; i < 5; i++) {
    if (data[i] != 0xFF) {
      allOnes = false;
      break;
    }
  }
  if (allOnes) {
    r.pinFloating = true;
    if (out) *out = r;
    return false;
  }

  r.checksumOk =
      (uint8_t)(data[0] + data[1] + data[2] + data[3]) == data[4];
  // Salin mentah agar bisa didiagnosis dari serial saat checksum gagal.
  for (uint8_t i = 0; i < 5; i++) r.raw[i] = data[i];
  if (!r.checksumOk) {
    if (out) *out = r;
    return false;
  }

  // DHT22: 16-bit RH x10, 16-bit suhu x10 dengan bit15 = tanda negatif.
  const uint16_t rawRh = (uint16_t)((data[0] << 8) | data[1]);
  uint16_t rawT = (uint16_t)((data[2] << 8) | data[3]);
  float temperature = (rawT & 0x7FFF) / 10.0f;
  if (rawT & 0x8000) temperature = -temperature;

  r.humidityPct = rawRh / 10.0f;
  r.temperatureC = temperature;

  if (out) *out = r;
  return true;
}

}  // namespace dht22
