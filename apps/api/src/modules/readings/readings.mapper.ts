import type { Reading } from '@prisma/client';
import { MAX_POINTS, MAX_RANGE_DAYS, type ReadingInterval } from './dto/readings-query.dto';

export interface ReadingPoint {
  recorded_at: string;
  received_at: string | null;
  msg_id: string | null;
  buffered: boolean | null;
  time_synced: boolean | null;
  seq: number | null;
  samples: number;
  sensors: {
    suhu_must_c: number | null;
    suhu_udara_c: number | null;
    kelembaban_pct: number | null;
    ph: number | null;
    ethanol_mg_l: number | null;
  };
  raw: {
    ph_v: number | null;
    mq3_v: number | null;
    aux_v0: number | null;
    aux_v1: number | null;
  };
  valve: {
    state: string | null;
    mode: string | null;
  };
  health: {
    rssi: number | null;
    uptime_s: number | null;
    free_heap: number | null;
    buffer_pending: number | null;
  };
}

export interface ReadingsResponse {
  device_id: string;
  from: string;
  to: string;
  interval: ReadingInterval;
  bucket_seconds: number;
  downsampled: boolean;
  /** True bila bucket diperbesar agar jumlah titik ≤ MAX_POINTS. */
  coarsened: boolean;
  count: number;
  data: ReadingPoint[];
}

export interface ResolvedRange {
  from: Date;
  to: Date;
  interval: ReadingInterval;
  bucketSeconds: number;
  coarsened: boolean;
}

const SECOND = 1000;
const HOUR_MS = 3600 * SECOND;
const DAY_MS = 24 * HOUR_MS;

const BUCKET_SECONDS: Record<Exclude<ReadingInterval, 'raw'>, number> = {
  '1m': 60,
  '5m': 300,
};

/** Rentang default per interval, mengikuti pilihan grafik PRD §7.2. */
const DEFAULT_SPAN_MS: Record<ReadingInterval, number> = {
  raw: HOUR_MS,
  '1m': 6 * HOUR_MS,
  '5m': DAY_MS,
};

/**
 * Tentukan rentang, interval, dan ukuran bucket.
 *
 * Aturan PRD §11.3 + §12.5:
 * - maksimum 31 hari per request;
 * - maksimum 1500 titik;
 * - 1 jam → raw, 6 jam → 1m, 24 jam → 5m (bila `interval` tidak diberikan);
 * - `from`/`to` tidak diberikan → 1 jam terakhir, raw.
 *
 * Bila interval yang diminta menghasilkan > 1500 bucket, bucket diperbesar
 * otomatis (bukan error) dan `coarsened: true` dikembalikan agar frontend bisa
 * memberi tahu pengguna bahwa resolusinya diturunkan.
 */
export function resolveRange(
  query: { from?: string; to?: string; interval?: ReadingInterval; limit?: number },
  now = new Date(),
): ResolvedRange {
  const to = query.to ? new Date(query.to) : now;
  if (Number.isNaN(to.getTime())) throw new Error('Nilai `to` bukan tanggal ISO-8601 yang valid');

  const from = query.from
    ? new Date(query.from)
    : new Date(to.getTime() - DEFAULT_SPAN_MS[query.interval ?? DEFAULT_INTERVAL]);

  // Tanpa `interval`, resolusi mengikuti panjang rentang (PRD §11.3):
  // ≤1 jam raw, ≤6 jam 1m, selebihnya 5m.
  const interval: ReadingInterval = query.interval ?? autoInterval(to.getTime() - from.getTime());

  if (Number.isNaN(from.getTime())) throw new Error('Nilai `from` bukan tanggal ISO-8601 yang valid');
  if (from >= to) throw new Error('`from` harus lebih awal dari `to`');

  const spanMs = to.getTime() - from.getTime();
  if (spanMs > MAX_RANGE_DAYS * DAY_MS) {
    throw new Error(`Rentang maksimum ${MAX_RANGE_DAYS} hari per request`);
  }

  const maxPoints = query.limit ?? MAX_POINTS;
  const spanSeconds = spanMs / SECOND;

  if (interval === 'raw') {
    // Raw tidak punya bucket. Bila melebihi batas titik, bucket minimal
    // dihitung agar query tetap ≤ limit (mis. 3 hari raw dipaksa turun).
    if (spanSeconds / 10 <= maxPoints) {
      return { from, to, interval, bucketSeconds: 0, coarsened: false };
    }
    return {
      from,
      to,
      interval,
      bucketSeconds: Math.ceil(spanSeconds / maxPoints),
      coarsened: true,
    };
  }

  let bucketSeconds = BUCKET_SECONDS[interval];
  let coarsened = false;

  if (spanSeconds / bucketSeconds > maxPoints) {
    bucketSeconds = Math.ceil(spanSeconds / maxPoints);
    coarsened = true;
  }

  return { from, to, interval, bucketSeconds, coarsened };
}

const DEFAULT_INTERVAL: ReadingInterval = 'raw';

/** Pilih interval otomatis dari panjang rentang (dipakai test & dokumentasi). */
export function autoInterval(spanMs: number): ReadingInterval {
  const hours = spanMs / HOUR_MS;
  if (hours <= 1) return 'raw';
  if (hours <= 6) return '1m';
  return '5m';
}

export function toReadingPoint(reading: Reading): ReadingPoint {
  return {
    recorded_at: reading.recordedAt.toISOString(),
    received_at: reading.receivedAt.toISOString(),
    msg_id: reading.msgId,
    buffered: reading.buffered,
    time_synced: reading.timeSynced,
    seq: reading.seq === null ? null : Number(reading.seq),
    samples: 1,
    sensors: {
      suhu_must_c: reading.suhuMustC,
      suhu_udara_c: reading.suhuUdaraC,
      kelembaban_pct: reading.kelembabanPct,
      ph: reading.ph,
      ethanol_mg_l: reading.ethanolMgL,
    },
    raw: {
      ph_v: reading.phV,
      mq3_v: reading.mq3V,
      aux_v0: reading.auxV0,
      aux_v1: reading.auxV1,
    },
    valve: {
      state: reading.valveState,
      mode: reading.valveMode,
    },
    health: {
      rssi: reading.rssi,
      uptime_s: reading.uptimeS,
      free_heap: reading.freeHeap,
      buffer_pending: reading.bufferPending,
    },
  };
}
