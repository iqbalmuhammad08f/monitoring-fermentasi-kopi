import { Module } from '@nestjs/common';
import { DocsController } from './docs.controller';

/**
 * Dokumentasi OpenAPI.
 *
 * Modul ini hanya diimpor dari `app.module.ts` saat `NODE_ENV != production`.
 * Jangan menambahkan provider lain di sini: controller-nya murni dari objek
 * statis `openapi.document.ts` dan tidak butuh database, MQTT, atau Prisma.
 */
@Module({
  controllers: [DocsController],
})
export class DocsModule {}
