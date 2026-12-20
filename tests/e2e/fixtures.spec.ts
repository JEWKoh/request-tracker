import { PORTS } from '../support/system.js'
import { expect, test } from './fixtures.js'

// The fixture also checks that the event log is empty before the first test, and removes the temp data dir
// after the last one. The first is checked in the fixture, and the removal is done by `System.stop()`.
test('T-4.43 history, realtime and workflow answer /health before the first test', async ({ request }) => {
  for (const [name, port] of [
    ['history', PORTS.history],
    ['realtime', PORTS.realtime],
    ['workflow', PORTS.workflow],
  ] as const) {
    const response = await request.get(`http://127.0.0.1:${port}/health`)
    expect(response.status(), `${name} /health`).toBe(200)
  }
})
