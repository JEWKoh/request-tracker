import { appendFile, mkdir, readFile, stat, truncate } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Logger } from '../config/logger.js'
import { StoreUnavailableError } from '../domain/errors.js'

// The two file operations that append makes. A test passes its own, to make a write fail part way.
export type EventFiles = {
  appendFile(path: string, data: string): Promise<void>
  truncate(path: string, length: number): Promise<void>
}

export const nodeFiles: EventFiles = {
  appendFile: (path, data) => appendFile(path, data),
  truncate: (path, length) => truncate(path, length),
}

export type JsonlOptions<T> = {
  // Starts the messages: "<Name> line 3 is corrupt." The message never includes the line, only its number.
  name: string
  // Used inside the log messages: "from the <what>."
  what: string
  // Null when the line is not a valid record.
  parse(raw: string): T | null
  // False when a valid record may not come at this place (index is the number of records before it). It is then corrupt.
  accept?(record: T, index: number): boolean
  // Called with every record before the file is repaired. It throws to stop the start.
  validate?(records: readonly T[]): void
}

const NEWLINE = 0x0a
// Strict, so a byte sequence that is not UTF-8 is an error and is never read as U+FFFD.
const decoder = new TextDecoder('utf-8', { fatal: true })

// An append-only file with one JSON record per line, and the records kept in memory so reads do not touch the disk.
// A last line without a newline is repaired on open. A write that fails part way is cut back to the last complete
// line, so the next write starts on a clean line.
export class JsonlFile<T> {
  // Set when a failed write could not be undone. The file may then end in a partial line, so no more records
  // are written until history restarts, and the next start removes that line.
  private broken = false

  private constructor(
    private readonly path: string,
    private readonly records: T[],
    private readonly logger: Logger,
    private readonly files: EventFiles,
    private readonly what: string,
    // The byte length of the file after the last complete line, as the file system reports it.
    private size: number,
  ) {}

  static async open<T>(path: string, logger: Logger, files: EventFiles, options: JsonlOptions<T>): Promise<JsonlFile<T>> {
    await mkdir(dirname(path), { recursive: true })
    const bytes = await readBytes(path)
    // Everything up to the last newline is complete lines. Anything after it is a last line with no newline.
    const end = bytes.lastIndexOf(NEWLINE) + 1
    const records: T[] = []
    let start = 0
    let line = 0
    while (start < end) {
      const next = bytes.indexOf(NEWLINE, start)
      const record = parseLine(bytes.subarray(start, next), options)
      line += 1
      if (record === null || (options.accept && !options.accept(record, records.length))) {
        throw new Error(`${options.name} line ${line} is corrupt.`)
      }
      records.push(record)
      start = next + 1
    }

    const tail = bytes.subarray(end)
    const tailRecord = tail.length === 0 ? null : parseLine(tail, options)
    if (tailRecord !== null && options.accept && !options.accept(tailRecord, records.length)) {
      throw new Error(`${options.name} line ${line + 1} is corrupt.`)
    }
    if (tailRecord !== null) records.push(tailRecord)
    options.validate?.(records)

    // The next append must start on a new line.
    if (tail.length > 0 && tailRecord !== null) {
      // Complete, but without its newline.
      await appendFile(path, '\n')
    } else if (tail.length > 0) {
      // Never acknowledged to a client, so it is removed. Left in place, it would be a corrupt line once
      // another record is written after it.
      const before = (await stat(path)).size
      await truncate(path, end)
      const after = (await stat(path)).size
      logger.warn(`Removed a truncated last line (${before - after} bytes) from the ${options.what}.`)
    }
    const size = bytes.length === 0 ? 0 : (await stat(path)).size
    return new JsonlFile(path, records, logger, files, options.what, size)
  }

  readAll(): readonly T[] {
    return this.records
  }

  // The record joins the in-memory list only after the write has completed.
  async append(record: T): Promise<void> {
    if (this.broken) throw new StoreUnavailableError()
    const line = `${JSON.stringify(record)}\n`
    try {
      await this.files.appendFile(this.path, line)
    } catch (error) {
      try {
        await this.files.truncate(this.path, this.size)
      } catch {
        this.broken = true
        // No error and no record: neither is needed to act on this, and neither may leak the record.
        this.logger.error(`Restoring the ${this.what} failed. Writes are refused until history restarts.`)
      }
      throw error
    }
    // Exact, because the line is the string that was written.
    this.size += Buffer.byteLength(line)
    this.records.push(record)
  }
}

function parseLine<T>(raw: Buffer, options: JsonlOptions<T>): T | null {
  try {
    return options.parse(decoder.decode(raw))
  } catch {
    return null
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
