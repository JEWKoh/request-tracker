import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

const TOKEN = randomBytes(16).toString('hex')
const valid = { HISTORY_TO_REALTIME_TOKEN: TOKEN, WEB_ORIGIN: 'http://localhost:3000' }
const PLACEHOLDER = 'replace-with-a-long-random-value'

describe('loadConfig', () => {
  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['blank', '   '],
  ])('T-2.9 throws when HISTORY_TO_REALTIME_TOKEN is %s, and the message names only the variable', (_name, value) => {
    expect(() => loadConfig({ ...valid, HISTORY_TO_REALTIME_TOKEN: value })).toThrow(
      /^HISTORY_TO_REALTIME_TOKEN is required\.$/,
    )
  })

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['blank', '   '],
  ])('T-2.23 throws when WEB_ORIGIN is %s, and the message names only the variable', (_name, value) => {
    expect(() => loadConfig({ ...valid, WEB_ORIGIN: value })).toThrow(/^WEB_ORIGIN is required\.$/)
  })

  it('T-2.23 returns the token and the web origin when both are set', () => {
    expect(loadConfig(valid)).toEqual({ token: TOKEN, webOrigin: 'http://localhost:3000' })
  })

  it.each([
    ['the placeholder from .env.example', PLACEHOLDER],
    ['the placeholder with spaces around it', `  ${PLACEHOLDER}  `],
  ])('T-2.74 throws when HISTORY_TO_REALTIME_TOKEN is %s, and the message holds no value', (_name, value) => {
    const env = { ...valid, HISTORY_TO_REALTIME_TOKEN: value }

    expect(() => loadConfig(env)).toThrow(/^HISTORY_TO_REALTIME_TOKEN must not be the placeholder value\.$/)
  })

  it.each([[1], [12], [31]])('T-2.74 throws when HISTORY_TO_REALTIME_TOKEN is %i characters long, and the message holds no value', (length) => {
    const value = 'k'.repeat(length)

    expect(() => loadConfig({ ...valid, HISTORY_TO_REALTIME_TOKEN: value })).toThrow(
      /^HISTORY_TO_REALTIME_TOKEN must be at least 32 characters\.$/,
    )
  })

  it.each([[32], [64]])('T-2.74 accepts a HISTORY_TO_REALTIME_TOKEN of %i characters', (length) => {
    const value = 'k'.repeat(length)

    expect(loadConfig({ ...valid, HISTORY_TO_REALTIME_TOKEN: value }).token).toBe(value)
  })
})
