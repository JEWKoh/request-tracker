import { vi, type Mock } from 'vitest'
import type { HealthClient } from '../api/HealthClient'

export type FakeHealthClient = { isUp: Mock<() => Promise<boolean>> }

// A HealthClient that answers each isUp call with the next answer. The last answer repeats once the others are used.
export function fakeHealthClient(...answers: boolean[]): HealthClient & FakeHealthClient {
  let calls = 0
  const isUp = vi.fn(async () => answers[Math.min(calls++, answers.length - 1)] ?? false)
  return { isUp }
}

// A HealthClient whose first answer never arrives, so the service stays in its first state, "checking".
export function unansweredHealthClient(): HealthClient & FakeHealthClient {
  return { isUp: vi.fn(() => new Promise<boolean>(() => {})) }
}
