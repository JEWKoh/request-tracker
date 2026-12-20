'use client'

import { Badge, type BadgeTone } from '../../../shared/ui/Badge'
import type { ServiceState } from '../api/HealthClient'
import { useHealthClients } from '../api/HealthClientsProvider'
import { useServiceHealth } from '../hooks/useServiceHealth'

const TONES: Record<ServiceState, BadgeTone> = { checking: 'neutral', up: 'success', down: 'danger' }

function Service({ name, state }: { name: string; state: ServiceState }) {
  // The colour is decoration. The text always carries the state.
  return (
    <li>
      <Badge tone={TONES[state]}>{`${name}: ${state}`}</Badge>
    </li>
  )
}

// Shows whether each service is up. realtime comes from the live connection, which the page passes in,
// so this feature never imports the realtime feature. It shows nothing in demo mode, where no service runs.
export function StatusBar({ realtime }: { realtime: ServiceState }) {
  const clients = useHealthClients()
  const history = useServiceHealth('history')
  const workflow = useServiceHealth('workflow')
  if (!clients) return null

  return (
    <section aria-label="Service status">
      <ul className="status-bar">
        <Service name="history" state={history} />
        <Service name="realtime" state={realtime} />
        <Service name="workflow" state={workflow} />
      </ul>
    </section>
  )
}
