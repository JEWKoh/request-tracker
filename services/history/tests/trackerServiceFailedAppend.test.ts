import { describe, expect, it, vi } from 'vitest'
import type { EventWriter } from '../src/repositories/EventStore.js'
import { TrackerService } from '../src/services/TrackerService.js'
import { counterIds, FIXED_NOW } from './support.js'

describe('TrackerService when the event log cannot be written', () => {
  it('T-4.31 rejects a create and neither publishes the event nor hands it to the outbox', async () => {
    const store: EventWriter & { readAll(): [] } = { readAll: () => [], append: async () => Promise.reject(new Error('The disk is full')) }
    const publisher = { publish: vi.fn() }
    const outbox = { enqueue: vi.fn() }
    const service = new TrackerService(store, { now: () => FIXED_NOW }, counterIds(), publisher, outbox)

    await expect(service.createRequest({ title: 'Fix printer', actor: 'Alice' })).rejects.toThrow('The disk is full')

    expect(publisher.publish).not.toHaveBeenCalled()
    expect(outbox.enqueue).not.toHaveBeenCalled()
  })
})
