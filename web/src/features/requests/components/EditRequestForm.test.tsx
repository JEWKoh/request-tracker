import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { createEngine } from '../api/engine/engine'
import { HttpClient } from '../api/HttpClient'
import { TrackerError } from '../api/TrackerClient'
import { useRequests } from '../hooks/useRequests'
import { created, REQUEST_A } from '../testing/events'
import { fakeHistoryFetch } from '../testing/fakeHistoryFetch'
import { deferred, hangRefetches } from '../testing/gates'
import { renderWithProviders } from '../testing/renderWithProviders'
import { EditRequestForm } from './EditRequestForm'
import { RequestList } from './RequestList'

function makeClient() {
  return new HttpClient('http://history.test', fakeHistoryFetch(createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })))
}

// Mirrors the page: the form gets the request from the query, next to the list.
function Harness() {
  const { data } = useRequests()
  const request = data?.requests.find((r) => r.id === REQUEST_A)
  return (
    <>
      {request && <EditRequestForm key={request.id} request={request} />}
      <RequestList />
    </>
  )
}

async function renderHarness(client: HttpClient) {
  renderWithProviders(<Harness />, client)
  return screen.findByRole('form', { name: 'Edit request' })
}

const save = () => screen.getByRole('button', { name: 'Save' })

describe('EditRequestForm', () => {
  it('T-1.69 disables Save while the draft equals the request, and enables it after one field changes', async () => {
    const user = userEvent.setup()
    await renderHarness(makeClient())
    expect(save()).toBeDisabled()

    await user.type(screen.getByLabelText('Title'), '!')
    expect(save()).toBeEnabled()

    await user.type(screen.getByLabelText('Title'), '{Backspace}')
    expect(save()).toBeDisabled()
  })

  it('T-1.70 sends only the changed field, with the actor from viewingAs', async () => {
    const user = userEvent.setup()
    useUiStore.setState({ viewingAs: 'Bob' })
    const client = makeClient()
    const updateSpy = vi.spyOn(client, 'updateRequest')
    await renderHarness(client)

    await user.selectOptions(screen.getByLabelText('Priority'), 'High')
    await user.click(save())

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1))
    expect(updateSpy).toHaveBeenCalledWith(REQUEST_A, { actor: 'Bob', changes: { priority: 'high' } })
  })

  it('T-1.71 shows the new value in the list while the client call is still pending', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    const gate = deferred()
    const realUpdate = client.updateRequest.bind(client)
    vi.spyOn(client, 'updateRequest').mockImplementation(async (...args) => {
      await gate.promise
      return realUpdate(...args)
    })
    await renderHarness(client)
    const list = screen.getByRole('list')
    expect(within(list).getByText('Normal')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Priority'), 'High')
    await user.click(save())

    expect(await within(list).findByText('High')).toBeInTheDocument()
    expect(within(list).queryByText('Normal')).not.toBeInTheDocument()
    gate.release()
    await waitFor(() => expect(save()).toBeDisabled())
    expect(within(list).getByText('High')).toBeInTheDocument()
  })

  it('T-1.72 puts the previous value back in the list and shows an error when the client throws api', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    hangRefetches(client)
    vi.spyOn(client, 'updateRequest').mockRejectedValue(
      new TrackerError({ kind: 'api', status: 429, code: 'rate_limited', message: 'Too many changes. Try again in a minute.' }),
    )
    await renderHarness(client)

    await user.selectOptions(screen.getByLabelText('Priority'), 'High')
    await user.click(save())

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many changes. Try again in a minute.')
    const list = screen.getByRole('list')
    expect(within(list).getByText('Normal')).toBeInTheDocument()
    expect(within(list).queryByText('High')).not.toBeInTheDocument()
  })

  it('T-1.73 puts the previous value back in the list and shows the generic message when the client throws invalid_response', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    hangRefetches(client)
    vi.spyOn(client, 'updateRequest').mockRejectedValue(
      new TrackerError({ kind: 'invalid_response', message: 'Something went wrong. Please try again.' }),
    )
    await renderHarness(client)

    await user.selectOptions(screen.getByLabelText('Priority'), 'High')
    await user.click(save())

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    const list = screen.getByRole('list')
    expect(within(list).getByText('Normal')).toBeInTheDocument()
    expect(within(list).queryByText('High')).not.toBeInTheDocument()
  })
})
