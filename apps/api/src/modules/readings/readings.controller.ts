import { Controller, Get, Query } from '@nestjs/common';
import { ReadingsQueryDto } from './dto/readings-query.dto';
import { ReadingsQueryService } from './readings-query.service';
import type { ReadingsResponse } from './readings.mapper';

@Controller('readings')
export class ReadingsController {
  constructor(private readonly service: ReadingsQueryService) {}

  @Get()
  list(@Query() query: ReadingsQueryDto): Promise<ReadingsResponse> {
    return this.service.readings(query);
  }
}
