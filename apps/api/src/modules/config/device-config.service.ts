import { Injectable, NotFoundException } from '@nestjs/common';
import type { Device } from '@prisma/client';
import type { DeviceConfigPayload } from '../../common/config/default-config';
import { DomainEventsService } from '../../common/events/domain-events.service';
import { validationError } from '../../common/errors/api-exception';
import { DeviceService } from '../device/device.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { validateConfig, toDetails } from './config-validator';
import type { UpdateConfigDto } from './dto/update-config.dto';

export interface ConfigResponse {
  device_id: string;
  version: number;
  status: 'pending' | 'applied' | 'rejected';
  updated_at: string | null;
  /** Payload penuh siap dikirim ke `kopi/v1/{device_id}/config` (PRD §12.4). */
  config: unknown;
}

export interface SaveConfigResult extends ConfigResponse {
  /** True bila config tersimpan walau broker/alat sedang offline (retained). */
  published: boolean;
}

@Injectable()
export class DeviceConfigService {
  constructor(
    private readonly devices: DeviceService,
    private readonly events: DomainEventsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async getConfig(deviceId?: string): Promise<ConfigResponse> {
    const device = await this.requireDevice(deviceId);
    return toResponse(device);
  }

  /**
   * Simpan config baru (M3.2, PRD FR-07).
   *
   * Alur:
   *   1. merge body parsial ke config penuh (semantik merge firmware);
   *   2. validasi dengan aturan cermin firmware — tolak sebelum menyentuh DB
   *      supaya alat tidak pernah menerima config yang pasti ditolak;
   *   3. version + 1, status pending, simpan;
   *   4. publish RETAINED ke `kopi/v1/{id}/config`;
   *   5. ACK alat menimpa status jadi applied/rejected (MqttIngestService).
   *
   * Config tetap tersimpan saat alat offline: retained message menunggu di
   * broker sampai alat reconnect.
   */
  async saveConfig(patch: UpdateConfigDto, deviceId?: string): Promise<SaveConfigResult> {
    const device = await this.requireDevice(deviceId);
    const current = device.config as unknown as DeviceConfigPayload;
    const merged = mergeConfig(current, patch);
    const next: DeviceConfigPayload = { ...merged, schema: 1, version: device.configVersion + 1 };

    const validation = validateConfig(next);
    if (!validation.ok) {
      throw validationError('Validasi config gagal', toDetails(validation.issues));
    }

    const updated = await this.devices.updateConfig(device.deviceId, next);

    const published = this.events.publishConfig(device.deviceId, next);

    this.realtime.emitConfigUpdated(device.deviceId, {
      device_id: device.deviceId,
      version: next.version,
      status: 'pending',
    });

    return { ...toResponse(updated), published };
  }

  /** Dipanggil listener `config/ack` setelah alat menjawab. */
  async setStatus(deviceId: string, status: 'applied' | 'rejected'): Promise<void> {
    await this.devices.setConfigStatus(deviceId, status);
  }

  /**
   * Terapkan ACK alat. ACK untuk versi lama (duplikat/terlambat) diabaikan:
   * tanpa cek ini, ACK v36 yang datang belakangan bisa menimpa status v39.
   */
  async applyAck(
    deviceId: string,
    ack: { version: number; status: 'applied' | 'rejected'; reason?: string | null },
  ): Promise<{ version: number; status: 'applied' | 'rejected'; reason: string | null } | null> {
    const device = await this.devices.findByDeviceId(deviceId);
    if (!device) return null;
    if (ack.version !== device.configVersion) return null;

    const reason = ack.reason ?? null;
    await this.devices.setConfigStatus(deviceId, ack.status);
    return { version: ack.version, status: ack.status, reason };
  }

  private async requireDevice(deviceId?: string): Promise<Device> {
    const device = deviceId
      ? await this.devices.findByDeviceId(deviceId)
      : await this.devices.findFirst();
    if (!device) {
      throw new NotFoundException(
        'Belum ada device terdaftar. Data device dibuat otomatis saat telemetry pertama diterima.',
      );
    }
    return device;
  }
}

export function toResponse(device: Device): ConfigResponse {
  return {
    device_id: device.deviceId,
    version: device.configVersion,
    status: device.configStatus,
    updated_at: device.configUpdatedAt?.toISOString() ?? null,
    config: device.config,
  };
}

/**
 * Merge parsial ke config penuh. `undefined` diabaikan, `null` DIPERTAHANKAN
 * (mis. `r0_kohm: null` berarti otomasi alkohol dimatikan — bukan "jangan ubah").
 */
export function mergeConfig(
  current: DeviceConfigPayload,
  patch: UpdateConfigDto,
): DeviceConfigPayload {
  const base = structuredClone(current) as unknown as Record<string, unknown>;
  const body = patch as unknown as Record<string, unknown>;
  return deepMerge(base, body) as unknown as DeviceConfigPayload;
}

function deepMerge(target: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const existing = target[key];
    if (isPlainObject(value) && isPlainObject(existing)) {
      target[key] = deepMerge({ ...existing }, value);
    } else if (isPlainObject(value)) {
      target[key] = deepMerge({}, value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
