import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { connect, type IClientOptions, type MqttClient } from 'mqtt';
import { DomainEventsService } from '../../common/events/domain-events.service';
import { MqttIngestService } from './mqtt-ingest.service';
import { IngestMetricsService } from './ingest-metrics.service';

export type MqttConnectionState = 'connecting' | 'connected' | 'disconnected' | 'disabled';

export type MqttChannel =
  | 'telemetry'
  | 'event'
  | 'status'
  | 'config-ack'
  | 'command-ack'
  | 'other';

export interface ParsedTopic {
  deviceId: string;
  channel: MqttChannel;
}

/**
 * Koneksi MQTT tunggal ke broker. Semua penanganan pesan didelegasikan ke
 * MqttIngestService; kelas ini hanya soal transport, reconnect, publish
 * config/command, dan metrik.
 *
 * Publish config/command diekspos lewat DomainEventsService (bukan impor
 * langsung modul config/valve) untuk menghindari siklus dependensi.
 */
@Injectable()
export class MqttService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttService.name);
  private client: MqttClient | null = null;
  private state: MqttConnectionState = 'disabled';
  private readonly prefix: string;
  private readonly url: string;
  private readonly options: IClientOptions;

  constructor(
    config: ConfigService,
    private readonly ingest: MqttIngestService,
    private readonly events: DomainEventsService,
    private readonly metrics: IngestMetricsService,
  ) {
    this.url = config.get<string>('MQTT_URL') ?? 'mqtt://localhost:1883';
    this.prefix = (config.get<string>('MQTT_TOPIC_PREFIX') ?? 'kopi/v1').replace(/\/+$/, '');

    this.options = {
      clientId: config.get<string>('MQTT_CLIENT_ID') ?? 'kopi-api',
      username: emptyToUndefined(config.get<string>('MQTT_USERNAME')),
      password: emptyToUndefined(config.get<string>('MQTT_PASSWORD')),
      clean: true,
      reconnectPeriod: 5000,
      connectTimeout: 10_000,
      // Pesan backend tidak boleh hilang karena antrean klien penuh.
      queueQoSZero: false,
    };
  }

  onModuleInit(): void {
    this.events.setConfigPublisher((deviceId, payload) => this.publishConfig(deviceId, payload));
    this.events.setCommandPublisher((deviceId, payload) => this.publishCommand(deviceId, payload));

    const enabled = (process.env.MQTT_ENABLED ?? 'true').toLowerCase() !== 'false';
    if (!enabled) {
      this.logger.warn('MQTT dimatikan lewat MQTT_ENABLED=false');
      this.state = 'disabled';
      return;
    }
    this.connect();
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return;
    await this.client.endAsync(true);
    this.client = null;
  }

  status(): { state: MqttConnectionState; url: string; topics: string[] } {
    return { state: this.state, url: safeUrl(this.url), topics: this.topics() };
  }

  isConnected(): boolean {
    return this.state === 'connected';
  }

  /**
   * Publish config RETAINED ke `kopi/v1/{device_id}/config` (PRD §12.4).
   * Broker menyimpan pesan retained, sehingga alat yang sedang offline
   * menerimanya saat reconnect — config tidak hilang (M3.2).
   */
  publishConfig(deviceId: string, payload: unknown): boolean {
    return this.publish(`${this.prefix}/${deviceId}/config`, payload, true);
  }

  /** Publish command (non-retained) ke `kopi/v1/{device_id}/command` (PRD §12.3). */
  publishCommand(deviceId: string, payload: unknown): boolean {
    return this.publish(`${this.prefix}/${deviceId}/command`, payload, false);
  }

  private publish(topic: string, payload: unknown, retain: boolean): boolean {
    if (!this.client || this.state !== 'connected') {
      this.logger.warn(`Publish ${topic} gagal: broker belum terhubung (${this.state})`);
      return false;
    }
    const body = JSON.stringify(payload);
    this.client.publish(topic, body, { qos: 1, retain }, (error) => {
      if (error) {
        this.metrics.markError(`publish ${topic}: ${error.message}`);
        this.logger.error(`Gagal publish ${topic}: ${error.message}`);
      }
    });
    return true;
  }

  private topics(): string[] {
    return [
      `${this.prefix}/+/telemetry`,
      `${this.prefix}/+/event`,
      `${this.prefix}/+/status`,
      `${this.prefix}/+/config/ack`,
      `${this.prefix}/+/command/ack`,
    ];
  }

  private connect(): void {
    this.state = 'connecting';
    this.logger.log(`Menghubungkan ke broker ${safeUrl(this.url)} ...`);

    const client = connect(this.url, this.options);
    this.client = client;

    client.on('connect', () => {
      this.state = 'connected';
      const topics = this.topics();
      client.subscribe(topics, { qos: 1 }, (error, granted) => {
        if (error) {
          this.logger.error(`Gagal subscribe: ${error.message}`);
          this.metrics.markError(`subscribe: ${error.message}`);
          return;
        }
        const summary = granted?.map((g) => `${g.topic}(qos${g.qos})`).join(', ') ?? '-';
        this.logger.log(`Terhubung & subscribe: ${summary}`);
      });
    });

    client.on('reconnect', () => {
      this.state = 'connecting';
      this.logger.warn('Mencoba reconnect ke broker...');
    });

    client.on('close', () => {
      if (this.state !== 'disabled') this.state = 'disconnected';
    });

    client.on('error', (error) => {
      this.metrics.markError(`mqtt: ${error.message}`);
      this.logger.error(`Error MQTT: ${error.message}`);
    });

    client.on('message', (topic, payload) => {
      void this.handleMessage(topic, payload);
    });
  }

  private async handleMessage(topic: string, payload: Buffer): Promise<void> {
    const parsed = parseTopic(topic, this.prefix);
    if (!parsed) {
      this.logger.warn(`Topik di luar prefix, diabaikan: ${topic}`);
      return;
    }

    // Payload maksimum 4 KB (CONVENTIONS §7). Lebih besar = bukan pesan sah.
    if (payload.length > 4096) {
      this.metrics.increment('invalid_payload');
      this.metrics.markError(`payload ${payload.length} byte melebihi 4 KB (${topic})`);
      this.logger.warn(`Payload terlalu besar di ${topic}: ${payload.length} byte`);
      return;
    }

    const text = payload.toString('utf8');

    try {
      switch (parsed.channel) {
        case 'telemetry':
          await this.ingest.handleTelemetry(text, parsed.deviceId);
          break;
        case 'event':
          await this.ingest.handleEvent(text, parsed.deviceId);
          break;
        case 'status':
          await this.ingest.handleStatus(text, parsed.deviceId);
          break;
        case 'config-ack':
          await this.ingest.handleConfigAck(text, parsed.deviceId);
          break;
        case 'command-ack':
          await this.ingest.handleCommandAck(text, parsed.deviceId);
          break;
        default:
          this.logger.debug(`Topik belum ditangani: ${topic}`);
      }
    } catch (error) {
      this.metrics.markError(`${topic}: ${(error as Error).message}`);
      this.logger.error(`Gagal memproses ${topic}: ${(error as Error).message}`);
    }
  }
}

/**
 * Pisahkan topik menjadi `{device_id, channel}`.
 *
 * Mendukung channel satu level (`telemetry`, `event`, `status`) DAN dua level
 * (`config/ack`, `command/ack`). Blocker M3.2: versi lama memaksa panjang topik
 * `prefix + 2` sehingga ACK 3 level selalu ditolak dan config selamanya pending.
 */
export function parseTopic(topic: string, prefix: string): ParsedTopic | null {
  const parts = topic.split('/');
  const expectedPrefix = prefix.split('/');
  if (parts.length < expectedPrefix.length + 2) return null;
  if (expectedPrefix.some((segment, i) => segment !== parts[i])) return null;

  const deviceId = parts[expectedPrefix.length];
  if (!deviceId || deviceId.includes('+') || deviceId.includes('#')) return null;

  const rest = parts.slice(expectedPrefix.length + 1);
  if (rest.some((segment) => segment.length === 0 || segment.includes('+') || segment.includes('#'))) {
    return null;
  }

  let channel: MqttChannel = 'other';
  if (rest.length === 1) {
    if (rest[0] === 'telemetry') channel = 'telemetry';
    else if (rest[0] === 'event') channel = 'event';
    else if (rest[0] === 'status') channel = 'status';
  } else if (rest.length === 2) {
    if (rest[0] === 'config' && rest[1] === 'ack') channel = 'config-ack';
    else if (rest[0] === 'command' && rest[1] === 'ack') channel = 'command-ack';
  }

  return { deviceId, channel };
}

function emptyToUndefined(value: string | undefined): string | undefined {
  return value && value.length > 0 ? value : undefined;
}

function safeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = '***';
    if (parsed.username) parsed.username = '***';
    return parsed.toString();
  } catch {
    return url;
  }
}
