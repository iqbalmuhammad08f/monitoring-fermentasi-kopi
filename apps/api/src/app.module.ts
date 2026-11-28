import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventsModule } from './common/events/events.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { DeviceModule } from './modules/device/device.module';
import { ReadingsModule } from './modules/readings/readings.module';
import { ConfigDomainModule } from './modules/config/config.module';
import { MqttModule } from './modules/mqtt/mqtt.module';
import { HealthModule } from './modules/health/health.module';
import { PrismaModule } from './modules/prisma/prisma.module';
import { ValveModule } from './modules/valve/valve.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Saat dijalankan dari apps/api, .env root repo ada dua level di atas.
      envFilePath: ['.env', '../../.env'],
    }),
    EventsModule,
    RealtimeModule,
    PrismaModule,
    HealthModule,
    DeviceModule,
    ReadingsModule,
    ValveModule,
    ConfigDomainModule,
    MqttModule,
  ],
})
export class AppModule {}
