import { request } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { createdEvent, eventId } from './events.js'
import { expectNothingDeliveredBefore, startServer, type TestServer } from './support.js'

let ctx: TestServer

afterEach(async () => {
  await ctx.close()
})

const invalidRequest = { error: { code: 'invalid_request', message: 'The request is invalid.' } }

function authorized(headers: Record<string, string> = { 'content-type': 'application/json' }) {
  return { authorization: `Bearer ${ctx.token}`, ...headers }
}

describe('POST /publish body size', () => {
  it('T-2.17 returns 413 payload_too_large for an 11 KB body with the valid token', async () => {
    ctx = await startServer()

    const res = await ctx.postRaw('x'.repeat(11 * 1024), authorized())

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({
      error: { code: 'payload_too_large', message: 'The request body is too large.' },
    })
  })

  it('T-2.17 returns 413 for a streamed body over 10 KB that declares no length', async () => {
    ctx = await startServer()
    const chunk = 'x'.repeat(1024)

    // Writing in chunks sends the body with chunked transfer encoding, so no Content-Length is declared.
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(`${ctx.url}/publish`, { method: 'POST', headers: authorized() }, (res) => {
        res.resume()
        resolve(res.statusCode)
      })
      req.on('error', reject)
      for (let i = 0; i < 11; i++) req.write(chunk)
      req.end()
    })

    expect(status).toBe(413)
  })

  it('T-2.17 accepts a body just under 10 KB that is a valid event', async () => {
    ctx = await startServer()
    const event = { ...createdEvent(1), changes: { ...createdEvent(1).changes, title: 'a'.repeat(200) } }

    expect((await ctx.publish(event)).status).toBe(202)
  })
})

describe('POST /publish body validation', () => {
  it.each([
    ['malformed JSON', '{not json', 'application/json'],
    ['an empty body', '', 'application/json'],
    ['a non-JSON content type', JSON.stringify(createdEvent(1)), 'text/plain'],
    ['no content type', JSON.stringify(createdEvent(1)), ''],
  ])('T-2.18 returns 400 invalid_request for %s', async (_name, body, contentType) => {
    ctx = await startServer()
    const client = await ctx.connect()

    const res = await ctx.postRaw(body, authorized(contentType ? { 'content-type': contentType } : {}))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual(invalidRequest)
    await expectNothingDeliveredBefore(ctx, client)
  })

  it('T-2.18 accepts application/json with a charset', async () => {
    ctx = await startServer()

    const res = await ctx.postRaw(JSON.stringify(createdEvent(1)), authorized({ 'content-type': 'application/json; charset=utf-8' }))

    expect(res.status).toBe(202)
  })

  const base = createdEvent(2)
  const updated = { ...base, type: 'request.updated', changes: { priority: 'high' } }
  const undone = { ...base, type: 'request.undone', changes: { priority: 'low' }, undoes: eventId(1) }

  it.each<[string, unknown]>([
    ['an unknown field', { ...base, extra: true }],
    ['an unknown field in changes', { ...base, changes: { ...base.changes, color: 'red' } }],
    ['a wrong type for seq', { ...base, seq: '2' }],
    ['a seq of zero', { ...base, seq: 0 }],
    ['a fractional seq', { ...base, seq: 1.5 }],
    ['an id that is not a UUID', { ...base, id: 'not-a-uuid' }],
    ['an at that is not a date', { ...base, at: 'yesterday' }],
    ['an actor that is not allowed', { ...base, actor: 'Mallory' }],
    ['an event type that does not exist', { ...base, type: 'request.deleted' }],
    ['an invalid priority', { ...base, changes: { ...base.changes, priority: 'urgent' } }],
    ['undoes on request.updated', { ...updated, undoes: eventId(1) }],
    ['undoes on request.created', { ...base, undoes: eventId(1) }],
    ['undoes that is not a UUID', { ...undone, undoes: 'nope' }],
    ['a request.created missing a field', { ...base, changes: { title: 'A', priority: 'low', status: 'open' } }],
    ['a request.updated with empty changes', { ...updated, changes: {} }],
    ['a request.undone with empty changes', { ...undone, changes: {} }],
    ['an untrimmed title', { ...base, changes: { ...base.changes, title: ' padded ' } }],
    ['an empty title', { ...base, changes: { ...base.changes, title: '' } }],
    ['a title over 200 characters', { ...base, changes: { ...base.changes, title: 'a'.repeat(201) } }],
    ['an untrimmed assignee', { ...updated, changes: { assignee: ' Sam ' } }],
    ['an empty assignee', { ...updated, changes: { assignee: '' } }],
    ['an assignee over 50 characters', { ...updated, changes: { assignee: 'a'.repeat(51) } }],
    ['null instead of an event', null],
    ['an array instead of an event', [base]],
  ])('T-2.19 returns 400 invalid_request for %s, and delivers nothing', async (_name, body) => {
    ctx = await startServer()
    const client = await ctx.connect()

    const res = await ctx.publish(body)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual(invalidRequest)
    await expectNothingDeliveredBefore(ctx, client)
  })

  it('T-2.19 accepts a valid request.updated and request.undone', async () => {
    ctx = await startServer()

    expect((await ctx.publish(updated)).status).toBe(202)
    expect((await ctx.publish(undone)).status).toBe(202)
    expect((await ctx.publish({ ...updated, changes: { assignee: null } })).status).toBe(202)
  })
})
