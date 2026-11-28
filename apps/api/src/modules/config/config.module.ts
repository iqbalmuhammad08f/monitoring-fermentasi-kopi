import { Module } from '@nestjs/common';
import { DeviceModule } from '../device/device.module';
import { ConfigController } from './config.controller';
import { DeviceConfigService } from './device-config.service';

@Module({
  imports: [DeviceModule],
  controllers: [ConfigController],
  providers: [DeviceConfigService],
  exports: [DeviceConfigService],
})
export class ConfigDomainModule {}
