import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type Device } from '@prisma/client';
import { createDefaultConfig } from '../../common/config/default-config';
import { PrismaService } from '../prisma/prisma.service';

export interface TouchDeviceInput {
  status?: 'online' | 'offline';
  lastSeenAt?: Date;
  firmwareVersion?: string | null;
}

/** Badge online: status online DAN last_seen_at ≤ 30 detik (PRD §7.5). */
export const ONLINE_WINDOW_MS = 30_000;

@Injectable()
export class DeviceService {
  private readonly logger = new Logger(DeviceService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Pastikan baris device ada. Telemetry dari device_id yang belum terdaftar
   * didaftarkan otomatis dengan config default, supaya data tidak hilang
   * hanya karena admin lupa seed. Nama/lokasi bisa diperbaiki lewat seed.
   */
  async ensureDevice(deviceId: string): Promise<Device> {
    const existing = await this.prisma.device.findUnique({ where: { deviceId } });
    if (existing) return existing;

    const config = createDefaultConfig(1);
    const created = await this.prisma.device.create({
      data: {
        deviceId,
        name: deviceId,
        location: 'Belum diatur',
        configVersion: config.version,
        config: config as unknown as Prisma.InputJsonValue,
        configStatus: 'pending',
      },
    });
    this.logger.warn(`Device baru terdaftar otomatis: ${deviceId} (config default, status pending)`);
    return created;
  }

  async touch(deviceId: string, input: TouchDeviceInput): Promise<Device> {
    await this.ensureDevice(deviceId);

    const data: {
      status?: 'online' | 'offline';
      lastSeenAt?: Date;
      firmwareVersion?: string;
    } = {};

    if (input.status) data.status = input.status;
    if (input.lastSeenAt) data.lastSeenAt = input.lastSeenAt;
    if (input.firmwareVersion) data.firmwareVersion = input.firmwareVersion;

    return this.prisma.device.update({ where: { deviceId }, data });
  }

  async findByDeviceId(deviceId: string): Promise<Device | null> {
    return this.prisma.device.findUnique({ where: { deviceId } });
  }

  /**
   * Simpan config penuh + naikkan versi, status `pending`.
   * `config_updated_at` dicatat saat konfigurasi DIKIRIM, bukan saat ACK —
   * UI memakainya untuk "menunggu konfirmasi alat sejak ...".
   */
  async updateConfig(
    deviceId: string,
    config: { version: number } & object,
  ): Promise<Device> {
    return this.prisma.device.update({
      where: { deviceId },
      data: {
        config: config as unknown as Prisma.InputJsonValue,
        configVersion: config.version,
        configStatus: 'pending',
        configUpdatedAt: new Date(),
      },
    });
  }

  /** Hasil ACK alat: `applied` atau `rejected`. */
  async setConfigStatus(deviceId: string, status: 'applied' | 'rejected'): Promise<Device> {
    return this.prisma.device.update({ where: { deviceId }, data: { configStatus: status } });
  }

  /** Device online bila status online DAN `last_seen_at` ≤ 30 detik (PRD §7.5). */
  isOnline(device: Device, now = Date.now()): boolean {
    if (device.status !== 'online' || !device.lastSeenAt) return false;
    return now - device.lastSeenAt.getTime() <= ONLINE_WINDOW_MS;
  }

  async findFirst(): Promise<Device | null> {
    return this.prisma.device.findFirst({ orderBy: { createdAt: 'asc' } });
  }

  /**
   * Tandai device offline. `last_seen_at` TIDAK disentuh: nilainya harus tetap
   * menunjukkan kapan terakhir data benar-benar diterima, agar UI bisa
   * menghitung "data terakhir X detik lalu" setelah LWT.
   */
  async markOffline(deviceId: string): Promise<void> {
    await this.ensureDevice(deviceId);
    await this.prisma.device.update({ where: { deviceId }, data: { status: 'offline' } });
  }
}
