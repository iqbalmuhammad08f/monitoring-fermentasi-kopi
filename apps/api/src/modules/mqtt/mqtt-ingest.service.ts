import { Injectable, Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import { DomainEventsService } from '../../common/events/domain-events.service';
import { DeviceService } from '../device/device.service';
import { ReadingsService, type ReadingInput } from '../readings/readings.service';
import { toReadingPoint } from '../readings/readings.mapper';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { ValveStateCacheService } from '../realtime/valve-state-cache.service';
import type {
  CommandAckDto,
  ConfigAckDto,
  EventDto,
  StatusDto,
  TelemetryDto,
} from './dto/mqtt-payload.dto';
import {
  CommandAckDto as CommandAckDtoClass,
  ConfigAckDto as ConfigAckDtoClass,
  EventDto as EventDtoClass,
  StatusDto as StatusDtoClass,
  TelemetryDto as TelemetryDtoClass,
} from './dto/mqtt-payload.dto';
import { IngestMetricsService } from './ingest-metrics.service';

export interface IngestResult {
  accepted: boolean;
  duplicate?: boolean;
  reason?: string;
}

/**
 * Logika ingest MQTT. Dipisah dari koneksi broker (`MqttService`) agar bisa
 * dipanggil langsung dari test tanpa broker.
 *
 * Yang TIDAK dilakukan di sini (sengaja):
 * - tidak menghitung ulang keputusan katup (CONVENTIONS §5);
 * - tidak "memperbaiki" nilai pH/alkohol (kalibrasi probe belum sah);
 * - tidak menyimpan tabel event/audit (PRD §11.2).
 */
@Injectable()
export class MqttIngestService {
  private readonly logger = new Logger(MqttIngestService.name);

  constructor(
    private readonly readings: ReadingsService,
    private readonly devices: DeviceService,
    private readonly metrics: IngestMetricsService,
    private readonly realtime: RealtimeGateway,
    private readonly events: DomainEventsService,
    private readonly valveState: ValveStateCacheService,
  ) {}

  async handleTelemetry(rawPayload: string, topicDeviceId: string): Promise<IngestResult> {
    const parsed = this.parse<TelemetryDto>(rawPayload, TelemetryDtoClass, 'telemetry');
    if (!parsed.ok) return parsed.result;

    const payload = parsed.value;

    // Topic adalah sumber kebenaran untuk identitas transport. Payload yang
    // mengaku device lain ditolak: mencegah satu device menulis data device lain
    // kalau ACL broker salah konfigurasi.
    if (payload.device_id !== topicDeviceId) {
      this.metrics.increment('invalid_payload');
      this.metrics.markError(`device_id payload (${payload.device_id}) != topic (${topicDeviceId})`);
      return { accepted: false, reason: 'device_id_mismatch' };
    }

    this.metrics.increment('telemetry_received');
    this.metrics.markMessage();

    try {
      await this.devices.ensureDevice(payload.device_id);
      const { reading, duplicate } = await this.readings.storeTelemetry(toReadingInput(payload));

      if (duplicate) {
        this.metrics.increment('telemetry_duplicate');
        this.logger.debug(`Duplikat diabaikan: ${payload.msg_id}`);
        return { accepted: true, duplicate: true };
      }

      this.metrics.increment('telemetry_stored');

      // `last_seen_at` = kapan server terakhir mendengar device ini, jadi
      // dipakai `received_at` (waktu server), bukan `recorded_at`. Record replay
      // punya `recorded_at` lama tetapi membuktikan device hidup SEKARANG.
      await touchOnline(this.devices, payload.device_id, reading.receivedAt, payload.firmware);

      // Live push ke dashboard (PRD §12.6). Duplikat tidak diemit ulang agar
      // grafik tidak menerima titik yang sama dua kali.
      this.valveState.update(
        payload.device_id,
        reading.valveState,
        reading.valveMode,
        reading.recordedAt.toISOString(),
      );
      this.realtime.emitReading(payload.device_id, toReadingPoint(reading));
      this.realtime.emitDeviceStatus(payload.device_id, {
        device_id: payload.device_id,
        status: 'online',
        last_seen_at: reading.receivedAt.toISOString(),
      });

      return { accepted: true, duplicate: false };
    } catch (error) {
      this.metrics.markError(`telemetry ${payload.msg_id}: ${(error as Error).message}`);
      this.logger.error(`Gagal menyimpan telemetry ${payload.msg_id}: ${(error as Error).message}`);
      return { accepted: false, reason: 'store_failed' };
    }
  }

  async handleStatus(rawPayload: string, topicDeviceId: string): Promise<IngestResult> {
    // Retained message lama (sebelum firmware v1.1) berupa teks polos
    // "online"/"offline" tanpa JSON. Diterima agar ignorant terhadap artefak
    // broker; bentuk JSON tetap jalur utama.
    const legacy = rawPayload.trim();
    if (legacy === 'online' || legacy === 'offline') {
      this.metrics.increment('status_received');
      this.metrics.markMessage();
      if (legacy === 'offline') {
        await this.devices.markOffline(topicDeviceId);
        this.emitStatus(topicDeviceId, 'offline', null);
      } else {
        const at = new Date();
        await this.devices.touch(topicDeviceId, { status: 'online', lastSeenAt: at });
        this.emitStatus(topicDeviceId, 'online', at);
      }
      this.logger.debug(`status legacy "${legacy}" dari ${topicDeviceId}`);
      return { accepted: true };
    }

    const parsed = this.parse<StatusDto>(rawPayload, StatusDtoClass, 'status');
    if (!parsed.ok) return parsed.result;

    const payload = parsed.value;
    if (payload.device_id && payload.device_id !== topicDeviceId) {
      this.metrics.increment('invalid_payload');
      return { accepted: false, reason: 'device_id_mismatch' };
    }

    this.metrics.increment('status_received');
    this.metrics.markMessage();

    if (payload.status === 'offline') {
      await this.devices.markOffline(topicDeviceId);
      this.emitStatus(topicDeviceId, 'offline', null);
      this.logger.log(`LWT offline: ${topicDeviceId}`);
      return { accepted: true };
    }

    const at = payload.at ? new Date(payload.at) : new Date();
    await this.devices.touch(topicDeviceId, { status: 'online', lastSeenAt: at });
    this.emitStatus(topicDeviceId, 'online', at);
    return { accepted: true };
  }

  /**
   * Event hanya divalidasi lalu dicatat metrik + log. Tabel event sengaja tidak
   * ada (PRD §11.2). `at` boleh null khusus `type=boot`.
   */
  async handleEvent(rawPayload: string, topicDeviceId: string): Promise<IngestResult> {
    const parsed = this.parse<EventDto>(rawPayload, EventDtoClass, 'event');
    if (!parsed.ok) return parsed.result;

    const payload = parsed.value;
    if (payload.device_id && payload.device_id !== topicDeviceId) {
      this.metrics.increment('invalid_payload');
      return { accepted: false, reason: 'device_id_mismatch' };
    }

    this.metrics.increment('event_received');
    this.metrics.markMessage();

    switch (payload.type) {
      case 'heartbeat': {
        const at = payload.at ? new Date(payload.at) : new Date();
        await this.devices.touch(topicDeviceId, { status: 'online', lastSeenAt: at });
        this.emitStatus(topicDeviceId, 'online', at);
        this.logger.debug(
          `heartbeat ${topicDeviceId} uptime=${payload.uptime_s ?? '-'}s heap=${payload.free_heap ?? '-'} buffer=${payload.buffer_pending ?? '-'}`,
        );
        break;
      }
      case 'valve.changed': {
        const at = payload.at ? new Date(payload.at) : new Date();
        this.logger.log(
          `valve.changed ${topicDeviceId}: ${payload.from ?? '?'} -> ${payload.to ?? '?'} (${payload.reason ?? '?'}, trigger=${payload.trigger_value ?? '-'})`,
        );
        await this.devices.touch(topicDeviceId, { status: 'online', lastSeenAt: at });
        const previous = this.valveState.previous(topicDeviceId);
        this.valveState.update(topicDeviceId, payload.to ?? null, null, at.toISOString());
        this.realtime.emitValveChanged(topicDeviceId, {
          device_id: topicDeviceId,
          // `from` dari payload firmware lebih autoritatif; cache hanya
          // fallback saat event tidak menyertakannya.
          from: payload.from ?? previous,
          to: payload.to ?? null,
          reason: payload.reason ?? null,
          at: at.toISOString(),
          trigger_value: payload.trigger_value ?? null,
        });
        break;
      }
      case 'boot':
        // Sebab reset dicetak di level WARN bila bukan power-on biasa: brownout
        // dan panic adalah kondisi yang harus diselidiki, bukan info rutin.
        if (payload.reset_reason && payload.reset_reason !== 1) {
          this.logger.warn(
            `boot ${topicDeviceId}: reset ${payload.reset_reason} ` +
              `(${payload.reset_reason_name ?? 'tanpa nama'}) firmware=${payload.firmware ?? '-'}`,
          );
        } else {
          this.logger.log(
            `boot ${topicDeviceId}: ${payload.message ?? '-'} firmware=${payload.firmware ?? '-'} ` +
              `reset=${payload.reset_reason_name ?? 'power-on'}`,
          );
        }
        await this.devices.touch(topicDeviceId, { status: 'online', lastSeenAt: new Date() });
        this.emitStatus(topicDeviceId, 'online', new Date());
        break;
    }

    return { accepted: true };
  }

  /** `kopi/v1/{id}/config/ack` — diteruskan ke listener config (M3.2). */
  async handleConfigAck(rawPayload: string, topicDeviceId: string): Promise<IngestResult> {
    const parsed = this.parse<ConfigAckDto>(rawPayload, ConfigAckDtoClass, 'config/ack');
    if (!parsed.ok) return parsed.result;

    const payload = parsed.value;
    if (payload.device_id && payload.device_id !== topicDeviceId) {
      this.metrics.increment('invalid_payload');
      return { accepted: false, reason: 'device_id_mismatch' };
    }

    this.metrics.markMessage();
    await this.events.emitConfigAck(payload, topicDeviceId);
    return { accepted: true };
  }

  /** `kopi/v1/{id}/command/ack` — diteruskan ke listener valve (M3.3). */
  async handleCommandAck(rawPayload: string, topicDeviceId: string): Promise<IngestResult> {
    const parsed = this.parse<CommandAckDto>(rawPayload, CommandAckDtoClass, 'command/ack');
    if (!parsed.ok) return parsed.result;

    const payload = parsed.value;
    this.metrics.markMessage();
    await this.events.emitCommandAck(payload, topicDeviceId);
    return { accepted: true };
  }

  private emitStatus(deviceId: string, status: 'online' | 'offline', at: Date | null): void {
    this.realtime.emitDeviceStatus(deviceId, {
      device_id: deviceId,
      status,
      last_seen_at: at?.toISOString() ?? null,
    });
  }

  private parse<T extends object>(
    rawPayload: string,
    type: new () => T,
    label: string,
  ): { ok: true; value: T } | { ok: false; result: IngestResult } {
    let json: unknown;
    try {
      json = JSON.parse(rawPayload);
    } catch {
      this.metrics.increment('invalid_payload');
      this.metrics.markError(`${label}: JSON tidak valid`);
      return { ok: false, result: { accepted: false, reason: 'invalid_json' } };
    }

    if (typeof json !== 'object' || json === null || Array.isArray(json)) {
      this.metrics.increment('invalid_payload');
      this.metrics.markError(`${label}: payload bukan objek`);
      return { ok: false, result: { accepted: false, reason: 'not_an_object' } };
    }

    const instance = plainToInstance(type, json);
    const errors = validateSync(instance, {
      // Field tambahan ditoleransi: firmware v1.1 mengirim field di luar PRD.
      whitelist: false,
      forbidUnknownValues: false,
      validationError: { target: false, value: false },
    });

    if (errors.length > 0) {
      this.metrics.increment('invalid_payload');
      const message = `${label}: ${summarizeErrors(errors)}`;
      this.metrics.markError(message);
      this.logger.warn(`Payload ${label} ditolak: ${summarizeErrors(errors)}`);
      return { ok: false, result: { accepted: false, reason: 'schema_invalid' } };
    }

    return { ok: true, value: instance };
  }
}

// Definisi "online" (status + 30 detik) hanya ada di DeviceService.isOnline
// supaya badge dashboard dan penjagaan POST /api/valve tidak bisa berbeda.

async function touchOnline(
  devices: DeviceService,
  deviceId: string,
  lastSeenAt: Date,
  firmware: string | null | undefined,
): Promise<void> {
  const current = await devices.findByDeviceId(deviceId);
  if (current && current.lastSeenAt && current.lastSeenAt > lastSeenAt) {
    // Replay record lama: jangan mundurkan last_seen_at.
    await devices.touch(deviceId, { status: 'online' });
    return;
  }
  await devices.touch(deviceId, {
    status: 'online',
    lastSeenAt,
    firmwareVersion: firmware ?? null,
  });
}

/** Petakan payload telemetry ke kolom DB. `null` dipertahankan sebagai null. */
export function toReadingInput(payload: TelemetryDto): ReadingInput {
  return {
    deviceId: payload.device_id,
    msgId: payload.msg_id,
    seq: payload.seq ?? null,
    recordedAt: new Date(payload.recorded_at),
    buffered: payload.buffered ?? false,
    // Bila flag tidak ada, anggap tersinkron hanya kalau recorded_at bukan epoch.
    timeSynced: payload.time_synced ?? new Date(payload.recorded_at).getTime() > 0,
    suhuMustC: nullish(payload.sensors?.suhu_must_c),
    suhuUdaraC: nullish(payload.sensors?.suhu_udara_c),
    kelembabanPct: nullish(payload.sensors?.kelembaban_pct),
    ph: nullish(payload.sensors?.ph),
    ethanolMgL: nullish(payload.sensors?.ethanol_mg_l),
    phV: nullish(payload.raw?.ph_v),
    mq3V: nullish(payload.raw?.mq3_v),
    auxV0: nullish(payload.raw?.aux_v0),
    auxV1: nullish(payload.raw?.aux_v1),
    valveState: payload.valve?.state ?? null,
    valveMode: payload.valve?.mode ?? null,
    rssi: nullish(payload.health?.rssi),
    uptimeS: nullish(payload.health?.uptime_s),
    freeHeap: nullish(payload.health?.free_heap),
    bufferPending: nullish(payload.health?.buffer_pending),
  };
}

function nullish<T>(value: T | null | undefined): T | null {
  return value === undefined || value === null ? null : value;
}

export function summarizeErrors(errors: ValidationError[], prefix = ''): string {
  const parts: string[] = [];
  for (const error of errors) {
    const path = prefix ? `${prefix}.${error.property}` : error.property;
    if (error.constraints) {
      parts.push(`${path}: ${Object.values(error.constraints).join(', ')}`);
    }
    if (error.children && error.children.length > 0) {
      parts.push(summarizeErrors(error.children, path));
    }
  }
  return parts.join('; ');
}
