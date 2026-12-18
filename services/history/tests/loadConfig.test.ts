import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

describe('loadConfig', () => {
  it.each([
    ['missing', {}],
    ['empty', { WEB_ORIGIN: '' }],
    ['blank', { WEB_ORIGIN: '   ' }],
  ])('T-1.53 throws when WEB_ORIGIN is %s', (_name, env) => {
    expect(() => loadConfig(env)).toThrow(/WEB_ORIGIN/)
  })

  it('T-1.53 returns the web origin when WEB_ORIGIN is set', () => {
    expect(loadConfig({ WEB_ORIGIN: 'http://localhost:3000' })).toEqual({ webOrigin: 'http://localhost:3000' })
  })
})
