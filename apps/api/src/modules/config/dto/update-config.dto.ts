import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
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
 * Body `PUT /api/config` — config PARSIAL.
 *
 * Firmware menerima config parsial dengan semantik merge: hanya blok yang
 * dikirim yang menimpa nilai lama (`jsonToConfig` + `containsKey`). Backend
 * melakukan merge yang sama ke config penuh sebelum memvalidasi, sehingga
 * hasil validasi identik dengan yang akan dialami alat.
 *
 * Field `schema` dan `version` tidak boleh dikirim klien: version selalu
 * dinaikkan backend agar ACK bisa dicocokkan.
 */

export class HardwarePatchDto {
  @IsOptional() @IsNumber() ads1115_vdd?: number;
  @IsOptional() @IsString() @MaxLength(16) ads1115_gain?: string;
  @IsOptional() @IsBoolean() i2c_level_shifter?: boolean;
  @IsOptional() @IsNumber() ph_divider_ratio?: number;
  @IsOptional() @IsNumber() mq3_divider_ratio?: number;
}

export class PhCalibrationPatchDto {
  /** Tegangan titik 1 (volt). null = kosongkan titik. */
  @IsOptional() @IsNumber() v1?: number | null;
  @IsOptional() @IsNumber() ph1?: number | null;
  @IsOptional() @IsNumber() v2?: number | null;
  @IsOptional() @IsNumber() ph2?: number | null;
  /** Epoch detik UTC (integer), bukan ISO — lihat CONVENTIONS §10. */
  @IsOptional() @IsInt() calibrated_at?: number | null;
}

export class Mq3CalibrationPatchDto {
  /** null = otomasi alkohol nonaktif (PRD §12.4). */
  @IsOptional() @IsNumber() r0_kohm?: number | null;
  @IsOptional() @IsNumber() rl_kohm?: number;
  @IsOptional() @IsNumber() vcc?: number;
  @IsOptional() @IsNumber() a?: number;
  @IsOptional() @IsNumber() b?: number;
  @IsOptional() @IsInt() calibrated_at?: number | null;
  @IsOptional() @IsString() @MaxLength(32) status?: string;
}

export class CalibrationPatchDto {
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => PhCalibrationPatchDto)
  ph?: PhCalibrationPatchDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => Mq3CalibrationPatchDto)
  mq3?: Mq3CalibrationPatchDto;
}

export class ThresholdsPatchDto {
  @IsOptional() @IsNumber() suhu_must_min?: number;
  @IsOptional() @IsNumber() suhu_must_max?: number;
  @IsOptional() @IsNumber() suhu_udara_min?: number;
  @IsOptional() @IsNumber() suhu_udara_max?: number;
  @IsOptional() @IsNumber() kelembaban_min?: number;
  @IsOptional() @IsNumber() kelembaban_max?: number;
  @IsOptional() @IsNumber() ph_min?: number;
  @IsOptional() @IsNumber() ph_max?: number;
  @IsOptional() @IsNumber() ethanol_high?: number;
}

export class FallbackPurgePatchDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsInt() @Min(1) interval_s?: number;
  @IsOptional() @IsInt() @Min(1) duration_s?: number;
}

export class ValvePatchDto {
  @IsOptional() @IsIn(['auto', 'manual']) mode?: 'auto' | 'manual';
  @IsOptional() @IsNumber() open_threshold?: number;
  @IsOptional() @IsNumber() close_threshold?: number;
  @IsOptional() @IsInt() open_confirm_samples?: number;
  @IsOptional() @IsInt() close_confirm_samples?: number;
  @IsOptional() @IsInt() max_open_s?: number;
  @IsOptional() @IsInt() min_closed_s?: number;
  @IsOptional() @IsInt() @Max(1440) manual_override_max_min?: number;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => FallbackPurgePatchDto)
  fallback_purge?: FallbackPurgePatchDto;
}

export class UpdateConfigDto {
  @IsOptional() @IsInt() @Min(2) @Max(3600) publish_interval_s?: number;
  @IsOptional() @IsInt() @Min(5) @Max(3600) heartbeat_s?: number;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => HardwarePatchDto)
  hardware?: HardwarePatchDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CalibrationPatchDto)
  calibration?: CalibrationPatchDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ThresholdsPatchDto)
  thresholds?: ThresholdsPatchDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ValvePatchDto)
  valve?: ValvePatchDto;
}
