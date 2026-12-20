import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HealthClientsProvider } from '../features/health'
import { fakeHealthClient, unansweredHealthClient } from '../features/health/testing'
import { createFakeConnectionSource, renderWithLive } from '../features/realtime/testing'
import { HttpClient } from '../features/requests'
import { created, createEngine, fakeHistoryFetch, REQUEST_A } from '../features/requests/testing'
import { advance, settle, useFakeTimers } from '../features/workflow/testing'
import Page from './page'
import { Providers } from './providers'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function historyWithOneRequest() {
  const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
  return new HttpClient('http://history.test', fakeHistoryFetch(engine))
}

type Health = { history: ReturnType<typeof fakeHealthClient>; workflow: ReturnType<typeof fakeHealthClient> }

function renderPage(health: Health | null, live = createFakeConnectionSource(), tracker = historyWithOneRequest()) {
  const view = renderWithLive(
    <HealthClientsProvider clients={health}>
      <Page />
    </HealthClientsProvider>,
    tracker,
    live.source,
  )
  return { ...view, live }
}

const statusBar = () => screen.getByRole('region', { name: 'Service status' })
const texts = () => within(statusBar()).getAllByRole('listitem').map((item) => item.textContent)

describe('Page status bar', () => {
  it('F-4.15 shows checking as text for each service, in the page header, before any answer or connection result', () => {
    const { container } = renderPage({ history: unansweredHealthClient(), workflow: unansweredHealthClient() })

    expect(container.querySelector('header')).toContainElement(statusBar())
    expect(texts()).toEqual(['history: checking', 'realtime: checking', 'workflow: checking'])
  })

  it('F-4.2 shows history, realtime and workflow as up when all three answer', async () => {
    useFakeTimers()
    renderPage({ history: fakeHealthClient(true), workflow: fakeHealthClient(true) }, createFakeConnectionSource('up'))

    await settle()

    expect(texts()).toEqual(['history: up', 'realtime: up', 'workflow: up'])
  })

  it('F-4.3 shows a service as down within 5 seconds after it stops, and the request list is still there', async () => {
    useFakeTimers()
    renderPage({ history: fakeHealthClient(true), workflow: fakeHealthClient(true, false) }, createFakeConnectionSource('up'))
    await settle()
    expect(texts()).toEqual(['history: up', 'realtime: up', 'workflow: up'])

    await advance(5_000)
    await settle()

    expect(texts()).toEqual(['history: up', 'realtime: up', 'workflow: down'])
    expect(within(screen.getByRole('region', { name: 'Requests' })).getByRole('button', { name: /Fix login/ })).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'New request' })).toBeInTheDocument()
  })

  it('F-4.4 shows realtime as down when the live connection closes, and as up again when it reconnects', async () => {
    useFakeTimers()
    const live = createFakeConnectionSource('up')
    renderPage({ history: fakeHealthClient(true), workflow: fakeHealthClient(true) }, live)
    await settle()
    expect(texts()).toContain('realtime: up')

    act(() => live.setConnection('down'))
    expect(texts()).toEqual(['history: up', 'realtime: down', 'workflow: up'])

    act(() => live.setConnection('up'))
    expect(texts()).toEqual(['history: up', 'realtime: up', 'workflow: up'])
  })

  it('F-4.5 shows no status bar and asks no service for its health in demo mode', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    render(
      <Providers>
        <Page />
      </Providers>,
    )

    expect(await screen.findByText('Demo mode: services are simulated in your browser')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Service status' })).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('T-4.27 still lists requests and creates one when both health checks fail', async () => {
    const user = userEvent.setup()
    const tracker = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    renderPage({ history: fakeHealthClient(false), workflow: fakeHealthClient(false) }, createFakeConnectionSource('down'), tracker)
    await screen.findByText('No requests yet. Create the first one above.')
    await within(statusBar()).findByText('history: down')
    expect(texts()).toEqual(['history: down', 'realtime: down', 'workflow: down'])

    await user.type(screen.getByLabelText('Title (required)'), 'Fix login')
    await user.click(screen.getByRole('button', { name: 'Create request' }))

    const list = within(screen.getByRole('region', { name: 'Requests' }))
    expect(await list.findByRole('button', { name: /Fix login/ })).toBeInTheDocument()
  })
})
