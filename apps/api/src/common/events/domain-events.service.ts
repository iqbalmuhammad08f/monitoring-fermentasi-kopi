import { Injectable, Logger } from '@nestjs/common';
import type { ConfigAckDto, CommandAckDto } from '../../modules/mqtt/dto/mqtt-payload.dto';

export type ConfigPublishHandler = (deviceId: string, payload: unknown) => boolean;
export type CommandPublishHandler = (deviceId: string, payload: unknown) => boolean;
export type ConfigAckListener = (payload: ConfigAckDto, deviceId: string) => Promise<void> | void;
export type CommandAckListener = (payload: CommandAckDto, deviceId: string) => Promise<void> | void;

/**
 * Bus domain in-process, dua arah.
 *
 * Masalah yang dipecahkan: `MqttModule` butuh config/valve untuk menangani ACK,
 * sementara config/valve butuh MQTT untuk publish. Impor langsung akan
 * membentuk siklus. Bus ini membuat arah dependensi tetap satu arah:
 *
 *   config/valve  ──(daftar listener/publisher)──►  bus  ◄──  MqttService
 *
 * Bukan EventEmitter Node supaya tipe event kuat dan error handler eksplisit.
 */
@Injectable()
export class DomainEventsService {
  private readonly logger = new Logger(DomainEventsService.name);

  private configPublisher: ConfigPublishHandler | null = null;
  private commandPublisher: CommandPublishHandler | null = null;
  private readonly configAckListeners: ConfigAckListener[] = [];
  private readonly commandAckListeners: CommandAckListener[] = [];

  // ------------------------------------------------------------- outbound
  setConfigPublisher(handler: ConfigPublishHandler): void {
    this.configPublisher = handler;
  }

  setCommandPublisher(handler: CommandPublishHandler): void {
    this.commandPublisher = handler;
  }

  /** @returns false bila broker belum siap; pemanggil boleh tetap menyimpan state. */
  publishConfig(deviceId: string, payload: unknown): boolean {
    if (!this.configPublisher) {
      this.logger.warn('Publisher config belum terpasang');
      return false;
    }
    return this.configPublisher(deviceId, payload);
  }

  /** @returns false bila broker belum siap (command tidak boleh dianggap terkirim). */
  publishCommand(deviceId: string, payload: unknown): boolean {
    if (!this.commandPublisher) {
      this.logger.warn('Publisher command belum terpasang');
      return false;
    }
    return this.commandPublisher(deviceId, payload);
  }

  // -------------------------------------------------------------- inbound
  onConfigAck(listener: ConfigAckListener): void {
    this.configAckListeners.push(listener);
  }

  onCommandAck(listener: CommandAckListener): void {
    this.commandAckListeners.push(listener);
  }

  async emitConfigAck(payload: ConfigAckDto, deviceId: string): Promise<void> {
    if (this.configAckListeners.length === 0) {
      this.logger.warn('config/ack diterima tetapi belum ada listener');
      return;
    }
    for (const listener of this.configAckListeners) {
      await listener(payload, deviceId);
    }
  }

  async emitCommandAck(payload: CommandAckDto, deviceId: string): Promise<void> {
    if (this.commandAckListeners.length === 0) {
      this.logger.warn('command/ack diterima tetapi belum ada listener');
      return;
    }
    for (const listener of this.commandAckListeners) {
      await listener(payload, deviceId);
    }
  }
}
