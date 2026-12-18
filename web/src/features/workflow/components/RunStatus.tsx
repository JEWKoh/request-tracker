'use client'

import { Badge, type BadgeTone } from '../../../shared/ui/Badge'
import type { Run } from '../api/schemas'
import { useRunForRequest } from '../hooks/useRunForRequest'

const tones: Record<Run['status'], BadgeTone> = {
  pending: 'neutral',
  running: 'info',
  succeeded: 'success',
  failed: 'danger',
}

// The run status is text, so it never depends on the colour.
export function RunStatus({ requestId }: { requestId: string }) {
  const run = useRunForRequest(requestId)
  if (!run) return null
  return <Badge tone={tones[run.status]}>{`Automation: ${run.status}`}</Badge>
}
