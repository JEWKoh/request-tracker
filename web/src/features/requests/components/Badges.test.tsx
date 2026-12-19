import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PriorityBadge } from './PriorityBadge'
import { StatusBadge } from './StatusBadge'

describe('Badges', () => {
  it('T-4a.46 renders the text of each priority and each status', () => {
    const priorities = [
      ['low', 'Low'],
      ['normal', 'Normal'],
      ['high', 'High'],
    ] as const
    const statuses = [
      ['open', 'Open'],
      ['in_progress', 'In progress'],
      ['done', 'Done'],
    ] as const

    for (const [priority, text] of priorities) {
      const { unmount } = render(<PriorityBadge priority={priority} />)
      expect(screen.getByText(text)).toBeInTheDocument()
      unmount()
    }
    for (const [status, text] of statuses) {
      const { unmount } = render(<StatusBadge status={status} />)
      expect(screen.getByText(text)).toBeInTheDocument()
      unmount()
    }
  })
})
