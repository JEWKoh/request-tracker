import { appendFile, mkdir, readFile, truncate } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Logger } from '../config/logger.js'
import type { DraftRecord } from '../domain/draft.js'
import type { DraftReader, DraftWriter } from './DraftStore.js'
import { draftRecordSchema } from './draftSchema.js'
import type { EventFiles } from './JsonlEventStore.js'

const NEWLINE = 0x0a

const nodeFiles: EventFiles = {
  appendFile: (path, data) => appendFile(path, data),
  truncate: (path, length) => truncate(path, length),
}

// The drafts file: one JSON object per line, appended and never edited, with the same repair rules as the event
// log. The records are also kept in memory, so reads do not touch the disk.
export class JsonlDraftStore implements DraftReader, DraftWriter {
  // Set when a failed write could not be undone. No more records are written until history restarts,
  // and the next start removes the partial line.
  private broken = false

  private constructor(
    private readonly path: string,
    private readonly records: DraftRecord[],
    private readonly logger: Logger,
    private readonly files: EventFiles,
    // The byte length of the file after the last complete line.
    private size: number,
  ) {}

  static async open(path: string, logger: Logger, files: EventFiles = nodeFiles): Promise<JsonlDraftStore> {
    await mkdir(dirname(path), { recursive: true })
    const bytes = await readBytes(path)
    // Everything up to the last newline is complete lines. Anything after it is a last line with no newline.
    const end = bytes.lastIndexOf(NEWLINE) + 1
    const complete = bytes.subarray(0, end).toString('utf8')
    const lines = complete === '' ? [] : complete.slice(0, -1).split('\n')

    // The message never includes the line, only its number.
    const records = lines.map((raw, index) => {
      const record = parseRecord(raw)
      if (!record) throw new Error(`Drafts file line ${index + 1} is corrupt.`)
      return record
    })

    let size = bytes.length
    const tail = bytes.subarray(end)
    if (tail.length > 0) {
      const record = parseRecord(tail.toString('utf8'))
      if (record) {
        // Complete, but without its newline. The next append must start on a new line.
        records.push(record)
        await appendFile(path, '\n')
        size += 1
      } else {
        // Never acknowledged to a client, so it is removed.
        await truncate(path, end)
        logger.warn(`Removed a truncated last line (${tail.length} bytes) from the drafts file.`)
        size = end
      }
    }
    return new JsonlDraftStore(path, records, logger, files, size)
  }

  readAll(): readonly DraftRecord[] {
    return this.records
  }

  // The record joins the in-memory list only after the write has completed. A write that fails part way is
  // cut back to the last complete line, so the next write starts on a clean line.
  async append(record: DraftRecord): Promise<void> {
    if (this.broken) throw new Error('The drafts file cannot be written until history restarts.')
    const line = `${JSON.stringify(record)}\n`
    try {
      await this.files.appendFile(this.path, line)
    } catch (error) {
      try {
        await this.files.truncate(this.path, this.size)
      } catch {
        this.broken = true
        // No error and no record: neither is needed to act on this, and neither may leak the draft.
        this.logger.error('Restoring the drafts file failed. Writes are refused until history restarts.')
      }
      throw error
    }
    this.size += Buffer.byteLength(line)
    this.records.push(record)
  }
}

async function readBytes(path: string): Promise<Buffer> {
  try {
    return await readFile(path)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return Buffer.alloc(0)
    throw error
  }
}

function parseRecord(raw: string): DraftRecord | null {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return null
  }
  const result = draftRecordSchema.safeParse(json)
  return result.success ? result.data : null
}
