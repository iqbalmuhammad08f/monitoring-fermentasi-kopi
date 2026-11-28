import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { createRealtimeClient, type RealtimeClient, type RealtimeState } from '../lib/realtime'
import type {
  ConfigPatch,
  ConfigStatus,
  ConfigUpdatedEvent,
  DeviceConfig,
  DeviceSummary,
  ReadingInterval,
  ReadingPoint,
  ReadingsResponse,
  SaveConfigResult,
  ValveAction,
  ValveChangedEvent,
  ValveCommandResult,
} from '../types/api'

export type RangeKey = '1h' | '6h' | '24h'

/** Rentang → interval backend (PRD §11.3): 1j raw, 6j 1m, 24j 5m. */
export const RANGE_TO_INTERVAL: Record<RangeKey, ReadingInterval> = {
  '1h': 'raw',
  '6h': '1m',
  '24h': '5m',
}

export const RANGE_SECONDS: Record<RangeKey, number> = {
  '1h': 3600,
  '6h': 6 * 3600,
  '24h': 24 * 3600,
}

/** Interval polling saat WebSocket gagal (PRD §12.6). */
const POLL_MS = 10_000
/** Batas titik yang disimpan di memori sebelum dipangkas. */
const MAX_LIVE_POINTS = 4000

export interface ConfigFeedback {
  status: ConfigStatus
  message: string
  reason: string | null
  /** Detail per-field dari backend (`{field, issue}`) saat validasi gagal. */
  details?: { field: string; issue: string }[]
}

export interface DashboardState {
  loading: boolean
  error: string | null
  device: DeviceSummary | null
  config: DeviceConfig | null
  configVersion: number | null
  configStatus: ConfigStatus | null
  configUpdatedAt: string | null
  /** Titik histori untuk rentang terpilih, urut naik berdasarkan waktu. */
  history: ReadingPoint[]
  /** Titik terbaru (dari oversevew atau WS), untuk kartu & panel katup. */
  latest: ReadingPoint | null
  coarsened: boolean
  /** Event `valve.changed` terakhir — alasan transisi, bukan tebakan dari telemetry. */
  lastValveChange: ValveChangedEvent | null
  interval: ReadingInterval
  realtimeState: RealtimeState
  range: RangeKey
  valvePending: boolean
  configPending: boolean
  message: string | null
  configFeedback: ConfigFeedback | null
  setRange: (range: RangeKey) => void
  refresh: () => Promise<void>
  refreshHistory: () => Promise<void>
  sendValve: (action: ValveAction, durationS?: number) => Promise<ValveCommandResult>
  saveConfig: (patch: ConfigPatch) => Promise<SaveConfigResult>
  dismissMessage: () => void
}

export function useDashboard(): DashboardState {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [device, setDevice] = useState<DeviceSummary | null>(null)
  const [config, setConfig] = useState<DeviceConfig | null>(null)
  const [configVersion, setConfigVersion] = useState<number | null>(null)
  const [configStatus, setConfigStatus] = useState<ConfigStatus | null>(null)
  const [configUpdatedAt, setConfigUpdatedAt] = useState<string | null>(null)
  const [history, setHistory] = useState<ReadingPoint[]>([])
  const [latest, setLatest] = useState<ReadingPoint | null>(null)
  const [coarsened, setCoarsened] = useState(false)
  const [lastValveChange, setLastValveChange] = useState<ValveChangedEvent | null>(null)
  const [interval, setInterval] = useState<ReadingInterval>('raw')
  const [realtimeState, setRealtimeState] = useState<RealtimeState>('connecting')
  const [range, setRangeState] = useState<RangeKey>('1h')
  const [valvePending, setValvePending] = useState(false)
  const [configPending, setConfigPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [configFeedback, setConfigFeedback] = useState<ConfigFeedback | null>(null)

  const realtimeRef = useRef<RealtimeClient | null>(null)
  const rangeRef = useRef<RangeKey>(range)
  const deviceIdRef = useRef<string | null>(null)
  /**
   * Status final terakhir yang pernah diterima per versi config.
   *
   * ACK alat bisa tiba lewat WebSocket SEBELUM respons `PUT /api/config`
   * selesai. Respons itu membawa `status: "pending"` (kondisi saat disimpan),
   * jadi tanpa penjaga ini status "applied" dari ACK tertimpa kembali menjadi
   * "pending" dan drawer terus menampilkan "Menunggu ACK alat…" selamanya.
   */
  const ackRef = useRef<{ version: number; status: ConfigStatus } | null>(null)

  // Sinkronkan rentang aktif ke ref agar callback WebSocket (dibuat sekali)
  // membaca nilai terbaru tanpa perlu dibuat ulang setiap ganti rentang.
  useEffect(() => {
    rangeRef.current = range
  }, [range])

  // ------------------------------------------------------------ history
  const loadHistory = useCallback(async (which: RangeKey): Promise<void> => {
    const to = new Date()
    const from = new Date(to.getTime() - RANGE_SECONDS[which] * 1000)
    try {
      const response: ReadingsResponse = await api.readings({
        from: from.toISOString(),
        to: to.toISOString(),
        interval: RANGE_TO_INTERVAL[which],
      })
      setHistory(response.data)
      setCoarsened(response.coarsened)
      setInterval(response.interval)
      const last = response.data.at(-1)
      if (last) setLatest((current) => newest(current, last))
    } catch (err) {
      // Belum ada device/telemetry (404 NOT_FOUND) bukan gangguan: dashboard
      // menampilkan keadaan "menunggu sampel pertama", bukan banner merah.
      if (err instanceof ApiError && err.code === 'NOT_FOUND') {
        setHistory([])
        return
      }
      setError(err instanceof ApiError ? err.message : 'Gagal memuat histori')
    }
  }, [])

  // ----------------------------------------------------------- overview
  const loadOverview = useCallback(async (): Promise<void> => {
    try {
      const response = await api.overview()
      setDevice(response.device)
      setConfig(response.config.values)
      setConfigVersion(response.config.version)
      setConfigStatus(response.config.status)
      setConfigUpdatedAt(response.config.updated_at)
      if (response.reading) setLatest((current) => newest(current, response.reading!))
      if (!deviceIdRef.current) {
        deviceIdRef.current = response.device.device_id
        realtimeRef.current?.subscribe(response.device.device_id)
      }
      setError(null)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'NOT_FOUND') {
        // Device baru dibuat otomatis saat telemetry pertama tiba; sebelum itu
        // memang belum ada yang bisa ditampilkan.
        setError(null)
        return
      }
      setError(err instanceof ApiError ? err.message : 'Gagal memuat status alat')
    }
  }, [])

  const refresh = useCallback(async (): Promise<void> => {
    await Promise.all([loadOverview(), loadHistory(rangeRef.current)])
  }, [loadOverview, loadHistory])

  const refreshHistory = useCallback(
    () => loadHistory(rangeRef.current),
    [loadHistory],
  )

  // -------------------------------------------------------------- boot
  useEffect(() => {
    let cancelled = false
    void (async () => {
      await Promise.all([loadOverview(), loadHistory('1h')])
      if (!cancelled) setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [loadOverview, loadHistory])

  // ---------------------------------------------------------- realtime
  useEffect(() => {
    const client = createRealtimeClient({
      onReading: (reading) => {
        setLatest((current) => newest(current, reading))
        appendToHistory(reading)
      },
      onDeviceStatus: (event) => {
        setDevice((current) =>
          current && current.device_id === event.device_id
            ? {
                ...current,
                status: event.status,
                last_seen_at: event.last_seen_at,
                online: event.status === 'online' && !!event.last_seen_at &&
                  Date.now() - Date.parse(event.last_seen_at) <= 30_000,
              }
            : current,
        )
      },
      onValveChanged: (event: ValveChangedEvent) => {
        if (event.device_id === (deviceIdRef.current ?? event.device_id)) {
          setLastValveChange(event)
        }
        // Status katup final datang lewat telemetry berikutnya; cukup muat
        // ulang overview agar badge mode/posisi tidak menunggu 10 detik.
        void loadOverview()
      },
      onConfigUpdated: (event: ConfigUpdatedEvent) => {
        // Catat status final agar respons HTTP yang lebih lambat tidak menimpanya.
        if (event.status !== 'pending') {
          ackRef.current = { version: event.version, status: event.status }
        }
        setConfigStatus(event.status)
        setConfigVersion(event.version)
        if (event.status !== 'pending') {
          setConfigFeedback({
            status: event.status,
            message:
              event.status === 'applied'
                ? `Config v${event.version} diterapkan alat.`
                : `Config v${event.version} ditolak alat.`,
            reason: event.reason ?? null,
          })
          setConfigPending(false)
        }
      },
      onCommandUpdated: () => {
        void loadOverview()
      },
      onStateChange: setRealtimeState,
    })
    realtimeRef.current = client
    if (deviceIdRef.current) client.subscribe(deviceIdRef.current)

    return () => {
      client.close()
      realtimeRef.current = null
    }
  }, [loadOverview])

  function appendToHistory(reading: ReadingPoint): void {
    setHistory((current) => {
      if (current.length > 0) {
        const last = current[current.length - 1]
        if (last.recorded_at === reading.recorded_at) return current
        // Hanya tambahkan bila masih di dalam rentang aktif; histori rentang
        // lain dimuat ulang saat pengguna berganti rentang.
        if (Date.parse(reading.recorded_at) < Date.now() - RANGE_SECONDS[rangeRef.current] * 1000) {
          return current
        }
      }
      const next = [...current, reading]
      return next.length > MAX_LIVE_POINTS ? next.slice(next.length - MAX_LIVE_POINTS) : next
    })
  }

  // ------------------------------------------------ polling fallback
  useEffect(() => {
    if (realtimeState !== 'polling') return
    const timer = window.setInterval(() => {
      void loadOverview()
    }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [realtimeState, loadOverview])

  // ------------------------------------------------------------ range
  const setRange = useCallback(
    (next: RangeKey) => {
      setRangeState(next)
      void loadHistory(next)
    },
    [loadHistory],
  )

  // ----------------------------------------------------------- actions
  const sendValve = useCallback(
    async (action: ValveAction, durationS?: number): Promise<ValveCommandResult> => {
      setValvePending(true)
      setMessage('Menunggu konfirmasi alat…')
      try {
        const result = await api.sendValve(action, durationS)
        setMessage(
          action === 'auto'
            ? 'Alat mengonfirmasi: mode kembali AUTO.'
            : `Alat mengonfirmasi: katup ${result.valve_state === 'open' ? 'terbuka' : 'tertutup'}.`,
        )
        await loadOverview()
        return result
      } catch (err) {
        setMessage(err instanceof ApiError ? err.message : 'Perintah gagal dikirim')
        throw err
      } finally {
        setValvePending(false)
      }
    },
    [loadOverview],
  )

  const saveConfig = useCallback(
    async (patch: ConfigPatch): Promise<SaveConfigResult> => {
      setConfigPending(true)
      setConfigFeedback({ status: 'pending', message: 'Menunggu konfirmasi alat…', reason: null })
      try {
        const result = await api.saveConfig(patch)
        setConfig(result.config)
        setConfigUpdatedAt(result.updated_at)

        // ACK yang datang lebih cepat (lewat WS) menang atas respons HTTP.
        const acked = ackRef.current
        const ackedThisVersion = acked !== null && acked.version >= result.version
        const status = ackedThisVersion ? acked.status : result.status

        setConfigVersion(result.version)
        setConfigStatus(status)

        if (status === 'applied') {
          setConfigFeedback({
            status: 'applied',
            message: `Config v${result.version} diterapkan alat.`,
            reason: null,
          })
          setConfigPending(false)
        } else if (status === 'rejected') {
          setConfigFeedback({
            status: 'rejected',
            message: `Config v${result.version} ditolak alat.`,
            reason: null,
          })
          setConfigPending(false)
        } else {
          setConfigFeedback({
            status: 'pending',
            message: `Config v${result.version} terkirim. Menunggu ACK alat.`,
            reason: null,
          })
          setConfigPending(true)
        }
        return result
      } catch (err) {
        const apiError = err instanceof ApiError ? err : null
        setConfigPending(false)
        setConfigFeedback({
          status: 'rejected',
          message: apiError?.code === 'VALIDATION_ERROR' ? 'Config ditolak sebelum dikirim.' : 'Config tidak tersimpan.',
          reason: apiError?.message ?? null,
          details: apiError?.details ?? [],
        })
        throw err
      }
    },
    [],
  )

  const dismissMessage = useCallback(() => setMessage(null), [])

  const value = useMemo<DashboardState>(
    () => ({
      loading,
      error,
      device,
      config,
      configVersion,
      configStatus,
      configUpdatedAt,
      history,
      latest,
      coarsened,
      lastValveChange,
      interval,
      realtimeState,
      range,
      valvePending,
      configPending,
      message,
      configFeedback,
      setRange,
      refresh,
      refreshHistory,
      sendValve,
      saveConfig,
      dismissMessage,
    }),
    [
      loading, error, device, config, configVersion, configStatus, configUpdatedAt,
      history, latest, coarsened, lastValveChange, interval, realtimeState, range, valvePending,
      configPending, message, configFeedback, setRange, refresh, refreshHistory,
      sendValve, saveConfig, dismissMessage,
    ],
  )

  return value
}

/** Pilih titik dengan `recorded_at` terbaru; replay tidak boleh memundurkan UI. */
function newest(current: ReadingPoint | null, candidate: ReadingPoint): ReadingPoint {
  if (!current) return candidate
  return Date.parse(candidate.recorded_at) >= Date.parse(current.recorded_at) ? candidate : current
}
