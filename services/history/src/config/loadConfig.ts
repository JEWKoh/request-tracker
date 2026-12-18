export type Config = { webOrigin: string }

// Part 1 reads only WEB_ORIGIN. The service refuses to start without it.
export function loadConfig(env: Record<string, string | undefined>): Config {
  const webOrigin = env.WEB_ORIGIN?.trim()
  if (!webOrigin) throw new Error('WEB_ORIGIN is required.')
  return { webOrigin }
}
