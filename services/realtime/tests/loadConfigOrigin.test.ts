import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config/loadConfig.js'

const VALID = { HISTORY_TO_REALTIME_TOKEN: randomBytes(32).toString('hex'), WEB_ORIGIN: 'http://localhost:3000' }
const MESSAGE = 'WEB_ORIGIN must be an http or https origin, such as http://localhost:3000.'

describe('loadConfig WEB_ORIGIN', () => {
  it.each([['http://localhost:3000'], ['https://app.example.com'], ['http://[::1]:3000'], ['http://127.0.0.1:8080']])(
    'T-6.38 accepts %s',
    (origin) => {
      expect(loadConfig({ ...VALID, WEB_ORIGIN: origin }).webOrigin).toBe(origin)
    },
  )

  it.each([
    ['a trailing slash', 'http://localhost:3000/'],
    ['a path', 'http://localhost:3000/app'],
    ['a query', 'http://localhost:3000?a=b'],
    ['credentials', 'http://user:secret@localhost:3000'],
    ['a wildcard', '*'],
    ['another scheme', 'ftp://localhost'],
    ['no scheme', 'app.example.com:3000'],
    ['a port of 6 digits', 'http://localhost:123456'],
  ])('T-6.39 refuses %s with the message, and the value is not in it', (_name, origin) => {
    let message = ''
    try {
      loadConfig({ ...VALID, WEB_ORIGIN: origin })
    } catch (error) {
      message = (error as Error).message
    }

    expect(message).toBe(MESSAGE)
    expect(message).not.toContain(origin)
  })

  it('T-6.39 still says WEB_ORIGIN is required for an empty value', () => {
    expect(() => loadConfig({ ...VALID, WEB_ORIGIN: '' })).toThrow('WEB_ORIGIN is required.')
  })
})

describe('loadConfig token length', () => {
  it.each([
    ['31 emoji (62 UTF-16 units)', '😀'.repeat(31), false],
    ['32 emoji', '😀'.repeat(32), true],
    ['31 ASCII', 'k'.repeat(31), false],
    ['32 ASCII', 'k'.repeat(32), true],
  ])('T-6.40 counts code points: %s', (_name, value, accepted) => {
    const env = { ...VALID, HISTORY_TO_REALTIME_TOKEN: value }

    if (accepted) expect(loadConfig(env).token).toBe(value)
    else expect(() => loadConfig(env)).toThrow(/^HISTORY_TO_REALTIME_TOKEN must be at least 32 characters\.$/)
  })
})
