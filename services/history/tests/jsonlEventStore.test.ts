import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { JsonlEventStore } from '../src/repositories/JsonlEventStore.js'
import { created, REQUEST_A, REQUEST_B, updated } from './events.js'
import { makeTempDir, recordingLogger, removeTempDirs } from './support.js'

afterEach(removeTempDirs)

const line = (event: unknown) => JSON.stringify(event) + '\n'

describe('JsonlEventStore', () => {
  it('T-1.16 returns the same events in the same order after the file is opened again', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    const events = [created(1, REQUEST_A, 'Fix printer'), updated(2, REQUEST_A, { priority: 'high' }), created(3, REQUEST_B, 'Order desks')]

    const store = await JsonlEventStore.open(file, recordingLogger())
    for (const event of events) await store.append(event)
    const reopened = await JsonlEventStore.open(file, recordingLogger())

    expect(reopened.readAll()).toEqual(events)
  })

  it('T-1.17 opens empty when the file and folder are missing, and the first append creates both', async () => {
    const file = join(await makeTempDir(), 'missing', 'events.jsonl')

    const store = await JsonlEventStore.open(file, recordingLogger())
    expect(store.readAll()).toEqual([])
    await expect(stat(file)).rejects.toThrow()

    const first = created(1, REQUEST_A, 'Fix printer')
    await store.append(first)
    expect(await readFile(file, 'utf8')).toBe(line(first))
  })

  it('T-1.18 removes a truncated last line, logs the number of bytes removed without its content, and loads the other events', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    const first = created(1, REQUEST_A, 'Fix printer')
    const partial = '{"id":"secret-partial-conté'
    await writeFile(file, line(first) + partial)
    const logger = recordingLogger()

    const store = await JsonlEventStore.open(file, logger)

    expect(store.readAll()).toEqual([first])
    expect(await readFile(file, 'utf8')).toBe(line(first))
    expect(logger.warnings).toHaveLength(1)
    expect(logger.warnings[0]).toContain(`${Buffer.byteLength(partial)} bytes`)
    expect(logger.warnings[0]).not.toContain('line 2')
    expect(logger.warnings[0]).not.toContain('secret-partial-cont')
  })

  it('T-1.103 a write after a truncated last line starts on a clean line, so the log opens again', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    const first = created(1, REQUEST_A, 'Fix printer')
    const second = updated(2, REQUEST_A, { priority: 'high' })
    await writeFile(file, line(first) + '{"id":"partial')

    const store = await JsonlEventStore.open(file, recordingLogger())
    await store.append(second)
    const reopened = await JsonlEventStore.open(file, recordingLogger())

    expect(reopened.readAll()).toEqual([first, second])
  })

  it('T-1.104 a write after a last line that is complete but has no newline starts on a clean line', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    const first = created(1, REQUEST_A, 'Fix printer')
    const second = updated(2, REQUEST_A, { priority: 'high' })
    await writeFile(file, JSON.stringify(first))

    const store = await JsonlEventStore.open(file, recordingLogger())
    await store.append(second)
    const reopened = await JsonlEventStore.open(file, recordingLogger())

    expect(reopened.readAll()).toEqual([first, second])
  })

  it('T-1.19 open throws when a line before the last is corrupt', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    await writeFile(file, line(created(1, REQUEST_A, 'Fix printer')) + 'not json\n' + line(updated(3, REQUEST_A, { priority: 'high' })))

    await expect(JsonlEventStore.open(file, recordingLogger())).rejects.toThrow()
  })

  it('T-1.105 open throws when a complete last line is corrupt', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    await writeFile(file, line(created(1, REQUEST_A, 'Fix printer')) + 'not json\n')

    await expect(JsonlEventStore.open(file, recordingLogger())).rejects.toThrow()
  })

  it('T-1.106 open throws when a line is valid JSON but not a valid event', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    await writeFile(file, line(created(1, REQUEST_A, 'Fix printer')) + line({ ...updated(2, REQUEST_A, {}), type: 'request.deleted' }))

    await expect(JsonlEventStore.open(file, recordingLogger())).rejects.toThrow()
  })

  it('T-1.107 open throws when an event refers to a request that has no request.created event', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    await writeFile(file, line(created(1, REQUEST_A, 'Fix printer')) + line(updated(2, REQUEST_B, { priority: 'high' })))

    await expect(JsonlEventStore.open(file, recordingLogger())).rejects.toThrow(/seq 2/)
  })
})
