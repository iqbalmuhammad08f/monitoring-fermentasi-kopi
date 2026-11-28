import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: ConfigService) {
    const connectionString = config.get<string>('DATABASE_URL');
    if (!connectionString) {
      throw new Error('DATABASE_URL tidak diatur. Isi .env root repo (lihat docs/SETUP.md §3).');
    }
    // Prisma 7 memakai driver adapter; pool pg dibuat dari DATABASE_URL.
    super({ adapter: new PrismaPg({ connectionString }) });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
      this.logger.log('Terhubung ke PostgreSQL');
    } catch (error) {
      // Jangan gagalkan boot: /api/health harus tetap bisa melaporkan status.
      this.logger.error(`Gagal terhubung ke PostgreSQL: ${(error as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
