import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpEventPublisher } from '../src/services/HttpEventPublisher.js'
import { created } from './events.js'
import { startRedirectServers, type RedirectServers } from './redirectServers.js'
import { buildApp, makeTempDir, recordingLogger, recordingPublisher, removeTempDirs } from './support.js'

const TOKEN = randomBytes(16).toString('hex')

let servers: RedirectServers

beforeEach(async () => {
  servers = await startRedirectServers()
})

afterEach(async () => {
  await servers.close()
  await removeTempDirs()
})

describe('HttpEventPublisher and a redirect', () => {
  it('T-4.39 follows no redirect, so the second server receives no request, and the warning names TypeError and holds no token', async () => {
    const logger = recordingLogger()

    new HttpEventPublisher(servers.redirectorUrl, TOKEN, fetch, logger).publish(created(7, '00000000-0000-4000-8000-00000000000a', 'Fix printer'))

    await vi.waitFor(() => expect(logger.warnings).toHaveLength(1))
    expect(logger.warnings[0]).toBe('Publishing event seq 7 to realtime failed: TypeError.')
    expect(JSON.stringify(logger.warnings)).not.toContain(TOKEN)
    expect(servers.targetHits).toEqual([])
  })

  it('T-4.40 answers POST /requests with 201 and the same body as when publishing succeeds, and the redirect target gets nothing', async () => {
    const logger = recordingLogger()
    const redirected = await buildApp(join(await makeTempDir(), 'events.jsonl'), {
      publisher: new HttpEventPublisher(servers.redirectorUrl, TOKEN, fetch, logger),
    })
    const baseline = await buildApp(join(await makeTempDir(), 'events.jsonl'), { publisher: recordingPublisher() })
    const body = { title: 'Fix printer', actor: 'Alice' }

    const response = await request(redirected).post('/requests').send(body)
    const expected = await request(baseline).post('/requests').send(body)

    expect(response.status).toBe(201)
    expect(response.body).toEqual(expected.body)
    await vi.waitFor(() => expect(logger.warnings).toHaveLength(1))
    expect(servers.targetHits).toEqual([])
  })
})
