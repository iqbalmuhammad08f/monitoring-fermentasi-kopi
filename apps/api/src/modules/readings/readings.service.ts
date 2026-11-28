import { Injectable } from '@nestjs/common';
import { Prisma, type Reading } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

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

@Injectable()
export class ReadingsService {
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
      orderBy: { recordedAt: 'desc' },
    });
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
