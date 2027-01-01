'use client'

import { useEffect, useRef } from 'react'
import { useUiStore, type DraftRef } from '../../../shared/hooks/useUiStore'
import { useRestoreFocus } from '../../../shared/hooks/useRestoreFocus'
import { Button } from '../../../shared/ui/Button'
import { errorMessage, useDraftClient, type Event, type Resolutions } from '../../requests'
import { useEvents } from '../hooks/useEvents'
import { useConflictState, useIsAnyConflictOpen, useMergeDraft } from '../hooks/useMergeDraft'
import { eventLabel } from '../lib/eventLabel'
import { ConflictScreen } from './ConflictScreen'

type Merge = ReturnType<typeof useMergeDraft>

// The drafts that this page created for the selected request, each with a button to merge it. There is no
// control to edit a draft. In demo mode there is no draft client, and the section is not shown.
export function DraftsPanel({ requestId }: { requestId: string }) {
  const client = useDraftClient()
  return client ? <Drafts requestId={requestId} /> : null
}

function Drafts({ requestId }: { requestId: string }) {
  const allDrafts = useUiStore((state) => state.drafts)
  const drafts = allDrafts.filter((draft) => draft.requestId === requestId)
  const { data: events } = useEvents(requestId)
  const merge = useMergeDraft()
  // One conflict screen at a time: while one is open, or a merge call is pending, no draft can start a merge.
  const conflictOpen = useIsAnyConflictOpen(drafts.map((draft) => draft.draftId))
  const busy = merge.isPending || conflictOpen
  const heading = useRef<HTMLHeadingElement>(null)

  // A merged draft is removed from the list, and its Merge button with it. Focus goes to the heading
  // of the section so that it is not lost.
  useEffect(() => {
    if (merge.data?.kind === 'merged') heading.current?.focus()
  }, [merge.data])

  const announcement = merge.data?.kind === 'merged' ? (merge.data.event ? 'Draft merged.' : 'Nothing to merge.') : ''

  return (
    <section aria-labelledby="drafts-heading">
      <h2 id="drafts-heading" ref={heading} tabIndex={-1}>
        Drafts
      </h2>
      <p role="status">{announcement}</p>
      {drafts.length === 0 ? (
        <p>No drafts for this request yet.</p>
      ) : (
        <ul className="draft-list">
          {drafts.map((draft) => (
            <DraftItem key={draft.draftId} draft={draft} event={events?.find((event) => event.id === draft.branchEventId)} merge={merge} busy={busy} />
          ))}
        </ul>
      )}
      {merge.isError && <p role="alert">{errorMessage(merge.error)}</p>}
    </section>
  )
}

function DraftItem({ draft, event, merge, busy }: { draft: DraftRef; event: Event | undefined; merge: Merge; busy: boolean }) {
  const { state, close } = useConflictState(draft.draftId)
  const button = useRestoreFocus(merge.isPending)
  const wasOpen = useRef(false)
  const isOpen = state !== null

  // When the user leaves the screen without merging, focus returns to the button that opened it.
  useEffect(() => {
    if (wasOpen.current && !isOpen) button.current?.focus()
    wasOpen.current = isOpen
  }, [isOpen])

  return (
    <li className="draft-item">
      <p>{event ? `Branched from ${eventLabel(event)}` : 'Draft'}</p>
      <Button
        ref={button}
        variant="secondary"
        aria-label={event ? `Merge draft branched from ${eventLabel(event)}` : undefined}
        disabled={busy}
        onClick={() => merge.mutate({ draft })}
      >
        Merge draft
      </Button>
      {state && (
        <ConflictScreen
          key={state.round}
          conflicts={state.conflicts}
          pending={merge.isPending}
          onComplete={(resolutions: Resolutions) => merge.mutate({ draft, resolutions })}
          onCancel={close}
        />
      )}
    </li>
  )
}
