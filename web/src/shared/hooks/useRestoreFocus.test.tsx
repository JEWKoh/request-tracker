import { act, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { describe, expect, it } from 'vitest'
import { useRestoreFocus } from './useRestoreFocus'

function Pending({ pending }: { pending: boolean }) {
  const ref = useRestoreFocus(pending)
  return (
    <button ref={ref} disabled={pending}>
      Go
    </button>
  )
}

describe('useRestoreFocus', () => {
  it('T-6.62 gives the focus back under StrictMode double rendering', async () => {
    const { rerender } = render(
      <StrictMode>
        <Pending pending={false} />
      </StrictMode>,
    )
    const button = screen.getByRole('button', { name: 'Go' })
    act(() => button.focus())

    rerender(
      <StrictMode>
        <Pending pending />
      </StrictMode>,
    )
    // A browser drops the focus from a button that becomes disabled. jsdom does not.
    act(() => button.blur())
    rerender(
      <StrictMode>
        <Pending pending={false} />
      </StrictMode>,
    )

    await waitFor(() => expect(button).toHaveFocus())
  })
})
