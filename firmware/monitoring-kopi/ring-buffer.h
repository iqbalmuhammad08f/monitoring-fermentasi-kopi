#pragma once

// ============================================================================
//  RING-BUFFER — buffer RAM 360 record (PRD §13.4)
// ----------------------------------------------------------------------------
//  Penuh => buang record tertua, tambah dropped_records. Data hilang saat
//  reboot (kompromi FR-02).
// ============================================================================

#include <Arduino.h>

#include "settings.h"
#include "telemetry.h"

class RingBuffer {
 public:
  RingBuffer() = default;

  void begin() {
    portMUX_INITIALIZE(&m_mux);
    m_head = 0;
    m_count = 0;
    m_dropped = 0;
  }

  // Menambah record. Bila penuh, record tertua dibuang.
  // Return true bila ada record yang dibuang.
  bool push(const TelemetryRecord& rec) {
    bool dropped = false;
    portENTER_CRITICAL(&m_mux);
    if (m_count == BUFFER_CAPACITY) {
      m_head = (m_head + 1) % BUFFER_CAPACITY;  // buang tertua
      m_count--;
      m_dropped++;
      dropped = true;
    }
    m_records[(m_head + m_count) % BUFFER_CAPACITY] = rec;
    m_count++;
    portEXIT_CRITICAL(&m_mux);
    return dropped;
  }

  // Ambil record tertua tanpa membuangnya.
  bool peekOldest(TelemetryRecord* out) { return peekAt(0, out); }

  // Ambil record ke-`offset` dari yang tertua tanpa membuangnya.
  // Dipakai replay dengan jendela in-flight: record yang sudah dipublish tapi
  // belum dikonfirmasi tetap di buffer sampai jendela konfirmasi lewat.
  bool peekAt(uint16_t offset, TelemetryRecord* out) {
    bool ok = false;
    portENTER_CRITICAL(&m_mux);
    if (offset < m_count) {
      *out = m_records[(m_head + offset) % BUFFER_CAPACITY];
      ok = true;
    }
    portEXIT_CRITICAL(&m_mux);
    return ok;
  }

  // Buang record tertua (dipanggil setelah publish sukses).
  void popOldest() {
    portENTER_CRITICAL(&m_mux);
    if (m_count > 0) {
      m_head = (m_head + 1) % BUFFER_CAPACITY;
      m_count--;
    }
    portEXIT_CRITICAL(&m_mux);
  }

  uint16_t pending() {
    portENTER_CRITICAL(&m_mux);
    const uint16_t n = m_count;
    portEXIT_CRITICAL(&m_mux);
    return n;
  }

  uint32_t dropped() {
    portENTER_CRITICAL(&m_mux);
    const uint32_t n = m_dropped;
    portEXIT_CRITICAL(&m_mux);
    return n;
  }

 private:
  TelemetryRecord m_records[BUFFER_CAPACITY];
  uint16_t m_head = 0;
  uint16_t m_count = 0;
  uint32_t m_dropped = 0;
  portMUX_TYPE m_mux = portMUX_INITIALIZER_UNLOCKED;
};

extern RingBuffer g_buffer;
