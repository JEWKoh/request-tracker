// Select options for the request forms. The values are the schema values.
export const priorityOptions = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
]

export const statusOptions = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
]

// The assignee choices of the edit form, in display order. A null value means Unassigned.
// The server accepts any assignee of 1 to 50 characters, so this list is a convenience only.
export const assigneeOptions: readonly { value: string | null; label: string }[] = [
  { value: null, label: 'Unassigned' },
  { value: 'Alice', label: 'Alice' },
  { value: 'Bob', label: 'Bob' },
  { value: 'Carol', label: 'Carol' },
  { value: 'Dan', label: 'Dan' },
  { value: 'Erin', label: 'Erin' },
  { value: 'on-call', label: 'on-call' },
]
