import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { JsonlDraftStore } from '../src/repositories/JsonlDraftStore.js'
import { createdRecord, DRAFT_1, DRAFT_2, editedRecord, mergedRecord } from './draftRecords.js'
import { eventId, REQUEST_A, REQUEST_B } from './events.js'
import { DISK_ERROR, faultyFiles } from './faultyFiles.js'
import { makeTempDir, recordingLogger, removeTempDirs } from './support.js'

afterEach(removeTempDirs)

const line = (record: unknown) => JSON.stringify(record) + '\n'

async function tempFile(content?: string): Promise<string> {
  const file = join(await makeTempDir(), 'drafts.jsonl')
  if (content !== undefined) await writeFile(file, content)
  return file
}

describe('JsonlDraftStore', () => {
  it('T-5.4 returns the same records in the same order after the file is opened again', async () => {
    const file = join(await makeTempDir(), 'missing', 'drafts.jsonl')
    const records = [
      createdRecord(DRAFT_1, REQUEST_A, eventId(1)),
      editedRecord(DRAFT_1, { priority: 'high' }),
      createdRecord(DRAFT_2, REQUEST_B, eventId(2)),
      mergedRecord(DRAFT_1, null),
    ]

    const store = await JsonlDraftStore.open(file, recordingLogger())
    expect(store.readAll()).toEqual([])
    for (const record of records) await store.append(record)
    const reopened = await JsonlDraftStore.open(file, recordingLogger())

    expect(reopened.readAll()).toEqual(records)
    expect(await readFile(file, 'utf8')).toBe(records.map(line).join(''))
  })

  it('T-5.5 removes a truncated last line, logs the number of bytes removed without its content, and loads the other records', async () => {
    const first = createdRecord(DRAFT_1, REQUEST_A, eventId(1))
    const partial = '{"kind":"edited","secret-partial-conté'
    const file = await tempFile(line(first) + partial)
    const logger = recordingLogger()

    const store = await JsonlDraftStore.open(file, logger)

    expect(store.readAll()).toEqual([first])
    expect(await readFile(file, 'utf8')).toBe(line(first))
    expect(logger.warnings).toHaveLength(1)
    expect(logger.warnings[0]).toContain(`${Buffer.byteLength(partial)} bytes`)
    expect(logger.warnings[0]).not.toContain('secret-partial-cont')
  })

  it('T-5.5 a write after a truncated last line starts on a clean line, so the file opens again', async () => {
    const first = createdRecord(DRAFT_1, REQUEST_A, eventId(1))
    const second = editedRecord(DRAFT_1, { priority: 'high' })
    const file = await tempFile(line(first) + '{"kind":"edi')

    const store = await JsonlDraftStore.open(file, recordingLogger())
    await store.append(second)
    const reopened = await JsonlDraftStore.open(file, recordingLogger())

    expect(reopened.readAll()).toEqual([first, second])
  })

  it('T-5.5 adds a newline to a complete last line that has none, so the next write starts on a clean line', async () => {
    const first = createdRecord(DRAFT_1, REQUEST_A, eventId(1))
    const second = editedRecord(DRAFT_1, { priority: 'high' })
    const file = await tempFile(JSON.stringify(first))
    const logger = recordingLogger()

    const store = await JsonlDraftStore.open(file, logger)
    expect(await readFile(file, 'utf8')).toBe(line(first))
    await store.append(second)
    const reopened = await JsonlDraftStore.open(file, recordingLogger())

    expect(reopened.readAll()).toEqual([first, second])
    expect(logger.warnings).toEqual([])
  })

  it('T-5.6 throws with the line number and no line content when a line before the last is not JSON', async () => {
    const file = await tempFile(line(createdRecord(DRAFT_1, REQUEST_A, eventId(1))) + 'secret-not-json\n' + line(mergedRecord(DRAFT_1, null)))

    const error = await JsonlDraftStore.open(file, recordingLogger()).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/line 2\b/)
    expect((error as Error).message).not.toContain('secret-not-json')
  })

  it('T-5.6 throws when a complete last line is corrupt', async () => {
    const file = await tempFile(line(createdRecord(DRAFT_1, REQUEST_A, eventId(1))) + 'not json\n')

    await expect(JsonlDraftStore.open(file, recordingLogger())).rejects.toThrow(/line 2\b/)
  })

  it.each([
    ['an unknown field', { ...createdRecord(DRAFT_1, REQUEST_A, eventId(1)), secret: 'secret-extra-field' }],
    ['an unknown kind', { ...createdRecord(DRAFT_1, REQUEST_A, eventId(1)), kind: 'discarded' }],
    ['a draft id that is not a UUID', createdRecord('secret-not-a-uuid', REQUEST_A, eventId(1))],
    ['a title that is empty', createdRecord(DRAFT_1, REQUEST_A, eventId(1), { title: '', priority: 'normal', status: 'open', assignee: null })],
    ['a title with spaces around it', createdRecord(DRAFT_1, REQUEST_A, eventId(1), { title: ' secret ', priority: 'normal', status: 'open', assignee: null })],
    ['a priority that is not allowed', createdRecord(DRAFT_1, REQUEST_A, eventId(1), { title: 'A', priority: 'urgent' as never, status: 'open', assignee: null })],
    ['an actor that is workflow', { ...createdRecord(DRAFT_1, REQUEST_A, eventId(1)), actor: 'workflow' }],
    ['a time that is not a timestamp', { ...createdRecord(DRAFT_1, REQUEST_A, eventId(1)), at: 'yesterday' }],
    ['edited changes that are empty', editedRecord(DRAFT_1, {})],
    ['edited changes with an unknown field', editedRecord(DRAFT_1, { color: 'red' } as never)],
    ['a merged record with an event id that is not a UUID', mergedRecord(DRAFT_1, 'secret-not-a-uuid')],
  ])('T-5.6 throws with the line number and no line content for %s', async (_name, bad) => {
    const file = await tempFile(line(createdRecord(DRAFT_2, REQUEST_B, eventId(2))) + line(bad) + line(mergedRecord(DRAFT_2, null)))

    const error = await JsonlDraftStore.open(file, recordingLogger()).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/line 2\b/)
    expect((error as Error).message).not.toContain('secret')
  })

  it('T-5.63 refuses later writes when a failed write cannot be cut back, logs that once without draft content, and never touches the file again', async () => {
    const title = 'secret-draft-title'
    const first = createdRecord(DRAFT_1, REQUEST_A, eventId(1))
    const file = await tempFile(line(first))
    const files = faultyFiles({ failFrom: 1, truncateFails: true })
    const logger = recordingLogger()
    const store = await JsonlDraftStore.open(file, logger, files)
    const failing = createdRecord(DRAFT_2, REQUEST_B, eventId(2), { title, priority: 'normal', status: 'open', assignee: null })

    await expect(store.append(failing)).rejects.toThrow(DISK_ERROR)
    expect(files.appendCalls()).toBe(1)
    expect(logger.errors).toHaveLength(1)
    expect(JSON.stringify(logger.errors)).not.toContain(title)
    expect(JSON.stringify(logger.errors)).not.toContain('secret-truncate-detail')

    for (const next of [editedRecord(DRAFT_1, { priority: 'low' }), mergedRecord(DRAFT_1, null)]) {
      await expect(store.append(next)).rejects.toThrow()
    }
    expect(files.appendCalls()).toBe(1)
    expect(logger.errors).toHaveLength(1)
    expect(store.readAll()).toEqual([first])
  })
})
