export type Config = {
  webOrigin: string
  realtimeUrl: string
  historyToRealtimeToken: string
  workflowToHistoryToken: string
}

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim()
  if (!value) throw new Error(`${name} is required.`)
  return value
}

const PLACEHOLDER = 'replace-with-a-long-random-value'
const MIN_TOKEN_LENGTH = 32

function token(name: string, value: string): string {
  if (value === PLACEHOLDER) throw new Error(`${name} must not be the placeholder value.`)
  if (value.length < MIN_TOKEN_LENGTH) throw new Error(`${name} must be at least ${MIN_TOKEN_LENGTH} characters.`)
  return value
}

function httpUrl(name: string, value: string): string {
  let protocol: string
  try {
    protocol = new URL(value).protocol
  } catch {
    throw new Error(`${name} must be an http or https URL.`)
  }
  if (protocol !== 'http:' && protocol !== 'https:') throw new Error(`${name} must be an http or https URL.`)
  return value
}

// The service refuses to start without these. Errors name the variable and never include a value.
export function loadConfig(env: Record<string, string | undefined>): Config {
  return {
    webOrigin: required(env, 'WEB_ORIGIN'),
    realtimeUrl: httpUrl('REALTIME_URL', required(env, 'REALTIME_URL')),
    historyToRealtimeToken: token('HISTORY_TO_REALTIME_TOKEN', required(env, 'HISTORY_TO_REALTIME_TOKEN')),
    workflowToHistoryToken: token('WORKFLOW_TO_HISTORY_TOKEN', required(env, 'WORKFLOW_TO_HISTORY_TOKEN')),
  }
}
