import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type Reading } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_POINTS, type ReadingInterval } from './dto/readings-query.dto';
import { toReadingPoint, type ReadingPoint, type ResolvedRange } from './readings.mapper';

/** Bentuk kolom reading yang siap disimpan (sudah dipetakan dari payload). */
export interface ReadingInput {
  deviceId: string;
  msgId: string;
  seq: number | null;
  recordedAt: Date;
  buffered: boolean;
  timeSynced: boolean;
  suhuMustC: number | null;
  suhuUdaraC: number | null;
  kelembabanPct: number | null;
  ph: number | null;
  ethanolMgL: number | null;
  phV: number | null;
  mq3V: number | null;
  auxV0: number | null;
  auxV1: number | null;
  valveState: string | null;
  valveMode: string | null;
  rssi: number | null;
  uptimeS: number | null;
  freeHeap: number | null;
  bufferPending: number | null;
}

export interface StoredReading {
  reading: Reading;
  duplicate: boolean;
}

export interface HistoryResult {
  points: ReadingPoint[];
  downsampled: boolean;
  bucketSeconds: number;
}

interface BucketRow {
  bucket: Date;
  recorded_at: Date;
  received_at: Date;
  samples: number;
  suhu_must_c: number | null;
  suhu_udara_c: number | null;
  kelembaban_pct: number | null;
  ph: number | null;
  ethanol_mg_l: number | null;
  ph_v: number | null;
  mq3_v: number | null;
  aux_v0: number | null;
  aux_v1: number | null;
  valve_state: string | null;
  valve_mode: string | null;
}

@Injectable()
export class ReadingsService {
  private readonly logger = new Logger(ReadingsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Simpan telemetry dengan dedupe `(device_id, msg_id)`.
   *
   * Firmware publish QoS 0, jadi pesan yang sama bisa datang dua kali
   * (jendela konfirmasi 1,5 s + kirim ulang saat reconnect). Unique constraint
   * adalah satu-satunya penjaga yang benar; P2002 diperlakukan sebagai sukses
   * (duplikat), bukan error.
   *
   * `received_at` diisi waktu server, BUKAN `recorded_at`: record replay
   * (`buffered=true`) punya `recorded_at` lebih lama dan itu memang benar.
   */
  async storeTelemetry(input: ReadingInput): Promise<StoredReading> {
    const data: Prisma.ReadingUncheckedCreateInput = {
      deviceId: input.deviceId,
      msgId: input.msgId,
      seq: input.seq === null ? null : BigInt(input.seq),
      recordedAt: input.recordedAt,
      buffered: input.buffered,
      timeSynced: input.timeSynced,
      suhuMustC: input.suhuMustC,
      suhuUdaraC: input.suhuUdaraC,
      kelembabanPct: input.kelembabanPct,
      ph: input.ph,
      ethanolMgL: input.ethanolMgL,
      phV: input.phV,
      mq3V: input.mq3V,
      auxV0: input.auxV0,
      auxV1: input.auxV1,
      valveState: input.valveState,
      valveMode: input.valveMode,
      rssi: input.rssi,
      uptimeS: input.uptimeS,
      freeHeap: input.freeHeap,
      bufferPending: input.bufferPending,
    };

    try {
      const reading = await this.prisma.reading.create({ data });
      return { reading, duplicate: false };
    } catch (error) {
      if (isUniqueViolation(error)) {
        const existing = await this.prisma.reading.findUnique({
          where: { readings_device_id_msg_id_key: { deviceId: data.deviceId, msgId: data.msgId } },
        });
        if (existing) return { reading: existing, duplicate: true };
      }
      throw error;
    }
  }

  /** Apakah reading dengan msg_id ini sudah ada (jalur cepat sebelum insert). */
  async exists(deviceId: string, msgId: string): Promise<boolean> {
    const found = await this.prisma.reading.findUnique({
      where: { readings_device_id_msg_id_key: { deviceId, msgId } },
      select: { id: true },
    });
    return found !== null;
  }

  async latestForDevice(deviceId: string): Promise<Reading | null> {
    return this.prisma.reading.findFirst({
      where: { deviceId },
      orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
    });
  }

  async countInRange(deviceId: string, from: Date, to: Date): Promise<number> {
    return this.prisma.reading.count({ where: { deviceId, recordedAt: { gte: from, lt: to } } });
  }

  /**
   * Ambil histori. Selalu diurutkan naik berdasarkan `recorded_at` (FR-04),
   * karena record replay bisa datang belakangan dengan waktu lama.
   */
  async history(deviceId: string, range: ResolvedRange, limit = MAX_POINTS): Promise<HistoryResult> {
    // `bucketSeconds > 0` dengan interval raw berarti rentang terlalu panjang
    // untuk dikirim mentah; resolver sudah menghitung bucket minimalnya.
    if (range.interval === 'raw' && range.bucketSeconds === 0) {
      const total = await this.countInRange(deviceId, range.from, range.to);
      if (total <= limit) {
        const rows = await this.prisma.reading.findMany({
          where: { deviceId, recordedAt: { gte: range.from, lt: range.to } },
          orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
          take: limit,
        });
        return { points: rows.map(toReadingPoint), downsampled: false, bucketSeconds: 0 };
      }
      // Terlalu banyak record untuk rentang raw: turunkan resolusi otomatis.
      const bucketSeconds = range.bucketSeconds;
      this.logger.debug(`raw ${total} record > ${limit}; bucket ${bucketSeconds}s`);
      const rows = await this.bucketQuery(deviceId, range.from, range.to, bucketSeconds);
      return { points: rows.map(bucketToPoint), downsampled: true, bucketSeconds };
    }

    const rows = await this.bucketQuery(deviceId, range.from, range.to, range.bucketSeconds);
    return { points: rows.map(bucketToPoint), downsampled: true, bucketSeconds: range.bucketSeconds };
  }

  /**
   * Downsampling SQL: rata-rata per bucket `date_bin`, nilai NULL diabaikan
   * (avg() melewati NULL). Sensor yang seluruhnya NULL dalam bucket tetap
   * menghasilkan NULL, sehingga frontend menggambar gap — bukan garis di 0.
   *
   * SQL mentah diizinkan khusus downsampling (CONVENTIONS §4).
   */
  private async bucketQuery(
    deviceId: string,
    from: Date,
    to: Date,
    bucketSeconds: number,
  ): Promise<BucketRow[]> {
    // Parameter Date dikirim driver `pg` sebagai timestamp TANPA offset dan
    // ditafsirkan memakai zona sesi (Asia/Jakarta), sehingga filter bergeser
    // 7 jam. Selalu kirim string ISO-8601 UTC eksplisit.
    const fromIso = from.toISOString();
    const toIso = to.toISOString();

    return this.prisma.$queryRaw<BucketRow[]>`
      SELECT
        date_bin(make_interval(secs => ${bucketSeconds}), recorded_at, ${fromIso}::timestamptz) AS bucket,
        min(recorded_at) AS recorded_at,
        max(received_at) AS received_at,
        count(*)::int AS samples,
        avg(suhu_must_c)::float8 AS suhu_must_c,
        avg(suhu_udara_c)::float8 AS suhu_udara_c,
        avg(kelembaban_pct)::float8 AS kelembaban_pct,
        avg(ph)::float8 AS ph,
        avg(ethanol_mg_l)::float8 AS ethanol_mg_l,
        avg(ph_v)::float8 AS ph_v,
        avg(mq3_v)::float8 AS mq3_v,
        avg(aux_v0)::float8 AS aux_v0,
        avg(aux_v1)::float8 AS aux_v1,
        (array_agg(valve_state ORDER BY recorded_at DESC))[1] AS valve_state,
        (array_agg(valve_mode ORDER BY recorded_at DESC))[1] AS valve_mode
      FROM readings
      WHERE device_id = ${deviceId}
        AND recorded_at >= ${fromIso}::timestamptz
        AND recorded_at < ${toIso}::timestamptz
      GROUP BY bucket
      ORDER BY bucket ASC
      LIMIT ${MAX_POINTS}
    `;
  }
}

function round(value: number | null, digits = 3): number | null {
  if (value === null || value === undefined) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function bucketToPoint(row: BucketRow): ReadingPoint {
  return {
    recorded_at: row.recorded_at.toISOString(),
    received_at: row.received_at.toISOString(),
    msg_id: null,
    buffered: null,
    time_synced: null,
    seq: null,
    samples: row.samples,
    sensors: {
      suhu_must_c: round(row.suhu_must_c, 2),
      suhu_udara_c: round(row.suhu_udara_c, 2),
      kelembaban_pct: round(row.kelembaban_pct, 1),
      ph: round(row.ph, 2),
      ethanol_mg_l: round(row.ethanol_mg_l, 2),
    },
    raw: {
      ph_v: round(row.ph_v, 4),
      mq3_v: round(row.mq3_v, 4),
      aux_v0: round(row.aux_v0, 3),
      aux_v1: round(row.aux_v1, 3),
    },
    valve: {
      state: row.valve_state,
      mode: row.valve_mode,
    },
    health: {
      rssi: null,
      uptime_s: null,
      free_heap: null,
      buffer_pending: null,
    },
  };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export type { ReadingInterval };
