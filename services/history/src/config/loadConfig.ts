export type Config = {
  webOrigin: string
  realtimeUrl: string
  workflowUrl: string
  historyToRealtimeToken: string
  historyToWorkflowToken: string
  workflowToHistoryToken: string
}

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim()
  if (!value) throw new Error(`${name} is required.`)
  return value
}

const PLACEHOLDER = 'replace-with-a-long-random-value'
// Counted in code points, as workflow does, so the same token is valid in every service.
const MIN_TOKEN_LENGTH = 32

function token(name: string, value: string): string {
  if (value === PLACEHOLDER) throw new Error(`${name} must not be the placeholder value.`)
  if ([...value].length < MIN_TOKEN_LENGTH) throw new Error(`${name} must be at least ${MIN_TOKEN_LENGTH} characters.`)
  return value
}

// Scheme, host and optional port. No path, no trailing slash, no wildcard. The same rule as
// workflow's load_config.py.
const ORIGIN = /^https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]{1,5})?$/

function origin(name: string, value: string): string {
  if (!ORIGIN.test(value)) throw new Error(`${name} must be an http or https origin, such as http://localhost:3000.`)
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

// A token for one link must be useless on any other, so no two tokens may be equal.
function distinct(tokens: [name: string, value: string][]): void {
  for (const [i, [firstName, firstValue]] of tokens.entries()) {
    for (const [secondName, secondValue] of tokens.slice(i + 1)) {
      if (firstValue === secondValue) throw new Error(`${firstName} and ${secondName} must have different values.`)
    }
  }
}

// The service refuses to start without these. Errors name the variable and never include a value.
export function loadConfig(env: Record<string, string | undefined>): Config {
  const config = {
    webOrigin: origin('WEB_ORIGIN', required(env, 'WEB_ORIGIN')),
    realtimeUrl: httpUrl('REALTIME_URL', required(env, 'REALTIME_URL')),
    workflowUrl: httpUrl('WORKFLOW_URL', required(env, 'WORKFLOW_URL')),
    historyToRealtimeToken: token('HISTORY_TO_REALTIME_TOKEN', required(env, 'HISTORY_TO_REALTIME_TOKEN')),
    historyToWorkflowToken: token('HISTORY_TO_WORKFLOW_TOKEN', required(env, 'HISTORY_TO_WORKFLOW_TOKEN')),
    workflowToHistoryToken: token('WORKFLOW_TO_HISTORY_TOKEN', required(env, 'WORKFLOW_TO_HISTORY_TOKEN')),
  }
  distinct([
    ['HISTORY_TO_REALTIME_TOKEN', config.historyToRealtimeToken],
    ['HISTORY_TO_WORKFLOW_TOKEN', config.historyToWorkflowToken],
    ['WORKFLOW_TO_HISTORY_TOKEN', config.workflowToHistoryToken],
  ])
  return config
}
