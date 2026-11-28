import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { IngestMetrics } from '../mqtt/ingest-metrics.service';
import { IngestMetricsService } from '../mqtt/ingest-metrics.service';
import { MqttService, type MqttConnectionState } from '../mqtt/mqtt.service';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  uptime_s: number;
  database: 'up' | 'down';
  mqtt: { state: MqttConnectionState; topics: string[] };
  ingest: IngestMetrics;
  timestamp: string;
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mqtt: MqttService,
    private readonly metrics: IngestMetricsService,
  ) {}

  async check(): Promise<HealthResponse> {
    let database: 'up' | 'down' = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'down';
    }

    const mqttStatus = this.mqtt.status();

    return {
      status: database === 'up' ? 'ok' : 'degraded',
      uptime_s: Math.round(process.uptime()),
      database,
      mqtt: { state: mqttStatus.state, topics: mqttStatus.topics },
      ingest: this.metrics.snapshot(),
      timestamp: new Date().toISOString(),
    };
  }
}
