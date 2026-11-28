import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Device } from '@prisma/client';
import { DeviceService } from '../device/device.service';
import { ReadingsService } from './readings.service';
import { MAX_POINTS, type ReadingsQueryDto } from './dto/readings-query.dto';
import { resolveRange, toReadingPoint, type ReadingPoint, type ReadingsResponse } from './readings.mapper';

export interface OverviewResponse {
  device: {
    device_id: string;
    name: string;
    location: string;
    firmware_version: string | null;
    status: 'online' | 'offline';
    last_seen_at: string | null;
    /** Selisih detik antara sekarang dan `last_seen_at`; null bila belum pernah. */
    stale_for_s: number | null;
    online: boolean;
  };
  reading: ReadingPoint | null;
  config: {
    version: number;
    status: 'pending' | 'applied' | 'rejected';
    updated_at: string | null;
    values: unknown;
  };
  server_time: string;
}

// Badge online (status online DAN last_seen_at ≤ 30 detik, PRD §7.5) memakai
// satu definisi di DeviceService.isOnline agar dashboard dan penjagaan
// POST /api/valve tidak bisa berbeda pendapat.

@Injectable()
export class ReadingsQueryService {
  constructor(
    private readonly devices: DeviceService,
    private readonly readingsService: ReadingsService,
  ) {}

  async overview(deviceId?: string): Promise<OverviewResponse> {
    const device = deviceId ? await this.devices.findByDeviceId(deviceId) : await this.devices.findFirst();
    if (!device) {
      // 404 yang jujur: bukan kesalahan konfigurasi pengguna dan TIDAK
      // menyarankan seed (seed:demo dilarang di produksi, CONVENTIONS §10).
      throw new NotFoundException(
        'Belum ada device terdaftar. Data device dibuat otomatis saat telemetry pertama diterima.',
      );
    }

    const latest = await this.readingsService.latestForDevice(device.deviceId);
    const now = Date.now();
    const staleFor = device.lastSeenAt ? Math.max(0, Math.round((now - device.lastSeenAt.getTime()) / 1000)) : null;

    return {
      device: {
        device_id: device.deviceId,
        name: device.name,
        location: device.location,
        firmware_version: device.firmwareVersion,
        status: device.status,
        last_seen_at: device.lastSeenAt?.toISOString() ?? null,
        stale_for_s: staleFor,
        online: this.devices.isOnline(device),
      },
      reading: latest ? toReadingPoint(latest) : null,
      config: configSummary(device),
      server_time: new Date(now).toISOString(),
    };
  }

  async readings(query: ReadingsQueryDto): Promise<ReadingsResponse> {
    const device = await this.devices.findFirst();
    if (!device) {
      throw new NotFoundException(
        'Belum ada device terdaftar. Data device dibuat otomatis saat telemetry pertama diterima.',
      );
    }

    let range;
    try {
      range = resolveRange(query);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }

    const limit = query.limit ?? MAX_POINTS;
    const result = await this.readingsService.history(device.deviceId, range, limit);

    return {
      device_id: device.deviceId,
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      interval: range.interval,
      bucket_seconds: result.bucketSeconds,
      downsampled: result.downsampled,
      coarsened: range.coarsened,
      count: result.points.length,
      data: result.points,
    };
  }

  async latest(deviceId?: string): Promise<ReadingPoint | null> {
    const device = deviceId ? await this.devices.findByDeviceId(deviceId) : await this.devices.findFirst();
    if (!device) return null;
    const reading = await this.readingsService.latestForDevice(device.deviceId);
    return reading ? toReadingPoint(reading) : null;
  }
}

export function configSummary(device: Device): OverviewResponse['config'] {
  return {
    version: device.configVersion,
    status: device.configStatus,
    updated_at: device.configUpdatedAt?.toISOString() ?? null,
    values: device.config,
  };
}

export type { ReadingPoint, ReadingsResponse };
