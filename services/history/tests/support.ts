import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Logger } from '../src/config/logger.js'
import type { Event } from '../src/domain/types.js'
import { createApp } from '../src/routes/createApp.js'
import type { EventPublisher } from '../src/services/EventPublisher.js'
import type { DeliveryResult, WorkflowDelivery } from '../src/services/WorkflowDelivery.js'

// Helpers shared by the store and API tests.

export const WEB_ORIGIN = 'http://localhost:3000'

// Generated for each test run, so no test depends on a fixed secret.
export const WORKFLOW_TOKEN = randomBytes(32).toString('hex')

export const FIXED_NOW = new Date('2026-01-01T00:00:00.000Z')

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export type RecordingLogger = Logger & { warnings: string[]; errors: unknown[] }

export function recordingLogger(): RecordingLogger {
  const warnings: string[] = []
  const errors: unknown[] = []
  return {
    warnings,
    errors,
    warn: (message) => warnings.push(message),
    error: (message, error) => errors.push({ message, error }),
  }
}

// A counter-based UUID generator, so ids are predictable and unique.
export function counterIds(): () => string {
  let n = 0
  return () => `10000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
}

export type RecordingPublisher = EventPublisher & { published: Event[]; logAtPublish: string[] }

// Records each published event, and the text of the event log file at the moment of the call.
export function recordingPublisher(dataFile?: string): RecordingPublisher {
  const published: Event[] = []
  const logAtPublish: string[] = []
  return {
    published,
    logAtPublish,
    publish: (event) => {
      published.push(event)
      if (dataFile) logAtPublish.push(readFileSync(dataFile, 'utf8'))
    },
  }
}

export type RecordingDelivery = WorkflowDelivery & { delivered: Event[] }

// Records each event handed to workflow. It answers ok, or as if workflow returned 503.
export function recordingDelivery(accepted = true): RecordingDelivery {
  const delivered: Event[] = []
  const result: DeliveryResult = accepted ? { ok: true } : { ok: false, reason: 'status 503', rejected: false }
  return {
    delivered,
    deliver: async (event) => {
      delivered.push(event)
      return result
    },
  }
}

const tempDirs: string[] = []

export async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'history-test-'))
  tempDirs.push(dir)
  return dir
}

export async function removeTempDirs(): Promise<void> {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
}

// Builds the app on a data file, with the delivered log and the drafts file next to it. A restarted app gets a new
// id generator, so tests that write after a restart must pass their own `newId` to avoid
// repeating earlier ids.
export async function buildApp(dataFile: string, overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    webOrigin: WEB_ORIGIN,
    workflowToHistoryToken: WORKFLOW_TOKEN,
    dataFile,
    deliveredFile: join(dirname(dataFile), 'delivered.jsonl'),
    draftsFile: join(dirname(dataFile), 'drafts.jsonl'),
    delivery: recordingDelivery(),
    clock: { now: () => FIXED_NOW },
    newId: counterIds(),
    logger: recordingLogger(),
    publisher: recordingPublisher(),
    ...overrides,
  })
}
