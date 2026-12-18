'use client'

import { useState, type FormEvent } from 'react'
import { Button } from '../../../shared/ui/Button'
import { Input } from '../../../shared/ui/Input'
import { Select } from '../../../shared/ui/Select'
import { assigneeSchema, prioritySchema, statusSchema, titleSchema, type Request, type UpdateRequestInput } from '../api/schemas'
import { errorMessage } from '../api/TrackerClient'
import { useUpdateRequest } from '../hooks/useUpdateRequest'
import { priorityOptions, statusOptions } from './options'

type Draft = { title: string; priority: Request['priority']; status: Request['status']; assignee: string }

// The fields of the draft that differ from the request, with title and assignee trimmed.
// An empty assignee means null. These values are not validated yet.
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

// The parent keys this form by the request's latest event seq, so the draft starts again when the
// request changes from outside the form. The panel around it is keyed by request id.
export function EditRequestForm({ request }: { request: Request }) {
  const [draft, setDraft] = useState<Draft>({
    title: request.title,
    priority: request.priority,
    status: request.status,
    assignee: request.assignee ?? '',
  })
  const [errors, setErrors] = useState<{ title?: string; assignee?: string }>({})
  const update = useUpdateRequest()
  const changes = draftChanges(request, draft)
  const hasChanges = Object.keys(changes).length > 0

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const titleResult = changes.title === undefined ? null : titleSchema.safeParse(changes.title)
    const assigneeResult = changes.assignee === undefined ? null : assigneeSchema.safeParse(changes.assignee)
    const nextErrors = {
      title: titleResult && !titleResult.success ? titleResult.error.issues[0].message : undefined,
      assignee: assigneeResult && !assigneeResult.success ? assigneeResult.error.issues[0].message : undefined,
    }
    setErrors(nextErrors)
    if (nextErrors.title || nextErrors.assignee) {
      update.reset()
      return
    }
    update.mutate({ id: request.id, changes })
  }

  return (
    <form aria-labelledby="edit-heading" onSubmit={handleSubmit} noValidate>
      <h2 id="edit-heading">Edit request</h2>
      <Input
        label="Title"
        value={draft.title}
        error={errors.title}
        onChange={(event) => setDraft({ ...draft, title: event.target.value })}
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
      <Input
        label="Assignee"
        value={draft.assignee}
        error={errors.assignee}
        onChange={(event) => setDraft({ ...draft, assignee: event.target.value })}
      />
      <Button type="submit" disabled={!hasChanges}>
        Save
      </Button>
      {update.isError && <p role="alert">{errorMessage(update.error)}</p>}
    </form>
  )
}
