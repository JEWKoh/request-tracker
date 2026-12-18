import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'
import type { Logger } from '../config/logger.js'
import type { DeliveredLog } from './DeliveredLog.js'

const entrySchema = z.strictObject({ eventId: z.uuid() })

// One {"eventId":"..."} per line. A line that cannot be read, such as a partial line from a
// crash, is skipped. The worst result is one repeated delivery, which workflow accepts again
// without starting a second run.
export class JsonlDeliveredLog implements DeliveredLog {
  private constructor(
    private readonly path: string,
    private readonly ids: Set<string>,
  ) {}

  static async open(path: string, logger: Logger): Promise<JsonlDeliveredLog> {
    await mkdir(dirname(path), { recursive: true })
    const text = await readLog(path)
    const lines = text.split('\n').filter((line) => line !== '')
    const ids = new Set<string>()
    let skipped = 0
    for (const line of lines) {
      const eventId = parseEntry(line)
      if (eventId) ids.add(eventId)
      else skipped++
    }
    if (skipped > 0) logger.warn(`Skipped ${skipped} unreadable lines in the delivered log.`)
    // The next entry must start on a new line.
    if (text !== '' && !text.endsWith('\n')) await appendFile(path, '\n')
    return new JsonlDeliveredLog(path, ids)
  }

  has(eventId: string): boolean {
    return this.ids.has(eventId)
  }

  async add(eventId: string): Promise<void> {
    await appendFile(this.path, `${JSON.stringify({ eventId })}\n`)
    this.ids.add(eventId)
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

function parseEntry(line: string): string | null {
  try {
    const result = entrySchema.safeParse(JSON.parse(line))
    return result.success ? result.data.eventId : null
  } catch {
    return null
  }
}
