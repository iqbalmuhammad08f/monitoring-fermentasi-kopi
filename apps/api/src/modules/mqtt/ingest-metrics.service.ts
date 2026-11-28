import { Injectable } from '@nestjs/common';

export interface IngestMetrics {
  telemetry_received: number;
  telemetry_stored: number;
  telemetry_duplicate: number;
  invalid_payload: number;
  status_received: number;
  event_received: number;
  last_message_at: string | null;
  last_error: string | null;
}

/**
 * Metrik ingest in-memory. Cukup untuk tugas ini: tidak butuh tabel metrik,
 * dan angkanya hilang saat restart (bukan data historis).
 */
@Injectable()
export class IngestMetricsService {
  private readonly counters = {
    telemetry_received: 0,
    telemetry_stored: 0,
    telemetry_duplicate: 0,
    invalid_payload: 0,
    status_received: 0,
    event_received: 0,
  };

  private lastMessageAt: Date | null = null;
  private lastError: string | null = null;

  increment(key: keyof typeof this.counters, amount = 1): void {
    this.counters[key] += amount;
  }

  markMessage(): void {
    this.lastMessageAt = new Date();
  }

  markError(message: string): void {
    this.lastError = message;
  }

  snapshot(): IngestMetrics {
    return {
      ...this.counters,
      last_message_at: this.lastMessageAt?.toISOString() ?? null,
      last_error: this.lastError,
    };
  }
}
