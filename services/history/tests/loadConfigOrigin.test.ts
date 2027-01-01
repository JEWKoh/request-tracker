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

const MESSAGE = 'WEB_ORIGIN must be an http or https origin, such as http://localhost:3000.'

describe('loadConfig WEB_ORIGIN', () => {
  it.each([['http://localhost:3000'], ['https://app.example.com'], ['http://[::1]:3000'], ['http://127.0.0.1:8080']])(
    'T-6.9 accepts %s',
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
  ])('T-6.10 refuses %s with the message, and the value is not in it', (_name, origin) => {
    let message = ''
    try {
      loadConfig({ ...VALID, WEB_ORIGIN: origin })
    } catch (error) {
      message = (error as Error).message
    }

    expect(message).toBe(MESSAGE)
    expect(message).not.toContain(origin)
  })

  it('T-6.10 still says WEB_ORIGIN is required for an empty value', () => {
    expect(() => loadConfig({ ...VALID, WEB_ORIGIN: '' })).toThrow('WEB_ORIGIN is required.')
  })
})
