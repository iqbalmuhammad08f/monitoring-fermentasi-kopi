import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * DTO payload telemetry (PRD §12.2) + field nyata dari firmware v1.1.
 *
 * Aturan validasi sengaja longgar pada nilai sensor:
 * - `sensors.*` dan `raw.*` boleh `null` (sensor dicabut / belum terkalibrasi).
 *   `@IsOptional()` di class-validator melewati `null` maupun `undefined`.
 * - Field tambahan di luar DTO DITOLERANSI (tidak memakai whitelist), karena
 *   firmware mengirim `seq`, `firmware`, `health.dropped_records`, dll.
 * - Nilai pH tidak divalidasi secara kimiawi: kalibrasi probe belum sah.
 */
export class SensorsDto {
  @IsOptional()
  @IsNumber()
  suhu_must_c?: number | null;

  @IsOptional()
  @IsNumber()
  suhu_udara_c?: number | null;

  @IsOptional()
  @IsNumber()
  kelembaban_pct?: number | null;

  @IsOptional()
  @IsNumber()
  ph?: number | null;

  @IsOptional()
  @IsNumber()
  ethanol_mg_l?: number | null;
}

export class RawDto {
  @IsOptional()
  @IsNumber()
  ph_v?: number | null;

  @IsOptional()
  @IsNumber()
  mq3_v?: number | null;

  @IsOptional()
  @IsNumber()
  aux_v0?: number | null;

  @IsOptional()
  @IsNumber()
  aux_v1?: number | null;
}

export class ValveDto {
  @IsOptional()
  @IsIn(['open', 'closed'])
  state?: string | null;

  @IsOptional()
  @IsIn(['auto', 'manual'])
  mode?: string | null;

  @IsOptional()
  @IsISO8601()
  changed_at?: string | null;

  @IsOptional()
  @IsString()
  reason?: string | null;

  @IsOptional()
  @IsNumber()
  trigger_value?: number | null;
}

export class SensorOkDto {
  @IsOptional()
  @IsBoolean()
  ds18b20?: boolean;

  @IsOptional()
  @IsBoolean()
  dht22?: boolean;

  @IsOptional()
  @IsBoolean()
  ph?: boolean;

  @IsOptional()
  @IsBoolean()
  mq3?: boolean;
}

export class HealthDto {
  @IsOptional()
  @IsInt()
  rssi?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  uptime_s?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  free_heap?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  buffer_pending?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  dropped_records?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  publish_failures?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  delivery_retries?: number | null;

  @IsOptional()
  @IsInt()
  config_version?: number | null;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SensorOkDto)
  sensor_ok?: SensorOkDto | null;
}

/**
 * ACK config dari firmware (`kopi/v1/{id}/config/ack`).
 * Bentuk nyata firmware v1.1 — lihat `telemetryBuildConfigAckJson`.
 */
export class ConfigAckDto {
  @IsOptional()
  @IsIn([1])
  schema?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  device_id?: string;

  @IsInt()
  @Min(1)
  version!: number;

  @IsIn(['applied', 'rejected'])
  status!: 'applied' | 'rejected';

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string | null;

  @IsOptional()
  @IsISO8601()
  applied_at?: string | null;
}

/**
 * ACK command dari firmware (`kopi/v1/{id}/command/ack`).
 * Bentuk nyata firmware v1.1 — lihat `telemetryBuildCommandAckJson`.
 */
export class CommandAckDto {
  @IsOptional()
  @IsIn([1])
  schema?: number;

  @IsString()
  @MaxLength(128)
  command_id!: string;

  @IsIn(['applied', 'rejected'])
  status!: 'applied' | 'rejected';

  @IsOptional()
  @IsISO8601()
  applied_at?: string | null;

  @IsOptional()
  @IsIn(['open', 'closed'])
  valve_state?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  error?: string | null;
}

export class TelemetryDto {
  @IsIn([1])
  schema!: number;

  @IsString()
  @MaxLength(128)
  msg_id!: string;

  @IsString()
  @MaxLength(64)
  device_id!: string;

  @IsISO8601()
  recorded_at!: string;

  @IsOptional()
  @IsBoolean()
  time_synced?: boolean;

  @IsOptional()
  @IsBoolean()
  buffered?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  seq?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  firmware?: string | null;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SensorsDto)
  sensors?: SensorsDto | null;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => RawDto)
  raw?: RawDto | null;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ValveDto)
  valve?: ValveDto | null;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => HealthDto)
  health?: HealthDto | null;
}

export class StatusDto {
  @IsOptional()
  @IsIn([1])
  schema?: number;

  // Opsional: identitas device sudah dibawa topik `kopi/v1/{device_id}/status`.
  @IsOptional()
  @IsString()
  @MaxLength(64)
  device_id?: string;

  @IsIn(['online', 'offline'])
  status!: 'online' | 'offline';

  @IsOptional()
  @IsISO8601()
  at?: string | null;
}

/**
 * Event dari firmware. Semua tipe berbagi satu DTO karena bentuknya berbeda
 * (boot membawa `message`, heartbeat membawa `uptime_s`, valve.changed membawa
 * `from`/`to`). `at` boleh `null` khusus event boot (CONVENTIONS §10).
 */
export class EventDto {
  @IsOptional()
  @IsIn([1])
  schema?: number;

  @IsIn(['heartbeat', 'valve.changed', 'boot'])
  type!: 'heartbeat' | 'valve.changed' | 'boot';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  device_id?: string;

  @IsOptional()
  @IsISO8601()
  at?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  from?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  to?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  reason?: string | null;

  @IsOptional()
  @IsNumber()
  trigger_value?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  uptime_s?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  free_heap?: number | null;

  @IsOptional()
  @IsInt()
  @Max(0)
  rssi?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  buffer_pending?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  dropped_records?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  publish_failures?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  delivery_retries?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  message?: string | null;

  /**
   * Sebab reset dari `esp_reset_reason()` pada event boot (firmware v1.2.0+).
   * 1 = POWERON, 15 = BROWNOUT, 3 = PANIC, 4 = TASK_WDT.
   * Dipakai untuk membedakan masalah daya dari masalah software tanpa perlu
   * membuka serial monitor di lokasi alat.
   */
  @IsOptional()
  @IsInt()
  reset_reason?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(96)
  reset_reason_name?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  firmware?: string | null;

  @IsOptional()
  @IsBoolean()
  simulated?: boolean;
}
