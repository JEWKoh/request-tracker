export type Config = { token: string; webOrigin: string }

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim()
  if (!value) throw new Error(`${name} is required.`)
  return value
}

const PLACEHOLDER = 'replace-with-a-long-random-value'
// Counted in code points, as history and workflow do, so the same token is valid in every service.
const MIN_TOKEN_LENGTH = 32

// Scheme, host and optional port. No path, no trailing slash, no wildcard. The same rule as
// workflow's load_config.py.
const ORIGIN = /^https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]{1,5})?$/

function origin(name: string, value: string): string {
  if (!ORIGIN.test(value)) throw new Error(`${name} must be an http or https origin, such as http://localhost:3000.`)
  return value
}

// The service refuses to start without its token and the web origin.
// Errors name the variable and never include a value.
export function loadConfig(env: Record<string, string | undefined>): Config {
  const token = required(env, 'HISTORY_TO_REALTIME_TOKEN')
  if (token === PLACEHOLDER) throw new Error('HISTORY_TO_REALTIME_TOKEN must not be the placeholder value.')
  if ([...token].length < MIN_TOKEN_LENGTH) throw new Error(`HISTORY_TO_REALTIME_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters.`)
  return {
    token,
    webOrigin: origin('WEB_ORIGIN', required(env, 'WEB_ORIGIN')),
  }
}
