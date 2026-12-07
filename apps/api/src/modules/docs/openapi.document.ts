/**
 * Dokumen OpenAPI 3.1 untuk REST API monitoring fermentasi kopi.
 *
 * Ditulis TANGAN dan sengaja statis:
 *   - kontrak ini sudah stabil sejak M3 dan dipakai bersama frontend,
 *     firmware, dan skrip verifikasi, sehingga beku-lebih-awal lebih berguna
 *     daripada mengejar anotasi dekorator di setiap DTO;
 *   - satu-satunya respons yang bertipe `unknown` di kode (`config.values`,
 *     `config`) dipetakan ke schema `DeviceConfig` di sini.
 *
 * Sumber kebenaran tetap kode di `src/modules/*`. Bila route berubah tanpa
 * file ini diperbarui, `npm run openapi:check` akan gagal.
 *
 * Konvensi yang wajib dijaga saat mengubah dokumen:
 *   - path memakai prefix global `/api` (lihat `main.ts`);
 *   - `null` berarti "tidak terbaca/belum ada", BUKAN 0;
 *   - waktu ISO-8601 UTC, kecuali `calibrated_at` yang berupa epoch detik;
 *   - contoh payload memakai angka generik, bukan nilai unit laboratorium.
 */
import type { OpenApiDocument } from './openapi-types';

/**
 * Contoh config generik untuk `example` payload. Nilainya sengaja dibuat
 * umum (bukan angka unit laboratorium) agar dokumen netral bila dibagikan.
 */
const CONFIG_EXAMPLE = {
  schema: 1,
  version: 7,
  publish_interval_s: 10,
  heartbeat_s: 30,
  hardware: {
    ads1115_vdd: 5,
    ads1115_gain: 'TWOTHIRDS',
    i2c_level_shifter: true,
    ph_divider_ratio: 1,
    mq3_divider_ratio: 1,
  },
  calibration: {
    ph: { v1: 2.5, ph1: 7, v2: 2.68, ph2: 6, calibrated_at: 1767225600 },
    mq3: { r0_kohm: 25, rl_kohm: 10, vcc: 5, a: 0.4, b: -1.43, calibrated_at: 1767225600, status: 'estimated_air_clean' },
  },
  thresholds: {
    suhu_must_min: 24,
    suhu_must_max: 30,
    suhu_udara_min: 18,
    suhu_udara_max: 32,
    kelembaban_min: 60,
    kelembaban_max: 90,
    ph_min: 3.9,
    ph_max: 5.4,
    ethanol_high: 2,
  },
  valve: {
    mode: 'auto',
    open_threshold: 1,
    close_threshold: 0.6,
    open_confirm_samples: 3,
    close_confirm_samples: 3,
    max_open_s: 120,
    min_closed_s: 60,
    manual_override_max_min: 60,
    fallback_purge: { enabled: true, interval_s: 600, duration_s: 30 },
  },
};

/** Respons error yang bentuknya selalu sama (CONVENTIONS §4). */
function errorResponse(description: string, example: { code: string; message: string; details?: unknown[] }) {
  return {
    description,
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ErrorBody' },
        example: { error: { code: example.code, message: example.message, details: example.details ?? [] } },
      },
    },
  };
}

export const OPENAPI_DOCUMENT: OpenApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Monitoring Fermentasi Kopi — REST API',
    version: '1.0.0',
    description: [
      'API baca/tulis untuk dashboard monitoring fermentasi kopi.',
      '',
      'Alur data: alat ESP32 → broker MQTT (`kopi/v1/{device_id}/telemetry`) →',
      'PostgreSQL → endpoint REST di bawah ini. Dashboard juga menerima update',
      'near real-time lewat WebSocket `/ws` (tidak didokumentasikan di sini).',
      '',
      'Ketentuan umum:',
      '- Tanpa autentikasi. Di produksi seluruh origin dilindungi Basic Auth oleh Caddy.',
      '- Waktu memakai ISO-8601 UTC; klien mengonversi ke zona lokal.',
      '- `null` berarti sensor tidak terbaca / data belum ada, **bukan** 0.',
      '- Error selalu berbentuk `{ "error": { "code", "message", "details" } }`.',
      '- `GET /api/readings`: maksimum 31 hari dan 1.500 titik per request.',
      '- `POST /api/valve`: minimum 2 detik antar perintah (429 bila terlalu cepat).',
      '',
      'Dokumentasi ini hanya tersedia di mode non-produksi (`NODE_ENV != production`).',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'Origin yang sama dengan dashboard (Nginx/Vite mem-proxy /api)' }],
  tags: [
    { name: 'Sistem', description: 'Kesehatan API, database, dan koneksi MQTT.' },
    { name: 'Data', description: 'Ringkasan terkini dan histori pembacaan sensor.' },
    { name: 'Config', description: 'Baca dan ubah config alat (dikirim ke alat lewat MQTT).' },
    { name: 'Kontrol', description: 'Perintah manual ke katup/kipas gas buang.' },
    { name: 'Error', description: 'Skema error bersama (komponen `ErrorBody`) — dipakai semua endpoint.' },
  ],
  paths: {
    '/api/health': {
      get: {
        tags: ['Sistem'],
        operationId: 'getHealth',
        summary: 'Health check',
        description:
          'Selalu mengembalikan HTTP 200 selama proses API hidup. `status` menjadi `degraded` bila database tidak dapat dijangkau; `mqtt.state` melaporkan koneksi ke broker.',
        responses: {
          '200': {
            description: 'Status API, database, MQTT, dan metrik ingest (in-memory, hilang saat restart).',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/HealthResponse' },
                example: {
                  status: 'ok',
                  uptime_s: 3600,
                  database: 'up',
                  mqtt: {
                    state: 'connected',
                    topics: [
                      'kopi/v1/+/telemetry',
                      'kopi/v1/+/event',
                      'kopi/v1/+/status',
                      'kopi/v1/+/config/ack',
                      'kopi/v1/+/command/ack',
                    ],
                  },
                  ingest: {
                    telemetry_received: 1200,
                    telemetry_stored: 1198,
                    telemetry_duplicate: 2,
                    invalid_payload: 0,
                    status_received: 4,
                    event_received: 12,
                    last_message_at: '2026-01-01T00:00:00.000Z',
                    last_error: null,
                  },
                  timestamp: '2026-01-01T01:00:00.000Z',
                },
              },
            },
          },
        },
      },
    },

    '/api/overview': {
      get: {
        tags: ['Data'],
        operationId: 'getOverview',
        summary: 'Ringkasan alat + pembacaan terbaru + config',
        description:
          'Satu request untuk seluruh tampilan atas dashboard. `device.online` bernilai true bila status alat `online` **dan** `last_seen_at` ≤ 30 detik lalu. Device dibuat otomatis saat telemetry pertama diterima, jadi 404 sebelum alat pernah mengirim data.',
        responses: {
          '200': {
            description: 'Alat, pembacaan terbaru, dan ringkasan config.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/OverviewResponse' },
                example: {
                  device: {
                    device_id: 'fermenter-01',
                    name: 'Fermenter 01',
                    location: 'Lab Fermentasi',
                    firmware_version: '1.2.2',
                    status: 'online',
                    last_seen_at: '2026-01-01T00:59:55.000Z',
                    stale_for_s: 5,
                    online: true,
                  },
                  reading: {
                    recorded_at: '2026-01-01T00:59:50.000Z',
                    received_at: '2026-01-01T00:59:51.200Z',
                    msg_id: 'fermenter-01:abc123:000042',
                    buffered: false,
                    time_synced: true,
                    seq: 42,
                    samples: 1,
                    sensors: {
                      suhu_must_c: 26.4,
                      suhu_udara_c: 27.1,
                      kelembaban_pct: 81.5,
                      ph: 4.62,
                      ethanol_mg_l: 0.74,
                    },
                    raw: { ph_v: 2.83, mq3_v: 0.42, aux_v0: null, aux_v1: null },
                    valve: { state: 'closed', mode: 'auto' },
                    health: { rssi: -62, uptime_s: 86400, free_heap: 114500, buffer_pending: 0 },
                  },
                  config: {
                    version: 7,
                    status: 'applied',
                    updated_at: '2026-01-01T00:30:00.000Z',
                    values: CONFIG_EXAMPLE,
                  },
                  server_time: '2026-01-01T01:00:00.000Z',
                },
              },
            },
          },
          '404': errorResponse('Belum ada device terdaftar (alat belum pernah mengirim telemetry).', {
            code: 'NOT_FOUND',
            message: 'Belum ada device terdaftar. Data device dibuat otomatis saat telemetry pertama diterima.',
          }),
          '503': errorResponse('Database tidak dapat dijangkau.', {
            code: 'INTERNAL_ERROR',
            message: 'Database tidak dapat dijangkau. Periksa container postgres dan DATABASE_URL.',
          }),
        },
      },
    },

    '/api/readings': {
      get: {
        tags: ['Data'],
        operationId: 'getReadings',
        summary: 'Histori pembacaan dengan downsampling',
        description:
          'Mengembalikan deret waktu untuk grafik. Tanpa `interval`, resolusi dipilih dari panjang rentang: ≤1 jam `raw`, ≤6 jam `1m`, selebihnya `5m`. Bila jumlah bucket melebihi `limit`, bucket diperbesar otomatis dan `coarsened` bernilai true (bukan error). Nilai sensor `null` di dalam bucket tetap `null` sehingga grafik menggambar gap.',
        parameters: [
          {
            name: 'from',
            in: 'query',
            description: 'Awal rentang, ISO-8601 UTC. Default: `to` dikurangi panjang default interval.',
            schema: { type: 'string', format: 'date-time' },
            example: '2026-01-01T00:00:00Z',
          },
          {
            name: 'to',
            in: 'query',
            description: 'Akhir rentang, ISO-8601 UTC. Default: sekarang.',
            schema: { type: 'string', format: 'date-time' },
            example: '2026-01-01T01:00:00Z',
          },
          {
            name: 'interval',
            in: 'query',
            description: 'Resolusi data. Kosongkan untuk memilih otomatis dari panjang rentang.',
            schema: { type: 'string', enum: ['raw', '1m', '5m'] },
            example: '5m',
          },
          {
            name: 'limit',
            in: 'query',
            description: 'Jumlah titik maksimum, 1–1500. Default 1500.',
            schema: { type: 'integer', minimum: 1, maximum: 1500, default: 1500 },
            example: 1500,
          },
        ],
        responses: {
          '200': {
            description: 'Deret waktu. `msg_id` bernilai null untuk titik hasil agregasi bucket.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ReadingsResponse' },
                example: {
                  device_id: 'fermenter-01',
                  from: '2026-01-01T00:00:00.000Z',
                  to: '2026-01-01T01:00:00.000Z',
                  interval: 'raw',
                  bucket_seconds: 0,
                  downsampled: false,
                  coarsened: false,
                  count: 2,
                  data: [
                    {
                      recorded_at: '2026-01-01T00:00:00.000Z',
                      received_at: '2026-01-01T00:00:01.100Z',
                      msg_id: 'fermenter-01:abc123:000040',
                      buffered: false,
                      time_synced: true,
                      seq: 40,
                      samples: 1,
                      sensors: {
                        suhu_must_c: 26.3,
                        suhu_udara_c: 27.0,
                        kelembaban_pct: 81.8,
                        ph: 4.61,
                        ethanol_mg_l: 0.71,
                      },
                      raw: { ph_v: 2.82, mq3_v: 0.41, aux_v0: null, aux_v1: null },
                      valve: { state: 'closed', mode: 'auto' },
                      health: { rssi: -61, uptime_s: 86390, free_heap: 114520, buffer_pending: 0 },
                    },
                    {
                      recorded_at: '2026-01-01T00:00:10.000Z',
                      received_at: '2026-01-01T00:00:11.150Z',
                      msg_id: 'fermenter-01:abc123:000041',
                      buffered: false,
                      time_synced: true,
                      seq: 41,
                      samples: 1,
                      sensors: {
                        suhu_must_c: 26.4,
                        suhu_udara_c: 27.1,
                        kelembaban_pct: 81.5,
                        ph: 4.62,
                        ethanol_mg_l: 0.74,
                      },
                      raw: { ph_v: 2.83, mq3_v: 0.42, aux_v0: null, aux_v1: null },
                      valve: { state: 'closed', mode: 'auto' },
                      health: { rssi: -62, uptime_s: 86400, free_heap: 114500, buffer_pending: 0 },
                    },
                  ],
                },
              },
            },
          },
          '400': errorResponse(
            'Parameter tidak valid (rentang terbalik, >31 hari, interval asing, limit terlalu besar).',
            {
              code: 'VALIDATION_ERROR',
              // Validasi DTO (class-validator) mengembalikan pesan 'Validasi gagal'
              // dengan details per field; error rentang dari service memakai pesan bebas.
              message: 'Validasi gagal',
              details: [{ field: 'interval', issue: 'must be one of the following values: raw, 1m, 5m' }],
            },
          ),
          '404': errorResponse('Belum ada device terdaftar.', {
            code: 'NOT_FOUND',
            message: 'Belum ada device terdaftar. Data device dibuat otomatis saat telemetry pertama diterima.',
          }),
          '503': errorResponse('Database tidak dapat dijangkau.', {
            code: 'INTERNAL_ERROR',
            message: 'Database tidak dapat dijangkau. Periksa container postgres dan DATABASE_URL.',
          }),
        },
      },
    },

    '/api/config': {
      get: {
        tags: ['Config'],
        operationId: 'getConfig',
        summary: 'Config aktif alat',
        description:
          'Mengembalikan config penuh yang terakhir disimpan. `status` menjadi `applied`/`rejected` hanya setelah alat mengirim ACK yang cocok versinya; selama menunggu nilainya `pending`.',
        responses: {
          '200': {
            description: 'Config penuh + status ACK terakhir.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ConfigResponse' },
                example: {
                  device_id: 'fermenter-01',
                  version: 7,
                  status: 'applied',
                  updated_at: '2026-01-01T00:30:00.000Z',
                  config: CONFIG_EXAMPLE,
                },
              },
            },
          },
          '404': errorResponse('Belum ada device terdaftar.', {
            code: 'NOT_FOUND',
            message: 'Belum ada device terdaftar. Data device dibuat otomatis saat telemetry pertama diterima.',
          }),
          '503': errorResponse('Database tidak dapat dijangkau.', {
            code: 'INTERNAL_ERROR',
            message: 'Database tidak dapat dijangkau. Periksa container postgres dan DATABASE_URL.',
          }),
        },
      },
      put: {
        tags: ['Config'],
        operationId: 'updateConfig',
        summary: 'Simpan config parsial + kirim ke alat',
        description: [
          'Body bersifat **parsial**: hanya blok/field yang dikirim yang menimpa nilai lama, mengikuti semantik merge firmware. `schema` dan `version` diabaikan klien — backend selalu menaikkan `version`.',
          '',
          '`null` dipertahankan sebagai nilai, bukan dianggap "jangan ubah". Contoh penting: `calibration.mq3.r0_kohm = null` berarti otomasi alkohol **dinonaktifkan** (fallback purge tetap jalan).',
          '',
          'Backend memvalidasi dengan aturan cermin firmware sebelum menyentuh database, sehingga alat tidak pernah menerima config yang pasti ditolak. Bila valid, config disimpan, `version` dinaikkan, status menjadi `pending`, dan pesan **retained** dipublikasikan ke `kopi/v1/{device_id}/config` (tetap menunggu bila alat offline).',
          '',
          'Respons 200 tidak berarti alat sudah menerima: tunggu status `applied` lewat `GET /api/config` atau event WebSocket `config.updated`.',
        ].join('\n'),
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ConfigPatch' },
              examples: {
                ambangKatup: {
                  summary: 'Ubah ambang katup saja',
                  value: { valve: { open_threshold: 1.0, close_threshold: 0.6 } },
                },
                kalibrasiPh: {
                  summary: 'Kalibrasi pH dua titik',
                  value: {
                    calibration: {
                      ph: { v1: 2.5, ph1: 7.0, v2: 2.68, ph2: 6.0, calibrated_at: 1767225600 },
                    },
                  },
                },
                nonaktifkanAlkohol: {
                  summary: 'Nonaktifkan otomasi alkohol (R0 null)',
                  value: { calibration: { mq3: { r0_kohm: null } } },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Config tersimpan dan dipublikasikan (status `pending` sampai ACK alat).',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/SaveConfigResult' },
                example: {
                  device_id: 'fermenter-01',
                  version: 8,
                  status: 'pending',
                  updated_at: '2026-01-01T01:05:00.000Z',
                  config: CONFIG_EXAMPLE,
                  published: true,
                },
              },
            },
          },
          '400': errorResponse('Config ditolak validasi (cermin aturan firmware).', {
            code: 'VALIDATION_ERROR',
            message: 'Validasi config gagal',
            details: [{ field: 'valve.open_threshold', issue: 'harus > close_threshold' }],
          }),
          '404': errorResponse('Belum ada device terdaftar.', {
            code: 'NOT_FOUND',
            message: 'Belum ada device terdaftar. Data device dibuat otomatis saat telemetry pertama diterima.',
          }),
          '503': errorResponse('Database tidak dapat dijangkau.', {
            code: 'INTERNAL_ERROR',
            message: 'Database tidak dapat dijangkau. Periksa container postgres dan DATABASE_URL.',
          }),
        },
      },
    },

    '/api/valve': {
      post: {
        tags: ['Kontrol'],
        operationId: 'postValve',
        summary: 'Kirim perintah manual ke katup',
        description: [
          'Mengirim perintah `valve_open` / `valve_close` / `valve_auto` ke alat dan **menunggu ACK sampai 10 detik**. Tanpa ACK, request gagal dengan 504 `COMMAND_TIMEOUT`.',
          '',
          'Alat harus online; bila offline, perintah ditolak 409 `DEVICE_OFFLINE` tanpa dipublikasikan. Firmware memotong `duration_s` ke `max_open_s`.',
          '',
          'Mengembalikan **200**, bukan 201: perintah tidak membuat resource baru, melainkan mengubah state alat yang sudah ada. Rate limit 1 perintah per 2 detik.',
        ].join('\n'),
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                required: ['action'],
                properties: {
                  action: { type: 'string', enum: ['open', 'close', 'auto'] },
                  duration_s: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 3600,
                    description: 'Durasi buka manual (detik). Firmware memotong ke `max_open_s`.',
                  },
                },
              },
              examples: {
                buka: { summary: 'Buka 20 detik', value: { action: 'open', duration_s: 20 } },
                auto: { summary: 'Kembali ke mode otomatis', value: { action: 'auto' } },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Alat mengonfirmasi perintah (`status: applied`).',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ValveCommandResult' },
                example: {
                  command_id: '5d0f3f0a-6c7b-4f2e-9f4a-2a1c8c9e0b11',
                  device_id: 'fermenter-01',
                  action: 'open',
                  type: 'valve_open',
                  status: 'applied',
                  valve_state: 'open',
                  issued_at: '2026-01-01T01:10:00.000Z',
                  resolved_at: '2026-01-01T01:10:00.650Z',
                },
              },
            },
          },
          '400': errorResponse('Body tidak valid (action asing / duration di luar rentang).', {
            code: 'VALIDATION_ERROR',
            message: 'Validasi gagal',
            details: [{ field: 'action', issue: 'must be one of the following values: open, close, auto' }],
          }),
          '409': errorResponse('Alat sedang offline.', {
            code: 'DEVICE_OFFLINE',
            message: 'Alat fermenter-01 sedang offline. Perintah tidak dikirim.',
          }),
          '429': errorResponse('Perintah dikirim terlalu cepat (jeda minimum 2 detik).', {
            code: 'RATE_LIMITED',
            message: 'Terlalu cepat. Tunggu 2 detik sebelum mengirim perintah lagi.',
            details: [{ field: 'action', issue: 'minimum 2 detik antar perintah' }],
          }),
          '503': errorResponse('Database tidak dapat dijangkau.', {
            code: 'INTERNAL_ERROR',
            message: 'Database tidak dapat dijangkau. Periksa container postgres dan DATABASE_URL.',
          }),
          '504': errorResponse('Alat tidak mengonfirmasi dalam 10 detik.', {
            code: 'COMMAND_TIMEOUT',
            message: 'Perintah tidak dikonfirmasi alat dalam 10 detik.',
            details: [{ field: 'command_id', issue: '5d0f3f0a-6c7b-4f2e-9f4a-2a1c8c9e0b11' }],
          }),
        },
      },
    },
  },
  components: {
    schemas: {
      ErrorBody: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message', 'details'],
            properties: {
              code: {
                type: 'string',
                enum: [
                  'VALIDATION_ERROR',
                  'NOT_FOUND',
                  'CONFLICT',
                  'DEVICE_OFFLINE',
                  'COMMAND_TIMEOUT',
                  'RATE_LIMITED',
                  'INTERNAL_ERROR',
                ],
              },
              message: { type: 'string' },
              details: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['field', 'issue'],
                  properties: {
                    field: { type: 'string' },
                    issue: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },

      HealthResponse: {
        type: 'object',
        required: ['status', 'uptime_s', 'database', 'mqtt', 'ingest', 'timestamp'],
        properties: {
          status: { type: 'string', enum: ['ok', 'degraded'], description: '`degraded` bila database down.' },
          uptime_s: { type: 'integer', description: 'Uptime proses API (detik).' },
          database: { type: 'string', enum: ['up', 'down'] },
          mqtt: {
            type: 'object',
            properties: {
              state: { type: 'string', enum: ['connecting', 'connected', 'disconnected', 'disabled'] },
              topics: { type: 'array', items: { type: 'string' } },
            },
          },
          ingest: { $ref: '#/components/schemas/IngestMetrics' },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },

      IngestMetrics: {
        type: 'object',
        description: 'Penghitung in-memory sejak proses berjalan; nol kembali setelah restart.',
        properties: {
          telemetry_received: { type: 'integer' },
          telemetry_stored: { type: 'integer' },
          telemetry_duplicate: { type: 'integer' },
          invalid_payload: { type: 'integer' },
          status_received: { type: 'integer' },
          event_received: { type: 'integer' },
          last_message_at: { type: ['string', 'null'], format: 'date-time' },
          last_error: { type: ['string', 'null'] },
        },
      },

      ReadingPoint: {
        type: 'object',
        description:
          'Satu titik pembacaan. Nilai sensor `null` berarti tidak terbaca / belum terkalibrasi, bukan nol.',
        required: ['recorded_at', 'received_at', 'msg_id', 'samples', 'sensors', 'raw', 'valve', 'health'],
        properties: {
          recorded_at: { type: 'string', format: 'date-time', description: 'Waktu di alat (setelah NTP).' },
          received_at: { type: ['string', 'null'], format: 'date-time', description: 'Waktu server menerima.' },
          msg_id: {
            type: ['string', 'null'],
            description: 'ID unik pesan alat untuk dedupe. Null pada titik hasil agregasi bucket.',
          },
          buffered: { type: ['boolean', 'null'], description: 'True bila record dikirim ulang dari buffer offline.' },
          time_synced: { type: ['boolean', 'null'], description: 'False bila jam alat belum sinkron NTP.' },
          seq: { type: ['integer', 'null'], description: 'Nomor urut record di firmware (bisa melompat setelah reboot).' },
          samples: { type: 'integer', minimum: 1, description: 'Jumlah sampel mentah dalam titik ini; >1 untuk bucket.' },
          sensors: {
            type: 'object',
            required: ['suhu_must_c', 'suhu_udara_c', 'kelembaban_pct', 'ph', 'ethanol_mg_l'],
            properties: {
              suhu_must_c: { type: ['number', 'null'], description: 'Suhu massa kopi (°C), sensor DS18B20.' },
              suhu_udara_c: { type: ['number', 'null'], description: 'Suhu udara (°C), sensor DHT22.' },
              kelembaban_pct: { type: ['number', 'null'], description: 'Kelembapan relatif (%), sensor DHT22.' },
              ph: { type: ['number', 'null'], description: 'pH hasil kalibrasi; null bila belum terkalibrasi.' },
              ethanol_mg_l: {
                type: ['number', 'null'],
                description: 'Estimasi alkohol (mg/L) dari MQ-3. Estimasi, tidak selektif. Null bila R0 kosong / tegangan tidak valid.',
              },
            },
          },
          raw: {
            type: 'object',
            required: ['ph_v', 'mq3_v', 'aux_v0', 'aux_v1'],
            properties: {
              ph_v: { type: ['number', 'null'], description: 'Tegangan mentah kanal pH (V).' },
              mq3_v: { type: ['number', 'null'], description: 'Tegangan mentah kanal MQ-3 (V). Nilai negatif menandakan offset GND, bukan kesalahan RL.' },
              aux_v0: { type: ['number', 'null'], description: 'Kanal analog bantu 0 (diagnostik).' },
              aux_v1: { type: ['number', 'null'], description: 'Kanal analog bantu 1 (diagnostik).' },
            },
          },
          valve: {
            type: 'object',
            properties: {
              state: { type: ['string', 'null'], enum: ['open', 'closed', null] },
              mode: { type: ['string', 'null'], enum: ['auto', 'manual', null] },
            },
          },
          health: {
            type: 'object',
            properties: {
              rssi: { type: ['integer', 'null'], description: 'Kekuatan sinyal WiFi (dBm).' },
              uptime_s: { type: ['integer', 'null'] },
              free_heap: { type: ['integer', 'null'], description: 'Free heap ESP32 (byte).' },
              buffer_pending: { type: ['integer', 'null'], description: 'Jumlah record yang masih menunggu dikirim.' },
            },
          },
        },
      },

      ReadingsResponse: {
        type: 'object',
        required: ['device_id', 'from', 'to', 'interval', 'bucket_seconds', 'downsampled', 'coarsened', 'count', 'data'],
        properties: {
          device_id: { type: 'string' },
          from: { type: 'string', format: 'date-time' },
          to: { type: 'string', format: 'date-time' },
          interval: { type: 'string', enum: ['raw', '1m', '5m'] },
          bucket_seconds: { type: 'integer', description: '0 untuk `raw`.' },
          downsampled: { type: 'boolean', description: 'True bila data diagregasi per bucket.' },
          coarsened: { type: 'boolean', description: 'True bila bucket diperbesar agar ≤ limit.' },
          count: { type: 'integer' },
          data: { type: 'array', items: { $ref: '#/components/schemas/ReadingPoint' } },
        },
      },

      DeviceSummary: {
        type: 'object',
        required: ['device_id', 'name', 'location', 'status', 'online'],
        properties: {
          device_id: { type: 'string' },
          name: { type: 'string' },
          location: { type: 'string' },
          firmware_version: { type: ['string', 'null'] },
          status: { type: 'string', enum: ['online', 'offline'], description: 'Status terakhir yang dilaporkan (LWT/retained).' },
          last_seen_at: { type: ['string', 'null'], format: 'date-time' },
          stale_for_s: { type: ['integer', 'null'], description: 'Selisih detik sejak data terakhir.' },
          online: { type: 'boolean', description: 'Status online DAN data ≤ 30 detik.' },
        },
      },

      OverviewResponse: {
        type: 'object',
        required: ['device', 'reading', 'config', 'server_time'],
        properties: {
          device: { $ref: '#/components/schemas/DeviceSummary' },
          reading: { oneOf: [{ $ref: '#/components/schemas/ReadingPoint' }, { type: 'null' }] },
          config: {
            type: 'object',
            required: ['version', 'status', 'values'],
            properties: {
              version: { type: 'integer' },
              status: { type: 'string', enum: ['pending', 'applied', 'rejected'] },
              updated_at: { type: ['string', 'null'], format: 'date-time' },
              values: { $ref: '#/components/schemas/DeviceConfig' },
            },
          },
          server_time: { type: 'string', format: 'date-time' },
        },
      },

      ConfigResponse: {
        type: 'object',
        required: ['device_id', 'version', 'status', 'config'],
        properties: {
          device_id: { type: 'string' },
          version: { type: 'integer' },
          status: { type: 'string', enum: ['pending', 'applied', 'rejected'] },
          updated_at: { type: ['string', 'null'], format: 'date-time' },
          config: { $ref: '#/components/schemas/DeviceConfig' },
        },
      },

      SaveConfigResult: {
        allOf: [
          { $ref: '#/components/schemas/ConfigResponse' },
          {
            type: 'object',
            required: ['published'],
            properties: {
              published: {
                type: 'boolean',
                description: 'True bila pesan config berhasil dipublikasikan ke broker (retained, tetap menunggu alat).',
              },
            },
          },
        ],
      },

      ValveCommandResult: {
        type: 'object',
        required: ['command_id', 'device_id', 'action', 'type', 'status', 'issued_at'],
        properties: {
          command_id: { type: 'string', format: 'uuid' },
          device_id: { type: 'string' },
          action: { type: 'string', enum: ['open', 'close', 'auto'] },
          type: { type: 'string', enum: ['valve_open', 'valve_close', 'valve_auto'] },
          status: { type: 'string', enum: ['applied'] },
          valve_state: { type: ['string', 'null'], enum: ['open', 'closed', null] },
          issued_at: { type: 'string', format: 'date-time' },
          resolved_at: { type: ['string', 'null'], format: 'date-time' },
        },
      },

      DeviceConfig: {
        type: 'object',
        description:
          'Config penuh yang disimpan backend dan dikirim ke alat. `calibrated_at` memakai epoch detik (bukan ISO-8601).',
        required: ['schema', 'version', 'publish_interval_s', 'heartbeat_s', 'hardware', 'calibration', 'thresholds', 'valve'],
        properties: {
          schema: { type: 'integer' },
          version: { type: 'integer' },
          publish_interval_s: { type: 'integer', minimum: 2, maximum: 3600 },
          heartbeat_s: { type: 'integer', minimum: 5, maximum: 3600 },
          hardware: {
            type: 'object',
            properties: {
              ads1115_vdd: { type: 'number' },
              ads1115_gain: { type: 'string', examples: ['TWOTHIRDS'] },
              i2c_level_shifter: { type: 'boolean' },
              ph_divider_ratio: { type: 'number' },
              mq3_divider_ratio: { type: 'number' },
            },
          },
          calibration: {
            type: 'object',
            properties: {
              ph: {
                type: 'object',
                properties: {
                  v1: { type: ['number', 'null'], description: 'Tegangan titik 1 (V).' },
                  ph1: { type: ['number', 'null'], description: 'pH titik 1.' },
                  v2: { type: ['number', 'null'] },
                  ph2: { type: ['number', 'null'] },
                  calibrated_at: { type: ['integer', 'null'], description: 'Epoch detik UTC.' },
                },
              },
              mq3: {
                type: 'object',
                properties: {
                  r0_kohm: {
                    type: ['number', 'null'],
                    description: 'R0 (kΩ) di udara bersih. `null` = otomasi alkohol NONAKTIF.',
                  },
                  rl_kohm: { type: 'number', description: 'Resistor beban modul MQ-3 (kΩ).' },
                  vcc: { type: 'number' },
                  a: { type: 'number' },
                  b: { type: 'number' },
                  calibrated_at: { type: ['integer', 'null'], description: 'Epoch detik UTC.' },
                  status: { type: 'string', examples: ['estimated_air_clean', 'measured'] },
                },
              },
            },
          },
          thresholds: {
            type: 'object',
            description: 'Ambang sorotan kartu dashboard. Tidak menggerakkan katup.',
            properties: {
              suhu_must_min: { type: 'number' },
              suhu_must_max: { type: 'number' },
              suhu_udara_min: { type: 'number' },
              suhu_udara_max: { type: 'number' },
              kelembaban_min: { type: 'number' },
              kelembaban_max: { type: 'number' },
              ph_min: { type: 'number' },
              ph_max: { type: 'number' },
              ethanol_high: { type: 'number' },
            },
          },
          valve: {
            type: 'object',
            properties: {
              mode: { type: 'string', enum: ['auto', 'manual'] },
              open_threshold: { type: 'number', description: 'Ambang buka (mg/L), harus > close_threshold.' },
              close_threshold: { type: 'number' },
              open_confirm_samples: { type: 'integer' },
              close_confirm_samples: { type: 'integer' },
              max_open_s: { type: 'integer' },
              min_closed_s: { type: 'integer' },
              manual_override_max_min: { type: 'integer', minimum: 1, maximum: 1440 },
              fallback_purge: {
                type: 'object',
                properties: {
                  enabled: { type: 'boolean' },
                  interval_s: { type: 'integer' },
                  duration_s: { type: 'integer', description: 'Tidak boleh melebihi max_open_s.' },
                },
              },
            },
          },
        },
      },

      ConfigPatch: {
        type: 'object',
        description:
          'Patch parsial untuk `PUT /api/config`. Field yang tidak dikirim tidak berubah; `null` adalah nilai yang sah. `schema`/`version` diabaikan.',
        additionalProperties: false,
        properties: {
          publish_interval_s: { type: 'integer', minimum: 2, maximum: 3600 },
          heartbeat_s: { type: 'integer', minimum: 5, maximum: 3600 },
          hardware: {
            type: 'object',
            properties: {
              ads1115_vdd: { type: 'number' },
              ads1115_gain: { type: 'string' },
              i2c_level_shifter: { type: 'boolean' },
              ph_divider_ratio: { type: 'number' },
              mq3_divider_ratio: { type: 'number' },
            },
          },
          calibration: {
            type: 'object',
            properties: {
              ph: {
                type: 'object',
                properties: {
                  v1: { type: ['number', 'null'] },
                  ph1: { type: ['number', 'null'] },
                  v2: { type: ['number', 'null'] },
                  ph2: { type: ['number', 'null'] },
                  calibrated_at: { type: ['integer', 'null'] },
                },
              },
              mq3: {
                type: 'object',
                properties: {
                  r0_kohm: { type: ['number', 'null'], description: '`null` menonaktifkan otomasi alkohol.' },
                  rl_kohm: { type: 'number' },
                  vcc: { type: 'number' },
                  a: { type: 'number' },
                  b: { type: 'number' },
                  calibrated_at: { type: ['integer', 'null'] },
                  status: { type: 'string' },
                },
              },
            },
          },
          thresholds: {
            type: 'object',
            properties: {
              suhu_must_min: { type: 'number' },
              suhu_must_max: { type: 'number' },
              suhu_udara_min: { type: 'number' },
              suhu_udara_max: { type: 'number' },
              kelembaban_min: { type: 'number' },
              kelembaban_max: { type: 'number' },
              ph_min: { type: 'number' },
              ph_max: { type: 'number' },
              ethanol_high: { type: 'number' },
            },
          },
          valve: {
            type: 'object',
            properties: {
              mode: { type: 'string', enum: ['auto', 'manual'] },
              open_threshold: { type: 'number' },
              close_threshold: { type: 'number' },
              open_confirm_samples: { type: 'integer' },
              close_confirm_samples: { type: 'integer' },
              max_open_s: { type: 'integer' },
              min_closed_s: { type: 'integer' },
              manual_override_max_min: { type: 'integer', minimum: 1, maximum: 1440 },
              fallback_purge: {
                type: 'object',
                properties: {
                  enabled: { type: 'boolean' },
                  interval_s: { type: 'integer', minimum: 1 },
                  duration_s: { type: 'integer', minimum: 1 },
                },
              },
            },
          },
        },
      },
    },
  },
};
