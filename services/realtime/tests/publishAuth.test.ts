import { afterEach, describe, expect, it } from 'vitest'
import { createdEvent } from './events.js'
import { expectNothingDeliveredBefore, randomToken, startServer, type TestServer } from './support.js'

let ctx: TestServer

afterEach(async () => {
  await ctx.close()
})

async function expectUnauthorized(res: Response): Promise<void> {
  expect(res.status).toBe(401)
  expect(await res.json()).toEqual({ error: { code: 'unauthorized', message: 'Unauthorized.' } })
}

describe('POST /publish token check', () => {
  it('T-2.10 returns 401 unauthorized without an Authorization header, and delivers nothing', async () => {
    ctx = await startServer()
    const client = await ctx.connect()

    await expectUnauthorized(await ctx.publish(createdEvent(1), {}))

    await expectNothingDeliveredBefore(ctx, client)
  })

  it('T-2.11 returns 401 for a wrong token of the same length, and delivers nothing', async () => {
    ctx = await startServer()
    const client = await ctx.connect()
    const wrong = randomToken()
    expect(wrong).toHaveLength(ctx.token.length)

    await expectUnauthorized(await ctx.publish(createdEvent(1), { authorization: `Bearer ${wrong}` }))

    await expectNothingDeliveredBefore(ctx, client)
  })

  it.each([
    ['shorter', () => ctx.token.slice(0, 10)],
    ['longer', () => `${ctx.token}${randomToken()}`],
  ])('T-2.12 returns 401, and not 500, for a token that is %s than the configured one', async (_name, wrongToken) => {
    ctx = await startServer()

    await expectUnauthorized(await ctx.publish(createdEvent(1), { authorization: `Bearer ${wrongToken()}` }))
  })

  it('T-2.13 returns 401 for another link\'s token', async () => {
    ctx = await startServer()
    const anotherLinksToken = randomToken()

    await expectUnauthorized(await ctx.publish(createdEvent(1), { authorization: `Bearer ${anotherLinksToken}` }))
  })

  it.each([
    ['a Basic scheme', (token: string) => `Basic ${token}`],
    ['Bearer with no token', () => 'Bearer '],
    ['Bearer with nothing after it', () => 'Bearer'],
    ['the token with no scheme', (token: string) => token],
    ['the token after two spaces', (token: string) => `Bearer  ${token}`],
    ['the token with a trailing space', (token: string) => `Bearer ${token} `],
  ])('T-2.14 returns 401 for %s', async (_name, header) => {
    ctx = await startServer()

    await expectUnauthorized(await ctx.publish(createdEvent(1), { authorization: header(ctx.token) }))
  })

  it('T-2.14 returns 401 for every request when no token is configured', async () => {
    ctx = await startServer({ token: '' })

    await expectUnauthorized(await ctx.publish(createdEvent(1), { authorization: 'Bearer ' }))
    await expectUnauthorized(await ctx.publish(createdEvent(1), {}))
  })

  it('T-2.10 accepts the exact token', async () => {
    ctx = await startServer()

    expect((await ctx.publish(createdEvent(1))).status).toBe(202)
  })
})

describe('POST /publish check order', () => {
  it('T-2.15 returns 401, not 400, for no token and malformed JSON', async () => {
    ctx = await startServer()

    await expectUnauthorized(await ctx.postRaw('{not json', { 'content-type': 'application/json' }))
  })

  it('T-2.16 returns 401, not 413, for no token and an 11 KB body', async () => {
    ctx = await startServer()

    await expectUnauthorized(await ctx.postRaw('x'.repeat(11 * 1024), { 'content-type': 'application/json' }))
  })
})
