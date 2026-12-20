import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assertPortFree, generateTokens, PORTS, type ServiceProcess, spawnHistory, spawnRealtime, spawnWorkflow, type Tokens } from '../support/system.js'
import { waitFor } from '../support/waitFor.js'

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  // Stops the service and frees the port and the temp dir, even when a test failed.
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function holdPort(port: number): Promise<void> {
  await assertPortFree(port)
  const holder: Server = createServer()
  await new Promise<void>((resolve, reject) => {
    holder.once('error', reject)
    holder.listen(port, '127.0.0.1', resolve)
  })
  cleanups.push(() => new Promise<void>((resolve) => holder.close(() => resolve())))
}

async function tempDataDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'request-tracker-startup-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  return dir
}

// Starts the service while its port is held, and checks that it says why it cannot start and exits with 1.
async function expectFailureToStart(
  port: number,
  spawnService: (tokens: Tokens, dataDir: string) => ServiceProcess,
  startedMessage: string,
): Promise<void> {
  await holdPort(port)
  const tokens = generateTokens()
  const service = spawnService(tokens, await tempDataDir())
  cleanups.push(() => service.stop())

  let result: { code: number | null } | undefined
  void service.exitCode.then((code) => (result = { code }))
  await waitFor(() => result, { timeoutMs: 10_000, description: 'the service to exit' })

  const output = service.output()
  expect(result?.code).toBe(1)
  expect(output).toMatch(/address already in use/i)
  expect(output).not.toContain(startedMessage)
  for (const token of Object.values(tokens)) expect(output).not.toContain(token)
}

describe('services fail visibly when the port is taken', () => {
  it('T-4.15 history exits with code 1 and does not say it is listening', async () => {
    await expectFailureToStart(PORTS.history, (tokens, dataDir) => spawnHistory({ tokens, dataDir }), 'listening')
  })

  it('T-4.16 realtime exits with code 1 and does not say it is listening', async () => {
    await expectFailureToStart(PORTS.realtime, (tokens) => spawnRealtime({ tokens }), 'listening')
  })

  it('T-4.17 workflow exits with code 1 and does not say Uvicorn is running', async () => {
    await expectFailureToStart(PORTS.workflow, (tokens, dataDir) => spawnWorkflow({ tokens, dataDir }), 'Uvicorn running')
  })
})
