'use client'

import { useRef, useState, type FormEvent } from 'react'
import { useRestoreFocus } from '../../../shared/hooks/useRestoreFocus'
import { Button } from '../../../shared/ui/Button'
import { Input } from '../../../shared/ui/Input'
import { Select } from '../../../shared/ui/Select'
import { prioritySchema, TITLE_MAX_LENGTH, type Request } from '../api/schemas'
import { errorMessage } from '../api/TrackerClient'
import { useCreateRequest } from '../hooks/useCreateRequest'
import { useTitleValidation } from '../hooks/useTitleValidation'
import { titleCount } from '../lib/validateRequestFields'
import { priorityOptions } from './options'

export function CreateRequestForm() {
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Request['priority']>('normal')
  const [message, setMessage] = useState('')
  const validation = useTitleValidation(title)
  const titleInput = useRef<HTMLInputElement>(null)
  const create = useCreateRequest()
  const submitButton = useRestoreFocus(create.isPending)

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setMessage('')
    validation.markSubmitted()
    if (validation.validate()) {
      create.reset()
      titleInput.current?.focus()
      return
    }
    create.mutate(
      { title: title.trim(), priority },
      {
        onSuccess: () => {
          setTitle('')
          setPriority('normal')
          validation.reset()
          titleInput.current?.focus()
          setMessage('Request created.')
        },
      },
    )
  }

  return (
    <form aria-labelledby="create-heading" onSubmit={handleSubmit} noValidate>
      <h2 id="create-heading">New request</h2>
      <Input
        ref={titleInput}
        label="Title (required)"
        placeholder="Replace the broken office monitor"
        hint={`Up to ${TITLE_MAX_LENGTH} characters.`}
        count={titleCount(title)}
        value={title}
        error={validation.error}
        onBlur={validation.onBlur}
        onChange={(event) => {
          setTitle(event.target.value)
          validation.markTyped()
          setMessage('')
        }}
      />
      <Select
        label="Priority"
        options={priorityOptions}
        value={priority}
        onChange={(event) => setPriority(prioritySchema.parse(event.target.value))}
      />
      <Button ref={submitButton} type="submit" disabled={create.isPending}>
        Create request
      </Button>
      <p aria-live="polite">{message}</p>
      {create.isError && <p role="alert">{errorMessage(create.error)}</p>}
    </form>
  )
}
