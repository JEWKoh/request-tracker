import { describe, expect, it } from 'vitest'
import { TITLE_MAX_LENGTH, titleSchema } from './schemas'

describe('TITLE_MAX_LENGTH and titleSchema', () => {
  it('T-4a.11 titleSchema accepts a title of TITLE_MAX_LENGTH (200) characters and rejects one more', () => {
    expect(TITLE_MAX_LENGTH).toBe(200)
    expect(titleSchema.safeParse('a'.repeat(TITLE_MAX_LENGTH)).success).toBe(true)
    expect(titleSchema.safeParse('a'.repeat(TITLE_MAX_LENGTH + 1)).success).toBe(false)
  })
})
