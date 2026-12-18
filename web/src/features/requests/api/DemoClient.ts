import { createEngine, type Engine, type Outcome } from './engine/engine'
import { reduce } from './engine/reducer'
import { eventListSchema, type CreateRequestInput, type Event, type ListRequestsResponse, type UndoInput, type UpdateRequestInput } from './schemas'
import { TrackerError, type TrackerClient } from './TrackerClient'

// Every key the demo writes starts with this prefix, so a reset can remove them all
// and leave other keys on the same origin alone.
export const DEMO_STORAGE_PREFIX = 'request-tracker:demo:'
export const DEMO_EVENTS_KEY = `${DEMO_STORAGE_PREFIX}events`

type Loaded = { events: Event[]; storage: Storage | undefined; resetOnLoad: boolean }

// Stored data is untrusted. It must be a valid event list, seq must run 1, 2, 3 with no gaps,
// and every event must belong to a request that was created. Anything else is discarded.
function parseStoredEvents(raw: string): Event[] | null {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return null
  }
  const parsed = eventListSchema.safeParse(json)
  if (!parsed.success) return null
  if (!parsed.data.every((event, index) => event.seq === index + 1)) return null
  try {
    reduce(parsed.data)
  } catch {
    return null
  }
  return parsed.data
}

function removeDemoKeys(storage: Storage): void {
  const keys: string[] = []
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (key?.startsWith(DEMO_STORAGE_PREFIX)) keys.push(key)
  }
  keys.forEach((key) => storage.removeItem(key))
}

// If storage cannot be read, the demo runs in memory only. Without a storage object,
// every change counts as a failed save.
function load(storage: Storage | undefined): Loaded {
  if (!storage) return { events: [], storage: undefined, resetOnLoad: false }

  let raw: string | null
  try {
    raw = storage.getItem(DEMO_EVENTS_KEY)
  } catch {
    return { events: [], storage: undefined, resetOnLoad: false }
  }
  if (raw === null) return { events: [], storage, resetOnLoad: false }

  const events = parseStoredEvents(raw)
  if (events) return { events, storage, resetOnLoad: false }

  try {
    removeDemoKeys(storage)
  } catch {
    // Storage can be read but not changed. The next save will fail and show its own notice.
  }
  return { events: [], storage, resetOnLoad: true }
}

// Simulates history in the browser, with the event log saved in localStorage.
// It is the only place in web that simulates service logic.
export class DemoClient implements TrackerClient {
  // Set when saved data failed validation and was cleared. DemoBanner shows a notice for it.
  readonly resetOnLoad: boolean
  private readonly engine: Engine
  private readonly storage: Storage | undefined
  private readonly listeners = new Set<() => void>()
  private saveFailedOnce = false

  constructor(storage: Storage | undefined) {
    const loaded = load(storage)
    this.storage = loaded.storage
    this.resetOnLoad = loaded.resetOnLoad
    this.engine = createEngine({ events: loaded.events })
  }

  get saveFailed(): boolean {
    return this.saveFailedOnce
  }

  // The listeners are called on the first failed save only, so the notice shows once per session.
  readonly onSaveFailed = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async listRequests(): Promise<ListRequestsResponse> {
    return this.engine.list()
  }

  async createRequest(input: CreateRequestInput): Promise<Event> {
    return this.saved(this.engine.create(input))
  }

  async updateRequest(id: string, input: UpdateRequestInput): Promise<Event> {
    return this.saved(this.engine.update(id, input))
  }

  async listEvents(id: string): Promise<Event[]> {
    return this.unwrap(this.engine.listEvents(id))
  }

  async undo(id: string, input: UndoInput): Promise<Event> {
    return this.saved(this.engine.undo(id, input))
  }

  private unwrap<T>(outcome: Outcome<T>): T {
    if (outcome.ok) return outcome.value
    throw new TrackerError({ kind: 'api', ...outcome.error })
  }

  // A change is kept in memory even when it cannot be saved.
  private saved(outcome: Outcome<Event>): Event {
    const event = this.unwrap(outcome)
    this.save()
    return event
  }

  private save(): void {
    try {
      if (!this.storage) throw new Error('Storage is unavailable')
      this.storage.setItem(DEMO_EVENTS_KEY, JSON.stringify(this.engine.events()))
    } catch {
      this.reportSaveFailed()
    }
  }

  private reportSaveFailed(): void {
    if (this.saveFailedOnce) return
    this.saveFailedOnce = true
    this.listeners.forEach((listener) => listener())
  }
}
