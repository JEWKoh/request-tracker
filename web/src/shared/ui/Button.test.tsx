import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Button } from './Button'

describe('Button', () => {
  it('T-4a.47 gives primary and secondary different classes, defaults to primary, and applies disabled', () => {
    render(
      <>
        <Button>Default</Button>
        <Button variant="primary">Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button disabled>Off</Button>
      </>,
    )

    const primary = screen.getByRole('button', { name: 'Primary' })
    const secondary = screen.getByRole('button', { name: 'Secondary' })
    expect(primary.className).not.toBe(secondary.className)
    expect(screen.getByRole('button', { name: 'Default' }).className).toBe(primary.className)
    expect(screen.getByRole('button', { name: 'Off' })).toBeDisabled()
  })
})
