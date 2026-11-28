/**
 * Seed database untuk demo (PRD §12.7).
 *
 *   npm run seed:demo   — pasang device + config default + 24 jam reading sintetis
 *   npm run seed:reset  — hapus semua reading device lalu seed ulang dari nol
 *
 * Data sintetis ditandai lewat prefix `msg_id` (`fermenter-01:seed:`), sehingga
 * `seed:demo` bisa menolak mencampur data palsu ke database yang sudah berisi
 * data alat nyata. `seed:reset` adalah satu-satunya cara menghapus data.
 *
 * Nilai katup di sini adalah fixture jadwal buka-tutup yang ditulis manual,
 * BUKAN hasil state machine. Backend tidak pernah menghitung keputusan katup
 * (lihat CONVENTIONS §5).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { UTC_SESSION_OPTIONS } from '../src/modules/prisma/prisma.service';
import { PrismaClient, type Prisma } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { createDefaultConfig } from '../src/common/config/default-config';

loadEnv({ path: ['.env', '../../.env'], quiet: true });

const DEVICE_ID = process.env.DEVICE_ID ?? 'fermenter-01';
const DEVICE_NAME = (process.env.DEVICE_NAME ?? 'Fermenter 01').replace(/^"|"$/g, '');
const DEVICE_LOCATION = (process.env.DEVICE_LOCATION ?? 'Lab Fermentasi').replace(/^"|"$/g, '');
const FIRMWARE_VERSION = '1.1.0';

const SAMPLE_INTERVAL_MS = 10_000;
const HOURS = 24;
const TOTAL_SAMPLES = (HOURS * 3600 * 1000) / SAMPLE_INTERVAL_MS; // 8640
const SEED_MSG_PREFIX = `${DEVICE_ID}:seed:`;

// Jendela outage broker (menit ke berapa dari awal) untuk menguji data
// `buffered=true` + urutan replay. Record di dalam jendela tidak masuk tepat
// waktu, lalu dikirim beruntun setelah koneksi pulih.
const OUTAGE = { startMinute: 9 * 60 + 20, durationMinute: 10 };

// Jadwal buka katup sintetis (menit dari awal window, durasi detik).
const VALVE_WINDOWS: Array<{ startMinute: number; durationS: number }> = [
  { startMinute: 2 * 60 + 30, durationS: 120 },
  { startMinute: 7 * 60 + 10, durationS: 95 },
  { startMinute: 7 * 60 + 50, durationS: 120 },
  { startMinute: 13 * 60 + 5, durationS: 60 },
  { startMinute: 18 * 60 + 40, durationS: 120 },
];

function connectionString(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL tidak diatur. Isi .env root repo (lihat docs/SETUP.md §3).');
  }
  return url;
}

/** Noise deterministik supaya seed bisa diulang dengan hasil sama. */
function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

interface SyntheticSample {
  recordedAt: Date;
  receivedAt: Date;
  buffered: boolean;
  values: {
    suhuMustC: number | null;
    suhuUdaraC: number | null;
    kelembabanPct: number | null;
    ph: number | null;
    ethanolMgL: number | null;
    phV: number | null;
    mq3V: number | null;
    auxV0: number | null;
    auxV1: number | null;
    valveState: string;
    valveMode: string;
    rssi: number;
    uptimeS: number;
    freeHeap: number;
    bufferPending: number;
  };
}

function buildSamples(startMs: number): SyntheticSample[] {
  const samples: SyntheticSample[] = [];
  const outageStart = startMs + OUTAGE.startMinute * 60_000;
  const outageEnd = outageStart + OUTAGE.durationMinute * 60_000;
  let replayed = 0;

  for (let i = 0; i < TOTAL_SAMPLES; i += 1) {
    const recordedMs = startMs + i * SAMPLE_INTERVAL_MS;
    const recordedAt = new Date(recordedMs);
    const minutes = (recordedMs - startMs) / 60_000;
    const dayPhase = (minutes / (HOURS * 60)) * Math.PI * 2; // 1 siklus/hari
    const r1 = pseudoRandom(i + 1);
    const r2 = pseudoRandom(i + 501);
    const r3 = pseudoRandom(i + 1001);

    // Kurva fermentasi: suhu naik pelan, pH turun, alkohol naik dengan 2 puncak.
    const suhuMust = 25.2 + 2.2 * Math.sin(dayPhase - 1.2) + (r1 - 0.5) * 0.25;
    const suhuUdara = 26.4 + 1.4 * Math.sin(dayPhase - 0.9) + (r2 - 0.5) * 0.3;
    const kelembaban = 80 + 6 * Math.sin(dayPhase + 0.6) + (r3 - 0.5) * 1.6;
    const ph = 4.72 - 0.35 * (minutes / (HOURS * 60)) + 0.05 * Math.sin(dayPhase * 3);
    const ethanol =
      0.34 +
      0.55 * Math.exp(-((minutes - 450) ** 2) / (2 * 70 ** 2)) +
      0.85 * Math.exp(-((minutes - 780) ** 2) / (2 * 45 ** 2)) +
      0.6 * Math.exp(-((minutes - 1130) ** 2) / (2 * 50 ** 2));

    // Jendela sensor DHT22 terputus 12 menit (demo null → gap di grafik).
    const dhtDown = minutes >= 15 * 60 + 5 && minutes < 15 * 60 + 17;
    // Probe pH dicabut 6 menit.
    const phDown = minutes >= 4 * 60 + 40 && minutes < 4 * 60 + 46;

    const inOutage = recordedMs >= outageStart && recordedMs < outageEnd;
    const receivedAt = inOutage
      ? new Date(outageEnd + 200 * replayed++)
      : new Date(recordedMs + 400 + Math.round(r1 * 300));

    const inValveWindow = VALVE_WINDOWS.some((w) => {
      const windowStart = startMs + w.startMinute * 60_000;
      return recordedMs >= windowStart && recordedMs < windowStart + w.durationS * 1000;
    });

    samples.push({
      recordedAt,
      receivedAt,
      buffered: inOutage,
      values: {
        suhuMustC: round(suhuMust),
        suhuUdaraC: dhtDown ? null : round(suhuUdara),
        kelembabanPct: dhtDown ? null : round(kelembaban, 1),
        ph: phDown ? null : round(ph),
        ethanolMgL: round(ethanol),
        phV: phDown ? null : round(3.04 - (ph - 4.01) * 0.1789, 4),
        mq3V: round(0.259 + (ethanol - 0.34) * 0.42, 4),
        auxV0: round(0.5 + r2 * 0.05, 3),
        auxV1: round(0.6 + r3 * 0.05, 3),
        valveState: inValveWindow ? 'open' : 'closed',
        valveMode: 'auto',
        rssi: -62 - Math.round(r1 * 18),
        uptimeS: Math.round((recordedMs - startMs) / 1000) + 144,
        freeHeap: 163_000 + Math.round(r3 * 3_000),
        bufferPending: inOutage ? replayed : 0,
      },
    });
  }

  return samples;
}

function toRow(sample: SyntheticSample, index: number): Prisma.ReadingCreateManyInput {
  const { values } = sample;
  return {
    deviceId: DEVICE_ID,
    msgId: `${SEED_MSG_PREFIX}${String(index).padStart(6, '0')}`,
    seq: BigInt(index + 1),
    recordedAt: sample.recordedAt,
    receivedAt: sample.receivedAt,
    buffered: sample.buffered,
    timeSynced: true,
    suhuMustC: values.suhuMustC,
    suhuUdaraC: values.suhuUdaraC,
    kelembabanPct: values.kelembabanPct,
    ph: values.ph,
    ethanolMgL: values.ethanolMgL,
    phV: values.phV,
    mq3V: values.mq3V,
    auxV0: values.auxV0,
    auxV1: values.auxV1,
    valveState: values.valveState,
    valveMode: values.valveMode,
    rssi: values.rssi,
    uptimeS: values.uptimeS,
    freeHeap: values.freeHeap,
    bufferPending: values.bufferPending,
  };
}

async function ensureDevice(prisma: PrismaClient): Promise<void> {
  const config = createDefaultConfig(1);
  await prisma.device.upsert({
    where: { deviceId: DEVICE_ID },
    create: {
      deviceId: DEVICE_ID,
      name: DEVICE_NAME,
      location: DEVICE_LOCATION,
      firmwareVersion: FIRMWARE_VERSION,
      status: 'offline',
      lastSeenAt: null,
      config: config as unknown as Prisma.InputJsonValue,
      configVersion: config.version,
      configStatus: 'applied',
      configUpdatedAt: new Date(),
    },
    update: {
      name: DEVICE_NAME,
      location: DEVICE_LOCATION,
    },
  });
}

async function insertSamples(prisma: PrismaClient): Promise<number> {
  const end = Math.floor(Date.now() / SAMPLE_INTERVAL_MS) * SAMPLE_INTERVAL_MS;
  const startMs = end - HOURS * 3600 * 1000;
  const rows = buildSamples(startMs).map(toRow);

  const CHUNK = 1000;
  for (let offset = 0; offset < rows.length; offset += CHUNK) {
    await prisma.reading.createMany({ data: rows.slice(offset, offset + CHUNK), skipDuplicates: true });
  }

  const latest = rows[rows.length - 1];
  await prisma.device.update({
    where: { deviceId: DEVICE_ID },
    data: {
      status: 'online',
      lastSeenAt: latest.receivedAt,
      firmwareVersion: FIRMWARE_VERSION,
    },
  });

  return rows.length;
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? 'demo';
  if (mode !== 'demo' && mode !== 'reset') {
    throw new Error(`Mode tidak dikenal: ${mode}. Pakai "demo" atau "reset".`);
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: connectionString(), options: UTC_SESSION_OPTIONS }),
  });
  const startedAt = Date.now();

  try {
    await ensureDevice(prisma);

    if (mode === 'reset') {
      const deleted = await prisma.reading.deleteMany({ where: { deviceId: DEVICE_ID } });
      const inserted = await insertSamples(prisma);
      console.log(`[seed:reset] ${deleted.count} reading lama dihapus, ${inserted} reading sintetis dimasukkan.`);
    } else {
      const seeded = await prisma.reading.count({ where: { deviceId: DEVICE_ID, msgId: { startsWith: SEED_MSG_PREFIX } } });
      const real = await prisma.reading.count({
        where: { deviceId: DEVICE_ID, msgId: { not: { startsWith: SEED_MSG_PREFIX } } },
      });

      if (real > 0) {
        console.log(
          `[seed:demo] Dilewati: sudah ada ${real} reading data nyata untuk ${DEVICE_ID}. ` +
            'Pakai `npm run seed:reset` bila memang ingin mengganti dengan data demo.',
        );
      } else if (seeded > 0) {
        console.log(`[seed:demo] Data demo sudah ada (${seeded} reading), tidak ada yang ditambahkan.`);
      } else {
        const inserted = await insertSamples(prisma);
        console.log(`[seed:demo] ${inserted} reading sintetis (24 jam @10 s) dimasukkan untuk ${DEVICE_ID}.`);
      }
    }

    const total = await prisma.reading.count({ where: { deviceId: DEVICE_ID } });
    console.log(`[seed] Total reading ${DEVICE_ID}: ${total}. Selesai dalam ${((Date.now() - startedAt) / 1000).toFixed(2)} s.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('[seed] Gagal:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
