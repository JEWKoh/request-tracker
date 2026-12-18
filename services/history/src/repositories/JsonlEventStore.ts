import { appendFile, mkdir, readFile, truncate } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Logger } from '../config/logger.js'
import { reduce } from '../domain/reducer.js'
import type { Event } from '../domain/types.js'
import type { EventReader, EventWriter } from './EventStore.js'
import { eventSchema } from './eventSchema.js'

// The event log: one JSON object per line, appended and never edited. The events are
// also kept in memory, so reads do not touch the disk.
export class JsonlEventStore implements EventReader, EventWriter {
  private constructor(
    private readonly path: string,
    private readonly events: Event[],
  ) {}

  static async open(path: string, logger: Logger): Promise<JsonlEventStore> {
    await mkdir(dirname(path), { recursive: true })
    const text = await readLog(path)
    const lines = text === '' ? [] : text.split('\n')
    const endsWithNewline = text.endsWith('\n')
    if (endsWithNewline || text === '') lines.pop()

    const events: Event[] = []
    let truncatedLastLine = false
    for (const [index, raw] of lines.entries()) {
      const event = parseEvent(raw)
      if (event) {
        events.push(event)
      } else if (index === lines.length - 1 && !endsWithNewline) {
        truncatedLastLine = true
      } else {
        throw new Error(`Event log line ${index + 1} is corrupt.`)
      }
    }
    // Throws for an event whose request has no earlier request.created event.
    reduce(events)

    // The next append must start on a new line. A truncated line was never acknowledged
    // to a client, so it is removed. Left in place, it would be a corrupt line once
    // another event is written after it.
    if (truncatedLastLine) {
      const kept = Buffer.byteLength(lines.slice(0, -1).map((l) => `${l}\n`).join(''))
      await truncate(path, kept)
      logger.warn(`Removed a truncated last line (line ${lines.length}, ${Buffer.byteLength(text) - kept} bytes) from the event log.`)
    } else if (text !== '' && !endsWithNewline) {
      await appendFile(path, '\n')
    }
    return new JsonlEventStore(path, events)
  }

  readAll(): readonly Event[] {
    return this.events
  }

  // The event joins the in-memory log only after the write has completed.
  async append(event: Event): Promise<void> {
    await appendFile(this.path, `${JSON.stringify(event)}\n`)
    this.events.push(event)
  }
}

async function readLog(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return ''
    throw error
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
