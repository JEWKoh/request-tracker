import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createEngine } from '../features/requests/api/engine/engine'
import { HttpClient } from '../features/requests/api/HttpClient'
import { created, REQUEST_A, REQUEST_B, updated } from '../features/requests/testing/events'
import { fakeHistoryFetch } from '../features/requests/testing/fakeHistoryFetch'
import { renderWithProviders } from '../features/requests/testing/renderWithProviders'
import Page from './page'

describe('Page', () => {
  it('F-1.2 shows "No requests yet." when no requests exist', async () => {
    const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    renderWithProviders(<Page />, client)

    expect(await screen.findByText('No requests yet.')).toBeInTheDocument()
  })

  it('F-1.3 shows each request with title, priority and status as text, and the assignee or "Unassigned"', async () => {
    const engine = createEngine({
      events: [
        created(1, REQUEST_A, 'Fix login'),
        updated(2, REQUEST_A, { priority: 'high', assignee: 'on-call' }),
        created(3, REQUEST_B, 'Add export'),
      ],
    })
    renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(engine)))

    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByText('Fix login')).toBeInTheDocument()
    expect(within(items[0]).getByText('High')).toBeInTheDocument()
    expect(within(items[0]).getByText('Open')).toBeInTheDocument()
    expect(within(items[0]).getByText('on-call')).toBeInTheDocument()
    expect(within(items[1]).getByText('Add export')).toBeInTheDocument()
    expect(within(items[1]).getByText('Normal')).toBeInTheDocument()
    expect(within(items[1]).getByText('Unassigned')).toBeInTheDocument()
  })

  it('F-1.4 shows "Something went wrong. Please try again." when history is unreachable', async () => {
    const unreachable = new HttpClient('http://history.test', async () => {
      throw new TypeError('Failed to fetch')
    })
    renderWithProviders(<Page />, unreachable)

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument()
  })
})
