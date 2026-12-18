import { vi } from 'vitest'
import type { TrackerClient } from '../api/TrackerClient'

// Lets a test hold a client call open, then release it, without a fixed sleep.
export function deferred() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, release }
}

// The first listRequests call is real. Every later call never finishes, so a test can
// tell a rollback apart from the list being refetched from the server.
export function hangRefetches(client: TrackerClient): void {
  const realList = client.listRequests.bind(client)
  let calls = 0
  vi.spyOn(client, 'listRequests').mockImplementation(() => (++calls === 1 ? realList() : new Promise(() => {})))
}
