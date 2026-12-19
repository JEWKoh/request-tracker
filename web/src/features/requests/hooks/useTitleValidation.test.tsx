import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useTitleValidation } from './useTitleValidation'

const tooLong = 'a'.repeat(201)

function renderValidation(title: string) {
  return renderHook(({ title }) => useTitleValidation(title), { initialProps: { title } })
}

describe('useTitleValidation', () => {
  it('T-4a.14 shows no error while the field is untouched, even for an invalid title', () => {
    const { result, rerender } = renderValidation('')
    expect(result.current.error).toBeUndefined()

    rerender({ title: tooLong })
    expect(result.current.error).toBeUndefined()
  })

  it('T-4a.15 shows the error after blur, updates it as the title changes, and clears it when the title is valid', () => {
    const { result, rerender } = renderValidation('')

    act(() => result.current.markTyped())
    act(() => result.current.onBlur())
    expect(result.current.error).toBe('Enter a title.')

    rerender({ title: tooLong })
    expect(result.current.error).toBe('Title must be 200 characters or fewer. You have 201.')

    rerender({ title: 'Fix login' })
    expect(result.current.error).toBeUndefined()
  })

  it('T-4a.16 shows the error after a submit attempt on an untouched field, and validate returns the message at any time', () => {
    const { result } = renderValidation('   ')
    expect(result.current.validate()).toBe('Enter a title.')
    expect(result.current.error).toBeUndefined()

    act(() => result.current.markSubmitted())
    expect(result.current.error).toBe('Enter a title.')

    act(() => result.current.reset())
    expect(result.current.error).toBeUndefined()
  })

  it('T-4a.50 shows no error after a blur without typing, shows it after typing and a second blur, and returns to that state on reset', () => {
    const { result, rerender } = renderValidation('')

    act(() => result.current.onBlur())
    expect(result.current.error).toBeUndefined()

    act(() => result.current.markTyped())
    act(() => result.current.onBlur())
    expect(result.current.error).toBe('Enter a title.')

    act(() => result.current.reset())
    rerender({ title: '' })
    act(() => result.current.onBlur())
    expect(result.current.error).toBeUndefined()
  })
})
