import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpClient, RequestList, TrackerClientProvider } from '../../requests'
import { created, createEngine, fakeHistoryFetch, REQUEST_A, REQUEST_B } from '../../requests/testing'
import { RunsError } from '../api/RunsClient'
import { advance, fakeRunsClient, renderWithRuns, run, settle, useFakeTimers } from '../testing'
import { RunStatus } from './RunStatus'
import { RunStatusNotice } from './RunStatusNotice'

const MESSAGE = 'Run status unavailable'

beforeEach(() => {
  useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function twoRequests() {
  const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login'), created(2, REQUEST_B, 'Add export')] })
  return new HttpClient('http://history.test', fakeHistoryFetch(engine))
}

function renderListWithStatus(runsClient: ReturnType<typeof fakeRunsClient>) {
  return renderWithRuns(
    <>
      <RunStatusNotice />
      <RequestList extra={(request) => <RunStatus requestId={request.id} />} />
    </>,
    twoRequests(),
    runsClient,
  )
}

describe('RunStatusNotice', () => {
  it('T-3.104 shows "Run status unavailable" once, with the request list still rendered, and no run status', async () => {
    renderListWithStatus(fakeRunsClient(new RunsError()))

    await advance(0)

    expect(screen.getAllByText(MESSAGE)).toHaveLength(1)
    expect(screen.getByRole('button', { name: /Fix login/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add export/ })).toBeInTheDocument()
    expect(screen.queryByText(/Automation:/)).not.toBeInTheDocument()
  })

  it('T-3.104 shows no message and no run status when no runs client was provided', async () => {
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <TrackerClientProvider client={twoRequests()}>
          <RunStatusNotice />
          <RequestList extra={(request) => <RunStatus requestId={request.id} />} />
        </TrackerClientProvider>
      </QueryClientProvider>,
    )

    await advance(10_000)

    expect(screen.getByRole('button', { name: /Fix login/ })).toBeInTheDocument()
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument()
    expect(screen.queryByText(/Automation:/)).not.toBeInTheDocument()
    view.unmount()
  })

  it('T-3.104 still shows the message once after more failed fetches', async () => {
    renderListWithStatus(fakeRunsClient(new RunsError()))

    await advance(10_000)

    expect(screen.getAllByText(MESSAGE)).toHaveLength(1)
  })

  it('T-3.104 shows no message while run status loads, or when it loads', async () => {
    renderListWithStatus(fakeRunsClient([run(1, REQUEST_A, 'succeeded'), run(2, REQUEST_B, 'succeeded')]))
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument()

    await advance(0)

    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument()
    expect(screen.getAllByText('Automation: succeeded')).toHaveLength(2)
  })

  it('T-3.120 hides the message and shows the run status again after the fetch that succeeds', async () => {
    const runsClient = fakeRunsClient(new RunsError(), new RunsError(), [run(1, REQUEST_A, 'running'), run(2, REQUEST_B, 'succeeded')])
    renderListWithStatus(runsClient)

    await settle()
    expect(screen.getByText(MESSAGE)).toBeInTheDocument()
    await advance(490)
    expect(screen.getByText(MESSAGE)).toBeInTheDocument()
    await advance(1000)
    await settle()

    expect(runsClient.listRuns).toHaveBeenCalledTimes(3)
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument()
    expect(screen.getByText('Automation: running')).toBeInTheDocument()
    expect(screen.getByText('Automation: succeeded')).toBeInTheDocument()
  })

  it('T-3.101 fetches the runs once every 2 s, however many requests show their run status', async () => {
    const runsClient = fakeRunsClient([run(1, REQUEST_A, 'running'), run(2, REQUEST_B, 'pending')])
    renderListWithStatus(runsClient)

    await advance(0)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(1)
    await advance(10_000)

    expect(runsClient.listRuns).toHaveBeenCalledTimes(6)
  })
})
