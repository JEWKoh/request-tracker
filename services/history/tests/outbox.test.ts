import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Event } from '../src/domain/types.js'
import type { DeliveredLog } from '../src/repositories/DeliveredLog.js'
import { HttpWorkflowDelivery } from '../src/services/HttpWorkflowDelivery.js'
import { Outbox } from '../src/services/Outbox.js'
import type { WorkflowDelivery } from '../src/services/WorkflowDelivery.js'
import { created, REQUEST_A, REQUEST_B, updated } from './events.js'
import { recordingLogger } from './support.js'

const REQUEST_C = '00000000-0000-4000-8000-00000000000c'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

// Reads the global setTimeout at call time, so Vitest's fake timers are used.
const timers = { setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms) }

function memoryLog(ids: string[] = []): DeliveredLog & { ids: string[] } {
  return {
    ids,
    has: (id) => ids.includes(id),
    add: async (id) => {
      ids.push(id)
    },
  }
}

// A delivery whose answers are given in order. Each call is recorded by event seq.
function scriptedDelivery(...answers: boolean[]): WorkflowDelivery & { seqs: number[] } {
  const seqs: number[] = []
  return {
    seqs,
    deliver: async (event) => {
      seqs.push(event.seq)
      return answers.length > 1 ? (answers.shift() as boolean) : (answers[0] as boolean)
    },
  }
}

function reader(events: Event[]) {
  return { readAll: () => events }
}

describe('Outbox', () => {
  it('T-3.82 delivers two pending events in seq order, one at a time, and records both ids', async () => {
    const events = [created(1, REQUEST_A, 'A'), created(2, REQUEST_B, 'B')]
    const delivered = memoryLog()
    const resolvers: ((value: boolean) => void)[] = []
    const seqs: number[] = []
    const delivery: WorkflowDelivery = {
      deliver: (event) => {
        seqs.push(event.seq)
        return new Promise((resolve) => resolvers.push(resolve))
      },
    }

    new Outbox(reader(events), delivered, delivery, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(seqs).toEqual([1])
    resolvers[0]?.(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(seqs).toEqual([1, 2])
    resolvers[1]?.(true)
    await vi.advanceTimersByTimeAsync(0)

    expect(delivered.ids).toEqual([events[0]?.id, events[1]?.id])
  })

  it('T-3.83 retries a failed delivery after exactly 5 seconds, and not before', async () => {
    const delivery = scriptedDelivery(false, true)
    const delivered = memoryLog()
    const event = created(1, REQUEST_A, 'A')

    new Outbox(reader([event]), delivered, delivery, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(4999)
    expect(delivery.seqs).toEqual([1])
    await vi.advanceTimersByTimeAsync(1)

    expect(delivery.seqs).toEqual([1, 1])
    expect(delivered.ids).toEqual([event.id])
  })

  it('T-3.84 keeps one timer and retries the first event before trying one enqueued during the wait', async () => {
    const delivery = scriptedDelivery(false)
    const outbox = new Outbox(reader([created(1, REQUEST_A, 'A')]), memoryLog(), delivery, timers, recordingLogger())

    outbox.start()
    await vi.advanceTimersByTimeAsync(1000)
    outbox.enqueue(created(2, REQUEST_B, 'B'))
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBe(1)
    expect(delivery.seqs).toEqual([1])
    await vi.advanceTimersByTimeAsync(4000)

    expect(delivery.seqs).toEqual([1, 1])
    expect(vi.getTimerCount()).toBe(1)
  })

  it('T-3.85 start() queues only undelivered request.created events, in seq order', async () => {
    const events = [
      created(1, REQUEST_A, 'A'),
      updated(2, REQUEST_A, { priority: 'high' }),
      created(3, REQUEST_B, 'B'),
      created(4, REQUEST_C, 'C'),
      updated(5, REQUEST_C, { status: 'done' }),
    ]
    const delivery = scriptedDelivery(true)
    const delivered = memoryLog([events[2]?.id as string])

    new Outbox(reader(events), delivered, delivery, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(0)

    expect(delivery.seqs).toEqual([1, 4])
  })

  it('T-3.92 logs a failed record of delivery, delivers the event again and then records it', async () => {
    const event = created(1, REQUEST_A, 'A')
    const ids: string[] = []
    let failures = 1
    const delivered: DeliveredLog = {
      has: (id) => ids.includes(id),
      add: async (id) => {
        if (failures-- > 0) throw new Error('disk full')
        ids.push(id)
      },
    }
    const delivery = scriptedDelivery(true)
    const logger = recordingLogger()

    new Outbox(reader([event]), delivered, delivery, timers, logger).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(logger.errors).toHaveLength(1)
    expect(ids).toEqual([])
    await vi.advanceTimersByTimeAsync(5000)

    expect(delivery.seqs).toEqual([1, 1])
    expect(ids).toEqual([event.id])
  })

  it('T-3.93 logs one failure line and one success line for five failed attempts and then a success, with no token', async () => {
    const token = randomBytes(32).toString('hex')
    let calls = 0
    // Fails five times with an error that holds the token, then answers 202.
    const fakeFetch: typeof fetch = async () => {
      calls++
      if (calls <= 5) throw new TypeError(`fetch failed with Bearer ${token}`)
      return new Response(null, { status: 202 })
    }
    const delivery = new HttpWorkflowDelivery('http://127.0.0.1:8000', token, fakeFetch)
    const logger = recordingLogger()

    new Outbox(reader([created(7, REQUEST_A, 'A')]), memoryLog(), delivery, timers, logger).start()
    await vi.advanceTimersByTimeAsync(5 * 5000)

    expect(calls).toBe(6)
    expect(logger.warnings).toEqual(['Delivering event seq 7 to workflow failed.', 'Delivered event seq 7 to workflow after 6 attempts.'])
    expect(JSON.stringify([logger.warnings, logger.errors])).not.toContain(token)
  })

  it('T-3.93 logs nothing for a delivery that succeeds the first time', async () => {
    const logger = recordingLogger()

    new Outbox(reader([created(1, REQUEST_A, 'A')]), memoryLog(), scriptedDelivery(true), timers, logger).start()
    await vi.advanceTimersByTimeAsync(0)

    expect(logger.warnings).toEqual([])
  })
})
