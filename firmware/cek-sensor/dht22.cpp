// ============================================================================
//  DHT22 — driver minimal dengan kunci interrupt berbatas waktu (lihat dht22.h)
//  SALINAN dari firmware/monitoring-kopi/dht22.cpp — sinkronkan bila berubah.
//  SALINAN dari firmware/monitoring-kopi/dht22.cpp — sinkronkan bila berubah.
// ============================================================================

#include "dht22.h"

#include <esp_timer.h>
#include <freertos/FreeRTOS.h>
#include <soc/gpio_reg.h>
#include <soc/soc.h>

namespace dht22 {
namespace {

// Protokol DHT22:
//   host menarik LOW >= 1 ms (start), lalu melepas.
//   sensor menjawab: 80 us LOW + 80 us HIGH, lalu 40 bit.
//   tiap bit: 50 us LOW + (26-28 us = 0 | 70 us = 1) HIGH.
//
// Ambang waktu sengaja dibuat longgar seperti DHT sensor library 1.4.7 yang
// terbukti bekerja di alat ini: timeout 1 ms per pulsa, bukan 120-200 us.
constexpr uint32_t START_LOW_US = 1100;     // datasheet: >= 1 ms
constexpr uint32_t REPLY_TIMEOUT_US = 1000; // 80 us nominal, toleran jitter
constexpr uint32_t BIT_TIMEOUT_US = 1000;   // 70 us (bit 1), toleran jitter
// Jeda setelah melepas start signal, sama dengan `pullTime` library DHT.
constexpr uint32_t RELEASE_DELAY_US = 55;
// Anggaran total bagian yang terkunci. Frame nominal 4,8 ms; frame
// semua-bit-1 ~7 ms. 12 ms memberi ruang jitter tetapi tetap jauh di bawah
// interrupt WDT (300 ms).
constexpr uint32_t TOTAL_BUDGET_US = 12000;

inline int64_t nowUs() { return esp_timer_get_time(); }

/** Mutex kritis untuk frame DHT22 (hanya satu pembaca pada satu waktu). */
portMUX_TYPE g_mux = portMUX_INITIALIZER_UNLOCKED;

/**
 * Baca level pin langsung dari register GPIO.
 *
 * `digitalRead()` di core ESP32 Arduino berada di **flash** (terverifikasi:
 * simbol `__digitalRead` di 0x400e3cdc, di luar `.iram0.text`). Memanggilnya
 * saat interrupt dikunci berbahaya: bila core lain menulis NVS/flash, cache
 * dimatikan dan eksekusi dari flash berakhir panic. Fungsi ini membaca
 * register (IRAM ampuh, tanpa fetch flash).
 */
static IRAM_ATTR inline int pinLevel(uint8_t pin) {
  const uint32_t addr =
      (pin < 32) ? (uint32_t)GPIO_IN_REG : (uint32_t)GPIO_IN1_REG;
  const uint32_t reg = *(volatile uint32_t*)addr;
  return (int)((reg >> (pin & 31)) & 1u);
}

/**
 * Tunggu pin mencapai `level`. Kembalikan lama tunggu (us) atau -1 bila
 * timeout per pulsa atau anggaran total habis.
 *
 * IRAM: dipanggil hanya di dalam critical section.
 */
static IRAM_ATTR int32_t waitLevel(uint8_t pin, uint8_t level,
                                   int64_t lockStartUs, uint32_t capUs) {
  const int64_t startUs = nowUs();
  while (pinLevel(pin) != level) {
    const int64_t t = nowUs();
    if ((uint32_t)(t - startUs) > capUs) return -1;
    if ((uint32_t)(t - lockStartUs) > TOTAL_BUDGET_US) return -1;
  }
  return (int32_t)(nowUs() - startUs);
}

/**
 * Terima satu frame DHT22 lengkap.
 *
 * Seluruh fungsi ada di IRAM dan interrupt dikunci selama frame, sehingga
 * tidak ada fetch flash maupun preemption di tengah bit-banging. Kunci selalu
 * dilepas sebelum keluar (termasuk jalur timeout) dan totalnya <= 12 ms.
 *
 * @return true bila 40 bit terkumpul dan checksum cocok.
 */
static IRAM_ATTR __attribute__((noinline)) bool readFrame(uint8_t pin,
                                                          uint8_t data[5],
                                                          uint8_t* bitsOut,
                                                          bool* floatingOut,
                                                          int64_t startedUs,
                                                          uint32_t* durationOut) {
  *bitsOut = 0;
  *floatingOut = false;
  for (uint8_t i = 0; i < 5; i++) data[i] = 0;

  bool ok = false;

  // Kunci interrupt hanya selama frame: preemption WiFi/TLS menggeser tepi
  // pulsa dan membalik bit (lebar bit 0 hanya 27 us).
  portENTER_CRITICAL(&g_mux);
  {
    const int64_t lockStartUs = nowUs();

    // Jawaban sensor: LOW 80 us lalu HIGH 80 us. Tidak ada jawaban berarti
    // pin mengambang (tidak ada sensor) — keluar tanpa mencoba 40 bit.
    const int32_t replyLow = waitLevel(pin, LOW, lockStartUs, REPLY_TIMEOUT_US);
    if (replyLow >= 0) {
      const int32_t replyHigh = waitLevel(pin, HIGH, lockStartUs, REPLY_TIMEOUT_US);
      if (replyHigh >= 0) {
        uint8_t bits = 0;
        bool complete = true;

        for (uint8_t i = 0; i < 40; i++) {
          // Setiap bit dimulai LOW ~50 us. waitLevel(LOW) melewati sisa HIGH
          // dari bit/reply sebelumnya dan berhenti di awal LOW bit ini.
          if (waitLevel(pin, LOW, lockStartUs, BIT_TIMEOUT_US) < 0) {
            complete = false;
            break;
          }

          // Ukur KEDUA lebar pulsa lalu bandingkan — cara library DHT.
          // Ambang absolut salah: LOW ~50 us selalu > HIGH bit 0 (~27 us),
          // sehingga semua bit terbaca 1 (raw FF FF FF FF FF).
          const int32_t lowUs = waitLevel(pin, HIGH, lockStartUs, BIT_TIMEOUT_US);
          if (lowUs < 0) {
            complete = false;
            break;
          }
          const int32_t highUs = waitLevel(pin, LOW, lockStartUs, BIT_TIMEOUT_US);
          if (highUs < 0) {
            complete = false;
            break;
          }

          if (highUs > lowUs) {
            data[i / 8] |= (uint8_t)(1u << (7 - (i % 8)));
          }
          bits++;
        }

        *bitsOut = bits;
        ok = complete && bits == 40;
      } else {
        *floatingOut = true;
      }
    } else {
      *floatingOut = true;
    }
  }
  portEXIT_CRITICAL(&g_mux);

  *durationOut = (uint32_t)(nowUs() - startedUs);
  return ok;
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
  // Idle line DHT22 adalah HIGH (pull-up). delay(1) memberi waktu pull-up
  // menaikkan line setelah transmisi sebelumnya (sensor menahan LOW ~50 us di
  // akhir bit ke-40). Bila pin tetap LOW, kemungkinan korsleting ke GND.
  // Di luar critical section: cache flash masih aktif sehingga aman.
  pinMode(pin, INPUT_PULLUP);
  delay(1);
  if (digitalRead(pin) == LOW) {
    if (out) *out = r;
    return false;
  }

  // ------------------------------------------------------------ start signal
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
  delayMicroseconds(START_LOW_US);
  pinMode(pin, INPUT_PULLUP);  // lepas, pull-up menarik HIGH
  delayMicroseconds(RELEASE_DELAY_US);

  // -------------------------------------------------------------- 40 bit data
  uint8_t data[5] = {0, 0, 0, 0, 0};
  uint8_t bits = 0;
  bool floating = false;
  uint32_t durationUs = 0;
  const bool frameOk =
      readFrame(pin, data, &bits, &floating, startedUs, &durationUs);

  r.bitsRead = bits;
  r.pinFloating = floating;
  r.durationUs = durationUs;
  for (uint8_t i = 0; i < 5; i++) r.raw[i] = data[i];

  if (!frameOk) {
    // 40 bit semuanya 1 berarti tidak ada sensor yang menjawab dan pull-up
    // menahan line HIGH — kabel putus/lepas, bukan data rusak. Tanpa deteksi
    // ini kegagalan dilaporkan sebagai "checksum salah" yang menyesatkan.
    if (bits == 40) {
      bool allOnes = true;
      for (uint8_t i = 0; i < 5; i++) {
        if (data[i] != 0xFF) {
          allOnes = false;
          break;
        }
      }
      if (allOnes) r.pinFloating = true;
    }
    if (out) *out = r;
    return false;
  }

  r.checksumOk = (uint8_t)(data[0] + data[1] + data[2] + data[3]) == data[4];
  if (!r.checksumOk) {
    if (out) *out = r;
    return false;
  }

  // DHT22: 16-bit RH x10, 16-bit suhu x10 dengan bit15 = tanda negatif.
  const uint16_t rawRh = (uint16_t)((data[0] << 8) | data[1]);
  const uint16_t rawT = (uint16_t)((data[2] << 8) | data[3]);
  float temperature = (rawT & 0x7FFF) / 10.0f;
  if (rawT & 0x8000) temperature = -temperature;

  r.humidityPct = rawRh / 10.0f;
  r.temperatureC = temperature;

  if (out) *out = r;
  return true;
}

}  // namespace dht22
