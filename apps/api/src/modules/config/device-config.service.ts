import { Injectable, NotFoundException } from '@nestjs/common';
import { DeviceService } from '../device/device.service';

export interface ConfigResponse {
  device_id: string;
  version: number;
  status: 'pending' | 'applied' | 'rejected';
  updated_at: string | null;
  /** Payload penuh siap dikirim ke `kopi/v1/{device_id}/config` (PRD §12.4). */
  config: unknown;
}

@Injectable()
export class DeviceConfigService {
  constructor(private readonly devices: DeviceService) {}

  async getConfig(deviceId?: string): Promise<ConfigResponse> {
    const device = deviceId ? await this.devices.findByDeviceId(deviceId) : await this.devices.findFirst();
    if (!device) {
      throw new NotFoundException('Belum ada device terdaftar. Jalankan `npm run seed:demo`.');
    }

    return {
      device_id: device.deviceId,
      version: device.configVersion,
      status: device.configStatus,
      updated_at: device.configUpdatedAt?.toISOString() ?? null,
      config: device.config,
    };
  }
}
