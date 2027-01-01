import { QueryClientProvider } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { useUiStore } from '../../../shared/hooks/useUiStore'
import { createEngine } from '../api/engine/engine'
import { HttpClient } from '../api/HttpClient'
import { TrackerClientProvider } from '../api/TrackerClientProvider'
import { TrackerError } from '../api/TrackerClient'
import { useRequests } from '../hooks/useRequests'
import { created, REQUEST_A, updated } from '../testing/events'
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

    await user.type(screen.getByLabelText('Title (required)'), '!')
    expect(save()).toBeEnabled()

    await user.type(screen.getByLabelText('Title (required)'), '{Backspace}')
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

describe('EditRequestForm remote changes after a rejected save', () => {
  it('T-6.61 starts the draft again on a remote change back to the values the rejected save began from', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    const { requests } = await client.listRequests()
    const original = requests[0]
    const gate = deferred()
    vi.spyOn(client, 'updateRequest').mockImplementation(async () => {
      await gate.promise
      throw new TrackerError({ kind: 'api', status: 400, code: 'invalid_request', message: 'The request is invalid.' })
    })
    const { rerender, queryClient } = renderWithProviders(<EditRequestForm request={original} />, client)
    const view = (request: typeof original) => (
      <QueryClientProvider client={queryClient}>
        <TrackerClientProvider client={client}>
          <EditRequestForm request={request} />
        </TrackerClientProvider>
      </QueryClientProvider>
    )

    await user.selectOptions(screen.getByLabelText('Priority'), 'Low')
    await user.click(save())
    gate.release()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('Priority')).toHaveValue('low')

    rerender(view({ ...original, priority: 'high' }))
    expect(screen.getByLabelText('Priority')).toHaveValue('high')
    await user.selectOptions(screen.getByLabelText('Priority'), 'Low')
    rerender(view(original))

    expect(screen.getByLabelText('Priority')).toHaveValue(original.priority)
  })
})

describe('EditRequestForm title validation and assignee select', () => {
  function clientWithAssignee(assignee: string | null) {
    const events = [created(1, REQUEST_A, 'Fix login')]
    if (assignee !== null) events.push(updated(2, REQUEST_A, { assignee }))
    return new HttpClient('http://history.test', fakeHistoryFetch(createEngine({ events })))
  }

  const assignee = () => screen.getByRole('combobox', { name: 'Assignee' })

  it('T-4a.26 shows the shared messages, sends nothing and focuses the title for an empty, a 201 character and a whitespace-only title', async () => {
    const user = userEvent.setup()
    const client = makeClient()
    const updateSpy = vi.spyOn(client, 'updateRequest')
    await renderHarness(client)
    const title = screen.getByLabelText('Title (required)')

    await user.clear(title)
    await user.click(save())
    expect(title).toHaveAttribute('aria-invalid', 'true')
    expect(title).toHaveAccessibleDescription('Enter a title. Up to 200 characters.')
    expect(title).toHaveFocus()

    await user.click(title)
    await user.paste('a'.repeat(201))
    await user.click(save())
    expect(title).toHaveAccessibleDescription('Title must be 200 characters or fewer. You have 201. Up to 200 characters.')
    expect(title).toHaveFocus()

    await user.clear(title)
    await user.type(title, '   ')
    await user.click(save())
    expect(title).toHaveAccessibleDescription('Enter a title. Up to 200 characters.')
    expect(title).toHaveFocus()

    expect(updateSpy).not.toHaveBeenCalled()
  })

  it('T-4a.51 shows "Enter a title." when I clear the title and leave the field', async () => {
    const user = userEvent.setup()
    await renderHarness(makeClient())
    const title = screen.getByLabelText('Title (required)')

    await user.clear(title)
    expect(title).not.toHaveAttribute('aria-invalid')
    await user.tab()

    expect(title).toHaveAttribute('aria-invalid', 'true')
    expect(title).toHaveAccessibleDescription('Enter a title. Up to 200 characters.')
  })

  it('T-4a.52 shows no error when I leave the title without typing in it', async () => {
    const user = userEvent.setup()
    await renderHarness(makeClient())
    const title = screen.getByLabelText('Title (required)')

    await user.click(title)
    await user.tab()

    expect(title).not.toHaveAttribute('aria-invalid')
    expect(title).toHaveAccessibleDescription('Up to 200 characters.')
  })

  it('T-4a.27 has an Assignee select with the options in order and the current value selected, and choosing Bob sends only the assignee', async () => {
    const user = userEvent.setup()
    const client = clientWithAssignee('Alice')
    const updateSpy = vi.spyOn(client, 'updateRequest')
    await renderHarness(client)

    expect(within(assignee()).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Unassigned',
      'Alice',
      'Bob',
      'Carol',
      'Dan',
      'Erin',
      'on-call',
    ])
    expect(assignee()).toHaveValue('Alice')

    await user.selectOptions(assignee(), 'Bob')
    await user.click(save())

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1))
    expect(updateSpy).toHaveBeenCalledWith(REQUEST_A, { actor: 'Alice', changes: { assignee: 'Bob' } })
  })

  it('T-4a.28 sends assignee null when Unassigned is chosen', async () => {
    const user = userEvent.setup()
    const client = clientWithAssignee('Alice')
    const updateSpy = vi.spyOn(client, 'updateRequest')
    await renderHarness(client)

    await user.selectOptions(assignee(), 'Unassigned')
    await user.click(save())

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1))
    expect(updateSpy).toHaveBeenCalledWith(REQUEST_A, { actor: 'Alice', changes: { assignee: null } })
  })

  it('T-4a.29 selects an assignee that is not in the list as the last option, and saving another change sends no assignee', async () => {
    const user = userEvent.setup()
    const client = clientWithAssignee('Zed')
    const updateSpy = vi.spyOn(client, 'updateRequest')
    await renderHarness(client)

    const options = within(assignee()).getAllByRole('option')
    expect(options[options.length - 1]).toHaveTextContent('Zed')
    expect(assignee()).toHaveValue('Zed')

    await user.selectOptions(screen.getByLabelText('Priority'), 'High')
    await user.click(save())

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1))
    expect(updateSpy.mock.calls[0][1].changes).toStrictEqual({ priority: 'high' })
  })
})
