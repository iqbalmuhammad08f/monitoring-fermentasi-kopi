import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

/**
 * Sesi database dipaksa UTC.
 *
 * `@prisma/adapter-pg` menormalkan kolom `timestamptz` dengan MENGGANTI offset
 * menjadi `+00:00` tanpa menggeser nilainya. Bila zona sesi bukan UTC (container
 * Postgres memakai `Asia/Jakarta`), hasil baca bergeser sebesar offset — 7 jam.
 * Dokumentasi menyebut Postgres sebaiknya dijalankan dengan UTC; kita paksa di
 * level koneksi agar tidak bergantung pada konfigurasi server.
 */
export const UTC_SESSION_OPTIONS = '-c timezone=UTC';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: ConfigService) {
    const connectionString = config.get<string>('DATABASE_URL');
    if (!connectionString) {
      throw new Error('DATABASE_URL tidak diatur. Isi .env root repo (lihat docs/SETUP.md §3).');
    }
    // Prisma 7 memakai driver adapter; pool pg dibuat dari DATABASE_URL.
    super({ adapter: new PrismaPg({ connectionString, options: UTC_SESSION_OPTIONS }) });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
      const [row] = await this.$queryRaw<Array<{ zone: string }>>`SELECT current_setting('TimeZone') AS zone`;
      this.logger.log(`Terhubung ke PostgreSQL (timezone=${row?.zone ?? '?'})`);
    } catch (error) {
      // Jangan gagalkan boot: /api/health harus tetap bisa melaporkan status.
      this.logger.error(`Gagal terhubung ke PostgreSQL: ${(error as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
