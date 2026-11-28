import { Module } from '@nestjs/common';
import { DeviceModule } from '../device/device.module';
import { OverviewController } from './overview.controller';
import { ReadingsController } from './readings.controller';
import { ReadingsQueryService } from './readings-query.service';
import { ReadingsService } from './readings.service';

@Module({
  imports: [DeviceModule],
  controllers: [OverviewController, ReadingsController],
  providers: [ReadingsService, ReadingsQueryService],
  exports: [ReadingsService, ReadingsQueryService],
})
export class ReadingsModule {}
