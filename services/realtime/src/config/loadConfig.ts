export type Config = { token: string; webOrigin: string }

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim()
  if (!value) throw new Error(`${name} is required.`)
  return value
}

const PLACEHOLDER = 'replace-with-a-long-random-value'
const MIN_TOKEN_LENGTH = 32

// The service refuses to start without its token and the web origin.
// Errors name the variable and never include a value.
export function loadConfig(env: Record<string, string | undefined>): Config {
  const token = required(env, 'HISTORY_TO_REALTIME_TOKEN')
  if (token === PLACEHOLDER) throw new Error('HISTORY_TO_REALTIME_TOKEN must not be the placeholder value.')
  if (token.length < MIN_TOKEN_LENGTH) throw new Error(`HISTORY_TO_REALTIME_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters.`)
  return {
    token,
    webOrigin: required(env, 'WEB_ORIGIN'),
  }
}
