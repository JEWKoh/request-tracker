import { afterEach, describe, expect, it, vi } from 'vitest'
import { useUiStore } from './useUiStore'

describe('useUiStore', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('T-1.86 starts with viewingAs Alice, and reads nothing from storage and writes nothing to it', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    const initial = useUiStore.getInitialState()
    useUiStore.getState().setViewingAs('Bob')

    expect(initial.viewingAs).toBe('Alice')
    expect(useUiStore.getState().viewingAs).toBe('Bob')
    expect(getItem).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage).toHaveLength(0)
    expect(sessionStorage).toHaveLength(0)
  })
})
