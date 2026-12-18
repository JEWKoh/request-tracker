import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

const PLACEHOLDER = 'replace-with-a-long-random-value'
const VALID = {
  WEB_ORIGIN: 'http://localhost:3000',
  REALTIME_URL: 'http://127.0.0.1:3002',
  HISTORY_TO_REALTIME_TOKEN: randomBytes(32).toString('hex'),
  WORKFLOW_TO_HISTORY_TOKEN: randomBytes(32).toString('hex'),
  WORKFLOW_URL: 'http://127.0.0.1:8000',
  HISTORY_TO_WORKFLOW_TOKEN: randomBytes(32).toString('hex'),
}

describe('loadConfig for the workflow caller', () => {
  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['blank', '   '],
  ])('T-3.78 throws when WORKFLOW_TO_HISTORY_TOKEN is %s, naming the variable', (_case, value) => {
    const env = { ...VALID, WORKFLOW_TO_HISTORY_TOKEN: value }

    expect(() => loadConfig(env)).toThrow(/^WORKFLOW_TO_HISTORY_TOKEN is required\.$/)
  })

  it.each([
    ['the placeholder from .env.example', PLACEHOLDER],
    ['the placeholder with spaces around it', `  ${PLACEHOLDER}  `],
  ])('T-3.78 throws when WORKFLOW_TO_HISTORY_TOKEN is %s, and the message holds no value', (_name, value) => {
    const env = { ...VALID, WORKFLOW_TO_HISTORY_TOKEN: value }

    expect(() => loadConfig(env)).toThrow(/^WORKFLOW_TO_HISTORY_TOKEN must not be the placeholder value\.$/)
  })

  it.each([[1], [31]])('T-3.78 throws when WORKFLOW_TO_HISTORY_TOKEN is %i characters long, and the message holds no value', (length) => {
    const env = { ...VALID, WORKFLOW_TO_HISTORY_TOKEN: 'w'.repeat(length) }

    expect(() => loadConfig(env)).toThrow(/^WORKFLOW_TO_HISTORY_TOKEN must be at least 32 characters\.$/)
  })

  it('T-3.78 accepts a WORKFLOW_TO_HISTORY_TOKEN of exactly 32 characters', () => {
    const value = 'w'.repeat(32)

    expect(loadConfig({ ...VALID, WORKFLOW_TO_HISTORY_TOKEN: value }).workflowToHistoryToken).toBe(value)
  })
})
