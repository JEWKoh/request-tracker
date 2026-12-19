import { describe, expect, it } from 'vitest'
import { validateRequestFields } from './validateRequestFields'

const tooLong = (n: number) => `Title must be 200 characters or fewer. You have ${n}.`

describe('validateRequestFields', () => {
  it('T-4a.1 returns "Enter a title." for an empty title', () => {
    expect(validateRequestFields({ title: '' })).toEqual({ title: 'Enter a title.' })
  })

  it('T-4a.2 treats a title of only spaces and tabs as empty', () => {
    expect(validateRequestFields({ title: '  \t \t  ' })).toEqual(validateRequestFields({ title: '' }))
  })

  it('T-4a.3 accepts a title of 200 characters', () => {
    expect(validateRequestFields({ title: 'a'.repeat(200) })).toEqual({})
  })

  it('T-4a.4 rejects a title of 201 characters and reports N as 201', () => {
    expect(validateRequestFields({ title: 'a'.repeat(201) })).toEqual({ title: tooLong(201) })
  })

  it('T-4a.5 accepts 200 characters inside 5 leading and trailing spaces, because it trims first', () => {
    expect(validateRequestFields({ title: `     ${'a'.repeat(200)}     ` })).toEqual({})
  })

  it('T-4a.6 reports the trimmed length for 201 characters inside 5 trailing spaces', () => {
    expect(validateRequestFields({ title: `${'a'.repeat(201)}     ` })).toEqual({ title: tooLong(201) })
  })

  it('T-4a.7 counts a character outside the Basic Multilingual Plane as 2, by JavaScript length', () => {
    expect(validateRequestFields({ title: `${'a'.repeat(199)}😀` })).toEqual({ title: tooLong(201) })
  })
})
