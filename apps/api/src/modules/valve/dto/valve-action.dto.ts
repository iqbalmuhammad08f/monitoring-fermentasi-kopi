import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

/** Body `POST /api/valve` (PRD §12.5). */
export class ValveActionDto {
  @IsIn(['open', 'close', 'auto'])
  action!: 'open' | 'close' | 'auto';

  /**
   * Opsional; firmware memotong ke `max_open_s`. Tanpa nilai ini firmware
   * memakai `max_open_s` sebagai durasi buka manual.
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3600)
  duration_s?: number;
}
