import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [],
  )
}

describe('realtime feature imports', () => {
  it('T-2.73 reads the requests schemas and types only through the requests index', () => {
    const here = import.meta.dirname
    const offenders = sourceFiles(here)
      .filter((file) => file !== join(here, 'imports.test.ts'))
      .filter((file) => readFileSync(file, 'utf8').includes('requests/api/schemas'))
      .map((file) => file.slice(here.length + 1))

    expect(offenders).toEqual([])
  })
})
