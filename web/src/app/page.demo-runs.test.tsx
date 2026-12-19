import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLiveEventSource, LiveEventSourceProvider } from '../features/realtime'
import { DemoClient, TrackerClientProvider } from '../features/requests'
import { DEMO_EVENTS_KEY } from '../features/requests/api/DemoClient'
import { created, fakeChannelPair, REQUEST_A, updated } from '../features/requests/testing'
import type { FakeChannel } from '../features/requests/testing'
import { DemoRunsClient } from '../features/workflow/api/DemoRunsClient'
import { RunsClientProvider } from '../features/workflow/api/RunsClientProvider'
import { advance, settle, useFakeTimers } from '../features/workflow/testing'
import Page from './page'
import { Providers } from './providers'

const requestList = () => within(screen.getByRole('region', { name: 'Requests' }))

beforeEach(() => {
  localStorage.clear()
  useFakeTimers()
  vi.stubEnv('NEXT_PUBLIC_DEMO', 'true')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Page in demo mode with the mock workflow', () => {
  function setup() {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    render(
      <Providers>
        <Page />
      </Providers>,
    )
    return { fetchSpy }
  }

  // fireEvent and getBy queries, because user-event and findBy queries wait on timers that the fake clock holds back.
  async function createRequest(title: string, priority: 'low' | 'normal' | 'high') {
    fireEvent.change(screen.getByLabelText('Title (required)'), { target: { value: title } })
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: priority } })
    fireEvent.click(screen.getByRole('button', { name: 'Create request' }))
    await settle()
  }

  it('F-3.10 shows pending, running, then succeeded for a high priority request, and assigns it to on-call by workflow', async () => {
    setup()
    await settle()

    await createRequest('Fix login', 'high')
    await settle()
    expect(requestList().getByText('Automation: pending')).toBeInTheDocument()
    expect(requestList().getByText('Unassigned')).toBeInTheDocument()

    await advance(1000)
    await settle()
    expect(requestList().getByText('Automation: running')).toBeInTheDocument()
    expect(requestList().getByText('Unassigned')).toBeInTheDocument()

    await advance(1000)
    await settle()
    expect(requestList().getByText('Automation: succeeded')).toBeInTheDocument()
    expect(requestList().getByText('on-call')).toBeInTheDocument()

    fireEvent.click(requestList().getByRole('button', { name: /Fix login/ }))
    await settle()
    const history = within(screen.getByRole('region', { name: 'History' }))
    expect(history.getAllByRole('listitem').map((item) => item.querySelector('strong')?.textContent)).toEqual(['Alice', 'workflow'])
  })

  it('F-3.10 adds the assignment by workflow to the history panel that is already open for the request', async () => {
    setup()
    await settle()
    await createRequest('Fix login', 'high')
    fireEvent.click(requestList().getByRole('button', { name: /Fix login/ }))
    await settle()
    const actors = () =>
      within(screen.getByRole('region', { name: 'History' }))
        .getAllByRole('listitem')
        .map((item) => item.querySelector('strong')?.textContent)
    expect(actors()).toEqual(['Alice'])

    await advance(2000)
    await settle()

    expect(actors()).toEqual(['Alice', 'workflow'])
  })

  it('F-3.11 shows pending, running, then succeeded for a low priority request, and leaves it unassigned', async () => {
    setup()
    await settle()

    await createRequest('Update docs', 'low')
    await settle()
    expect(requestList().getByText('Automation: pending')).toBeInTheDocument()
    await advance(1000)
    await settle()
    expect(requestList().getByText('Automation: running')).toBeInTheDocument()
    await advance(1000)
    await settle()

    expect(requestList().getByText('Automation: succeeded')).toBeInTheDocument()
    expect(requestList().getByText('Unassigned')).toBeInTheDocument()
    expect(requestList().queryByText('on-call')).not.toBeInTheDocument()
  })

  it('T-3.116 shows on-call and "Automation: succeeded" 2 s after a high priority create, and makes no fetch call', async () => {
    const { fetchSpy } = setup()
    await settle()

    await createRequest('Fix login', 'high')
    await advance(2000)
    await settle()

    expect(requestList().getByText('on-call')).toBeInTheDocument()
    expect(requestList().getByText('Automation: succeeded')).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('T-3.116 makes one run for one create, and stops polling once it has succeeded', async () => {
    setup()
    await settle()

    await createRequest('Fix login', 'high')
    await advance(60_000)

    expect(requestList().getAllByText(/^Automation:/)).toHaveLength(1)
  })

  it('T-3.116 shows no run for a request that was saved before this page loaded', async () => {
    localStorage.setItem(DEMO_EVENTS_KEY, JSON.stringify([created(1, REQUEST_A, 'Fix login')]))
    setup()

    await advance(60_000)

    expect(requestList().getByText('Fix login')).toBeInTheDocument()
    expect(requestList().queryByText(/Automation:/)).not.toBeInTheDocument()
  })
})

describe('Page in demo mode with two tabs and the mock workflow', () => {
  // Tab B is the page under test, with its own runs. Tab A is a client with its own mock workflow.
  function twoTabs(events: ReturnType<typeof created>[] = []) {
    if (events.length > 0) localStorage.setItem(DEMO_EVENTS_KEY, JSON.stringify(events))
    const [channelA, channelB] = fakeChannelPair()
    const tab = (channel: FakeChannel) => {
      const client = new DemoClient(localStorage, channel)
      const runs = new DemoRunsClient({
        source: client,
        onAssigned: () => {},
        onChange: () => {},
        setTimer: (callback, ms) => setTimeout(callback, ms),
        newId: () => crypto.randomUUID(),
      })
      runs.start()
      return { client, runs }
    }
    const tabA = tab(channelA)
    const tabB = tab(channelB)
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TrackerClientProvider client={tabB.client}>
          <LiveEventSourceProvider source={createLiveEventSource(channelB)}>
            <RunsClientProvider client={tabB.runs}>
              <Page />
            </RunsClientProvider>
          </LiveEventSourceProvider>
        </TrackerClientProvider>
      </QueryClientProvider>,
    )
    return { tabA, tabB }
  }

  it('F-3.12 shows the request and its on-call assignment in tab B, without run status', async () => {
    const { tabA } = twoTabs()
    await settle()

    await tabA.client.createRequest({ title: 'Fix login', priority: 'high', actor: 'Alice' })
    await settle()
    expect(requestList().getByText('Fix login')).toBeInTheDocument()
    expect((await tabA.runs.listRuns()).map((run) => run.status)).toEqual(['pending'])

    await advance(2000)
    await settle()

    expect(requestList().getByText('on-call')).toBeInTheDocument()
    expect(requestList().queryByText(/Automation:/)).not.toBeInTheDocument()
    expect((await tabA.runs.listRuns()).map((run) => run.status)).toEqual(['succeeded'])
  })

  it('T-3.117 shows an assignment by workflow that arrives on the channel, with no run status for that request', async () => {
    const { tabA } = twoTabs([created(1, REQUEST_A, 'Fix login'), updated(2, REQUEST_A, { priority: 'high' })])
    await settle()
    expect(requestList().getByText('Unassigned')).toBeInTheDocument()

    await tabA.client.assignOnCall(REQUEST_A)
    await settle()

    expect(requestList().getByText('on-call')).toBeInTheDocument()
    expect(requestList().queryByText(/Automation:/)).not.toBeInTheDocument()
  })
})
