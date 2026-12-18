import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

const TOKEN = randomBytes(16).toString('hex')
const VALID = { WEB_ORIGIN: 'http://localhost:3000', REALTIME_URL: 'http://127.0.0.1:3002', HISTORY_TO_REALTIME_TOKEN: TOKEN }

describe('loadConfig for realtime', () => {
  it('returns the realtime URL and token', () => {
    expect(loadConfig(VALID)).toEqual({
      webOrigin: 'http://localhost:3000',
      realtimeUrl: 'http://127.0.0.1:3002',
      historyToRealtimeToken: TOKEN,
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
})
