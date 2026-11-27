#pragma once

// ============================================================================
//  CONSOLE — parser serial non-blocking (PRD §13.2)
// ----------------------------------------------------------------------------
//  Tidak ada readStringUntil(). Satu baris = maksimum 95 karakter.
//  Perintah dev hanya aktif bila KOPI_DEV_FEATURES=1.
// ============================================================================

#include <Arduino.h>

void consoleBegin();
void consolePoll();          // dipanggil tiap loop, membaca karakter yang ada
void consolePrintStatus();
void consolePrintHelp();

// Statistik loop untuk pembuktian AC M1.1.
void consoleReportGap(uint32_t maxGapUs, uint32_t nowMs);
