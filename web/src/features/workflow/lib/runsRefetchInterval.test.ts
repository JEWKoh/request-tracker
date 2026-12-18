import { describe, expect, it } from 'vitest'
import { REQUEST_A, REQUEST_B } from '../../requests/testing'
import { run } from '../testing'
import { runsRefetchInterval, trackFirstSeen } from './runsRefetchInterval'

const NOW = 1_000_000

function input(overrides: Partial<Parameters<typeof runsRefetchInterval>[0]> = {}): Parameters<typeof runsRefetchInterval>[0] {
  return {
    status: 'success',
    failureCount: 0,
    runs: [],
    requestIds: [],
    firstSeen: new Map(),
    now: NOW,
    random: () => 0.5,
    ...overrides,
  }
}

describe('runsRefetchInterval', () => {
  it('T-3.100 polls every 2000 ms while a run is pending', () => {
    expect(runsRefetchInterval(input({ runs: [run(1, REQUEST_A, 'pending')], requestIds: [REQUEST_A] }))).toBe(2000)
  })

  it('T-3.100 polls every 2000 ms while a run is running', () => {
    expect(runsRefetchInterval(input({ runs: [run(1, REQUEST_A, 'running')], requestIds: [REQUEST_A] }))).toBe(2000)
  })

  it('T-3.100 polls every 2000 ms for a request with no run that was first seen 10 s ago', () => {
    const firstSeen = new Map([[REQUEST_A, NOW - 10_000]])

    expect(runsRefetchInterval(input({ requestIds: [REQUEST_A], firstSeen }))).toBe(2000)
  })

  it('T-3.100 polls for a request with no run until 30 s have passed, and not after', () => {
    const at = (age: number) =>
      runsRefetchInterval(input({ requestIds: [REQUEST_A], firstSeen: new Map([[REQUEST_A, NOW - age]]) }))

    expect(at(29_999)).toBe(2000)
    expect(at(30_000)).toBe(false)
    expect(at(90_000)).toBe(false)
  })

  it('T-3.100 treats a request that is not in firstSeen as first seen now', () => {
    expect(runsRefetchInterval(input({ requestIds: [REQUEST_A] }))).toBe(2000)
  })

  it('T-3.100 stops when every run is finished and every request has a run', () => {
    const runs = [run(1, REQUEST_A, 'succeeded'), run(2, REQUEST_B, 'failed', 3)]

    expect(runsRefetchInterval(input({ runs, requestIds: [REQUEST_A, REQUEST_B] }))).toBe(false)
  })

  it('T-3.100 stops when there are no runs and no requests', () => {
    expect(runsRefetchInterval(input())).toBe(false)
  })

  it('T-3.100 keeps polling for a pending run even when another request has been waiting over 30 s', () => {
    const runs = [run(1, REQUEST_A, 'running')]
    const firstSeen = new Map([[REQUEST_B, NOW - 60_000]])

    expect(runsRefetchInterval(input({ runs, requestIds: [REQUEST_A, REQUEST_B], firstSeen }))).toBe(2000)
  })

  it('T-3.100 ignores a run for a request that is not in the list when deciding to stop waiting', () => {
    expect(runsRefetchInterval(input({ runs: [run(1, REQUEST_B, 'succeeded')], requestIds: [REQUEST_A] }))).toBe(2000)
  })

  it.each([
    [1, 0, 500],
    [2, 0, 1000],
    [10, 0, 15_000],
    [1, 1, 1000],
    [2, 1, 2000],
    [10, 1, 30_000],
  ])('T-3.118 waits the backoff delay after a failed fetch (failureCount %i, random %f)', (failureCount, random, delay) => {
    const result = runsRefetchInterval(input({ status: 'error', failureCount, random: () => random }))

    expect(result).toBe(delay)
  })

  it('T-3.118 never waits more than 30 000 ms, however many fetches failed', () => {
    expect(runsRefetchInterval(input({ status: 'error', failureCount: 500, random: () => 1 }))).toBe(30_000)
  })

  it('T-3.118 backs off instead of polling when the last fetch failed, even with a pending run', () => {
    const runs = [run(1, REQUEST_A, 'pending')]

    expect(runsRefetchInterval(input({ status: 'error', failureCount: 1, runs, requestIds: [REQUEST_A], random: () => 0 }))).toBe(500)
  })
})

describe('trackFirstSeen', () => {
  it('T-3.119 records the time a request was first seen without a run, and keeps the first time', () => {
    const firstSeen = new Map<string, number>()

    trackFirstSeen(firstSeen, [], [REQUEST_A], 1000)
    trackFirstSeen(firstSeen, [], [REQUEST_A], 5000)

    expect(firstSeen).toEqual(new Map([[REQUEST_A, 1000]]))
  })

  it('T-3.119 forgets a request once it has a run, and a request that left the list', () => {
    const firstSeen = new Map([
      [REQUEST_A, 1000],
      [REQUEST_B, 1000],
    ])

    trackFirstSeen(firstSeen, [run(1, REQUEST_A, 'pending')], [REQUEST_A], 3000)

    expect(firstSeen.size).toBe(0)
  })
})
