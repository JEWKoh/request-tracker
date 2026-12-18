import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { HttpClient } from '../features/requests'
import { created, createEngine, fakeHistoryFetch, REQUEST_A, updated } from '../features/requests/testing'
import { createFakeLiveSource, renderWithLive } from '../features/realtime/testing'
import Page from './page'

// Window B: the page, with a live source the test drives. `history` is the engine, and
// "window A" changes the engine directly and then sends the event it returned.
function windowB(events = [created(1, REQUEST_A, 'Fix login')]) {
  const engine = createEngine({ events })
  const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
  const listRequests = vi.spyOn(client, 'listRequests')
  const live = createFakeLiveSource()
  renderWithLive(<Page />, client, live.source)
  const windowA = {
    create(title: string) {
      const outcome = engine.create({ title, actor: 'Alice' })
      if (!outcome.ok) throw new Error('setup failed')
      return outcome.value
    },
    update(changes: Parameters<typeof updated>[2], actor: 'Alice' | 'Bob' = 'Alice') {
      const outcome = engine.update(REQUEST_A, { actor, changes })
      if (!outcome.ok) throw new Error('setup failed')
      return outcome.value
    },
    undo() {
      const outcome = engine.undo(REQUEST_A, { actor: 'Alice' })
      if (!outcome.ok) throw new Error('setup failed')
      return outcome.value
    },
  }
  const deliver = (event: unknown) => act(() => live.emit(JSON.stringify(event)))
  return { engine, client, listRequests, live, windowA, deliver }
}

const list = () => within(screen.getByRole('region', { name: 'Requests' })).getByRole('list')

describe('Page with live updates', () => {
  it('F-2.1 shows a request created in another window without a refresh', async () => {
    const { windowA, deliver } = windowB([])
    await screen.findByText('No requests yet.')

    await deliver(windowA.create('Add export'))

    // The list element exists only once there is a request, so wait for it.
    expect(await within(await screen.findByRole('list')).findByText('Add export')).toBeInTheDocument()
    expect(screen.queryByText('No requests yet.')).not.toBeInTheDocument()
  })

  it('F-2.2 shows a priority changed in another window without a refresh', async () => {
    const { windowA, deliver, listRequests } = windowB()
    await within(await screen.findByRole('list')).findByText('Normal')
    listRequests.mockClear()

    await deliver(windowA.update({ priority: 'high' }))

    expect(await within(list()).findByText('High')).toBeInTheDocument()
    expect(within(list()).queryByText('Normal')).not.toBeInTheDocument()
    expect(listRequests).not.toHaveBeenCalled()
  })

  it('T-2.53 shows a live update to the selected request in the list and in the history panel', async () => {
    const user = userEvent.setup()
    const { windowA, deliver } = windowB()
    await user.click(await screen.findByRole('button', { name: /Fix login/ }))
    const history = await screen.findByRole('region', { name: 'History' })
    expect(await within(history).findAllByRole('listitem')).toHaveLength(1)

    await deliver(windowA.update({ priority: 'high' }, 'Bob'))

    expect(await within(list()).findByText('High')).toBeInTheDocument()
    await waitFor(() => expect(within(history).getAllByRole('listitem')).toHaveLength(2))
    expect(within(history).getAllByRole('listitem')[1]).toHaveTextContent('Bob')
    expect(within(history).getAllByRole('listitem')[1]).toHaveTextContent('priority: High')
  })

  it('F-2.3 shows an undo from another window in the list and in the open history panel', async () => {
    const user = userEvent.setup()
    const { windowA, deliver } = windowB([created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high' })])
    await user.click(await screen.findByRole('button', { name: /Fix login/ }))
    const history = await screen.findByRole('region', { name: 'History' })
    expect(await within(history).findAllByRole('listitem')).toHaveLength(2)

    await deliver(windowA.undo())

    await waitFor(() => expect(within(list()).getByText('Normal')).toBeInTheDocument())
    await waitFor(() => expect(within(history).getAllByRole('listitem')).toHaveLength(3))
    expect(within(history).getAllByRole('listitem')[2]).toHaveTextContent('undid a change')
  })

  it('F-2.4 shows a change once when the same event is delivered twice', async () => {
    const { windowA, deliver, listRequests } = windowB([])
    await screen.findByText('No requests yet.')
    const event = windowA.create('Add export')
    listRequests.mockClear()

    await deliver(event)
    await deliver(event)

    expect(await within(await screen.findByRole('list')).findAllByText('Add export')).toHaveLength(1)
    expect(listRequests).not.toHaveBeenCalled()
  })

  it('F-2.5 shows both changes after a missed event, by refetching from history', async () => {
    const { windowA, deliver, listRequests } = windowB()
    await within(await screen.findByRole('list')).findByText('Normal')
    listRequests.mockClear()
    windowA.update({ priority: 'high' })
    const second = windowA.update({ status: 'done' })

    await deliver(second)

    await waitFor(() => {
      expect(within(list()).getByText('High')).toBeInTheDocument()
      expect(within(list()).getByText('Done')).toBeInTheDocument()
    })
    expect(listRequests).toHaveBeenCalledTimes(1)
  })

  it('F-2.6 changes nothing and refetches nothing for a message that is not a valid event', async () => {
    const { live, listRequests } = windowB()
    await within(await screen.findByRole('list')).findByText('Normal')
    listRequests.mockClear()

    act(() => live.emit('not json {'))
    act(() => live.emit(JSON.stringify({ seq: 2, type: 'request.updated' })))
    act(() => live.emit(new ArrayBuffer(4)))

    expect(within(list()).getByText('Fix login')).toBeInTheDocument()
    expect(within(list()).getByText('Normal')).toBeInTheDocument()
    expect(listRequests).not.toHaveBeenCalled()
  })

  it('F-2.8 shows changes made while the connection was down once it reconnects', async () => {
    const { windowA, live } = windowB()
    await within(await screen.findByRole('list')).findByText('Normal')
    windowA.update({ priority: 'high' })
    windowA.update({ status: 'done' })
    windowA.create('Add export')

    act(() => live.open())

    expect(await within(list()).findByText('Add export')).toBeInTheDocument()
    expect(within(list()).getByText('High')).toBeInTheDocument()
    expect(within(list()).getByText('Done')).toBeInTheDocument()
  })

  it('T-2.60 creates, edits and undoes through the client when the live source never connects', async () => {
    const user = userEvent.setup()
    windowB([])
    await screen.findByText('No requests yet.')

    await user.type(screen.getByLabelText('Title'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))
    await user.click(await screen.findByRole('button', { name: /Fix login/ }))
    const form = await screen.findByRole('form', { name: 'Edit request' })
    await user.selectOptions(within(form).getByLabelText('Priority'), 'High')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(list()).findByText('High')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Undo last change' }))

    await waitFor(() => expect(within(list()).getByText('Normal')).toBeInTheDocument())
  })

  it('F-2.9 announces "Bob updated a request." politely when Bob changes a request in another window', async () => {
    const { windowA, deliver } = windowB()
    await within(await screen.findByRole('list')).findByText('Normal')
    const region = screen.getByRole('status')
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(region).toBeEmptyDOMElement()

    await deliver(windowA.update({ priority: 'high' }, 'Bob'))

    await waitFor(() => expect(region).toHaveTextContent('Bob updated a request.'))
    expect(screen.getByRole('banner')).toContainElement(region)
  })

  it('F-2.10 announces nothing new when the same event is delivered again', async () => {
    const { windowA, deliver } = windowB()
    await within(await screen.findByRole('list')).findByText('Normal')
    const region = screen.getByRole('status')
    const event = windowA.update({ priority: 'high' }, 'Bob')
    await deliver(event)
    await waitFor(() => expect(region).toHaveTextContent('Bob updated a request.'))
    const changes: MutationRecord[] = []
    const observer = new MutationObserver((records) => changes.push(...records))
    observer.observe(region, { childList: true, characterData: true, subtree: true })

    await deliver(event)
    changes.push(...observer.takeRecords())
    observer.disconnect()

    expect(changes).toEqual([])
    expect(region).toHaveTextContent('Bob updated a request.')
  })
})
