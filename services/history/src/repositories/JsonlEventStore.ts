import { appendFile, mkdir, readFile, truncate } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Logger } from '../config/logger.js'
import { reduce } from '../domain/reducer.js'
import type { Event } from '../domain/types.js'
import { eventLogUnavailable } from '../routes/apiError.js'
import type { EventReader, EventWriter } from './EventStore.js'
import { eventSchema } from './eventSchema.js'

// The two file operations that append makes. A test passes its own, to make a write fail part way.
export type EventFiles = {
  appendFile(path: string, data: string): Promise<void>
  truncate(path: string, length: number): Promise<void>
}

const nodeFiles: EventFiles = {
  appendFile: (path, data) => appendFile(path, data),
  truncate: (path, length) => truncate(path, length),
}

// The event log: one JSON object per line, appended and never edited. The events are
// also kept in memory, so reads do not touch the disk.
export class JsonlEventStore implements EventReader, EventWriter {
  // Set when a failed write could not be undone. The file may then end in a partial line, so no more
  // events are written until history restarts, and the next start removes that line.
  private broken = false

  private constructor(
    private readonly path: string,
    private readonly events: Event[],
    private readonly logger: Logger,
    private readonly files: EventFiles,
    // The byte length of the file after the last complete line.
    private size: number,
  ) {}

  static async open(path: string, logger: Logger, files: EventFiles = nodeFiles): Promise<JsonlEventStore> {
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
        // The seq is 1, 2, 3 with no gap. The message never includes the line, only its number.
        if (event.seq !== events.length + 1) throw new Error(`Event log line ${index + 1} is corrupt.`)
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
    let size = Buffer.byteLength(text)
    if (truncatedLastLine) {
      const kept = Buffer.byteLength(lines.slice(0, -1).map((l) => `${l}\n`).join(''))
      await truncate(path, kept)
      logger.warn(`Removed a truncated last line (${Buffer.byteLength(text) - kept} bytes) from the event log.`)
      size = kept
    } else if (text !== '' && !endsWithNewline) {
      await appendFile(path, '\n')
      size += 1
    }
    return new JsonlEventStore(path, events, logger, files, size)
  }

  readAll(): readonly Event[] {
    return this.events
  }

  // The event joins the in-memory log only after the write has completed. A write that fails part way is
  // cut back to the last complete line, so the next write starts on a clean line.
  async append(event: Event): Promise<void> {
    if (this.broken) throw eventLogUnavailable()
    const line = `${JSON.stringify(event)}\n`
    try {
      await this.files.appendFile(this.path, line)
    } catch (error) {
      try {
        await this.files.truncate(this.path, this.size)
      } catch {
        this.broken = true
        // No error and no event: neither is needed to act on this, and neither may leak the event.
        this.logger.error('Restoring the event log failed. Writes are refused until history restarts.')
      }
      throw error
    }
    this.size += Buffer.byteLength(line)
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
