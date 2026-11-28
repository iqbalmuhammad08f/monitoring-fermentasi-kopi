import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'prisma/config';

// `.env` bisa ada di apps/api (khusus backend) atau di root repo (yang dipakai
// docker-compose dan `npm run start:dev`). Yang pertama ditemukan menang.
loadEnv({ path: ['.env', '../../.env'], quiet: true });

// Prisma 7 memindahkan connection URL dari schema.prisma ke file ini.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts demo',
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
