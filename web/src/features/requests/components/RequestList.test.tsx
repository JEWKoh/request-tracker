import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createEngine } from '../api/engine/engine'
import { HttpClient } from '../api/HttpClient'
import { TrackerError } from '../api/TrackerClient'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { created, REQUEST_A, REQUEST_B, updated } from '../testing/events'
import { requestsQueryKey } from '../hooks/useRequests'
import { fakeHistoryFetch } from '../testing/fakeHistoryFetch'
import { deferred } from '../testing/gates'
import { renderWithProviders } from '../testing/renderWithProviders'
import { RequestList } from './RequestList'

function clientWith(events: Parameters<typeof createEngine>[0] = {}) {
  return new HttpClient('http://history.test', fakeHistoryFetch(createEngine(events)))
}

describe('RequestList', () => {
  it('T-1.58 shows title, priority, status and assignee or "Unassigned" for each request', async () => {
    const client = clientWith({
      events: [
        created(1, REQUEST_A, 'Fix login'),
        updated(2, REQUEST_A, { priority: 'high', status: 'in_progress', assignee: 'on-call' }),
        created(3, REQUEST_B, 'Add export'),
      ],
    })
    renderWithProviders(<RequestList />, client)

    const fixLogin = await screen.findByRole('button', { name: /Fix login/ })
    expect(within(fixLogin).getByText('Fix login')).toBeInTheDocument()
    expect(within(fixLogin).getByText('High')).toBeInTheDocument()
    expect(within(fixLogin).getByText('In progress')).toBeInTheDocument()
    expect(within(fixLogin).getByText('on-call')).toBeInTheDocument()

    const addExport = screen.getByRole('button', { name: /Add export/ })
    expect(within(addExport).getByText('Normal')).toBeInTheDocument()
    expect(within(addExport).getByText('Open')).toBeInTheDocument()
    expect(within(addExport).getByText('Unassigned')).toBeInTheDocument()
  })

  it('T-1.59 shows "No requests yet." when there are no requests', async () => {
    renderWithProviders(<RequestList />, clientWith())

    expect(await screen.findByText('No requests yet. Create the first one above.')).toBeInTheDocument()
  })

  it('T-1.60 shows the generic error message when the client throws invalid_response', async () => {
    const client = clientWith()
    vi.spyOn(client, 'listRequests').mockRejectedValue(
      new TrackerError({ kind: 'invalid_response', message: 'Something went wrong. Please try again.' }),
    )
    renderWithProviders(<RequestList />, client)

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
  })

  it('T-4a.36 shows "Loading requests…" in a status while the list is loading', () => {
    const client = clientWith()
    vi.spyOn(client, 'listRequests').mockReturnValue(new Promise(() => {}))
    renderWithProviders(<RequestList />, client)

    expect(screen.getByRole('status')).toHaveTextContent('Loading requests…')
  })

  it('T-4a.37 shows "No requests yet. Create the first one above." when there are no requests', async () => {
    renderWithProviders(<RequestList />, clientWith())

    expect(await screen.findByText('No requests yet. Create the first one above.')).toBeInTheDocument()
  })

  it('T-4a.38 shows the generic error with a Retry button, which asks the client again and shows the list', async () => {
    const user = userEvent.setup()
    const client = clientWith({ events: [created(1, REQUEST_A, 'Fix login')] })
    const listRequests = vi
      .spyOn(client, 'listRequests')
      .mockRejectedValueOnce(new TrackerError({ kind: 'invalid_response', message: 'Something went wrong. Please try again.' }))
    renderWithProviders(<RequestList />, client)

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')

    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('button', { name: /Fix login/ })).toBeInTheDocument()
    expect(listRequests).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('T-4a.38 disables Retry while the list is fetched again after a failed refresh of a loaded list', async () => {
    const user = userEvent.setup()
    const client = clientWith({ events: [created(1, REQUEST_A, 'Fix login')] })
    const realList = client.listRequests.bind(client)
    const gate = deferred()
    vi.spyOn(client, 'listRequests')
      .mockImplementationOnce(realList)
      .mockRejectedValueOnce(new TrackerError({ kind: 'invalid_response', message: 'Something went wrong. Please try again.' }))
      .mockImplementationOnce(async () => {
        await gate.promise
        return realList()
      })
    const { queryClient } = renderWithProviders(<RequestList />, client)
    await screen.findByRole('button', { name: /Fix login/ })

    await queryClient.refetchQueries({ queryKey: requestsQueryKey })
    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect(retry).toBeEnabled()

    await user.click(retry)

    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled())
    gate.release()
    expect(await screen.findByRole('button', { name: /Fix login/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('T-1.61 selects a request on click and stores its id in useUiStore', async () => {
    const user = userEvent.setup()
    renderWithProviders(<RequestList />, clientWith({ events: [created(1, REQUEST_A, 'Fix login'), created(2, REQUEST_B, 'Add export')] }))

    const fixLogin = await screen.findByRole('button', { name: /Fix login/ })
    expect(fixLogin).toHaveAttribute('aria-pressed', 'false')

    await user.click(fixLogin)

    expect(fixLogin).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /Add export/ })).toHaveAttribute('aria-pressed', 'false')
    expect(useUiStore.getState().selectedRequestId).toBe(REQUEST_A)
  })

  it('T-4a.35 sets aria-current="true" on the selected row only, and keeps aria-pressed working', async () => {
    const user = userEvent.setup()
    renderWithProviders(<RequestList />, clientWith({ events: [created(1, REQUEST_A, 'Fix login'), created(2, REQUEST_B, 'Add export')] }))
    const fixLogin = await screen.findByRole('button', { name: /Fix login/ })
    const addExport = screen.getByRole('button', { name: /Add export/ })
    expect(fixLogin).not.toHaveAttribute('aria-current')

    await user.click(fixLogin)

    expect(fixLogin).toHaveAttribute('aria-current', 'true')
    expect(fixLogin).toHaveAttribute('aria-pressed', 'true')
    expect(addExport).not.toHaveAttribute('aria-current')
    expect(addExport).toHaveAttribute('aria-pressed', 'false')

    await user.click(addExport)

    expect(fixLogin).not.toHaveAttribute('aria-current')
    expect(addExport).toHaveAttribute('aria-current', 'true')
  })

  it('T-4a.35 calls onSelect with the request id after selecting a row', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    renderWithProviders(<RequestList onSelect={onSelect} />, clientWith({ events: [created(1, REQUEST_A, 'Fix login')] }))

    await user.click(await screen.findByRole('button', { name: /Fix login/ }))

    expect(onSelect).toHaveBeenCalledExactlyOnceWith(REQUEST_A)
    expect(useUiStore.getState().selectedRequestId).toBe(REQUEST_A)
  })

  it('T-3.102 renders the extra content for each request inside that request\'s list item', async () => {
    const client = clientWith({ events: [created(1, REQUEST_A, 'Fix login'), created(2, REQUEST_B, 'Add export')] })
    renderWithProviders(<RequestList extra={(request) => <span>Extra for {request.title}</span>} />, client)

    const items = await screen.findAllByRole('listitem')

    expect(items).toHaveLength(2)
    expect(within(items[0]).getByText('Extra for Fix login')).toBeInTheDocument()
    expect(within(items[1]).getByText('Extra for Add export')).toBeInTheDocument()
    expect(within(items[0]).queryByText('Extra for Add export')).not.toBeInTheDocument()
  })

  it('T-3.102 keeps the extra content outside the request button, so the button name stays the same', async () => {
    renderWithProviders(
      <RequestList extra={() => <span>Automation: running</span>} />,
      clientWith({ events: [created(1, REQUEST_A, 'Fix login')] }),
    )

    const button = await screen.findByRole('button', { name: /Fix login/ })

    expect(within(button).queryByText('Automation: running')).not.toBeInTheDocument()
    expect(screen.getByText('Automation: running')).toBeInTheDocument()
  })
})
