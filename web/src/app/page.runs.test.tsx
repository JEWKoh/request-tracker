import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpClient } from '../features/requests'
import { created, createEngine, fakeHistoryFetch, REQUEST_A } from '../features/requests/testing'
import { RunsError } from '../features/workflow/api/RunsClient'
import { fakeRunsClient, renderWithRuns, run } from '../features/workflow/testing'
import Page from './page'

const MESSAGE = 'Run status unavailable'

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

function useFakeTimers() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function historyWithOneRequest() {
  const engine = createEngine({ events: [created(1, REQUEST_A, 'Fix login')] })
  return new HttpClient('http://history.test', fakeHistoryFetch(engine))
}

const requestList = () => within(screen.getByRole('region', { name: 'Requests' }))

describe('Page run status', () => {
  it('F-3.7 shows "Automation: pending", then "running", then "succeeded" on the request, without a refresh', async () => {
    useFakeTimers()
    const runsClient = fakeRunsClient([run(1, REQUEST_A, 'pending')], [run(1, REQUEST_A, 'running')], [run(1, REQUEST_A, 'succeeded', 1)])
    renderWithRuns(<Page />, historyWithOneRequest(), runsClient)

    await advance(0)
    expect(requestList().getByText('Automation: pending')).toBeInTheDocument()

    await advance(2000)
    expect(requestList().getByText('Automation: running')).toBeInTheDocument()
    expect(requestList().queryByText('Automation: pending')).not.toBeInTheDocument()

    await advance(2000)
    expect(requestList().getByText('Automation: succeeded')).toBeInTheDocument()

    await advance(60_000)
    expect(runsClient.listRuns).toHaveBeenCalledTimes(3)
  })

  it('F-3.8 shows "Run status unavailable" once when workflow cannot be reached, and the list and edits still work', async () => {
    const user = userEvent.setup()
    renderWithRuns(<Page />, historyWithOneRequest(), fakeRunsClient(new RunsError()))

    expect(await screen.findAllByText(MESSAGE)).toHaveLength(1)
    await user.click(await requestList().findByRole('button', { name: /Fix login/ }))
    const form = await screen.findByRole('form', { name: 'Edit request' })
    await user.selectOptions(within(form).getByLabelText('Priority'), 'High')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    expect(await requestList().findByText('High')).toBeInTheDocument()
    expect(screen.getAllByText(MESSAGE)).toHaveLength(1)
    expect(requestList().queryByText(/Automation:/)).not.toBeInTheDocument()
  })

  it('T-3.104 shows the message above the list, inside the requests section', async () => {
    renderWithRuns(<Page />, historyWithOneRequest(), fakeRunsClient(new RunsError()))

    const notice = await screen.findByText(MESSAGE)

    expect(screen.getByRole('region', { name: 'Requests' })).toContainElement(notice)
    expect(notice.compareDocumentPosition(screen.getByRole('list')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('F-3.15 shows the run status again, and no message, after workflow starts without a refresh', async () => {
    useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(1)
    const runsClient = fakeRunsClient(new RunsError(), new RunsError(), [run(1, REQUEST_A, 'succeeded')])
    renderWithRuns(<Page />, historyWithOneRequest(), runsClient)

    await advance(0)
    expect(screen.getByText(MESSAGE)).toBeInTheDocument()
    expect(requestList().queryByText(/Automation:/)).not.toBeInTheDocument()

    // With random at 1 the waits are 1 s and then 2 s, well inside 30 s.
    await advance(3000)

    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument()
    expect(requestList().getByText('Automation: succeeded')).toBeInTheDocument()
  })
})
