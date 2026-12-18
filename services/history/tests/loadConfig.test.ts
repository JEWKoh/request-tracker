import { randomBytes } from 'node:crypto'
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
    // Parts 2 and 3 also require REALTIME_URL and the tokens, so the env sets them.
    const env = {
      WEB_ORIGIN: 'http://localhost:3000',
      REALTIME_URL: 'http://127.0.0.1:3002',
      HISTORY_TO_REALTIME_TOKEN: randomBytes(16).toString('hex'),
      WORKFLOW_TO_HISTORY_TOKEN: randomBytes(16).toString('hex'),
      WORKFLOW_URL: 'http://127.0.0.1:8000',
      HISTORY_TO_WORKFLOW_TOKEN: randomBytes(16).toString('hex'),
    }
    expect(loadConfig(env).webOrigin).toBe('http://localhost:3000')
  })
})
