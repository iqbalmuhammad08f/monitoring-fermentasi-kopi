import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class MqttService {
  private readonly logger = new Logger(MqttService.name);

  // Ingest diimplementasikan di M2.3. Scaffold M2.1 sengaja belum connect
  // agar API bisa dijalankan walau broker belum siap.
  constructor() {
    this.logger.log('Modul MQTT siap (ingest diaktifkan pada M2.3)');
  }
}
