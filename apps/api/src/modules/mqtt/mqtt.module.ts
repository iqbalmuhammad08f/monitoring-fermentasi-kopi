import { Module } from '@nestjs/common';
import { DeviceModule } from '../device/device.module';
import { ReadingsModule } from '../readings/readings.module';
import { IngestMetricsService } from './ingest-metrics.service';
import { MqttIngestService } from './mqtt-ingest.service';
import { MqttService } from './mqtt.service';

@Module({
  imports: [DeviceModule, ReadingsModule],
  providers: [MqttService, MqttIngestService, IngestMetricsService],
  exports: [MqttService, MqttIngestService, IngestMetricsService],
})
export class MqttModule {}
