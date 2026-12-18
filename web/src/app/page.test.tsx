import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createEngine } from '../features/requests/api/engine/engine'
import { HttpClient } from '../features/requests/api/HttpClient'
import { TrackerError } from '../features/requests/api/TrackerClient'
import { created, REQUEST_A, REQUEST_B, updated } from '../features/requests/testing/events'
import { fakeHistoryFetch } from '../features/requests/testing/fakeHistoryFetch'
import { deferred, hangRefetches } from '../features/requests/testing/gates'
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

  it('F-1.5 shows a new request with priority "Normal" and status "Open" when created without choosing a priority', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(createEngine())))
    await screen.findByText('No requests yet.')

    await user.type(screen.getByLabelText('Title'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    const item = await screen.findByRole('listitem')
    expect(within(item).getByText('Fix login')).toBeInTheDocument()
    expect(within(item).getByText('Normal')).toBeInTheDocument()
    expect(within(item).getByText('Open')).toBeInTheDocument()
  })

  it('F-1.6 shows "Title is required." next to the title field and creates nothing for a blank title', async () => {
    const user = userEvent.setup()
    const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    const createSpy = vi.spyOn(client, 'createRequest')
    renderWithProviders(<Page />, client)
    await screen.findByText('No requests yet.')

    await user.type(screen.getByLabelText('Title'), '   ')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(screen.getByLabelText('Title')).toHaveAccessibleDescription('Title is required.')
    expect(createSpy).not.toHaveBeenCalled()
    expect(screen.getByText('No requests yet.')).toBeInTheDocument()
  })

  it('F-1.7 shows an error message when history rejects the create', async () => {
    const user = userEvent.setup()
    const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    vi.spyOn(client, 'createRequest').mockRejectedValue(
      new TrackerError({ kind: 'api', status: 400, code: 'invalid_request', message: 'The request is invalid.' }),
    )
    renderWithProviders(<Page />, client)
    await screen.findByText('No requests yet.')

    await user.type(screen.getByLabelText('Title'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The request is invalid.')
  })

  async function renderWithSelectedRequest(client: HttpClient) {
    const user = userEvent.setup()
    renderWithProviders(<Page />, client)
    await user.click(await screen.findByRole('button', { name: /Fix login/ }))
    const form = await screen.findByRole('form', { name: 'Edit request' })
    const list = within(screen.getByRole('region', { name: 'Requests' })).getByRole('list')
    return { user, form, list }
  }

  function clientWithOneRequest() {
    const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
    return new HttpClient('http://history.test', fakeHistoryFetch(engine))
  }

  it('F-1.8 shows the new priority in the list before the server replies', async () => {
    const client = clientWithOneRequest()
    const gate = deferred()
    const realUpdate = client.updateRequest.bind(client)
    vi.spyOn(client, 'updateRequest').mockImplementation(async (...args) => {
      await gate.promise
      return realUpdate(...args)
    })
    const { user, form, list } = await renderWithSelectedRequest(client)

    await user.selectOptions(within(form).getByLabelText('Priority'), 'High')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    expect(await within(list).findByText('High')).toBeInTheDocument()
    gate.release()
  })

  it('F-1.9 puts the previous priority back in the list and shows an error when history rejects the edit', async () => {
    const client = clientWithOneRequest()
    hangRefetches(client)
    vi.spyOn(client, 'updateRequest').mockRejectedValue(
      new TrackerError({ kind: 'api', status: 400, code: 'invalid_request', message: 'The request is invalid.' }),
    )
    const { user, form, list } = await renderWithSelectedRequest(client)

    await user.selectOptions(within(form).getByLabelText('Priority'), 'High')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The request is invalid.')
    expect(within(list).getByText('Normal')).toBeInTheDocument()
    expect(within(list).queryByText('High')).not.toBeInTheDocument()
  })

  it('F-1.10 disables Save when nothing in the edit form has changed', async () => {
    const { form } = await renderWithSelectedRequest(clientWithOneRequest())

    expect(within(form).getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('F-1.11 lists the events of a request created by Alice and edited by Bob, in order, when it is selected', async () => {
    const engine = createEngine({
      events: [
        created(1, REQUEST_A, 'Fix login', 'Alice'),
        updated(2, REQUEST_A, { priority: 'high' }, 'Bob'),
      ],
    })
    const user = userEvent.setup()
    renderWithProviders(<Page />, new HttpClient('http://history.test', fakeHistoryFetch(engine)))

    await user.click(await screen.findByRole('button', { name: /Fix login/ }))

    const panel = await screen.findByRole('region', { name: 'History' })
    const items = await within(panel).findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Alice')
    expect(items[0]).toHaveTextContent('created')
    expect(items[1]).toHaveTextContent('Bob')
    expect(items[1]).toHaveTextContent('priority: High')
    expect(items[1].querySelector('time')).toHaveAttribute('dateTime', '2026-01-01T00:00:02.000Z')
  })
})
