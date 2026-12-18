import { act, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HttpClient } from '../../requests'
import { createEngine, fakeHistoryFetch, REQUEST_A, REQUEST_B } from '../../requests/testing'
import { RunsError } from '../api/RunsClient'
import { runsQueryKey } from '../hooks/useRuns'
import { fakeRunsClient, renderWithRuns, run } from '../testing'
import { RunStatus } from './RunStatus'

function setup() {
  const trackerClient = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
  const runsClient = fakeRunsClient([])
  const view = renderWithRuns(
    <>
      <section aria-label="Request A">
        <RunStatus requestId={REQUEST_A} />
      </section>
      <section aria-label="Request B">
        <RunStatus requestId={REQUEST_B} />
      </section>
    </>,
    trackerClient,
    runsClient,
  )
  const region = (name: string) => within(screen.getByRole('region', { name }))
  const setRuns = (runs: unknown) => act(() => view.queryClient.setQueryData(runsQueryKey, runs))
  return { ...view, runsClient, region, setRuns }
}

describe('RunStatus', () => {
  it('T-3.102 shows each request its own run status as text', async () => {
    const { region, setRuns } = setup()

    await setRuns([run(1, REQUEST_A, 'running'), run(2, REQUEST_B, 'succeeded', 2)])

    expect(region('Request A').getByText('Automation: running')).toBeInTheDocument()
    expect(region('Request B').getByText('Automation: succeeded')).toBeInTheDocument()
    expect(region('Request A').queryByText('Automation: succeeded')).not.toBeInTheDocument()
  })

  it.each(['pending', 'running', 'succeeded', 'failed'] as const)('T-3.102 shows the word "%s" for a %s run', async (status) => {
    const { region, setRuns } = setup()

    await setRuns([run(1, REQUEST_A, status, 3)])

    expect(region('Request A').getByText(`Automation: ${status}`)).toBeInTheDocument()
  })

  it('T-3.102 updates the text when the run changes', async () => {
    const { region, setRuns } = setup()
    await setRuns([run(1, REQUEST_A, 'pending')])
    expect(region('Request A').getByText('Automation: pending')).toBeInTheDocument()

    await setRuns([run(1, REQUEST_A, 'running')])

    expect(region('Request A').getByText('Automation: running')).toBeInTheDocument()
    expect(region('Request A').queryByText('Automation: pending')).not.toBeInTheDocument()
  })

  it('T-3.103 shows no run status for a request that has no run', async () => {
    const { region, setRuns } = setup()

    await setRuns([run(1, REQUEST_A, 'running')])

    expect(region('Request B').queryByText(/Automation/)).not.toBeInTheDocument()
  })

  it('T-3.103 shows no run status before any runs have loaded', () => {
    const { region } = setup()

    expect(region('Request A').queryByText(/Automation/)).not.toBeInTheDocument()
  })

  it('T-3.103 shows no run status on any request while the last fetch failed, even with older data', async () => {
    const { queryClient, region, setRuns } = setup()
    await setRuns([run(1, REQUEST_A, 'running'), run(2, REQUEST_B, 'running')])

    await act(async () => {
      await queryClient.fetchQuery({ queryKey: runsQueryKey, queryFn: () => Promise.reject(new RunsError()), staleTime: 0 }).catch(() => {})
    })

    expect(queryClient.getQueryState(runsQueryKey)?.status).toBe('error')
    expect(region('Request A').queryByText(/Automation/)).not.toBeInTheDocument()
    expect(region('Request B').queryByText(/Automation/)).not.toBeInTheDocument()
  })

  it('T-3.102 only reads the runs. It never fetches them itself', async () => {
    const { runsClient, setRuns } = setup()

    await setRuns([run(1, REQUEST_A, 'running')])

    expect(runsClient.listRuns).not.toHaveBeenCalled()
  })
})
