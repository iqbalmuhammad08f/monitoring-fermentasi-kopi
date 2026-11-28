import type { DeviceState } from '../types/telemetry'
import { Led } from './ui/Led'

const STATE_LABEL: Record<DeviceState, string> = {
  IDLE: 'IDLE',
  EXHAUST: 'EXHAUST',
  STABILIZING: 'STABIL',
  ACQUIRING: 'ACQ',
}

/** Chip status kotak presisi: LED mikro + teks mono uppercase. */
export function StateBadge({ state }: { state: DeviceState }) {
  return (
    <span className="chip text-dim">
      <Led color="copper" />
      {STATE_LABEL[state]}
    </span>
  )
}
