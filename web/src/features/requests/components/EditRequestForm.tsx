'use client'

import { useRef, useState, type FormEvent, type RefObject } from 'react'
import { useRestoreFocus } from '../../../shared/hooks/useRestoreFocus'
import { Button } from '../../../shared/ui/Button'
import { Input } from '../../../shared/ui/Input'
import { Select } from '../../../shared/ui/Select'
import { prioritySchema, statusSchema, TITLE_MAX_LENGTH, type Request, type UpdateRequestInput } from '../api/schemas'
import { errorMessage } from '../api/TrackerClient'
import { useTitleValidation } from '../hooks/useTitleValidation'
import { useUpdateRequest } from '../hooks/useUpdateRequest'
import { assigneeSelectOptions } from '../lib/assigneeSelectOptions'
import { titleCount } from '../lib/validateRequestFields'
import { priorityOptions, statusOptions } from './options'

type Draft = { title: string; priority: Request['priority']; status: Request['status']; assignee: string }

// The fields of the draft that differ from the request, with title and assignee trimmed.
// An empty assignee means null.
function draftChanges(request: Request, draft: Draft): UpdateRequestInput['changes'] {
  const changes: UpdateRequestInput['changes'] = {}
  const title = draft.title.trim()
  const assignee = draft.assignee.trim() === '' ? null : draft.assignee.trim()
  if (title !== request.title) changes.title = title
  if (draft.priority !== request.priority) changes.priority = draft.priority
  if (draft.status !== request.status) changes.status = draft.status
  if (assignee !== request.assignee) changes.assignee = assignee
  return changes
}

function draftFrom(request: Request): Draft {
  return { title: request.title, priority: request.priority, status: request.status, assignee: request.assignee ?? '' }
}

// The draft starts again whenever the request's values change, such as after an undo or a live event.
// Two changes are the form's own save and do not start it again: the optimistic values while the save is
// pending, and the rollback to the values the save started from when history rejects it. So a rejected save
// keeps what the user typed, and the fields keep the focus. The panel around it is keyed by request id.
// `headingRef` lets the page move focus to the heading, which is focusable by script but not by Tab.
export function EditRequestForm({
  request,
  headingRef,
}: {
  request: Request
  headingRef?: RefObject<HTMLHeadingElement | null>
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(request))
  const update = useUpdateRequest()
  const requestValues = JSON.stringify(draftFrom(request))
  const [seenValues, setSeenValues] = useState(requestValues)
  const [savedFrom, setSavedFrom] = useState<string | null>(null)
  if (requestValues !== seenValues) {
    setSeenValues(requestValues)
    const optimistic = update.isPending
    const rollback = update.isError && requestValues === savedFrom
    // savedFrom is used up by the first change after the save settles, so it cannot match a later remote change.
    if (!optimistic) setSavedFrom(null)
    if (!optimistic && !rollback) setDraft(draftFrom(request))
  }
  const validation = useTitleValidation(draft.title)
  const titleInput = useRef<HTMLInputElement>(null)
  const saveButton = useRestoreFocus(update.isPending)
  const changes = draftChanges(request, draft)
  const hasChanges = Object.keys(changes).length > 0

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    validation.markSubmitted()
    if (validation.validate()) {
      update.reset()
      titleInput.current?.focus()
      return
    }
    setSavedFrom(requestValues)
    update.mutate({ id: request.id, changes })
  }

  return (
    <form aria-labelledby="edit-heading" onSubmit={handleSubmit} noValidate>
      <h2 id="edit-heading" ref={headingRef} tabIndex={-1}>
        Edit request
      </h2>
      <Input
        ref={titleInput}
        label="Title (required)"
        placeholder="Replace the broken office monitor"
        hint={`Up to ${TITLE_MAX_LENGTH} characters.`}
        count={titleCount(draft.title)}
        value={draft.title}
        error={validation.error}
        onBlur={validation.onBlur}
        onChange={(event) => {
          setDraft({ ...draft, title: event.target.value })
          validation.markTyped()
        }}
      />
      <Select
        label="Priority"
        options={priorityOptions}
        value={draft.priority}
        onChange={(event) => setDraft({ ...draft, priority: prioritySchema.parse(event.target.value) })}
      />
      <Select
        label="Status"
        options={statusOptions}
        value={draft.status}
        onChange={(event) => setDraft({ ...draft, status: statusSchema.parse(event.target.value) })}
      />
      <Select
        label="Assignee"
        options={assigneeSelectOptions(request.assignee)}
        value={draft.assignee}
        onChange={(event) => setDraft({ ...draft, assignee: event.target.value })}
      />
      <Button ref={saveButton} type="submit" disabled={!hasChanges}>
        Save
      </Button>
      {update.isError && <p role="alert">{errorMessage(update.error)}</p>}
    </form>
  )
}
