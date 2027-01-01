import { describe, expect, it } from 'vitest'
import { eventSchema } from '../src/domain/eventSchema.js'
import { eventId, createdEvent } from './events.js'
import { startServer, type TestServer } from './support.js'

const undone = {
  ...createdEvent(2),
  type: 'request.undone',
  changes: { priority: 'low' },
  undoes: eventId(1),
}
const { undoes: _undoes, ...withoutUndoes } = undone

describe('undoes on request.undone', () => {
  it('T-6.41 accepts an undone event with undoes and rejects one without', () => {
    expect(eventSchema.safeParse(undone).success).toBe(true)
    expect(eventSchema.safeParse(withoutUndoes).success).toBe(false)
  })

  it('T-6.42 POST /publish answers 400 invalid_request for an undone event without undoes', async () => {
    const ctx: TestServer = await startServer()
    try {
      const response = await ctx.publish(withoutUndoes)

      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: { code: 'invalid_request' } })
    } finally {
      await ctx.close()
    }
  })
})
