import { statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { parseArgs as parseNodeArgs } from 'node:util'

// Empty when --data-dir is not given, so createApp uses its default files.
export type DataPaths = { dataFile?: string; deliveredFile?: string; draftsFile?: string }

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

// The one start argument: --data-dir <absolute directory>. It comes from whoever starts the process, never from a request.
// An unknown argument or a missing value throws the error from node:util, which names it.
export function parseArgs(argv: readonly string[]): DataPaths {
  const { values } = parseNodeArgs({ args: [...argv], options: { 'data-dir': { type: 'string' } }, strict: true, allowPositionals: false })
  const dir = values['data-dir']
  if (dir === undefined) return {}
  if (!isAbsolute(dir) || !isDirectory(dir)) throw new Error('--data-dir must be an absolute path to an existing directory.')
  return { dataFile: join(dir, 'events.jsonl'), deliveredFile: join(dir, 'delivered.jsonl'), draftsFile: join(dir, 'drafts.jsonl') }
}
