import { Controller, Get } from '@nestjs/common';
import { ReadingsQueryService, type OverviewResponse } from './readings-query.service';

@Controller('overview')
export class OverviewController {
  constructor(private readonly service: ReadingsQueryService) {}

  @Get()
  overview(): Promise<OverviewResponse> {
    return this.service.overview();
  }
}
