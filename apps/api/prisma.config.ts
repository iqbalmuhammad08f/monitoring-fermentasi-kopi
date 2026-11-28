import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Prisma 7 memindahkan connection URL dari schema.prisma ke file ini.
// DATABASE_URL dibaca dari environment (lihat apps/api/.env atau .env root).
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
