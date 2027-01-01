import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { JsonlEventStore } from '../src/repositories/JsonlEventStore.js'
import { eventSchema } from '../src/repositories/eventSchema.js'
import { created, eventId, REQUEST_A, undone, updated } from './events.js'
import { makeTempDir, recordingLogger, removeTempDirs } from './support.js'

afterEach(removeTempDirs)

const line = (event: unknown) => JSON.stringify(event) + '\n'

function withoutUndoes(event: object): object {
  const { undoes: _undoes, ...rest } = event as { undoes?: string }
  return rest
}

describe('undoes on request.undone', () => {
  it('T-6.20 rejects an undone event without undoes, accepts it with undoes, and rejects undoes on other events', () => {
    const event = undone(3, REQUEST_A, eventId(2), { priority: 'normal' })

    expect(eventSchema.safeParse(withoutUndoes(event)).success).toBe(false)
    expect(eventSchema.safeParse(event).success).toBe(true)
    expect(eventSchema.safeParse({ ...created(1, REQUEST_A, 'A'), undoes: eventId(2) }).success).toBe(false)
    expect(eventSchema.safeParse({ ...updated(2, REQUEST_A, { priority: 'high' }), undoes: eventId(1) }).success).toBe(false)
  })

  it('T-6.21 fails to start on a stored undone event without undoes, naming the line and no content', async () => {
    const file = join(await makeTempDir(), 'events.jsonl')
    const broken = withoutUndoes(undone(3, REQUEST_A, eventId(2), { priority: 'normal', title: 'secret-title' }))
    await writeFile(file, line(created(1, REQUEST_A, 'Fix printer')) + line(updated(2, REQUEST_A, { priority: 'high' })) + line(broken))

    const error = await JsonlEventStore.open(file, recordingLogger()).catch((caught: Error) => caught)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('Event log line 3 is corrupt.')
    expect((error as Error).message).not.toContain('secret-title')
  })
})
