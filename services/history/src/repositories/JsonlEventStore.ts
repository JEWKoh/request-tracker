import { reduce } from '../domain/reducer.js'
import type { Logger } from '../config/logger.js'
import type { Event } from '../domain/types.js'
import type { EventReader, EventWriter } from './EventStore.js'
import { eventSchema } from './eventSchema.js'
import { type EventFiles, JsonlFile, nodeFiles } from './JsonlFile.js'

export type { EventFiles }

// The event log: one JSON object per line, appended and never edited. The events are
// also kept in memory, so reads do not touch the disk.
export class JsonlEventStore implements EventReader, EventWriter {
  private constructor(private readonly file: JsonlFile<Event>) {}

  static async open(path: string, logger: Logger, files: EventFiles = nodeFiles): Promise<JsonlEventStore> {
    const file = await JsonlFile.open<Event>(path, logger, files, {
      name: 'Event log',
      what: 'event log',
      parse: parseEvent,
      // The seq is 1, 2, 3 with no gap.
      accept: (event, index) => event.seq === index + 1,
      // Throws for an event whose request has no earlier request.created event.
      validate: (events) => void reduce(events as Event[]),
    })
    return new JsonlEventStore(file)
  }

  readAll(): readonly Event[] {
    return this.file.readAll()
  }

  append(event: Event): Promise<void> {
    return this.file.append(event)
  }
}

function parseEvent(raw: string): Event | null {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return null
  }
  const result = eventSchema.safeParse(json)
  return result.success ? result.data : null
}
