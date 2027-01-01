import { readdirSync, readFileSync, statSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Logger } from '../src/config/logger.js'
import { StoreUnavailableError } from '../src/domain/errors.js'
import { JsonlDraftStore } from '../src/repositories/JsonlDraftStore.js'
import { type EventFiles, JsonlEventStore } from '../src/repositories/JsonlEventStore.js'
import { createErrorHandler } from '../src/routes/apiError.js'
import { createdRecord, DRAFT_1, DRAFT_2, editedRecord } from './draftRecords.js'
import { created, eventId, REQUEST_A, REQUEST_B, updated } from './events.js'
import { faultyFiles } from './faultyFiles.js'
import { makeTempDir, recordingLogger, removeTempDirs } from './support.js'

afterEach(removeTempDirs)

// Both stores run the same tests: each one has a first line, a second line to write and the name of its file.
type Case = {
  name: string
  file: string
  first: string
  second: unknown
  next: unknown[]
  open(path: string, logger: Logger, files?: EventFiles): Promise<{ append(item: never): Promise<void>; readAll(): readonly unknown[] }>
}

const cases: Case[] = [
  {
    name: 'event log',
    file: 'events.jsonl',
    first: JSON.stringify(created(1, REQUEST_A, 'Fix printer')),
    second: updated(2, REQUEST_A, { priority: 'high' }),
    next: [updated(3, REQUEST_A, { priority: 'low' }), updated(4, REQUEST_A, { priority: 'high' })],
    open: (path, logger, files) => JsonlEventStore.open(path, logger, files) as never,
  },
  {
    name: 'drafts file',
    file: 'drafts.jsonl',
    first: JSON.stringify(createdRecord(DRAFT_1, REQUEST_A, eventId(1))),
    second: editedRecord(DRAFT_1, { priority: 'high' }),
    next: [editedRecord(DRAFT_1, { priority: 'low' }), createdRecord(DRAFT_2, REQUEST_B, eventId(2))],
    open: (path, logger, files) => JsonlDraftStore.open(path, logger, files) as never,
  },
]

async function fileWith(name: string, ...chunks: (string | Buffer)[]): Promise<string> {
  const path = join(await makeTempDir(), name)
  await writeFile(path, Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))))
  return path
}

// A second line of the right kind for the store, with a title in it.
function otherLine(c: Case, title: string): string {
  return c.name === 'event log'
    ? JSON.stringify(created(2, REQUEST_B, title))
    : JSON.stringify(createdRecord(DRAFT_2, REQUEST_B, eventId(2), { title, priority: 'normal', status: 'open', assignee: null }))
}

// Valid JSON whose title holds a byte that is not UTF-8. A lenient decoder reads it as U+FFFD and accepts the line.
function invalidUtf8Line(c: Case): Buffer {
  const [head, tail] = otherLine(c, 'Fix @@printer').split('@@')
  return Buffer.concat([Buffer.from(head!), Buffer.from([0xff]), Buffer.from(tail!)])
}

describe.each(cases)('shared JSONL store: $name', (c) => {
  it('T-6.26 refuses to start on invalid UTF-8 in a complete line in the middle, with the line number and no content', async () => {
    const path = await fileWith(c.file, c.first, '\n', invalidUtf8Line(c), '\n', JSON.stringify(c.second), '\n')

    const error = await c.open(path, recordingLogger()).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/line 2 is corrupt/)
    expect((error as Error).message).not.toContain('Fix')
  })

  it('T-6.27 removes a last line with invalid UTF-8 and no newline, and logs the bytes removed', async () => {
    const last = invalidUtf8Line(c)
    const path = await fileWith(c.file, c.first, '\n', last)
    const before = (await stat(path)).size
    const logger = recordingLogger()

    const store = await c.open(path, logger)

    const after = (await stat(path)).size
    expect(store.readAll()).toHaveLength(1)
    expect(after).toBe(before - last.length)
    expect(logger.warnings).toHaveLength(1)
    expect(logger.warnings[0]).toContain(`${last.length} bytes`)
    expect(logger.warnings[0]).not.toContain('Fix')
  })

  it('T-6.28 removes a last line cut inside a 3-byte character, and the logged byte count is the file size before minus after', async () => {
    const whole = Buffer.from(otherLine(c, 'Cost \u20ac'))
    const cut = whole.subarray(0, whole.indexOf(0xe2) + 1)
    const path = await fileWith(c.file, c.first, '\n', cut)
    const before = (await stat(path)).size
    const logger = recordingLogger()

    const store = await c.open(path, logger)

    const after = (await stat(path)).size
    expect(store.readAll()).toHaveLength(1)
    expect(before - after).toBe(cut.length)
    expect(logger.warnings).toHaveLength(1)
    expect(logger.warnings[0]).toContain(`${before - after} bytes`)
  })

  it('T-6.29 cuts a write that fails part way back to the real size after an open that removed a multi-byte last line, and the next write starts on a clean line', async () => {
    const whole = Buffer.from(otherLine(c, 'Cost \u20ac'))
    const path = await fileWith(c.file, c.first, '\n', whole.subarray(0, whole.indexOf(0xe2) + 2))
    const store = await c.open(path, recordingLogger(), faultyFiles({ failFrom: 1, failCount: 1 }))
    const sizeAfterOpen = (await stat(path)).size

    await expect(store.append(c.second as never)).rejects.toThrow()
    expect((await stat(path)).size).toBe(sizeAfterOpen)

    await store.append(c.second as never)
    const text = await readFile(path, 'utf8')
    expect(text).toBe(`${c.first}\n${JSON.stringify(c.second)}\n`)
    expect((await c.open(path, recordingLogger())).readAll()).toHaveLength(2)
  })

  it('T-6.30 refuses each later write with a StoreUnavailableError when the cut back fails, logs once, and apiError maps it to 500 without an unexpected-error log', async () => {
    const path = await fileWith(c.file, c.first, '\n')
    const logger = recordingLogger()
    const store = await c.open(path, logger, faultyFiles({ failFrom: 1, truncateFails: true }))

    await expect(store.append(c.second as never)).rejects.toThrow()
    const refused: unknown[] = []
    for (const item of c.next) refused.push(await store.append(item as never).catch((e: unknown) => e))

    expect(refused).toHaveLength(2)
    for (const error of refused) expect(error).toBeInstanceOf(StoreUnavailableError)
    expect(logger.errors).toHaveLength(1)

    const handlerLogger = recordingLogger()
    const sent: { status?: number; body?: unknown } = {}
    const res = {
      headersSent: false,
      status(code: number) {
        sent.status = code
        return res
      },
      json(body: unknown) {
        sent.body = body
      },
    }
    createErrorHandler(handlerLogger)(refused[0], {} as never, res as never, (() => undefined) as never)
    expect(sent.status).toBe(500)
    expect(sent.body).toEqual({ error: { code: 'internal_error', message: 'Something went wrong.' } })
    expect(handlerLogger.errors).toHaveLength(0)
  })
})

describe('open errors', () => {
  it('refuses to start when the last line has no newline and is not the next record, with the line number and no content', async () => {
    const path = await fileWith('events.jsonl', JSON.stringify(created(1, REQUEST_A, 'Fix printer')), '\n', JSON.stringify(created(5, REQUEST_B, 'Secret title')))
    const logger = recordingLogger()

    const failure = await JsonlEventStore.open(path, logger).then(() => null, (error: unknown) => error)

    expect(failure).toEqual(new Error('Event log line 2 is corrupt.'))
    expect(String(failure)).not.toContain('Secret title')
  })

  it('passes on a read error that is not a missing file', async () => {
    const dir = await makeTempDir()

    await expect(JsonlEventStore.open(dir, recordingLogger())).rejects.toMatchObject({ code: 'EISDIR' })
  })
})

describe('layering', () => {
  it('T-6.31 has no import from routes/ in repositories/ or domain/', () => {
    const offenders: string[] = []
    for (const folder of ['repositories', 'domain']) {
      const dir = join(import.meta.dirname, '..', 'src', folder)
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isFile() && /from '[^']*\/routes\//.test(readFileSync(path, 'utf8'))) offenders.push(`${folder}/${name}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
