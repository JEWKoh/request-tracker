import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseArgs } from '../src/config/parseArgs.js'
import { makeTempDir, removeTempDirs } from './support.js'

afterEach(removeTempDirs)

describe('parseArgs', () => {
  it('T-4.1 returns no paths when there are no arguments, so the default files are used', () => {
    expect(parseArgs([])).toEqual({})
  })

  it('T-4.2 puts both data files inside an absolute existing --data-dir', async () => {
    const dir = await makeTempDir()

    expect(parseArgs(['--data-dir', dir])).toEqual({
      dataFile: join(dir, 'events.jsonl'),
      deliveredFile: join(dir, 'delivered.jsonl'),
      draftsFile: join(dir, 'drafts.jsonl'),
    })
  })

  it('T-5.20 sets draftsFile to drafts.jsonl in --data-dir, and sets nothing without an argument', async () => {
    const dir = await makeTempDir()

    expect(parseArgs(['--data-dir', dir]).draftsFile).toBe(join(dir, 'drafts.jsonl'))
    expect(parseArgs([])).toEqual({})
  })

  it.each([
    ['a relative path', ['--data-dir', 'data']],
    ['a missing value', ['--data-dir']],
  ])('T-4.3 throws an error that names --data-dir for %s', (_name, argv) => {
    expect(() => parseArgs(argv)).toThrow(/--data-dir/)
  })

  it('T-4.3 throws an error that names --data-dir for a missing directory', async () => {
    const missing = join(await makeTempDir(), 'missing')

    expect(() => parseArgs(['--data-dir', missing])).toThrow(/--data-dir/)
  })

  it('T-4.3 throws an error that names --data-dir for a path that is a file', async () => {
    const file = join(await makeTempDir(), 'file.txt')
    await writeFile(file, 'x')

    expect(() => parseArgs(['--data-dir', file])).toThrow(/--data-dir/)
  })

  it('T-4.3 throws an error that names an unknown argument', () => {
    expect(() => parseArgs(['--nope'])).toThrow(/--nope/)
  })
})
