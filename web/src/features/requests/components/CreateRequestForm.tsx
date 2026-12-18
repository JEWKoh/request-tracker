'use client'

import { useRef, useState, type FormEvent } from 'react'
import { Button } from '../../../shared/ui/Button'
import { Input } from '../../../shared/ui/Input'
import { Select } from '../../../shared/ui/Select'
import { prioritySchema, titleSchema, type Request } from '../api/schemas'
import { errorMessage } from '../api/TrackerClient'
import { useCreateRequest } from '../hooks/useCreateRequest'

const priorityOptions = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
]

export function CreateRequestForm() {
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Request['priority']>('normal')
  const [titleError, setTitleError] = useState<string | null>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const create = useCreateRequest()

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const parsed = titleSchema.safeParse(title)
    if (!parsed.success) {
      create.reset()
      setTitleError(parsed.error.issues[0].message)
      titleInput.current?.focus()
      return
    }
    setTitleError(null)
    create.mutate(
      { title: parsed.data, priority },
      {
        onSuccess: () => {
          setTitle('')
          setPriority('normal')
        },
      },
    )
  }

  return (
    <form aria-labelledby="create-heading" onSubmit={handleSubmit} noValidate>
      <h2 id="create-heading">New request</h2>
      <Input
        ref={titleInput}
        label="Title"
        value={title}
        error={titleError}
        onChange={(event) => setTitle(event.target.value)}
      />
      <Select
        label="Priority"
        options={priorityOptions}
        value={priority}
        onChange={(event) => setPriority(prioritySchema.parse(event.target.value))}
      />
      <Button type="submit" disabled={create.isPending}>
        Create request
      </Button>
      {create.isError && <p role="alert">{errorMessage(create.error)}</p>}
    </form>
  )
}
