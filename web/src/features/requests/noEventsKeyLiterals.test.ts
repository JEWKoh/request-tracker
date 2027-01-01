import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [],
  )
}

describe('the events query key', () => {
  it('T-6.51 is written as a literal only where eventsQueryKey is defined', () => {
    const root = join(import.meta.dirname, '..', '..')
    const offenders = sourceFiles(root)
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .filter((file) => /\[\s*['"]events['"]/.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(root.length + 1))
      .filter((file) => file !== join('shared', 'lib', 'eventsQueryKey.ts'))

    expect(offenders).toEqual([])
  })
})
