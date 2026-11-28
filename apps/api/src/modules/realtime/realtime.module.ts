import { Global, Module } from '@nestjs/common';
import { RealtimeGateway } from './realtime.gateway';
import { ValveStateCacheService } from './valve-state-cache.service';

/**
 * Global agar modul domain (mqtt, config, valve) bisa mengemit event dan
 * membaca state katup terakhir tanpa saling mengimpor — menghindari siklus
 * MqttModule ↔ ValveModule.
 */
@Global()
@Module({
  providers: [RealtimeGateway, ValveStateCacheService],
  exports: [RealtimeGateway, ValveStateCacheService],
})
export class RealtimeModule {}
