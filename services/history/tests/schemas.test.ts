import { describe, expect, it } from 'vitest'
import { createRequestBody, updateRequestBody } from '../src/routes/schemas.js'

// The same list is used in the workflow test test_T_3_128. history owns trimming, so workflow must accept
// whatever these schemas produce.
// `kept` is true for characters that JavaScript's trim() does not remove, so they stay in the stored value.
const TRICKY = [
  { name: 'U+001C', char: '\u001c', kept: true },
  { name: 'U+001D', char: '\u001d', kept: true },
  { name: 'U+001E', char: '\u001e', kept: true },
  { name: 'U+001F', char: '\u001f', kept: true },
  { name: 'U+0085', char: '\u0085', kept: true },
  { name: 'NBSP', char: '\u00a0', kept: false },
  { name: 'U+FEFF', char: '\ufeff', kept: false },
]

describe('title and assignee schemas', () => {
  it.each(TRICKY)('T-3.127 a title with $name at both ends is accepted, and trimmed only if JavaScript trims it', ({ char, kept }) => {
    const parsed = createRequestBody.parse({ title: `${char}Crafted${char}`, actor: 'Alice' })

    expect(parsed.title).toBe(kept ? `${char}Crafted${char}` : 'Crafted')
  })

  it.each(TRICKY)('T-3.127 an assignee with $name at both ends is accepted, and trimmed only if JavaScript trims it', ({ char, kept }) => {
    const parsed = updateRequestBody.parse({ changes: { assignee: `${char}Alice${char}` }, actor: 'Bob' })

    expect(parsed.changes.assignee).toBe(kept ? `${char}Alice${char}` : 'Alice')
  })
})
