import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Event } from '../src/domain/types.js'
import type { DeliveredLog } from '../src/repositories/DeliveredLog.js'
import { HttpWorkflowDelivery } from '../src/services/HttpWorkflowDelivery.js'
import { Outbox } from '../src/services/Outbox.js'
import type { DeliveryResult, WorkflowDelivery } from '../src/services/WorkflowDelivery.js'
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

const OK: DeliveryResult = { ok: true }
const UNAVAILABLE: DeliveryResult = { ok: false, reason: 'status 503', rejected: false }
const REJECTED: DeliveryResult = { ok: false, reason: 'status 422', rejected: true }
const NETWORK: DeliveryResult = { ok: false, reason: 'TypeError', rejected: false }

// A delivery whose answers are given in order, the last one repeating. Each call is recorded by event seq.
function scriptedDelivery(...answers: DeliveryResult[]): WorkflowDelivery & { seqs: number[] } {
  const seqs: number[] = []
  return {
    seqs,
    deliver: async (event) => {
      seqs.push(event.seq)
      return (answers.length > 1 ? answers.shift() : answers[0]) as DeliveryResult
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
    const resolvers: ((value: DeliveryResult) => void)[] = []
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
    resolvers[0]?.(OK)
    await vi.advanceTimersByTimeAsync(0)
    expect(seqs).toEqual([1, 2])
    resolvers[1]?.(OK)
    await vi.advanceTimersByTimeAsync(0)

    expect(delivered.ids).toEqual([events[0]?.id, events[1]?.id])
  })

  it('T-3.83 retries a failed delivery after exactly 5 seconds, and not before', async () => {
    const delivery = scriptedDelivery(UNAVAILABLE, OK)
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
    const delivery = scriptedDelivery(UNAVAILABLE)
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
    const delivery = scriptedDelivery(OK)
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
    const delivery = scriptedDelivery(OK)
    const logger = recordingLogger()

    new Outbox(reader([event]), delivered, delivery, timers, logger).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(logger.errors).toHaveLength(1)
    expect(ids).toEqual([])
    await vi.advanceTimersByTimeAsync(5000)

    expect(delivery.seqs).toEqual([1, 1])
    expect(ids).toEqual([event.id])
  })

  it('T-3.93 logs one failure line for each of five failed attempts and one success line, with no token', async () => {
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
    expect(logger.warnings).toEqual([
      ...Array<string>(5).fill('Delivering event seq 7 to workflow failed: TypeError.'),
      'Delivered event seq 7 to workflow after 6 attempts.',
    ])
    expect(JSON.stringify([logger.warnings, logger.errors])).not.toContain(token)
  })

  it('T-3.93 logs the status of every failed attempt', async () => {
    const logger = recordingLogger()

    new Outbox(reader([created(3, REQUEST_A, 'A')]), memoryLog(), scriptedDelivery(UNAVAILABLE, { ok: false, reason: 'status 500', rejected: false }), timers, logger).start()
    await vi.advanceTimersByTimeAsync(2 * 5000)

    expect(logger.warnings).toEqual([
      'Delivering event seq 3 to workflow failed: status 503.',
      'Delivering event seq 3 to workflow failed: status 500.',
      'Delivering event seq 3 to workflow failed: status 500.',
    ])
  })

  it('T-3.93 logs nothing for a delivery that succeeds the first time', async () => {
    const logger = recordingLogger()

    new Outbox(reader([created(1, REQUEST_A, 'A')]), memoryLog(), scriptedDelivery(OK), timers, logger).start()
    await vi.advanceTimersByTimeAsync(0)

    expect(logger.warnings).toEqual([])
  })
  it('T-6.2 parks an event after 5 rejections, and no sixth attempt follows', async () => {
    const delivery = scriptedDelivery(REJECTED)
    const delivered = memoryLog()

    new Outbox(reader([created(1, REQUEST_A, 'A')]), delivered, delivery, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(4 * 5000)
    expect(delivery.seqs).toEqual([1, 1, 1, 1, 1])
    await vi.advanceTimersByTimeAsync(10 * 5000)

    expect(delivery.seqs).toHaveLength(5)
    expect(delivered.ids).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('T-6.2 takes the limit from the constructor', async () => {
    const delivery = scriptedDelivery(REJECTED)

    new Outbox(reader([created(1, REQUEST_A, 'A')]), memoryLog(), delivery, timers, recordingLogger(), 5000, 2).start()
    await vi.advanceTimersByTimeAsync(10 * 5000)

    expect(delivery.seqs).toEqual([1, 1])
  })

  it('T-6.3 delivers a second event at once after the first is parked, and records only the second', async () => {
    const first = created(1, REQUEST_A, 'A')
    const second = created(2, REQUEST_B, 'B')
    const delivered = memoryLog()
    const seqs: number[] = []
    const delivery: WorkflowDelivery = {
      deliver: async (event) => {
        seqs.push(event.seq)
        return event.seq === 1 ? REJECTED : OK
      },
    }

    new Outbox(reader([first, second]), delivered, delivery, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(4 * 5000)

    expect(seqs).toEqual([1, 1, 1, 1, 1, 2])
    expect(delivered.ids).toEqual([second.id])
  })

  it('T-6.3 moves to an event enqueued while the parked one waited, in seq order, without waiting for the interval', async () => {
    const delivered = memoryLog()
    const seqs: number[] = []
    const delivery: WorkflowDelivery = {
      deliver: async (event) => {
        seqs.push(event.seq)
        return event.seq === 1 ? REJECTED : OK
      },
    }
    const outbox = new Outbox(reader([created(1, REQUEST_A, 'A')]), delivered, delivery, timers, recordingLogger())

    outbox.start()
    await vi.advanceTimersByTimeAsync(3 * 5000)
    outbox.enqueue(created(2, REQUEST_B, 'B'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(seqs).toEqual([1, 1, 1, 1, 1])
    await vi.advanceTimersByTimeAsync(0)

    expect(seqs).toEqual([1, 1, 1, 1, 1, 2])
  })

  it('T-6.4 never parks 50 network errors then 50 answers of 503, retries every 5000 ms, and delivers at the end', async () => {
    const answers: DeliveryResult[] = [...Array<DeliveryResult>(50).fill(NETWORK), ...Array<DeliveryResult>(50).fill(UNAVAILABLE), OK]
    const delivery = scriptedDelivery(...answers)
    const delivered = memoryLog()
    const event = created(1, REQUEST_A, 'A')

    new Outbox(reader([event]), delivered, delivery, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(4999)
    expect(delivery.seqs).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(delivery.seqs).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(99 * 5000)

    expect(delivery.seqs).toHaveLength(101)
    expect(delivered.ids).toEqual([event.id])
  })

  it('T-6.5 starts the count again after an answer that is not a 4xx', async () => {
    const delivery = scriptedDelivery(REJECTED, REJECTED, REJECTED, REJECTED, UNAVAILABLE, REJECTED, REJECTED, REJECTED, REJECTED, OK)
    const delivered = memoryLog()
    const event = created(1, REQUEST_A, 'A')

    new Outbox(reader([event]), delivered, delivery, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(9 * 5000)

    expect(delivery.seqs).toHaveLength(10)
    expect(delivered.ids).toEqual([event.id])
  })

  it('T-6.5 starts the count again after a network error', async () => {
    const delivery = scriptedDelivery(REJECTED, REJECTED, REJECTED, REJECTED, NETWORK, REJECTED, REJECTED, REJECTED, REJECTED, OK)
    const delivered = memoryLog()

    new Outbox(reader([created(1, REQUEST_A, 'A')]), delivered, delivery, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(9 * 5000)

    expect(delivered.ids).toHaveLength(1)
  })

  it('T-6.6 logs every failed attempt and the parking with the seq and reason, and never the token or a body', async () => {
    const token = randomBytes(32).toString('hex')
    const body = `secret-body-${randomBytes(8).toString('hex')}`
    const fakeFetch: typeof fetch = async () => new Response(`${body} Bearer ${token}`, { status: 422 })
    const delivery = new HttpWorkflowDelivery('http://127.0.0.1:8000', token, fakeFetch)
    const logger = recordingLogger()

    new Outbox(reader([created(9, REQUEST_A, 'A')]), memoryLog(), delivery, timers, logger).start()
    await vi.advanceTimersByTimeAsync(10 * 5000)

    expect(logger.warnings).toEqual(Array<string>(5).fill('Delivering event seq 9 to workflow failed: status 422.'))
    expect(logger.errors).toEqual([
      { message: 'Parked event seq 9 after 5 rejections by workflow: status 422. It is retried after history restarts.', error: undefined },
    ])
    const text = JSON.stringify([logger.warnings, logger.errors])
    expect(text).not.toContain(token)
    expect(text).not.toContain(body)
  })

  it('T-6.7 retries a parked event after a restart, with 5 more attempts before it is parked again', async () => {
    const event = created(1, REQUEST_A, 'A')
    const delivered = memoryLog()
    const first = scriptedDelivery(REJECTED)
    new Outbox(reader([event]), delivered, first, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(10 * 5000)
    expect(first.seqs).toHaveLength(5)

    const second = scriptedDelivery(REJECTED)
    new Outbox(reader([event]), delivered, second, timers, recordingLogger()).start()
    await vi.advanceTimersByTimeAsync(10 * 5000)

    expect(second.seqs).toEqual([1, 1, 1, 1, 1])
  })
})
