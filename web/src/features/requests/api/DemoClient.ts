import { createEngine, type Engine, type Outcome } from './engine/engine'
import { reduce } from './engine/reducer'
import { eventListSchema, type CreateRequestInput, type Event, type ListRequestsResponse, type Request, type UndoInput, type UpdateRequestInput } from './schemas'
import { TrackerError, type TrackerClient } from './TrackerClient'

// Every key the demo writes starts with this prefix, so a reset can remove them all
// and leave other keys on the same origin alone.
export const DEMO_STORAGE_PREFIX = 'request-tracker:demo:'
export const DEMO_EVENTS_KEY = `${DEMO_STORAGE_PREFIX}events`

// The part of a BroadcastChannel that DemoClient uses: it only posts.
export type DemoChannel = { postMessage(message: unknown): void }

// What DemoClient tells the mock workflow about a request created in this tab.
export type CreatedRequest = { requestId: string; priority: Request['priority'] }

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
  private engine: Engine
  private readonly storage: Storage | undefined
  private readonly channel: DemoChannel | undefined
  private readonly listeners = new Set<() => void>()
  private readonly createdListeners = new Set<(created: CreatedRequest) => void>()
  private saveFailedOnce = false

  constructor(storage: Storage | undefined, channel?: DemoChannel) {
    const loaded = load(storage)
    this.channel = channel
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

  // The listeners are called after each request created in this tab, saved or not. The mock workflow listens.
  readonly onCreated = (listener: (created: CreatedRequest) => void): (() => void) => {
    this.createdListeners.add(listener)
    return () => {
      this.createdListeners.delete(listener)
    }
  }

  // Each method first syncs from storage, then reads or changes the engine and saves, all in
  // one task with no await in between, so another tab cannot change the log halfway through.
  async listRequests(): Promise<ListRequestsResponse> {
    this.syncFromStorage()
    return this.engine.list()
  }

  async createRequest(input: CreateRequestInput): Promise<Event> {
    this.syncFromStorage()
    const event = this.saved(this.engine.create(input))
    if (event.type === 'request.created') {
      const created = { requestId: event.requestId, priority: event.changes.priority }
      this.createdListeners.forEach((listener) => listener(created))
    }
    return event
  }

  async updateRequest(id: string, input: UpdateRequestInput): Promise<Event> {
    this.syncFromStorage()
    return this.saved(this.engine.update(id, input))
  }

  async listEvents(id: string): Promise<Event[]> {
    this.syncFromStorage()
    return this.unwrap(this.engine.listEvents(id))
  }

  async undo(id: string, input: UndoInput): Promise<Event> {
    this.syncFromStorage()
    return this.saved(this.engine.undo(id, input))
  }

  // The mock workflow's one write: assign a high priority, unassigned request to on-call, as workflow. It is saved
  // and posted like any other change. It is not on TrackerClient, because only demo mode simulates workflow.
  async assignOnCall(requestId: string): Promise<'assigned' | 'nothing_to_do'> {
    this.syncFromStorage()
    const outcome = this.engine.assignOnCall(requestId)
    if (!outcome.ok && outcome.error.status === 409) return 'nothing_to_do'
    this.saved(outcome)
    return 'assigned'
  }

  // localStorage is the log that every tab shares, and the engine is this tab's copy of it.
  // The copy is replaced only by a saved log that is valid and has more events than the copy.
  // A missing, unreadable or invalid saved log, or a shorter one, leaves the copy alone: the
  // copy may hold changes that could not be saved, and the next successful save replaces
  // whatever is stored. No reset notice is shown here, only for invalid data at load.
  private syncFromStorage(): void {
    if (!this.storage) return
    let raw: string | null
    try {
      raw = this.storage.getItem(DEMO_EVENTS_KEY)
    } catch {
      return
    }
    if (raw === null) return
    const stored = parseStoredEvents(raw)
    if (stored && stored.length > this.engine.events().length) this.engine = createEngine({ events: stored })
  }

  private unwrap<T>(outcome: Outcome<T>): T {
    if (outcome.ok) return outcome.value
    throw new TrackerError({ kind: 'api', ...outcome.error })
  }

  // A change is kept in memory even when it cannot be saved.
  private saved(outcome: Outcome<Event>): Event {
    const event = this.unwrap(outcome)
    if (this.save()) this.announce(event)
    return event
  }

  private save(): boolean {
    try {
      if (!this.storage) throw new Error('Storage is unavailable')
      this.storage.setItem(DEMO_EVENTS_KEY, JSON.stringify(this.engine.events()))
      return true
    } catch {
      this.reportSaveFailed()
      return false
    }
  }

  // Tells the other tabs about a saved event. Other tabs read the change from storage, so an
  // event that was not saved is never posted. A failed post does not undo the save.
  private announce(event: Event): void {
    try {
      this.channel?.postMessage(JSON.stringify(event))
    } catch {
      // The other tabs catch up the next time they read storage or reconnect.
    }
  }

  private reportSaveFailed(): void {
    if (this.saveFailedOnce) return
    this.saveFailedOnce = true
    this.listeners.forEach((listener) => listener())
  }
}
