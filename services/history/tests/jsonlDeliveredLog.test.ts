import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { JsonlDeliveredLog } from '../src/repositories/JsonlDeliveredLog.js'
import { eventId } from './events.js'
import { makeTempDir, recordingLogger, removeTempDirs } from './support.js'

afterEach(removeTempDirs)

const line = (id: string) => `${JSON.stringify({ eventId: id })}\n`

describe('JsonlDeliveredLog', () => {
  it('T-3.90 opens a file with a corrupt middle line and a partial last line, keeps the valid ids and logs the skipped count', async () => {
    const file = join(await makeTempDir(), 'delivered.jsonl')
    await writeFile(file, line(eventId(1)) + '{"eventId": not json\n' + line(eventId(3)) + '{"eventId":"0000')
    const logger = recordingLogger()

    const log = await JsonlDeliveredLog.open(file, logger)

    expect(log.has(eventId(1))).toBe(true)
    expect(log.has(eventId(3))).toBe(true)
    expect(log.has(eventId(2))).toBe(false)
    expect(logger.warnings).toEqual(['Skipped 2 unreadable lines in the delivered log.'])
  })

  it('T-3.90 skips a line that is JSON but not a delivered entry', async () => {
    const file = join(await makeTempDir(), 'delivered.jsonl')
    await writeFile(file, '{"eventId":"not-a-uuid"}\n{"eventId":"' + eventId(1) + '","extra":1}\n' + line(eventId(2)))
    const logger = recordingLogger()

    const log = await JsonlDeliveredLog.open(file, logger)

    expect(log.has('not-a-uuid')).toBe(false)
    expect(log.has(eventId(1))).toBe(false)
    expect(log.has(eventId(2))).toBe(true)
    expect(logger.warnings).toEqual(['Skipped 2 unreadable lines in the delivered log.'])
  })

  it('T-3.90 starts the next entry on a new line after a partial last line', async () => {
    const file = join(await makeTempDir(), 'delivered.jsonl')
    await writeFile(file, line(eventId(1)) + '{"eventId":"0000')

    await (await JsonlDeliveredLog.open(file, recordingLogger())).add(eventId(2))
    const reopened = await JsonlDeliveredLog.open(file, recordingLogger())

    expect(reopened.has(eventId(1))).toBe(true)
    expect(reopened.has(eventId(2))).toBe(true)
  })

  it('T-3.90 opens empty when the file and folder are missing, and add creates them and keeps the id after reopening', async () => {
    const file = join(await makeTempDir(), 'missing', 'delivered.jsonl')
    const logger = recordingLogger()

    const log = await JsonlDeliveredLog.open(file, logger)
    expect(log.has(eventId(1))).toBe(false)
    await log.add(eventId(1))

    expect(log.has(eventId(1))).toBe(true)
    expect(await readFile(file, 'utf8')).toBe(line(eventId(1)))
    expect((await JsonlDeliveredLog.open(file, logger)).has(eventId(1))).toBe(true)
    expect(logger.warnings).toEqual([])
  })
})
