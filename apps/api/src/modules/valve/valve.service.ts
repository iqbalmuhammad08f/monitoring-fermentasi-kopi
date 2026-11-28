import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { DeviceConfigPayload } from '../../common/config/default-config';
import { DomainEventsService } from '../../common/events/domain-events.service';
import { ApiException, commandTimeoutError, deviceOfflineError, rateLimitedError } from '../../common/errors/api-exception';
import { DeviceService } from '../device/device.service';
import { RealtimeGateway, type CommandUpdatedEvent } from '../realtime/realtime.gateway';
import { ValveStateCacheService } from '../realtime/valve-state-cache.service';
import type { ValveActionDto } from './dto/valve-action.dto';

/** Batas antar perintah (PRD §7.4 / §12.5). */
const RATE_LIMIT_MS = 2000;
/** ACK harus datang dalam 10 detik (PRD §7.4). */
const COMMAND_TIMEOUT_MS = 10_000;
/** `expires_at` payload = issued_at + 60 detik (PRD §12.3). */
const COMMAND_TTL_MS = 60_000;
/** Dipakai bila config tidak punya `max_open_s` yang terbaca. */
const DEFAULT_DURATION_S = 120;

const TYPE_BY_ACTION = {
  open: 'valve_open',
  close: 'valve_close',
  auto: 'valve_auto',
} as const;

export interface ValveCommandPayload {
  schema: 1;
  command_id: string;
  type: 'valve_open' | 'valve_close' | 'valve_auto';
  issued_at: string;
  expires_at: string;
  params: { duration_s: number };
}

export interface ValveCommandResult {
  command_id: string;
  device_id: string;
  action: 'open' | 'close' | 'auto';
  type: string;
  status: 'applied';
  valve_state: string | null;
  issued_at: string;
  resolved_at: string | null;
}

interface PendingCommand {
  commandId: string;
  deviceId: string;
  action: 'open' | 'close' | 'auto';
  type: string;
  issuedAt: string;
  sentAt: number;
  timer: NodeJS.Timeout;
  resolve: (result: ValveCommandResult) => void;
  reject: (error: unknown) => void;
}

/**
 * Kontrol katup manual (M3.3).
 *
 * Pending command disimpan di memori tanpa tabel (PRD §11.2, CONVENTIONS §10):
 * satu device, TTL 60 detik, dan backend tidak boleh "menghitung ulang" state
 * katup (CONVENTIONS §5). Timeout 10 detik membuat HTTP request gagal cepat
 * dengan `COMMAND_TIMEOUT` alih-alih menggantung.
 */
@Injectable()
export class ValveService implements OnModuleInit {
  private readonly logger = new Logger(ValveService.name);
  private readonly pending = new Map<string, PendingCommand>();
  private lastCommandAt = 0;

  constructor(
    private readonly devices: DeviceService,
    private readonly events: DomainEventsService,
    private readonly realtime: RealtimeGateway,
    private readonly valveState: ValveStateCacheService,
  ) {}

  onModuleInit(): void {
    this.events.onCommandAck((payload, deviceId) => {
      this.handleAck(
        payload.command_id,
        deviceId,
        payload.status,
        payload.error ?? null,
        payload.valve_state ?? null,
        payload.applied_at ?? null,
      );
    });
  }

  async command(body: ValveActionDto): Promise<ValveCommandResult> {
    const now = Date.now();
    const sinceLast = now - this.lastCommandAt;
    if (this.lastCommandAt > 0 && sinceLast < RATE_LIMIT_MS) {
      throw rateLimitedError(Math.ceil((RATE_LIMIT_MS - sinceLast) / 1000));
    }

    const device = await this.devices.findFirst();
    if (!device) {
      throw deviceOfflineError('(belum terdaftar)');
    }
    if (!this.devices.isOnline(device)) {
      // Tanpa publish: command saat offline hanya berakhir timeout, sementara
      // pengguna mengira sedang menunggu konfirmasi alat.
      throw deviceOfflineError(device.deviceId);
    }

    this.lastCommandAt = now;

    const commandId = randomUUID();
    const issuedAt = new Date(now).toISOString();
    const payload: ValveCommandPayload = {
      schema: 1,
      command_id: commandId,
      type: TYPE_BY_ACTION[body.action],
      issued_at: issuedAt,
      expires_at: new Date(now + COMMAND_TTL_MS).toISOString(),
      params: { duration_s: body.duration_s ?? defaultDuration(device.config) },
    };

    const published = this.events.publishCommand(device.deviceId, payload);
    if (!published) {
      throw deviceOfflineError(device.deviceId);
    }

    return new Promise<ValveCommandResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(commandId);
        this.emitUpdated({
          command_id: commandId,
          device_id: device.deviceId,
          action: body.action,
          type: payload.type,
          status: 'timeout',
          error: null,
          valve_state: null,
          issued_at: issuedAt,
          resolved_at: new Date().toISOString(),
        });
        this.logger.warn(`Timeout ACK command ${commandId} (${device.deviceId})`);
        reject(commandTimeoutError(commandId));
      }, COMMAND_TIMEOUT_MS);
      // Jangan menahan proses saat shutdown hanya karena command pending.
      timer.unref?.();

      this.pending.set(commandId, {
        commandId,
        deviceId: device.deviceId,
        action: body.action,
        type: payload.type,
        issuedAt,
        sentAt: now,
        timer,
        resolve,
        reject,
      });

      this.logger.log(
        `Command ${payload.type} terkirim: ${commandId} (${device.deviceId}, duration ${payload.params.duration_s}s)`,
      );
    });
  }

  /** Jumlah command yang masih menunggu ACK (dipakai health/debug). */
  pendingCount(): number {
    return this.pending.size;
  }

  /**
   * Selesaikan command dari `command/ack`.
   * @returns event siap-emit, atau null bila command tidak dikenal (mis. ACK
   * terlambat setelah timeout) — state tidak boleh berubah karena ACK basi.
   */
  private resolveAck(
    deviceId: string,
    commandId: string,
    status: 'applied' | 'rejected',
    error: string | null,
    valveState: string | null,
  ): CommandUpdatedEvent | null {
    const entry = this.pending.get(commandId);
    if (!entry || entry.deviceId !== deviceId) return null;

    clearTimeout(entry.timer);
    this.pending.delete(commandId);

    const event: CommandUpdatedEvent = {
      command_id: entry.commandId,
      device_id: entry.deviceId,
      action: entry.action,
      type: entry.type,
      status,
      error,
      valve_state: valveState,
      issued_at: entry.issuedAt,
      resolved_at: new Date().toISOString(),
    };

    if (status === 'applied') {
      entry.resolve({
        command_id: entry.commandId,
        device_id: entry.deviceId,
        action: entry.action,
        type: entry.type,
        status: 'applied',
        valve_state: valveState,
        issued_at: entry.issuedAt,
        resolved_at: event.resolved_at,
      });
    } else {
      entry.reject(
        new ApiException(
          409,
          'CONFLICT',
          `Alat menolak perintah: ${error ?? 'tanpa alasan'}`,
          [{ field: 'command_id', issue: entry.commandId }],
        ),
      );
    }

    return event;
  }

  private handleAck(
    commandId: string,
    deviceId: string,
    status: 'applied' | 'rejected',
    error: string | null,
    valveState: string | null,
    appliedAt: string | null,
  ): void {
    const event = this.resolveAck(deviceId, commandId, status, error, valveState);
    if (!event) {
      this.logger.warn(`command/ack untuk command tak dikenal/sudah timeout: ${commandId}`);
      return;
    }
    if (appliedAt) event.resolved_at = appliedAt;

    this.realtime.emitCommandUpdated(deviceId, event);
    if (status === 'applied' && valveState) {
      const at = appliedAt ?? new Date().toISOString();
      const previous = this.valveState.previous(deviceId);
      this.valveState.update(deviceId, valveState, 'manual', at);
      this.realtime.emitValveChanged(deviceId, {
        device_id: deviceId,
        from: previous,
        to: valveState,
        reason: `manual_${event.action}`,
        at,
      });
    }
  }

  private emitUpdated(event: CommandUpdatedEvent): void {
    this.realtime.emitCommandUpdated(event.device_id, event);
  }
}

function defaultDuration(config: unknown): number {
  const cfg = config as DeviceConfigPayload | null;
  const value = cfg?.valve?.max_open_s;
  return typeof value === 'number' && value > 0 ? value : DEFAULT_DURATION_S;
}
