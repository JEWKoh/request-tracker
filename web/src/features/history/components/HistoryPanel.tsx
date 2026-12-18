'use client'

import { errorMessage } from '../../requests'
import { useEvents } from '../hooks/useEvents'
import { formatChanges } from '../lib/formatChanges'

const VERBS = {
  'request.created': 'created',
  'request.updated': 'updated',
  'request.undone': 'undid a change',
} as const

// All user text is rendered as React text, never as HTML.
export function HistoryPanel({ requestId }: { requestId: string }) {
  const { data, error, isPending } = useEvents(requestId)

  return (
    <section aria-labelledby="history-heading">
      <h2 id="history-heading">History</h2>
      {isPending ? (
        <p>Loading history...</p>
      ) : error ? (
        <p role="alert">{errorMessage(error)}</p>
      ) : (
        <ol className="history-list">
          {data.map((event) => (
            <li key={event.id}>
              <p>
                <strong>{event.actor}</strong> {VERBS[event.type]}{' '}
                <time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time>
              </p>
              <p>{formatChanges(event.changes)}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
