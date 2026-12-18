import { priorityOptions, statusOptions, type Event } from '../../requests'

type Changes = Extract<Event, { type: 'request.updated' }>['changes']

function labelOf(options: readonly { value: string; label: string }[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value
}

// The new values of an event, as text such as "priority: High, assignee: Unassigned".
// Only the values in `changes` are shown. Fields appear in a fixed order.
export function formatChanges(changes: Changes): string {
  const parts: string[] = []
  if (changes.title !== undefined) parts.push(`title: ${changes.title}`)
  if (changes.priority !== undefined) parts.push(`priority: ${labelOf(priorityOptions, changes.priority)}`)
  if (changes.status !== undefined) parts.push(`status: ${labelOf(statusOptions, changes.status)}`)
  if (changes.assignee !== undefined) parts.push(`assignee: ${changes.assignee ?? 'Unassigned'}`)
  return parts.join(', ')
}
