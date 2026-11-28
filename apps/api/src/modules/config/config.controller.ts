import { Controller, Get } from '@nestjs/common';
import { DeviceConfigService, type ConfigResponse } from './device-config.service';

@Controller('config')
export class ConfigController {
  constructor(private readonly service: DeviceConfigService) {}

  @Get()
  get(): Promise<ConfigResponse> {
    return this.service.getConfig();
  }
}
