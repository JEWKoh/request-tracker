'use client'

import { Button } from '../../../shared/ui/Button'
import { errorMessage, useDraftClient } from '../../requests'
import { useCreateDraft } from '../hooks/useCreateDraft'
import { useEvents } from '../hooks/useEvents'
import { eventLabel } from '../lib/eventLabel'
import { formatChanges } from '../lib/formatChanges'

const VERBS = {
  'request.created': 'created',
  'request.updated': 'updated',
  'request.undone': 'undid a change',
} as const

// All user text is rendered as React text, never as HTML.
export function HistoryPanel({ requestId }: { requestId: string }) {
  const { data, error, isPending } = useEvents(requestId)
  // Without a draft client, as in demo mode, the panel has no draft controls.
  const draftClient = useDraftClient()
  const createDraft = useCreateDraft(requestId)

  return (
    <section aria-labelledby="history-heading">
      <h2 id="history-heading">History</h2>
      {draftClient && <p role="status">{createDraft.isSuccess ? 'Draft created.' : ''}</p>}
      {createDraft.isError && <p role="alert">{errorMessage(createDraft.error)}</p>}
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
              {draftClient && (
                <Button
                  variant="secondary"
                  aria-label={`Create draft from ${eventLabel(event)}`}
                  disabled={createDraft.isPending}
                  onClick={() => createDraft.mutate(event.id)}
                >
                  Create draft
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
