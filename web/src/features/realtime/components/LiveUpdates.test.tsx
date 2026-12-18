import { act, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HttpClient, useRequests } from '../../requests'
import { created, createEngine, fakeHistoryFetch, REQUEST_A, REQUEST_B, undone, updated } from '../../requests/testing'
import { useLiveEvents } from '../hooks/useLiveEvents'
import { createFakeLiveSource, renderWithLive } from '../testing'
import { LiveUpdates } from './LiveUpdates'

// The page's wiring: the hook returns the announcement text, and LiveUpdates shows it.
function Harness() {
  const { data } = useRequests()
  const announcement = useLiveEvents()
  return <div data-loaded={data ? 'yes' : 'no'}><LiveUpdates message={announcement} /></div>
}

async function setup() {
  const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login', 'Alice'), updated(2, REQUEST_A, { priority: 'high' })] })
  const client = new HttpClient('http://history.test', fakeHistoryFetch(engine))
  const live = createFakeLiveSource()
  const view = renderWithLive(<Harness />, client, live.source)
  await waitFor(() => expect(view.container.querySelector('[data-loaded="yes"]')).toBeInTheDocument())
  const send = (data: unknown) => act(() => live.emit(typeof data === 'string' ? data : JSON.stringify(data)))
  return { ...view, send, live, region: screen.getByRole('status') }
}

describe('LiveUpdates', () => {
  it('T-2.61 renders one polite status region, empty at first, and never assertive', () => {
    renderWithLive(<LiveUpdates message="" />, new HttpClient('http://history.test', fakeHistoryFetch(createEngine())), createFakeLiveSource().source)

    const regions = screen.getAllByRole('status')
    expect(regions).toHaveLength(1)
    expect(regions[0]).toHaveAttribute('aria-live', 'polite')
    expect(regions[0]).toBeEmptyDOMElement()
    expect(document.querySelector('[aria-live="assertive"]')).toBeNull()
    expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  it('T-2.61 hides the region visually only, so a screen reader still reads it', () => {
    renderWithLive(<LiveUpdates message="Bob updated a request." />, new HttpClient('http://history.test', fakeHistoryFetch(createEngine())), createFakeLiveSource().source)

    expect(screen.getByRole('status')).toHaveClass('visually-hidden')
    expect(screen.getByRole('status')).toHaveTextContent('Bob updated a request.')
  })

  it('T-2.62 announces an applied created event', async () => {
    const { send, region } = await setup()

    await send(created(3, REQUEST_B, 'Add export', 'Alice'))

    await waitFor(() => expect(region).toHaveTextContent('Alice created a request.'))
  })

  it('T-2.62 announces an applied updated event', async () => {
    const { send, region } = await setup()

    await send(updated(3, REQUEST_A, { status: 'done' }, 'Bob'))

    await waitFor(() => expect(region).toHaveTextContent('Bob updated a request.'))
  })

  it('T-2.62 announces an applied undone event', async () => {
    const { send, region } = await setup()

    await send(undone(3, REQUEST_A, 2, { priority: 'normal' }, 'Alice'))

    await waitFor(() => expect(region).toHaveTextContent('Alice undid a change.'))
  })

  it('T-2.62 announces the workflow actor, and never the request title', async () => {
    const { send, region } = await setup()

    await send(updated(3, REQUEST_A, { assignee: 'on-call' }, 'workflow'))

    await waitFor(() => expect(region).toHaveTextContent('workflow updated a request.'))
    expect(region).not.toHaveTextContent('Fix login')
  })

  it.each([
    ['a duplicate', (): unknown => updated(2, REQUEST_A, { priority: 'high' })],
    ['an older event', (): unknown => created(1, REQUEST_A, 'Fix login')],
    ['a gap', (): unknown => updated(9, REQUEST_A, { status: 'done' })],
    ['invalid JSON', (): unknown => 'not json {'],
    ['an invalid event', (): unknown => ({ ...updated(3, REQUEST_A, { status: 'done' }), extra: 1 })],
    ['an event for an unknown request', (): unknown => updated(3, REQUEST_B, { status: 'done' })],
  ])('T-2.63 announces nothing for %s', async (_name, message) => {
    const { send, region } = await setup()

    await send(message())

    expect(region).toBeEmptyDOMElement()
  })

  it('T-2.63 keeps the earlier announcement when a duplicate, a gap and an invalid message follow', async () => {
    const { send, region } = await setup()
    const applied = updated(3, REQUEST_A, { status: 'done' }, 'Bob')
    await send(applied)
    await waitFor(() => expect(region).toHaveTextContent('Bob updated a request.'))

    await send(applied)
    await send(updated(9, REQUEST_A, { status: 'open' }, 'Alice'))
    await send('garbage')

    expect(region).toHaveTextContent('Bob updated a request.')
  })

  it('T-2.63 announces nothing for an event that arrives before the list has loaded', () => {
    const live = createFakeLiveSource()
    function NotReady() {
      return <LiveUpdates message={useLiveEvents()} />
    }
    renderWithLive(<NotReady />, new HttpClient('http://history.test', fakeHistoryFetch(createEngine())), live.source)

    act(() => live.emit(JSON.stringify(created(1, REQUEST_A, 'Fix login'))))

    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})
