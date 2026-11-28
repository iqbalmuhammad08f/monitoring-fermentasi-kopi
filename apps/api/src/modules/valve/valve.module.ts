import { Module } from '@nestjs/common';
import { DeviceModule } from '../device/device.module';
import { ValveController } from './valve.controller';
import { ValveService } from './valve.service';

@Module({
  imports: [DeviceModule],
  controllers: [ValveController],
  providers: [ValveService],
  exports: [ValveService],
})
export class ValveModule {}
