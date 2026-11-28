import type {
  ApiErrorBody,
  ConfigPatch,
  ConfigResponse,
  OverviewResponse,
  ReadingsResponse,
  ReadingInterval,
  SaveConfigResult,
  ValveAction,
  ValveCommandResult,
} from '../types/api'

/**
 * Klien REST backend.
 *
 * Base URL SELALU relatif (`/api`): dev proxy Vite dan Nginx produksi
 * mem-proxy ke backend, sehingga tidak ada CORS dan tidak ada origin yang
 * di-hardcode. Frontend tidak pernah bicara langsung ke MQTT (CONVENTIONS §10).
 */

const BASE = import.meta.env.VITE_API_BASE_URL || '/api'

/** Error HTTP dengan kode backend, dipetakan ke pesan Indonesia. */
export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly details: { field: string; issue: string }[]

  constructor(
    code: string,
    message: string,
    status: number,
    details: { field: string; issue: string }[] = [],
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.details = details
  }
}

/**
 * Pesan Indonesia untuk kode backend. Pesan dari server tetap dipakai bila
 * sudah manusiawi; pesan ini menutup kasus jaringan/timeout yang tidak punya
 * body, dan memberi tindakan yang bisa dilakukan pengguna.
 */
const MESSAGE_BY_CODE: Record<string, string> = {
  VALIDATION_ERROR: 'Data yang dikirim tidak valid.',
  NOT_FOUND: 'Data tidak ditemukan.',
  CONFLICT: 'Perintah tidak dapat dijalankan.',
  DEVICE_OFFLINE: 'Alat sedang offline. Perintah tidak dikirim.',
  COMMAND_TIMEOUT: 'Perintah tidak dikonfirmasi alat. Status katup tidak berubah.',
  RATE_LIMITED: 'Terlalu cepat. Tunggu sebentar sebelum mencoba lagi.',
  INTERNAL_ERROR: 'Terjadi kesalahan di server.',
  NETWORK_ERROR: 'Tidak dapat menghubungi server. Periksa koneksi.',
}

export function messageForCode(code: string): string {
  return MESSAGE_BY_CODE[code] ?? 'Terjadi kesalahan.'
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 45_000): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(BASE + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      signal: controller.signal,
    })

    const raw = await response.text()
    const body: unknown = raw ? safeJson(raw) : null

    if (!response.ok) {
      const parsed = body as ApiErrorBody | null
      const code = parsed?.error?.code ?? 'INTERNAL_ERROR'
      // Pesan server dipakai bila ada DAN bukan pesan generik framework.
      const serverMessage = parsed?.error?.message
      const message =
        serverMessage && serverMessage.length > 3 && serverMessage !== 'Validasi gagal'
          ? serverMessage
          : messageForCode(code)
      throw new ApiError(code, message, response.status, parsed?.error?.details ?? [])
    }

    return body as T
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError('NETWORK_ERROR', 'Server tidak merespons. Coba lagi.', 0)
    }
    throw new ApiError('NETWORK_ERROR', messageForCode('NETWORK_ERROR'), 0)
  } finally {
    clearTimeout(timer)
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export interface ReadingsQuery {
  from: string
  to: string
  interval: ReadingInterval
}

export const api = {
  overview(): Promise<OverviewResponse> {
    return request<OverviewResponse>('/overview', undefined, 10_000)
  },

  readings(query: ReadingsQuery): Promise<ReadingsResponse> {
    const params = new URLSearchParams({
      from: query.from,
      to: query.to,
      interval: query.interval,
    })
    return request<ReadingsResponse>(`/readings?${params.toString()}`, undefined, 20_000)
  },

  getConfig(): Promise<ConfigResponse> {
    return request<ConfigResponse>('/config')
  },

  /**
   * Simpan config. Request menunggu hingga ACK alat (backend menahan sampai
   * `config/ack`), jadi timeout lebih panjang daripada default.
   */
  saveConfig(patch: ConfigPatch): Promise<SaveConfigResult> {
    return request<SaveConfigResult>(
      '/config',
      { method: 'PUT', body: JSON.stringify(patch) },
      60_000,
    )
  },

  /** Kirim perintah katup. Backend menunggu ACK ≤10 detik, lalu 504. */
  sendValve(action: ValveAction, durationS?: number): Promise<ValveCommandResult> {
    const body = durationS === undefined ? { action } : { action, duration_s: durationS }
    return request<ValveCommandResult>(
      '/valve',
      { method: 'POST', body: JSON.stringify(body) },
      20_000,
    )
  },
}
