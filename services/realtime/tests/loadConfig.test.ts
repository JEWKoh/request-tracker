import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

const valid = { HISTORY_TO_REALTIME_TOKEN: 'a-test-token', WEB_ORIGIN: 'http://localhost:3000' }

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
    expect(loadConfig(valid)).toEqual({ token: 'a-test-token', webOrigin: 'http://localhost:3000' })
  })
})
