import { Body, Controller, Get, Put } from '@nestjs/common';
import { DeviceConfigService, type ConfigResponse, type SaveConfigResult } from './device-config.service';
import { UpdateConfigDto } from './dto/update-config.dto';

@Controller('config')
export class ConfigController {
  constructor(private readonly service: DeviceConfigService) {}

  @Get()
  get(): Promise<ConfigResponse> {
    return this.service.getConfig();
  }

  /**
   * Simpan config + publish ke alat (M3.2).
   * 200 dengan `status: "pending"` — final hanya setelah `config/ack` alat.
   */
  @Put()
  put(@Body() body: UpdateConfigDto): Promise<SaveConfigResult> {
    return this.service.saveConfig(body);
  }
}
