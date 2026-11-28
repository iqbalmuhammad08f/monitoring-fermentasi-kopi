import { Global, Module } from '@nestjs/common';
import { DomainEventsService } from './domain-events.service';

/** Global agar modul mqtt, config, dan valve berbagi satu bus tanpa impor silang. */
@Global()
@Module({
  providers: [DomainEventsService],
  exports: [DomainEventsService],
})
export class EventsModule {}
