import { describe, expect, it } from 'vitest'
import { eventId, REQUEST_A, undone } from '../testing'
import { eventListSchema, eventSchema, TITLE_MAX_LENGTH, titleSchema } from './schemas'

describe('TITLE_MAX_LENGTH and titleSchema', () => {
  it('T-4a.11 titleSchema accepts a title of TITLE_MAX_LENGTH (200) characters and rejects one more', () => {
    expect(TITLE_MAX_LENGTH).toBe(200)
    expect(titleSchema.safeParse('a'.repeat(TITLE_MAX_LENGTH)).success).toBe(true)
    expect(titleSchema.safeParse('a'.repeat(TITLE_MAX_LENGTH + 1)).success).toBe(false)
  })
})

describe('request.undone in the event schemas', () => {
  it('T-6.44 requires undoes on a request.undone event, alone and in a list', () => {
    const withUndoes = undone(2, REQUEST_A, 1, {})
    const { undoes: _undoes, ...withoutUndoes } = withUndoes
    expect(withUndoes.undoes).toBe(eventId(1))

    expect(eventSchema.safeParse(withUndoes).success).toBe(true)
    expect(eventSchema.safeParse(withoutUndoes).success).toBe(false)
    expect(eventListSchema.safeParse([withUndoes]).success).toBe(true)
    expect(eventListSchema.safeParse([withoutUndoes]).success).toBe(false)
  })
})
