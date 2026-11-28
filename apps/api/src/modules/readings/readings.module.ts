import { Module } from '@nestjs/common';
import { DeviceModule } from '../device/device.module';
import { ReadingsService } from './readings.service';

@Module({
  imports: [DeviceModule],
  providers: [ReadingsService],
  exports: [ReadingsService],
})
export class ReadingsModule {}
