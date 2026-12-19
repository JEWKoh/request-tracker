'use client'

import type { ReactNode } from 'react'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { Button } from '../../../shared/ui/Button'
import type { Request } from '../api/schemas'
import { errorMessage } from '../api/TrackerClient'
import { useRequests } from '../hooks/useRequests'
import { PriorityBadge } from './PriorityBadge'
import { StatusBadge } from './StatusBadge'

// `extra` lets the page add content to each request, such as another feature's status, without this
// feature importing that feature. `onSelect` lets the page react to a selection, such as moving focus,
// so this feature knows nothing about the layout.
export function RequestList({
  extra,
  onSelect,
}: {
  extra?: (request: Request) => ReactNode
  onSelect?: (id: string) => void
}) {
  const { data, error, isPending, isFetching, refetch } = useRequests()
  const selectedRequestId = useUiStore((state) => state.selectedRequestId)
  const selectRequest = useUiStore((state) => state.selectRequest)

  if (isPending) return <p role="status">Loading requests…</p>
  if (error) {
    return (
      <div>
        <p role="alert">{errorMessage(error)}</p>
        <Button variant="secondary" onClick={() => void refetch()} disabled={isFetching}>
          Retry
        </Button>
      </div>
    )
  }
  if (data.requests.length === 0) return <p>No requests yet. Create the first one above.</p>

  return (
    <ul className="request-list">
      {data.requests.map((request) => (
        <li key={request.id}>
          <button
            type="button"
            className="request-item"
            aria-pressed={request.id === selectedRequestId}
            aria-current={request.id === selectedRequestId ? 'true' : undefined}
            onClick={() => {
              selectRequest(request.id)
              onSelect?.(request.id)
            }}
          >
            <span className="request-title">{request.title}</span>
            <PriorityBadge priority={request.priority} />
            <StatusBadge status={request.status} />
            <span>{request.assignee ?? 'Unassigned'}</span>
          </button>
          <div className="request-extra">{extra?.(request)}</div>
        </li>
      ))}
    </ul>
  )
}
