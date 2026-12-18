import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

describe('loadConfig', () => {
  it.each([
    ['missing', {}],
    ['empty', { HISTORY_TO_REALTIME_TOKEN: '' }],
    ['blank', { HISTORY_TO_REALTIME_TOKEN: '   ' }],
  ])('T-2.9 throws when HISTORY_TO_REALTIME_TOKEN is %s, and the message names only the variable', (_name, env) => {
    expect(() => loadConfig(env)).toThrow(/^HISTORY_TO_REALTIME_TOKEN is required\.$/)
  })

  it('T-2.9 returns the token when HISTORY_TO_REALTIME_TOKEN is set', () => {
    expect(loadConfig({ HISTORY_TO_REALTIME_TOKEN: 'a-test-token' })).toEqual({ token: 'a-test-token' })
  })
})
