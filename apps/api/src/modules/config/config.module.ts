import { Logger, Module, type OnModuleInit } from '@nestjs/common';
import { DomainEventsService } from '../../common/events/domain-events.service';
import { DeviceModule } from '../device/device.module';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { ConfigController } from './config.controller';
import { DeviceConfigService } from './device-config.service';

@Module({
  imports: [DeviceModule],
  controllers: [ConfigController],
  providers: [DeviceConfigService],
  exports: [DeviceConfigService],
})
export class ConfigDomainModule implements OnModuleInit {
  private readonly logger = new Logger(ConfigDomainModule.name);

  constructor(
    private readonly events: DomainEventsService,
    private readonly configs: DeviceConfigService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /**
   * Daftarkan listener `config/ack`. Listener hanya memanggil service config,
   * tidak pernah MqttService — arah dependensi tetap satu arah (tanpa siklus).
   */
  onModuleInit(): void {
    this.events.onConfigAck(async (payload, deviceId) => {
      const device = await this.configs.applyAck(deviceId, {
        version: payload.version,
        status: payload.status,
        reason: payload.reason ?? null,
      });
      // `applyAck` mengembalikan null untuk ACK basi/duplikat: jangan emit
      // apa pun supaya UI tidak menampilkan status lama sebagai status kini.
      if (!device) {
        this.logger.warn(
          `config/ack v${payload.version} diabaikan (bukan config aktif / device belum ada)`,
        );
        return;
      }
      if (device.status === 'rejected') {
        this.logger.warn(`Config v${device.version} DITOLAK alat: ${device.reason ?? '-'}`);
      } else {
        this.logger.log(`Config v${device.version} diterapkan alat`);
      }
      this.realtime.emitConfigUpdated(deviceId, {
        device_id: deviceId,
        version: device.version,
        status: device.status,
        reason: device.reason,
      });
    });
  }
}
