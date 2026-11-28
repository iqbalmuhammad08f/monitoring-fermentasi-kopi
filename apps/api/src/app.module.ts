import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DeviceModule } from './modules/device/device.module';
import { ReadingsModule } from './modules/readings/readings.module';
import { ConfigDomainModule } from './modules/config/config.module';
import { MqttModule } from './modules/mqtt/mqtt.module';
import { HealthModule } from './modules/health/health.module';
import { PrismaModule } from './modules/prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Saat dijalankan dari apps/api, .env root repo ada dua level di atas.
      envFilePath: ['.env', '../../.env'],
    }),
    PrismaModule,
    HealthModule,
    DeviceModule,
    ReadingsModule,
    ConfigDomainModule,
    MqttModule,
  ],
})
export class AppModule {}
