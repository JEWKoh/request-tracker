import { appendFile, truncate } from 'node:fs/promises'
import type { EventFiles } from '../src/repositories/JsonlEventStore.js'

export type FaultyFiles = EventFiles & { appendCalls(): number }

// The secret detail is in the error message, so a test can check that it never reaches a response or a log.
export const DISK_ERROR = 'The disk is full: secret-disk-detail'

// Real files, except that `failCount` appends from the `failFrom`th on (1 is the first) write the first half
// of the line and then throw. truncate works, unless `truncateFails` is set.
export function faultyFiles(options: { failFrom?: number; failCount?: number; truncateFails?: boolean } = {}): FaultyFiles {
  const { failFrom = 1, failCount = Infinity, truncateFails = false } = options
  let appends = 0
  return {
    appendCalls: () => appends,
    async appendFile(path, data) {
      appends += 1
      if (appends < failFrom || appends >= failFrom + failCount) return appendFile(path, data)
      await appendFile(path, data.slice(0, Math.floor(data.length / 2)))
      throw new Error(DISK_ERROR)
    },
    async truncate(path, length) {
      if (truncateFails) throw new Error('The log could not be restored: secret-truncate-detail')
      return truncate(path, length)
    },
  }
}
