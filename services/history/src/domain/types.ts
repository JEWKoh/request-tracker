// Copied from SPEC.md section 5. history keeps its own copy of these types.

export type Priority = 'low' | 'normal' | 'high'

export type Status = 'open' | 'in_progress' | 'done'

export type Actor = 'Alice' | 'Bob' | 'workflow'

export type UserActor = 'Alice' | 'Bob'

export type EventType = 'request.created' | 'request.updated' | 'request.undone'

export type Request = {
  id: string
  title: string
  priority: Priority
  status: Status
  assignee: string | null
}

export type Changes = Partial<Omit<Request, 'id'>>

export type Event = {
  id: string
  seq: number
  requestId: string
  type: EventType
  actor: Actor
  at: string
  changes: Changes
  undoes?: string
}
