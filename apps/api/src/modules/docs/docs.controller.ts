import { Controller, Get, Header } from '@nestjs/common';
import { renderDocsHtml } from './docs.html';
import { OPENAPI_DOCUMENT } from './openapi.document';

/**
 * Dokumentasi REST (M4.4).
 *
 * Hanya didaftarkan bila `NODE_ENV != production` (lihat `app.module.ts`),
 * sehingga di VPS kedua route ini benar-benar 404 — bukan sekadar disembunyikan
 * di UI. Tidak ada autentikasi tambahan di sini karena origin produksi sudah
 * dilindungi Basic Auth Caddy.
 */
@Controller('docs')
export class DocsController {
  /** Halaman HTML statis yang dirender dari objek spec. */
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  html(): string {
    return renderDocsHtml(OPENAPI_DOCUMENT);
  }

  /** Spesifikasi mentah (OpenAPI 3.1) untuk alat bantu/koleksi request. */
  @Get('json')
  @Header('Content-Type', 'application/json; charset=utf-8')
  json(): typeof OPENAPI_DOCUMENT {
    return OPENAPI_DOCUMENT;
  }
}
