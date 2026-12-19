import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from '../src/routes/apiError.js'
import { JsonlEventStore } from '../src/repositories/JsonlEventStore.js'
import { created, eventId, REQUEST_A, REQUEST_B, undone, updated } from './events.js'
import { DISK_ERROR, faultyFiles } from './faultyFiles.js'
import { makeTempDir, recordingLogger, removeTempDirs } from './support.js'

afterEach(removeTempDirs)

const line = (event: unknown) => JSON.stringify(event) + '\n'

async function logWith(...lines: string[]): Promise<string> {
  const file = join(await makeTempDir(), 'events.jsonl')
  await writeFile(file, lines.join(''))
  return file
}

describe('JsonlEventStore failed append', () => {
  it('T-4.28 puts the file back to its earlier length when a write fails half way, keeps the events, and the next append works', async () => {
    const first = created(1, REQUEST_A, 'Fix printer')
    const file = await logWith(line(first))
    const sizeBefore = (await stat(file)).size
    const store = await JsonlEventStore.open(file, recordingLogger(), faultyFiles({ failFrom: 1, failCount: 1 }))
    const second = updated(2, REQUEST_A, { priority: 'high' })

    await expect(store.append(second)).rejects.toThrow(DISK_ERROR)

    expect((await stat(file)).size).toBe(sizeBefore)
    expect(await readFile(file, 'utf8')).toBe(line(first))
    expect(store.readAll()).toEqual([first])

    await store.append(second)

    expect(await readFile(file, 'utf8')).toBe(line(first) + line(second))
    expect(store.readAll()).toEqual([first, second])
    expect((await JsonlEventStore.open(file, recordingLogger())).readAll()).toEqual([first, second])
  })

  it('T-4.29 refuses later writes when the file cannot be restored, logs that once without event content, and never touches the file again', async () => {
    const title = 'secret-event-title'
    const file = await logWith(line(created(1, REQUEST_A, 'Fix printer')))
    const files = faultyFiles({ failFrom: 1, truncateFails: true })
    const logger = recordingLogger()
    const store = await JsonlEventStore.open(file, logger, files)
    const failing = created(2, REQUEST_B, title)

    await expect(store.append(failing)).rejects.toThrow(DISK_ERROR)
    expect(files.appendCalls()).toBe(1)
    expect(logger.errors).toHaveLength(1)
    expect(JSON.stringify(logger.errors)).not.toContain(title)
    expect(JSON.stringify(logger.errors)).not.toContain('secret-truncate-detail')

    for (const next of [updated(3, REQUEST_A, { priority: 'low' }), updated(4, REQUEST_A, { priority: 'high' })]) {
      const refused = await store.append(next).catch((error: unknown) => error)
      expect(refused).toBeInstanceOf(ApiError)
      expect(refused).toMatchObject({ status: 500, code: 'internal_error' })
    }
    expect(files.appendCalls()).toBe(1)
    expect(logger.errors).toHaveLength(1)
    expect(store.readAll()).toHaveLength(1)
  })

  it('T-4.30 opens again after a failed restore: the partial last line is removed and the earlier events load', async () => {
    const first = created(1, REQUEST_A, 'Fix printer')
    const file = await logWith(line(first))
    const store = await JsonlEventStore.open(file, recordingLogger(), faultyFiles({ failFrom: 1, truncateFails: true }))
    await expect(store.append(updated(2, REQUEST_A, { priority: 'high' }))).rejects.toThrow()
    expect((await readFile(file, 'utf8')).length).toBeGreaterThan(line(first).length)
    const logger = recordingLogger()

    const reopened = await JsonlEventStore.open(file, logger)

    expect(reopened.readAll()).toEqual([first])
    expect(await readFile(file, 'utf8')).toBe(line(first))
    expect(logger.warnings).toHaveLength(1)
  })
})

describe('JsonlEventStore.open integrity checks', () => {
  it.each([
    ['seq 1 then 3', [created(1, REQUEST_A, 'Fix printer'), updated(3, REQUEST_A, { priority: 'high' })], 2],
    ['seq 1 then 1', [created(1, REQUEST_A, 'Fix printer'), updated(1, REQUEST_A, { priority: 'high' })], 2],
    ['a first seq of 2', [created(2, REQUEST_A, 'Fix printer')], 1],
  ])('T-4.33 throws for the line with the wrong seq: %s', async (_name, events, lineNumber) => {
    const file = await logWith(...events.map(line))

    await expect(JsonlEventStore.open(file, recordingLogger())).rejects.toThrow(`Event log line ${lineNumber} is corrupt.`)
  })

  it('T-4.34 throws for a request.created line that has no assignee', async () => {
    const withoutAssignee = { ...created(2, REQUEST_B, 'Order desks'), changes: { title: 'Order desks', priority: 'normal', status: 'open' } }
    const file = await logWith(line(created(1, REQUEST_A, 'Fix printer')), line(withoutAssignee))

    await expect(JsonlEventStore.open(file, recordingLogger())).rejects.toThrow('Event log line 2 is corrupt.')
  })

  it.each([
    ['request.created', [line({ ...created(1, REQUEST_A, 'Fix printer'), undoes: eventId(9) })], 1],
    ['request.updated', [line(created(1, REQUEST_A, 'Fix printer')), line({ ...updated(2, REQUEST_A, { priority: 'high' }), undoes: eventId(1) })], 2],
  ])('T-4.35 throws for undoes on a %s line', async (_type, lines, lineNumber) => {
    const file = await logWith(...lines)

    await expect(JsonlEventStore.open(file, recordingLogger())).rejects.toThrow(`Event log line ${lineNumber} is corrupt.`)
  })

  const first = line(created(1, REQUEST_A, 'Fix printer'))
  it.each([
    ['a title with a leading space', [line(created(1, REQUEST_A, ' a'))], 1],
    ['an empty title', [line(created(1, REQUEST_A, ''))], 1],
    ['a title of 201 characters', [line(created(1, REQUEST_A, 'x'.repeat(201)))], 1],
    ['an assignee with a trailing space', [first, line(updated(2, REQUEST_A, { assignee: 'b ' }))], 2],
    ['an empty assignee', [first, line(updated(2, REQUEST_A, { assignee: '' }))], 2],
    ['an assignee of 51 characters', [first, line(updated(2, REQUEST_A, { assignee: 'y'.repeat(51) }))], 2],
  ])('T-4.36 throws for %s', async (_name, lines, lineNumber) => {
    const file = await logWith(...lines)

    await expect(JsonlEventStore.open(file, recordingLogger())).rejects.toThrow(`Event log line ${lineNumber} is corrupt.`)
  })

  it('T-4.37 loads a valid log with a 200-character title, a 50-character assignee, a null assignee and undoes on request.undone', async () => {
    const events = [
      created(1, REQUEST_A, 'x'.repeat(200)),
      updated(2, REQUEST_A, { assignee: 'y'.repeat(50) }),
      undone(3, REQUEST_A, eventId(2), { assignee: null }),
      { ...created(4, REQUEST_B, 'Order desks'), changes: { title: 'Order desks', priority: 'low' as const, status: 'done' as const, assignee: 'on-call' } },
    ]
    const file = await logWith(...events.map(line))

    const store = await JsonlEventStore.open(file, recordingLogger())

    expect(store.readAll()).toEqual(events)
  })

  it('T-4.38 does not put the content of a corrupt line in the error message', async () => {
    const file = await logWith(line(created(1, REQUEST_A, ' secret-distinctive-title')))

    const error = await JsonlEventStore.open(file, recordingLogger()).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('Event log line 1 is corrupt.')
    expect((error as Error).message).not.toContain('secret-distinctive-title')
  })
})
