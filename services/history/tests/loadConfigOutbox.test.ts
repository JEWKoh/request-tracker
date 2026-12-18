import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

const PLACEHOLDER = 'replace-with-a-long-random-value'
const token = () => randomBytes(32).toString('hex')
const VALID = {
  WEB_ORIGIN: 'http://localhost:3000',
  REALTIME_URL: 'http://127.0.0.1:3002',
  WORKFLOW_URL: 'http://127.0.0.1:8000',
  HISTORY_TO_REALTIME_TOKEN: token(),
  HISTORY_TO_WORKFLOW_TOKEN: token(),
  WORKFLOW_TO_HISTORY_TOKEN: token(),
}
const TOKEN_NAMES = ['HISTORY_TO_REALTIME_TOKEN', 'HISTORY_TO_WORKFLOW_TOKEN', 'WORKFLOW_TO_HISTORY_TOKEN'] as const

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

describe('loadConfig for the outbox', () => {
  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['blank', '   '],
  ])('T-3.94 throws when WORKFLOW_URL is %s, naming the variable', (_case, value) => {
    expect(() => loadConfig({ ...VALID, WORKFLOW_URL: value })).toThrow(/^WORKFLOW_URL is required\.$/)
  })

  it.each([['ftp://127.0.0.1:8000'], ['ws://127.0.0.1:8000'], ['not a url'], ['127.0.0.1:8000'], ['javascript:alert(1)']])(
    'T-3.94 throws when WORKFLOW_URL is %s, without repeating the value',
    (value) => {
      const env = { ...VALID, WORKFLOW_URL: value }

      expect(() => loadConfig(env)).toThrow(/^WORKFLOW_URL must be an http or https URL\.$/)
      expect(() => loadConfig(env)).not.toThrow(new RegExp(escape(value)))
    },
  )

  it('T-3.94 accepts an https WORKFLOW_URL', () => {
    expect(loadConfig({ ...VALID, WORKFLOW_URL: 'https://workflow.example.test' }).workflowUrl).toBe('https://workflow.example.test')
  })

  it.each([
    ['missing', undefined, /^HISTORY_TO_WORKFLOW_TOKEN is required\.$/],
    ['blank', '   ', /^HISTORY_TO_WORKFLOW_TOKEN is required\.$/],
    ['the placeholder', PLACEHOLDER, /^HISTORY_TO_WORKFLOW_TOKEN must not be the placeholder value\.$/],
    ['the placeholder with spaces around it', `  ${PLACEHOLDER}  `, /^HISTORY_TO_WORKFLOW_TOKEN must not be the placeholder value\.$/],
    ['31 characters', 'h'.repeat(31), /^HISTORY_TO_WORKFLOW_TOKEN must be at least 32 characters\.$/],
  ])('T-3.94 throws when HISTORY_TO_WORKFLOW_TOKEN is %s, naming the variable and holding no value', (_case, value, message) => {
    expect(() => loadConfig({ ...VALID, HISTORY_TO_WORKFLOW_TOKEN: value })).toThrow(message)
  })

  it('T-3.94 accepts a HISTORY_TO_WORKFLOW_TOKEN of exactly 32 characters', () => {
    const value = 'h'.repeat(32)

    expect(loadConfig({ ...VALID, HISTORY_TO_WORKFLOW_TOKEN: value }).historyToWorkflowToken).toBe(value)
  })

  it.each([
    [0, 1],
    [0, 2],
    [1, 2],
  ])('T-3.95 throws when tokens %i and %i are equal, naming both variables and holding no value', (first, second) => {
    const shared = token()
    const [a, b] = [TOKEN_NAMES[first], TOKEN_NAMES[second]] as [string, string]
    const env = { ...VALID, [a]: shared, [b]: shared }

    expect(() => loadConfig(env)).toThrow(new RegExp(`^${a} and ${b} must have different values\\.$`))
    expect(() => loadConfig(env)).not.toThrow(new RegExp(shared))
  })

  it('T-3.95 throws when all three tokens are equal', () => {
    const shared = token()

    expect(() =>
      loadConfig({ ...VALID, HISTORY_TO_REALTIME_TOKEN: shared, HISTORY_TO_WORKFLOW_TOKEN: shared, WORKFLOW_TO_HISTORY_TOKEN: shared }),
    ).toThrow(/must have different values/)
  })

  it('T-3.96 returns all six values when the three tokens are valid and distinct', () => {
    expect(loadConfig(VALID)).toEqual({
      webOrigin: 'http://localhost:3000',
      realtimeUrl: 'http://127.0.0.1:3002',
      workflowUrl: 'http://127.0.0.1:8000',
      historyToRealtimeToken: VALID.HISTORY_TO_REALTIME_TOKEN,
      historyToWorkflowToken: VALID.HISTORY_TO_WORKFLOW_TOKEN,
      workflowToHistoryToken: VALID.WORKFLOW_TO_HISTORY_TOKEN,
    })
  })

  it('T-3.96 keeps the Part 2 messages for HISTORY_TO_REALTIME_TOKEN', () => {
    expect(() => loadConfig({ ...VALID, HISTORY_TO_REALTIME_TOKEN: PLACEHOLDER })).toThrow(
      /^HISTORY_TO_REALTIME_TOKEN must not be the placeholder value\.$/,
    )
    expect(() => loadConfig({ ...VALID, HISTORY_TO_REALTIME_TOKEN: 'r'.repeat(31) })).toThrow(
      /^HISTORY_TO_REALTIME_TOKEN must be at least 32 characters\.$/,
    )
    expect(() => loadConfig({ ...VALID, HISTORY_TO_REALTIME_TOKEN: undefined })).toThrow(/^HISTORY_TO_REALTIME_TOKEN is required\.$/)
  })
})
