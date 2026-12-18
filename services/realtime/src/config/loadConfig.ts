export type Config = { token: string }

// The service refuses to start without its token. Errors name the variable and never include a value.
export function loadConfig(env: Record<string, string | undefined>): Config {
  const token = env.HISTORY_TO_REALTIME_TOKEN?.trim()
  if (!token) throw new Error('HISTORY_TO_REALTIME_TOKEN is required.')
  return { token }
}
