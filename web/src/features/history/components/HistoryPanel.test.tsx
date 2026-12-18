import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HttpClient } from '../../requests'
import { TrackerError } from '../../requests/api/TrackerClient'
import { created, createEngine, fakeHistoryFetch, renderWithProviders, REQUEST_A, REQUEST_B, updated } from '../../requests/testing'
import { HistoryPanel } from './HistoryPanel'

function clientWith(events: Parameters<typeof createEngine>[0] = {}) {
  return new HttpClient('http://history.test', fakeHistoryFetch(createEngine(events)))
}

describe('HistoryPanel', () => {
  it('T-1.76 lists a create by Alice and an update by Bob in order, with the actor, the new values and the time', async () => {
    const client = clientWith({
      events: [
        created(1, REQUEST_A, 'Fix login', 'Alice'),
        created(2, REQUEST_B, 'Add export', 'Alice'),
        updated(3, REQUEST_A, { priority: 'high', assignee: 'on-call' }, 'Bob'),
      ],
    })
    renderWithProviders(<HistoryPanel requestId={REQUEST_A} />, client)

    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Alice')
    expect(items[0]).toHaveTextContent('created')
    expect(items[0]).toHaveTextContent('title: Fix login, priority: Normal, status: Open, assignee: Unassigned')
    expect(items[1]).toHaveTextContent('Bob')
    expect(items[1]).toHaveTextContent('updated')
    expect(items[1]).toHaveTextContent('priority: High, assignee: on-call')
    expect(items[0].querySelector('time')).toHaveAttribute('dateTime', '2026-01-01T00:00:01.000Z')
    expect(items[1].querySelector('time')).toHaveAttribute('dateTime', '2026-01-01T00:00:03.000Z')
  })

  it('T-1.77 shows a title of <img src=x onerror=alert(1)> as literal text and renders no img element', async () => {
    const title = '<img src=x onerror=alert(1)>'
    const { container } = renderWithProviders(
      <HistoryPanel requestId={REQUEST_A} />,
      clientWith({ events: [created(1, REQUEST_A, title)] }),
    )

    const item = await screen.findByRole('listitem')
    expect(within(item).getByText(new RegExp(title.replace(/[()]/g, '\\$&')))).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('T-1.78 shows an error state when the client throws', async () => {
    const client = clientWith()
    vi.spyOn(client, 'listEvents').mockRejectedValue(
      new TrackerError({ kind: 'invalid_response', message: 'Something went wrong. Please try again.' }),
    )
    renderWithProviders(<HistoryPanel requestId={REQUEST_A} />, client)

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
  })
})
