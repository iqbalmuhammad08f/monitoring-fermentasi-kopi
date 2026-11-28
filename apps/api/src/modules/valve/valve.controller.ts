import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ValveService, type ValveCommandResult } from './valve.service';
import { ValveActionDto } from './dto/valve-action.dto';

@Controller('valve')
export class ValveController {
  constructor(private readonly service: ValveService) {}

  /**
   * Kirim perintah manual ke alat (M3.3). Menunggu `command/ack` sampai 10
   * detik; tanpa ACK → 504 `COMMAND_TIMEOUT`.
   *
   * 200 (bukan 201): perintah tidak "membuat resource" — ia mengubah state
   * alat yang sudah ada, dan frontend membaca `status` dari body.
   */
  @Post()
  @HttpCode(200)
  post(@Body() body: ValveActionDto): Promise<ValveCommandResult> {
    return this.service.command(body);
  }
}
