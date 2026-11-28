import { Type } from 'class-transformer';
import { IsIn, IsISO8601, IsInt, IsOptional, Max, Min } from 'class-validator';

export const READING_INTERVALS = ['raw', '1m', '5m'] as const;
export type ReadingInterval = (typeof READING_INTERVALS)[number];

export const MAX_RANGE_DAYS = 31;
export const MAX_POINTS = 1500;

export class ReadingsQueryDto {
  /** Awal rentang (ISO-8601 UTC). Default: `to` dikurangi panjang interval. */
  @IsOptional()
  @IsISO8601()
  from?: string;

  /** Akhir rentang (ISO-8601 UTC). Default: sekarang. */
  @IsOptional()
  @IsISO8601()
  to?: string;

  /**
   * `raw` = tiap record, `1m`/`5m` = rata-rata per bucket.
   * Bila kosong, dipilih otomatis: ≤1 jam raw, ≤6 jam 1m, selebihnya 5m.
   */
  @IsOptional()
  @IsIn(READING_INTERVALS)
  interval?: ReadingInterval;

  /** Batas jumlah titik; tidak boleh melebihi MAX_POINTS. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_POINTS)
  limit?: number;
}
