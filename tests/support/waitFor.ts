export type WaitForOptions = {
  timeoutMs: number
  intervalMs?: number
  // Named in the timeout error, for example "the assignment".
  description?: string
}

type Check<T> = () => T | undefined | null | false | Promise<T | undefined | null | false>

// Calls `check` until it returns a value that is not undefined, null or false, or until the time is up.
// A check that throws counts as "not yet", so an `expect` can be used inside it. It replaces fixed sleeps.
export async function waitFor<T>(check: Check<T>, options: WaitForOptions): Promise<T> {
  const { timeoutMs, intervalMs = 100, description = 'the condition' } = options
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  for (;;) {
    try {
      const value = await check()
      if (value !== undefined && value !== null && value !== false) return value
      lastError = undefined
    } catch (error) {
      lastError = error
    }
    if (Date.now() + intervalMs > deadline) break
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  const reason = lastError instanceof Error ? ` Last error: ${lastError.message}` : ''
  throw new Error(`Timed out after ${timeoutMs} ms waiting for ${description}.${reason}`)
}
