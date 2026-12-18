export type Config = { token: string; webOrigin: string }

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim()
  if (!value) throw new Error(`${name} is required.`)
  return value
}

// The service refuses to start without its token and the web origin.
// Errors name the variable and never include a value.
export function loadConfig(env: Record<string, string | undefined>): Config {
  return {
    token: required(env, 'HISTORY_TO_REALTIME_TOKEN'),
    webOrigin: required(env, 'WEB_ORIGIN'),
  }
}
