import { Injectable } from '@nestjs/common';

export interface ValveSnapshot {
  state: string | null;
  mode: string | null;
  at: string;
}

/**
 * Cache state katup terakhir per device, in-memory.
 *
 * Dibutuhkan karena `command/ack` hanya membawa `valve_state` SESUDAH eksekusi;
 * untuk mengisi `from` pada event `valve.changed` (PRD §12.6) backend perlu
 * tahu state sebelumnya. State diambil dari telemetry/event terakhir, bukan
 * dihitung ulang (CONVENTIONS §5). Hilang saat restart — wajar, karena nilai
 * pertama setelah restart akan `from: null` sampai telemetry berikutnya masuk.
 */
@Injectable()
export class ValveStateCacheService {
  private readonly byDevice = new Map<string, ValveSnapshot>();

  update(deviceId: string, state: string | null, mode: string | null, at: string): void {
    if (!state) return;
    this.byDevice.set(deviceId, { state, mode, at });
  }

  /** State terakhir yang diketahui; null bila belum pernah ada telemetry. */
  previous(deviceId: string): string | null {
    return this.byDevice.get(deviceId)?.state ?? null;
  }
}
