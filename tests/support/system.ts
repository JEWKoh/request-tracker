import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { waitFor } from './waitFor.js'

export const PORTS = { web: 3000, history: 3001, realtime: 3002, workflow: 8000 } as const
export const WEB_ORIGIN = 'http://127.0.0.1:3000'

export type Tokens = { historyToRealtime: string; historyToWorkflow: string; workflowToHistory: string }

// 64 hex characters each, generated for every run and passed to the services in their environment only.
export function generateTokens(): Tokens {
  const token = () => randomBytes(32).toString('hex')
  return { historyToRealtime: token(), historyToWorkflow: token(), workflowToHistory: token() }
}

export interface ServiceProcess {
  stop(): Promise<void>
  readonly exitCode: Promise<number | null>
  // Captured stdout and stderr. The services never log tokens.
  output(): string
}

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const HOST = '127.0.0.1'
const READY_TIMEOUT_MS = 15_000
const KILL_AFTER_MS = 5_000

// The child gets only PATH and the variables the service needs. No .env file is passed to the Node services.
function launch(command: string, args: string[], cwd: string, env: Record<string, string>): ServiceProcess {
  // A process group of its own, so that stop() also ends anything the command started.
  const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  let captured = ''
  child.stdout.on('data', (chunk: Buffer) => (captured += chunk.toString()))
  child.stderr.on('data', (chunk: Buffer) => (captured += chunk.toString()))
  let exited = false
  const exitCode = new Promise<number | null>((resolve) => {
    child.once('error', (error) => {
      captured += `${error.message}\n`
      exited = true
      resolve(null)
    })
    child.once('close', (code) => {
      exited = true
      resolve(code)
    })
  })
  const signalGroup = (signal: NodeJS.Signals) => {
    if (child.pid === undefined) return
    try {
      process.kill(-child.pid, signal)
    } catch {
      // The group is already gone.
    }
  }
  return {
    exitCode,
    output: () => captured,
    async stop() {
      if (exited) return
      signalGroup('SIGTERM')
      const timer = setTimeout(() => signalGroup('SIGKILL'), KILL_AFTER_MS)
      try {
        await exitCode
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

function baseEnv(): Record<string, string> {
  return { PATH: process.env.PATH ?? '', WEB_ORIGIN }
}

// spawn* start the real entry point and return at once. start* below wait until /health answers.
export function spawnHistory(opts: { tokens: Tokens; dataDir: string }): ServiceProcess {
  const env = {
    ...baseEnv(),
    REALTIME_URL: `http://${HOST}:${PORTS.realtime}`,
    WORKFLOW_URL: `http://${HOST}:${PORTS.workflow}`,
    HISTORY_TO_REALTIME_TOKEN: opts.tokens.historyToRealtime,
    HISTORY_TO_WORKFLOW_TOKEN: opts.tokens.historyToWorkflow,
    WORKFLOW_TO_HISTORY_TOKEN: opts.tokens.workflowToHistory,
  }
  return launch(join(ROOT, 'node_modules/.bin/tsx'), ['src/server.ts', '--data-dir', opts.dataDir], join(ROOT, 'services/history'), env)
}

export function spawnRealtime(opts: { tokens: Tokens }): ServiceProcess {
  const env = { ...baseEnv(), HISTORY_TO_REALTIME_TOKEN: opts.tokens.historyToRealtime }
  return launch(join(ROOT, 'node_modules/.bin/tsx'), ['src/server.ts'], join(ROOT, 'services/realtime'), env)
}

export function spawnWorkflow(opts: { tokens: Tokens; dataDir: string }): ServiceProcess {
  // workflow merges services/workflow/.env under its environment, and the environment wins, so a developer's .env cannot replace a test token.
  const env = {
    ...baseEnv(),
    HISTORY_URL: `http://${HOST}:${PORTS.history}`,
    HISTORY_TO_WORKFLOW_TOKEN: opts.tokens.historyToWorkflow,
    WORKFLOW_TO_HISTORY_TOKEN: opts.tokens.workflowToHistory,
    PYTHONPATH: 'src',
    PYTHONUNBUFFERED: '1',
  }
  const cwd = join(ROOT, 'services/workflow')
  return launch(join(cwd, '.venv/bin/python'), ['-m', 'workflow', '--data-dir', opts.dataDir], cwd, env)
}

// Fails when something already answers on the port, such as a running `npm run dev`, so a test never reaches an old process.
export async function assertPortFree(port: number): Promise<void> {
  const inUse = await new Promise<boolean>((resolve) => {
    const socket = connect({ host: HOST, port })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
  if (inUse) throw new Error(`Port ${port} is already in use. Stop what is running there, such as npm run dev, and run the tests again.`)
}

async function isHealthy(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://${HOST}:${port}/health`, { signal: AbortSignal.timeout(1_000) })
    return response.status === 200
  } catch {
    return false
  }
}

async function ready(service: ServiceProcess, name: string, port: number): Promise<ServiceProcess> {
  const healthy = waitFor(() => isHealthy(port), { timeoutMs: READY_TIMEOUT_MS, description: `${name} to answer /health` })
  const exited = service.exitCode.then((code) => {
    throw new Error(`${name} exited with code ${code} before it answered /health`)
  })
  // Whichever promise loses the race must not become an unhandled rejection.
  healthy.catch(() => undefined)
  exited.catch(() => undefined)
  try {
    await Promise.race([healthy, exited])
  } catch (error) {
    await service.stop()
    throw new Error(`${error instanceof Error ? error.message : String(error)}\nOutput of ${name}:\n${service.output()}`)
  }
  return service
}

async function start(name: string, port: number, spawnService: () => ServiceProcess): Promise<ServiceProcess> {
  await assertPortFree(port)
  return ready(spawnService(), name, port)
}

export const startHistory = (opts: { tokens: Tokens; dataDir: string }) => start('history', PORTS.history, () => spawnHistory(opts))
export const startRealtime = (opts: { tokens: Tokens }) => start('realtime', PORTS.realtime, () => spawnRealtime(opts))
export const startWorkflow = (opts: { tokens: Tokens; dataDir: string }) => start('workflow', PORTS.workflow, () => spawnWorkflow(opts))

export type System = {
  tokens: Tokens
  // The temp dir that holds the data of every service. It is removed by stop().
  dataRoot: string
  // Captured output of history, for tests that wait for a line it logs. It never holds a token.
  historyOutput(): string
  stopWorkflow(): Promise<void>
  // The same data dir, so runs resume.
  startWorkflow(): Promise<void>
  // Stops every process and removes the temp dir.
  stop(): Promise<void>
}

export async function startSystem(): Promise<System> {
  const tokens = generateTokens()
  const root = await mkdtemp(join(tmpdir(), 'request-tracker-'))
  const historyDir = join(root, 'history')
  const workflowDir = join(root, 'workflow')
  let history: ServiceProcess | undefined
  let realtime: ServiceProcess | undefined
  let workflow: ServiceProcess | undefined

  const stopWorkflow = async () => {
    await workflow?.stop()
    workflow = undefined
  }
  const stop = async () => {
    await Promise.all([history?.stop(), realtime?.stop(), workflow?.stop()])
    history = realtime = workflow = undefined
    await rm(root, { recursive: true, force: true })
  }

  try {
    await mkdir(historyDir)
    await mkdir(workflowDir)
    realtime = await startRealtime({ tokens })
    workflow = await startWorkflow({ tokens, dataDir: workflowDir })
    history = await startHistory({ tokens, dataDir: historyDir })
  } catch (error) {
    await stop()
    throw error
  }

  return {
    tokens,
    dataRoot: root,
    historyOutput: () => history?.output() ?? '',
    stopWorkflow,
    async startWorkflow() {
      workflow ??= await startWorkflow({ tokens, dataDir: workflowDir })
    },
    stop,
  }
}
