import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

const TOKEN = randomBytes(16).toString('hex')
const PLACEHOLDER = 'replace-with-a-long-random-value'
// Part 3 also requires WORKFLOW_URL and the two workflow tokens, so the env sets them.
const WORKFLOW_TOKEN = randomBytes(16).toString('hex')
const OUTBOX_TOKEN = randomBytes(16).toString('hex')
const VALID = {
  WEB_ORIGIN: 'http://localhost:3000',
  REALTIME_URL: 'http://127.0.0.1:3002',
  HISTORY_TO_REALTIME_TOKEN: TOKEN,
  WORKFLOW_TO_HISTORY_TOKEN: WORKFLOW_TOKEN,
  WORKFLOW_URL: 'http://127.0.0.1:8000',
  HISTORY_TO_WORKFLOW_TOKEN: OUTBOX_TOKEN,
}

describe('loadConfig for realtime', () => {
  it('returns the realtime URL and token', () => {
    expect(loadConfig(VALID)).toEqual({
      webOrigin: 'http://localhost:3000',
      realtimeUrl: 'http://127.0.0.1:3002',
      workflowUrl: 'http://127.0.0.1:8000',
      historyToRealtimeToken: TOKEN,
      historyToWorkflowToken: OUTBOX_TOKEN,
      workflowToHistoryToken: WORKFLOW_TOKEN,
    })
  })

  it.each([
    ['REALTIME_URL', 'missing', undefined],
    ['REALTIME_URL', 'empty', ''],
    ['REALTIME_URL', 'blank', '   '],
    ['HISTORY_TO_REALTIME_TOKEN', 'missing', undefined],
    ['HISTORY_TO_REALTIME_TOKEN', 'empty', ''],
    ['HISTORY_TO_REALTIME_TOKEN', 'blank', '   '],
  ])('T-2.30 throws when %s is %s, naming the variable and holding no value', (name, _case, value) => {
    const env = { ...VALID, [name]: value }

    expect(() => loadConfig(env)).toThrow(new RegExp(name))
    expect(() => loadConfig(env)).not.toThrow(new RegExp(TOKEN))
  })

  it.each([['ftp://127.0.0.1:3002'], ['ws://127.0.0.1:3002'], ['not a url'], ['127.0.0.1:3002'], ['javascript:alert(1)']])(
    'T-2.31 throws when REALTIME_URL is %s, without repeating the value',
    (value) => {
      const env = { ...VALID, REALTIME_URL: value }

      expect(() => loadConfig(env)).toThrow(/REALTIME_URL/)
      expect(() => loadConfig(env)).not.toThrow(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    },
  )

  it('T-2.31 accepts an https URL', () => {
    expect(loadConfig({ ...VALID, REALTIME_URL: 'https://realtime.example.test' }).realtimeUrl).toBe('https://realtime.example.test')
  })

  it.each([
    ['the placeholder from .env.example', PLACEHOLDER],
    ['the placeholder with spaces around it', `  ${PLACEHOLDER}  `],
  ])('T-2.75 throws when HISTORY_TO_REALTIME_TOKEN is %s, and the message holds no value', (_name, value) => {
    const env = { ...VALID, HISTORY_TO_REALTIME_TOKEN: value }

    expect(() => loadConfig(env)).toThrow(/^HISTORY_TO_REALTIME_TOKEN must not be the placeholder value\.$/)
  })

  it.each([[1], [12], [31]])('T-2.75 throws when HISTORY_TO_REALTIME_TOKEN is %i characters long, and the message holds no value', (length) => {
    const env = { ...VALID, HISTORY_TO_REALTIME_TOKEN: 'k'.repeat(length) }

    expect(() => loadConfig(env)).toThrow(/^HISTORY_TO_REALTIME_TOKEN must be at least 32 characters\.$/)
  })

  it.each([[32], [64]])('T-2.75 accepts a HISTORY_TO_REALTIME_TOKEN of %i characters', (length) => {
    const value = 'k'.repeat(length)

    expect(loadConfig({ ...VALID, HISTORY_TO_REALTIME_TOKEN: value }).historyToRealtimeToken).toBe(value)
  })
})
