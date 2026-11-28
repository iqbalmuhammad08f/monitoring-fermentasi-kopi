-- CreateEnum
CREATE TYPE "device_status" AS ENUM ('online', 'offline');

-- CreateEnum
CREATE TYPE "config_status" AS ENUM ('pending', 'applied', 'rejected');

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "device_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "firmware_version" TEXT,
    "status" "device_status" NOT NULL DEFAULT 'offline',
    "last_seen_at" TIMESTAMPTZ(3),
    "config" JSONB NOT NULL DEFAULT '{}',
    "config_version" INTEGER NOT NULL DEFAULT 1,
    "config_status" "config_status" NOT NULL DEFAULT 'pending',
    "config_updated_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "readings" (
    "id" BIGSERIAL NOT NULL,
    "device_id" TEXT NOT NULL,
    "msg_id" TEXT NOT NULL,
    "seq" BIGINT,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "buffered" BOOLEAN NOT NULL DEFAULT false,
    "time_synced" BOOLEAN NOT NULL DEFAULT true,
    "suhu_must_c" DOUBLE PRECISION,
    "suhu_udara_c" DOUBLE PRECISION,
    "kelembaban_pct" DOUBLE PRECISION,
    "ph" DOUBLE PRECISION,
    "ethanol_mg_l" DOUBLE PRECISION,
    "ph_v" DOUBLE PRECISION,
    "mq3_v" DOUBLE PRECISION,
    "aux_v0" DOUBLE PRECISION,
    "aux_v1" DOUBLE PRECISION,
    "valve_state" TEXT,
    "valve_mode" TEXT,
    "rssi" INTEGER,
    "uptime_s" INTEGER,
    "free_heap" INTEGER,
    "buffer_pending" INTEGER,

    CONSTRAINT "readings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "devices_device_id_key" ON "devices"("device_id");

-- CreateIndex
CREATE INDEX "readings_device_id_recorded_at_idx" ON "readings"("device_id", "recorded_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "readings_device_id_msg_id_key" ON "readings"("device_id", "msg_id");

-- AddForeignKey
ALTER TABLE "readings" ADD CONSTRAINT "readings_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;
