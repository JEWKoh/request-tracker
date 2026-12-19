import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')
const pageSource = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')

describe('globals.css', () => {
  it('T-4a.39 switches to two columns at min-width 768px, with no 50rem breakpoint, and the page query uses the same 768', () => {
    expect(css).toContain('min-width: 768px')
    expect(css).not.toContain('50rem')

    const narrow = /matchMedia\?*\.?\('\(max-width:\s*([\d.]+)px\)'\)/.exec(pageSource)
    expect(narrow).not.toBeNull()
    expect(Math.ceil(Number(narrow?.[1]))).toBe(768)
  })
})
