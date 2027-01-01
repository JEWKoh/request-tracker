import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { HttpClient, RequestList } from '../../requests'
import { TrackerError } from '../../requests/api/TrackerClient'
import { created, createEngine, deferred, fakeHistoryFetch, renderWithProviders, REQUEST_A, updated } from '../../requests/testing'
import { HistoryPanel } from './HistoryPanel'
import { UndoButton } from './UndoButton'

const GENERIC_MESSAGE = 'Something went wrong. Please try again.'

function clientWith(events: Parameters<typeof createEngine>[0] = {}) {
  return new HttpClient('http://history.test', fakeHistoryFetch(createEngine(events)))
}

const withOneUpdate = {
  events: [created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high' })],
}

function renderAll(client: HttpClient) {
  return renderWithProviders(
    <>
      <RequestList />
      <UndoButton requestId={REQUEST_A} />
      <HistoryPanel requestId={REQUEST_A} />
    </>,
    client,
  )
}

describe('UndoButton', () => {
  it('T-1.82 is disabled when the request has no update to undo', async () => {
    const client = clientWith({ events: [created(1, REQUEST_A, 'Fix login')] })
    renderAll(client)

    // The history panel shows the events have loaded.
    const panel = await screen.findByRole('region', { name: 'History' })
    await within(panel).findAllByRole('listitem')
    expect(screen.getByRole('button', { name: 'Undo last change' })).toBeDisabled()
  })

  it('T-1.83 leaves the UI unchanged while the undo is pending, then shows the restored values and the undo event', async () => {
    const user = userEvent.setup()
    const client = clientWith(withOneUpdate)
    const gate = deferred()
    const realUndo = client.undo.bind(client)
    vi.spyOn(client, 'undo').mockImplementation(async (...args) => {
      await gate.promise
      return realUndo(...args)
    })
    renderAll(client)
    const row = await screen.findByRole('button', { name: /Fix login/ })
    const panel = await screen.findByRole('region', { name: 'History' })
    const undo = screen.getByRole('button', { name: 'Undo last change' })
    await waitFor(() => expect(undo).toBeEnabled())
    expect(within(row).getByText('High')).toBeInTheDocument()
    expect(await within(panel).findAllByRole('listitem')).toHaveLength(2)

    await user.click(undo)

    expect(within(row).getByText('High')).toBeInTheDocument()
    expect(within(panel).getAllByRole('listitem')).toHaveLength(2)

    gate.release()

    expect(await within(row).findByText('Normal')).toBeInTheDocument()
    expect(await within(panel).findByText(/undid a change/)).toBeInTheDocument()
    expect(within(panel).getAllByRole('listitem')).toHaveLength(3)
  })

  it('T-1.111 sends one undo for a double-click, and keeps the button disabled until the call resolves', async () => {
    const user = userEvent.setup()
    const client = clientWith({
      events: [created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high' }), updated(3, REQUEST_A, { status: 'done' })],
    })
    const gate = deferred()
    const realUndo = client.undo.bind(client)
    const undoSpy = vi.spyOn(client, 'undo').mockImplementation(async (...args) => {
      await gate.promise
      return realUndo(...args)
    })
    renderAll(client)
    const undo = await screen.findByRole('button', { name: 'Undo last change' })
    await waitFor(() => expect(undo).toBeEnabled())

    await user.dblClick(undo)

    expect(undoSpy).toHaveBeenCalledTimes(1)
    expect(undo).toBeDisabled()
    gate.release()
    await waitFor(() => expect(undo).toBeEnabled())
    const events = await client.listEvents(REQUEST_A)
    expect(events.filter((event) => event.type === 'request.undone')).toHaveLength(1)
  })

  it('T-1.84 shows "There is nothing to undo." in an alert when the client throws api 409', async () => {
    const user = userEvent.setup()
    const client = clientWith(withOneUpdate)
    vi.spyOn(client, 'undo').mockRejectedValue(
      new TrackerError({ kind: 'api', status: 409, code: 'nothing_to_undo', message: 'There is nothing to undo.' }),
    )
    renderAll(client)
    const undo = await screen.findByRole('button', { name: 'Undo last change' })
    await waitFor(() => expect(undo).toBeEnabled())

    await user.click(undo)

    expect(await screen.findByRole('alert')).toHaveTextContent('There is nothing to undo.')
  })

  it('T-6.48 fetches the events again after a 409 nothing_to_undo, and the button shows the new state', async () => {
    const user = userEvent.setup()
    const engine = createEngine(withOneUpdate)
    const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
    const listEvents = vi.spyOn(client, 'listEvents')
    renderAll(client)
    const undo = await screen.findByRole('button', { name: 'Undo last change' })
    await waitFor(() => expect(undo).toBeEnabled())
    // Another tab undid the change, so the events on screen are out of date.
    engine.undo(REQUEST_A, { actor: 'Bob' })
    listEvents.mockClear()

    await user.click(undo)

    expect(await screen.findByRole('alert')).toHaveTextContent('There is nothing to undo.')
    await waitFor(() => expect(listEvents).toHaveBeenCalledWith(REQUEST_A))
    await waitFor(() => expect(undo).toBeDisabled())
  })

  it('T-1.85 shows the generic message, then refetches the request list, when the client throws invalid_response', async () => {
    const user = userEvent.setup()
    const client = clientWith(withOneUpdate)
    vi.spyOn(client, 'undo').mockRejectedValue(new TrackerError({ kind: 'invalid_response', message: GENERIC_MESSAGE }))
    const listSpy = vi.spyOn(client, 'listRequests')
    renderAll(client)
    const undo = await screen.findByRole('button', { name: 'Undo last change' })
    await waitFor(() => expect(undo).toBeEnabled())
    expect(listSpy).toHaveBeenCalledTimes(1)

    await user.click(undo)

    expect(await screen.findByRole('alert')).toHaveTextContent(GENERIC_MESSAGE)
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2))
  })
})
