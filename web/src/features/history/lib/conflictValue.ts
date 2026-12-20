import { priorityOptions, statusOptions, type Conflict } from '../../requests'

export const FIELD_LABELS: Record<Conflict['field'], string> = {
  title: 'Title',
  priority: 'Priority',
  status: 'Status',
  assignee: 'Assignee',
}

function labelOf(options: readonly { value: string; label: string }[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value
}

// One side of a conflict as text. A null assignee is "Unassigned", as everywhere else in the app.
export function conflictValue(field: Conflict['field'], value: string | null): string {
  if (value === null) return 'Unassigned'
  if (field === 'priority') return labelOf(priorityOptions, value)
  if (field === 'status') return labelOf(statusOptions, value)
  return value
}
