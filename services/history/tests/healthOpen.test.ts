import { join } from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp, makeTempDir, removeTempDirs, WORKFLOW_TOKEN } from './support.js'

let file: string

beforeEach(async () => {
  file = join(await makeTempDir(), 'events.jsonl')
})

afterEach(removeTempDirs)

describe('GET /health is open to any caller', () => {
  it.each(['/health', '/HEALTH', '/health/'])('T-4.41 answers 200 { "status": "ok" } for %s with the workflow token', async (path) => {
    const app = await buildApp(file)

    const response = await request(app).get(path).set('Authorization', `Bearer ${WORKFLOW_TOKEN}`)

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok' })
  })

  it('T-4.42 still answers GET /requests with 403 forbidden for the workflow token', async () => {
    const app = await buildApp(file)

    const response = await request(app).get('/requests').set('Authorization', `Bearer ${WORKFLOW_TOKEN}`)

    expect(response.status).toBe(403)
    expect(response.body).toEqual({ error: { code: 'forbidden', message: 'Not permitted.' } })
  })
})
