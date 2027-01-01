import { describe, expect, it } from 'vitest'
import { assertDraftsMatchLog, type Draft, type DraftRecord } from '../src/domain/draft.js'
import type { Event } from '../src/domain/types.js'
import { DraftService } from '../src/services/DraftService.js'
import { type DraftWrites, TrackerService } from '../src/services/TrackerService.js'
import { BASE_VALUES, DRAFT_1 } from './draftRecords.js'
import { created, eventId, REQUEST_A, REQUEST_B, updated } from './events.js'
import { counterIds, FIXED_NOW } from './support.js'

describe('DraftService with a narrow DraftWrites', () => {
  it('T-6.23 creates, edits and merges a draft with a fake DraftWrites and no TrackerService, appending one request.updated', async () => {
    const events: Event[] = [created(1, REQUEST_A, 'Fix printer')]
    const appended: { requestId: string; actor: unknown; changes: unknown }[] = []
    const writes: DraftWrites = {
      exclusive: (write) =>
        write(async (requestId, actor, changes) => {
          appended.push({ requestId, actor, changes })
          const event = updated(events.length + 1, requestId, changes, actor)
          events.push(event)
          return event
        }),
    }
    const records: DraftRecord[] = []
    const store = { readAll: () => records, append: async (record: DraftRecord) => void records.push(record) }
    const service = new DraftService(writes, { readAll: () => events }, store, { now: () => FIXED_NOW }, counterIds())

    const draft: Draft = await service.create(REQUEST_A, { actor: 'Alice', eventId: eventId(1) })
    const edited = await service.edit(draft.id, { actor: 'Alice', changes: { priority: 'high' } })
    const merged = await service.merge(draft.id, { actor: 'Alice' })

    expect(edited.values).toEqual({ ...BASE_VALUES, priority: 'high' })
    expect(merged.event?.type).toBe('request.updated')
    expect(appended).toEqual([{ requestId: REQUEST_A, actor: 'Alice', changes: { priority: 'high' } }])
    expect(events).toHaveLength(2)
  })

  it('T-6.24 does not let code outside TrackerService call append or runExclusive', () => {
    const service = new TrackerService({ readAll: () => [], append: async () => undefined }, { now: () => FIXED_NOW }, counterIds(), { publish: () => undefined }, { enqueue: () => undefined })
    // @ts-expect-error append is private
    expect(typeof service.append).toBe('function')
    // @ts-expect-error runExclusive is private
    expect(typeof service.runExclusive).toBe('function')
  })
})

describe('assertDraftsMatchLog', () => {
  // An event whose id is read through a getter, so the reads can be counted.
  function countedEvents(count: number): { events: Event[]; reads: () => number } {
    let reads = 0
    const events = Array.from({ length: count }, (_, index) => {
      const event = { ...(index === 0 ? created(1, REQUEST_A, 'Fix printer') : updated(index + 1, REQUEST_A, { title: `T${index}` })) }
      const { id } = event
      Object.defineProperty(event, 'id', { get: () => (reads += 1, id), enumerable: true })
      return event
    })
    return { events, reads: () => reads }
  }

  function drafts(count: number, branchEventId: string): Draft[] {
    return Array.from({ length: count }, (_, index) => ({ id: `${DRAFT_1}-${index}`, requestId: REQUEST_A, branchEventId, values: BASE_VALUES, merged: false }))
  }

  it('T-6.25 reads event ids at most 4 times the events plus the drafts for 5000 events and 2000 drafts, and still throws for a missing branch event or request', () => {
    const { events, reads } = countedEvents(5000)
    assertDraftsMatchLog(drafts(2000, eventId(4000)), events)
    expect(reads()).toBeLessThanOrEqual(4 * 5000 + 2000)

    expect(() => assertDraftsMatchLog(drafts(1, eventId(9999)), events)).toThrow(/not in the event log/)
    expect(() => assertDraftsMatchLog([{ ...drafts(1, eventId(1))[0]!, requestId: REQUEST_B }], events)).toThrow(/not in the event log/)
  })
})
