import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runsClientContract, type RunsHarness } from '../testing'
import { REQUEST_A, REQUEST_B } from '../../requests/testing'
import { DemoRunsClient, type DemoRunsSource } from './DemoRunsClient'

type Created = Parameters<Parameters<DemoRunsSource['onCreated']>[0]>[0]

// A source that the test drives: `emit` is a request being created in this tab.
function fakeSource(assignOnCall: DemoRunsSource['assignOnCall'] = async () => 'assigned') {
  const listeners = new Set<(created: Created) => void>()
  const source = {
    onCreated: vi.fn((listener: (created: Created) => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }),
    assignOnCall: vi.fn(assignOnCall),
  }
  const emit = (requestId: string, priority: Created['priority']) => listeners.forEach((listener) => listener({ requestId, priority }))
  return { source, emit, listenerCount: () => listeners.size }
}

function makeIds() {
  let n = 0
  return () => `30000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
}

const setTimer = (callback: () => void, ms: number) => setTimeout(callback, ms)

function setup(assignOnCall?: DemoRunsSource['assignOnCall']) {
  const { source, emit, listenerCount } = fakeSource(assignOnCall)
  const onAssigned = vi.fn()
  const onChange = vi.fn()
  const client = new DemoRunsClient({ source, onAssigned, onChange, setTimer, newId: makeIds() })
  const stop = client.start()
  return { client, source, emit, onAssigned, onChange, stop, listenerCount }
}

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const statusOf = async (client: DemoRunsClient) => (await client.listRuns()).map((run) => [run.status, run.attempts])

// The contract with timers that never fire, so a new run stays pending.
runsClientContract('T-3.115', 'DemoRunsClient', (): RunsHarness => {
  const { source, emit } = fakeSource()
  const client = new DemoRunsClient({ source, onAssigned: () => {}, onChange: () => {}, setTimer: () => 0, newId: () => crypto.randomUUID() })
  client.start()
  return { client, addRun: async (requestId) => emit(requestId, 'normal') }
})

describe('DemoRunsClient', () => {
  it('T-3.111 moves a high priority run from pending to running at 1 s and to succeeded at 2 s, and assigns on-call once', async () => {
    const { client, source, emit, onAssigned } = setup()

    emit(REQUEST_A, 'high')
    expect(await statusOf(client)).toEqual([['pending', 0]])
    expect((await client.listRuns())[0]).toMatchObject({ requestId: REQUEST_A })

    await advance(999)
    expect(await statusOf(client)).toEqual([['pending', 0]])
    await advance(1)
    expect(await statusOf(client)).toEqual([['running', 1]])
    expect(source.assignOnCall).not.toHaveBeenCalled()

    await advance(999)
    expect(await statusOf(client)).toEqual([['running', 1]])
    await advance(1)

    expect(await statusOf(client)).toEqual([['succeeded', 1]])
    expect(source.assignOnCall).toHaveBeenCalledTimes(1)
    expect(source.assignOnCall).toHaveBeenCalledWith(REQUEST_A)
    expect(onAssigned).toHaveBeenCalledTimes(1)
    expect(onAssigned).toHaveBeenCalledWith(REQUEST_A)

    await advance(60_000)
    expect(source.assignOnCall).toHaveBeenCalledTimes(1)
    expect(await statusOf(client)).toEqual([['succeeded', 1]])
  })

  it('T-3.111 keeps the run running until the assignment has finished', async () => {
    let finish!: (result: 'assigned') => void
    const { client, emit, onAssigned } = setup(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )

    emit(REQUEST_A, 'high')
    await advance(2000)
    expect(await statusOf(client)).toEqual([['running', 1]])
    expect(onAssigned).not.toHaveBeenCalled()

    finish('assigned')
    await advance(0)

    expect(await statusOf(client)).toEqual([['succeeded', 1]])
    expect(onAssigned).toHaveBeenCalledTimes(1)
  })

  it('T-3.111 calls onChange when a run is created, when it starts running and when it succeeds, so the page can read each step', async () => {
    const { client, emit, onChange } = setup()
    expect(onChange).not.toHaveBeenCalled()

    emit(REQUEST_A, 'low')
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(await statusOf(client)).toEqual([['pending', 0]])

    await advance(999)
    expect(onChange).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(await statusOf(client)).toEqual([['running', 1]])

    await advance(1000)
    expect(onChange).toHaveBeenCalledTimes(3)
    expect(await statusOf(client)).toEqual([['succeeded', 1]])

    await advance(60_000)
    expect(onChange).toHaveBeenCalledTimes(3)
  })

  it('T-3.111 calls onAssigned before the run succeeds, and onChange after, so the page reads the assignment and the finished run', async () => {
    const order: string[] = []
    const { emit, onAssigned, onChange } = setup()
    onAssigned.mockImplementation(() => order.push('assigned'))
    onChange.mockImplementation(() => order.push('change'))

    emit(REQUEST_A, 'high')
    await advance(2000)

    expect(order).toEqual(['change', 'change', 'assigned', 'change'])
  })

  it('T-3.113 still calls onChange when the run succeeds after the source rejects', async () => {
    const { emit, onChange } = setup(async () => {
      throw new Error('storage exploded')
    })

    emit(REQUEST_A, 'high')
    await advance(2000)

    expect(onChange).toHaveBeenCalledTimes(3)
  })

  it('T-3.112 gives a low priority request the same timings and never assigns', async () => {
    const { client, source, emit, onAssigned } = setup()

    emit(REQUEST_A, 'low')
    expect(await statusOf(client)).toEqual([['pending', 0]])
    await advance(1000)
    expect(await statusOf(client)).toEqual([['running', 1]])
    await advance(1000)

    expect(await statusOf(client)).toEqual([['succeeded', 1]])
    expect(source.assignOnCall).not.toHaveBeenCalled()
    expect(onAssigned).not.toHaveBeenCalled()
  })

  it('T-3.112 gives a normal priority request the same timings and never assigns', async () => {
    const { client, source, emit } = setup()

    emit(REQUEST_A, 'normal')
    await advance(2000)

    expect(await statusOf(client)).toEqual([['succeeded', 1]])
    expect(source.assignOnCall).not.toHaveBeenCalled()
  })

  it('T-3.113 succeeds the run and does not call onAssigned when the source resolves "nothing_to_do"', async () => {
    const { client, source, emit, onAssigned } = setup(async () => 'nothing_to_do')

    emit(REQUEST_A, 'high')
    await advance(2000)

    expect(source.assignOnCall).toHaveBeenCalledTimes(1)
    expect(await statusOf(client)).toEqual([['succeeded', 1]])
    expect(onAssigned).not.toHaveBeenCalled()
  })

  it('T-3.113 succeeds the run and does not call onAssigned when the source rejects, because the mock never fails a run', async () => {
    const { client, emit, onAssigned } = setup(async () => {
      throw new Error('storage exploded')
    })

    emit(REQUEST_A, 'high')
    await advance(2000)

    expect(await statusOf(client)).toEqual([['succeeded', 1]])
    expect(onAssigned).not.toHaveBeenCalled()
  })

  it('T-3.111 makes one run for each request, in the order they were created, with ids from newId', async () => {
    const { client, emit } = setup()

    emit(REQUEST_B, 'low')
    await advance(500)
    emit(REQUEST_A, 'high')

    const runs = await client.listRuns()
    expect(runs.map((run) => run.requestId)).toEqual([REQUEST_B, REQUEST_A])
    expect(new Set(runs.flatMap((run) => [run.id, run.eventId])).size).toBe(4)
    expect(runs.map((run) => run.status)).toEqual(['pending', 'pending'])

    await advance(500)
    expect((await client.listRuns()).map((run) => run.status)).toEqual(['running', 'pending'])
    await advance(500)
    expect((await client.listRuns()).map((run) => run.status)).toEqual(['running', 'running'])
  })

  it('T-3.111 stops making runs after the function that start returned is called', async () => {
    const { client, emit, stop, listenerCount } = setup()
    expect(listenerCount()).toBe(1)

    stop()
    emit(REQUEST_A, 'high')

    expect(listenerCount()).toBe(0)
    expect(await client.listRuns()).toEqual([])
  })

  it('T-3.111 uses the step length it was given', async () => {
    const { source, emit } = fakeSource()
    const client = new DemoRunsClient({ source, onAssigned: () => {}, onChange: () => {}, setTimer, newId: makeIds(), stepMs: 50 })
    client.start()

    emit(REQUEST_A, 'low')
    await advance(49)
    expect(await statusOf(client)).toEqual([['pending', 0]])
    await advance(1)
    expect(await statusOf(client)).toEqual([['running', 1]])
    await advance(50)
    expect(await statusOf(client)).toEqual([['succeeded', 1]])
  })

  it('T-3.114 writes nothing to localStorage, and a new client starts with no runs', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { client, emit } = setup()

    emit(REQUEST_A, 'high')
    await advance(2000)

    expect(await statusOf(client)).toEqual([['succeeded', 1]])
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
    const { client: fresh } = setup()
    expect(await fresh.listRuns()).toEqual([])
  })

  it('T-3.111 returns copies, so changing a result does not change the run', async () => {
    const { client, emit } = setup()
    emit(REQUEST_A, 'low')

    const [first] = await client.listRuns()
    first.status = 'failed'

    expect((await client.listRuns())[0].status).toBe('pending')
  })
})
