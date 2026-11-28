# Dashboard monitoring fermentasi kopi

Frontend React 19 + Vite 8 + Tailwind 4 + recharts 3. Berdiri sendiri (bukan npm
workspaces): install dan jalankan dari direktori ini.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/ siap disajikan Nginx
npm run lint
```

Dev server mem-proxy `/api` → `http://localhost:3000` dan `/ws` →
`ws://localhost:3000` (lihat `vite.config.ts`), jadi backend harus berjalan dan
frontend memakai base URL relatif — tanpa CORS.

Produksi: `Dockerfile` membangun `dist/` lalu menyajikannya lewat Nginx
(`nginx/default.conf.template`) yang juga mem-proxy `/api` dan `/ws` ke service
`api:3000`, sehingga dashboard dan API berada di satu origin. Template diproses
`envsubst` oleh entrypoint Nginx; `API_UPSTREAM` bisa ditimpa lewat environment.

## Kontrak data

Frontend **tidak** terhubung ke broker MQTT. Semua data lewat backend:

| Kebutuhan | Jalur |
|---|---|
| Data terbaru + status alat | `GET /api/overview` |
| Histori grafik | `GET /api/readings?from&to&interval=raw\|1m\|5m` |
| Live push | WebSocket `/ws` (`reading.created`, `device.status`, `valve.changed`, `config.updated`, `command.updated`) |
| Kontrol katup | `POST /api/valve` |
| Simpan pengaturan | `PUT /api/config` |

Bentuk `ReadingPoint`: `apps/api/src/modules/readings/readings.mapper.ts`
(`sensors` 5 field, `raw`, `valve`, `health`). Nilai `null` tetap `null` dan
digambar sebagai gap.

## Status

M3 LANGKAH 0: lapisan visual sudah disalin (token `index.css`, `ui/Led`,
`ui/Icon`, `Skeletons`, `ConnectionBadge`). Kerangka panel lama disimpan di
`src/legacy/` sebagai referensi dan **tidak** ikut build (`tsconfig.app.json`
mengecualikannya) karena masih memakai kontrak data perangkat lain.

Dashboard fungsional (5 kartu sensor, grafik, panel katup, drawer pengaturan)
dibangun di M3.4 di atas `lib/api.ts` + `lib/realtime.ts`. Lihat
[`docs/TASKS.md`](../../docs/TASKS.md) M3 dan
[`docs/SETUP.md`](../../docs/SETUP.md) §7.
