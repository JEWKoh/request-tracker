import { access } from 'node:fs/promises'
import { test as base } from '@playwright/test'
import { PORTS, startSystem, type System } from '../support/system.js'

// Starts realtime, workflow and history with tokens generated for this run and a new temp data dir, before the
// first test. It stops them and removes the dir after the last test, and when a test fails.
// The tokens stay in this process and in the service processes. The browser never gets one.
export const test = base.extend<object, { system: System }>({
  system: [
    async ({}, use) => {
      const system = await startSystem()
      try {
        // A new data dir means no requests yet.
        const response = await fetch(`http://127.0.0.1:${PORTS.history}/requests`)
        const body = (await response.json()) as { requests: unknown[] }
        if (body.requests.length !== 0) throw new Error(`Expected a clean event log, found ${body.requests.length} requests.`)
        await use(system)
      } finally {
        await system.stop()
      }
      // T-4.43: the temp data dir is gone after the last test. A failure here fails the run.
      const stillThere = await access(system.dataRoot).then(
        () => true,
        () => false,
      )
      if (stillThere) throw new Error(`The temp data dir ${system.dataRoot} was not removed after the last test.`)
    },
    { scope: 'worker', auto: true },
  ],
})

export { expect } from '@playwright/test'
