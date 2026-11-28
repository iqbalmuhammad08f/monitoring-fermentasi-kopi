import { io, type Socket } from 'socket.io-client'
import type {
  CommandUpdatedEvent,
  ConfigUpdatedEvent,
  DeviceStatusEvent,
  ReadingPoint,
  ValveChangedEvent,
} from '../types/api'

/**
 * Klien realtime WebSocket `/ws` (PRD §12.6).
 *
 * Memakai `socket.io-client` — bukan parser WebSocket manual. Engine.IO
 * memisahkan paket dalam satu payload polling dengan karakter 0x1e, bukan
 * newline; parser manual mudah kehilangan event (pelajaran dari
 * `tools/verify-m3-realtime.py`).
 *
 * PENTING: `path` gateway adalah `/ws` (bukan default `/socket.io`). Argumen
 * pertama `io()` adalah ORIGIN, bukan path — menulis `io('/ws')` justru membuat
 * namespace `/ws` di path default dan koneksi tidak pernah tersambung.
 *
 * Fallback: setelah 3 percobaan reconnect gagal, klien berhenti mencoba dan
 * memberi tahu dashboard untuk polling `/api/overview` tiap 10 detik.
 */

export type RealtimeState = 'connecting' | 'live' | 'polling' | 'offline'

export interface RealtimeHandlers {
  onReading: (reading: ReadingPoint) => void
  onDeviceStatus: (event: DeviceStatusEvent) => void
  onValveChanged: (event: ValveChangedEvent) => void
  onConfigUpdated: (event: ConfigUpdatedEvent) => void
  onCommandUpdated: (event: CommandUpdatedEvent) => void
  onStateChange: (state: RealtimeState) => void
}

const MAX_RECONNECT_ATTEMPTS = 3

/**
 * `VITE_WS_URL` boleh berupa path (`/ws`, default) atau URL penuh
 * (`ws://host:3000/ws`) untuk pengembangan lintas origin.
 */
function resolveSocketOptions(): { url: string | undefined; path: string } {
  const configured = import.meta.env.VITE_WS_URL || '/ws'
  if (/^wss?:\/\//i.test(configured) || /^https?:\/\//i.test(configured)) {
    const parsed = new URL(configured)
    return { url: parsed.origin, path: parsed.pathname.replace(/\/$/, '') || '/ws' }
  }
  const path = configured.startsWith('/') ? configured : `/${configured}`
  return { url: undefined, path: path.replace(/\/$/, '') || '/ws' }
}

export interface RealtimeClient {
  subscribe(deviceId: string): void
  close(): void
}

export function createRealtimeClient(handlers: RealtimeHandlers): RealtimeClient {
  const { url, path } = resolveSocketOptions()
  let socket: Socket | null = null
  let deviceId: string | null = null
  let failures = 0
  let closed = false

  const setState = (state: RealtimeState): void => {
    if (!closed) handlers.onStateChange(state)
  }

  const connect = (): void => {
    if (closed) return
    setState('connecting')

    socket = io(url, {
      // Path gateway NestJS. Tanpa ini klien menembak /socket.io/ dan gagal.
      path,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: MAX_RECONNECT_ATTEMPTS,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 8000,
    })

    socket.on('connect', () => {
      failures = 0
      setState('live')
      if (deviceId) socket?.emit('subscribe', { device_id: deviceId })
    })

    socket.on('connect_error', () => {
      failures += 1
      if (failures >= MAX_RECONNECT_ATTEMPTS) {
        // Berhenti mencoba: biarkan dashboard polling agar data tidak basi.
        setState('polling')
        socket?.close()
        socket = null
      }
    })

    socket.on('disconnect', () => {
      // Reconnect otomatis ditangani socket.io; status sementara.
      if (socket?.active) setState('connecting')
      else setState('polling')
    })

    socket.on('reading.created', handlers.onReading)
    socket.on('device.status', handlers.onDeviceStatus)
    socket.on('valve.changed', handlers.onValveChanged)
    socket.on('config.updated', handlers.onConfigUpdated)
    socket.on('command.updated', handlers.onCommandUpdated)
  }

  connect()

  return {
    subscribe(id: string): void {
      deviceId = id
      if (socket?.connected) socket.emit('subscribe', { device_id: id })
    },
    close(): void {
      closed = true
      socket?.close()
      socket = null
    },
  }
}
