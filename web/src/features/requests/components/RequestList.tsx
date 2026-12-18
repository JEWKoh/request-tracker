'use client'

import type { ReactNode } from 'react'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import type { Request } from '../api/schemas'
import { errorMessage } from '../api/TrackerClient'
import { useRequests } from '../hooks/useRequests'
import { PriorityBadge } from './PriorityBadge'
import { StatusBadge } from './StatusBadge'

// `extra` lets the page add content to each request, such as another feature's status, without this
// feature importing that feature.
export function RequestList({ extra }: { extra?: (request: Request) => ReactNode }) {
  const { data, error, isPending } = useRequests()
  const selectedRequestId = useUiStore((state) => state.selectedRequestId)
  const selectRequest = useUiStore((state) => state.selectRequest)

  if (isPending) return <p>Loading requests...</p>
  if (error) return <p role="alert">{errorMessage(error)}</p>
  if (data.requests.length === 0) return <p>No requests yet.</p>

  return (
    <ul className="request-list">
      {data.requests.map((request) => (
        <li key={request.id}>
          <button
            type="button"
            className="request-item"
            aria-pressed={request.id === selectedRequestId}
            onClick={() => selectRequest(request.id)}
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
