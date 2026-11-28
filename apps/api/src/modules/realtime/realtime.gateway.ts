import { Logger } from '@nestjs/common';
import type { OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import type { ReadingPoint } from '../readings/readings.mapper';

export interface DeviceStatusEvent {
  device_id: string;
  status: 'online' | 'offline';
  last_seen_at: string | null;
}

export interface ValveChangedEvent {
  device_id: string;
  from: string | null;
  to: string | null;
  reason: string | null;
  at: string;
  trigger_value?: number | null;
}

export interface ConfigUpdatedEvent {
  device_id: string;
  version: number;
  status: 'pending' | 'applied' | 'rejected';
  reason?: string | null;
}

export interface CommandUpdatedEvent {
  command_id: string;
  device_id: string;
  action: 'open' | 'close' | 'auto';
  type: string;
  status: 'sent' | 'applied' | 'rejected' | 'timeout';
  error: string | null;
  valve_state: string | null;
  issued_at: string;
  resolved_at: string | null;
}

/** Satu room per device (PRD §12.6). */
export function deviceRoom(deviceId: string): string {
  return `device:${deviceId}`;
}

/**
 * Gateway WebSocket dashboard (PRD §12.6).
 *
 * Hanya server → client yang wajib; satu-satunya pesan client adalah
 * `subscribe` untuk masuk room device. Tidak ada autentikasi (PRD §12.5) dan
 * tidak ada kredensial broker yang bocor ke browser — gateway ini satu-satunya
 * jalur live (CONVENTIONS §10).
 */
@WebSocketGateway({ path: '/ws' })
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  handleConnection(client: Socket): void {
    this.logger.debug(`Klien WS terhubung: ${client.id}`);
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug(`Klien WS terputus: ${client.id}`);
  }

  @SubscribeMessage('subscribe')
  handleSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { device_id?: unknown } | undefined,
  ): { subscribed: string[] } {
    const deviceId = typeof body?.device_id === 'string' ? body.device_id : null;
    if (!deviceId) {
      return { subscribed: [...client.rooms].filter((room) => room !== client.id) };
    }
    void client.join(deviceRoom(deviceId));
    this.logger.debug(`Klien ${client.id} subscribe ${deviceId}`);
    return { subscribed: [deviceRoom(deviceId)] };
  }

  emitReading(deviceId: string, reading: ReadingPoint): void {
    this.emit(deviceId, 'reading.created', reading);
  }

  emitDeviceStatus(deviceId: string, event: DeviceStatusEvent): void {
    this.emit(deviceId, 'device.status', event);
  }

  emitValveChanged(deviceId: string, event: ValveChangedEvent): void {
    this.emit(deviceId, 'valve.changed', event);
  }

  emitConfigUpdated(deviceId: string, event: ConfigUpdatedEvent): void {
    this.emit(deviceId, 'config.updated', event);
  }

  emitCommandUpdated(deviceId: string, event: CommandUpdatedEvent): void {
    this.emit(deviceId, 'command.updated', event);
  }

  private emit(deviceId: string, event: string, payload: unknown): void {
    if (!this.server) {
      this.logger.warn(`Server WS belum siap, event ${event} dilewati`);
      return;
    }
    this.server.to(deviceRoom(deviceId)).emit(event, payload);
  }
}
