import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

const VALID = {
  WEB_ORIGIN: 'http://localhost:3000',
  REALTIME_URL: 'http://127.0.0.1:3002',
  HISTORY_TO_REALTIME_TOKEN: randomBytes(32).toString('hex'),
  WORKFLOW_TO_HISTORY_TOKEN: randomBytes(32).toString('hex'),
  WORKFLOW_URL: 'http://127.0.0.1:8000',
  HISTORY_TO_WORKFLOW_TOKEN: randomBytes(32).toString('hex'),
}

describe('loadConfig token length', () => {
  it.each([
    ['31 emoji, which are 62 UTF-16 units', '😀'.repeat(31), false],
    ['32 emoji', '😀'.repeat(32), true],
    ['32 accented letters', 'é'.repeat(32), true],
    ['31 ASCII', 'a'.repeat(31), false],
    ['32 ASCII', 'a'.repeat(32), true],
  ])('T-6.16 counts code points: %s', (_name, value, accepted) => {
    const run = () => loadConfig({ ...VALID, HISTORY_TO_REALTIME_TOKEN: value })

    if (accepted) {
      expect(run().historyToRealtimeToken).toBe(value)
      return
    }
    expect(run).toThrow(/^HISTORY_TO_REALTIME_TOKEN must be at least 32 characters\.$/)
  })

  it.each(['HISTORY_TO_WORKFLOW_TOKEN', 'WORKFLOW_TO_HISTORY_TOKEN'])('T-6.16 applies the same rule to %s', (name) => {
    expect(() => loadConfig({ ...VALID, [name]: '😀'.repeat(31) })).toThrow(`${name} must be at least 32 characters.`)
    expect(() => loadConfig({ ...VALID, [name]: '😀'.repeat(32) })).not.toThrow()
  })
})
