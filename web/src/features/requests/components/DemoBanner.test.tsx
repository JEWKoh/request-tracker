import { act, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createEngine } from '../api/engine/engine'
import { DemoClient, DEMO_EVENTS_KEY } from '../api/DemoClient'
import { HttpClient } from '../api/HttpClient'
import { fakeHistoryFetch } from '../testing/fakeHistoryFetch'
import { renderWithProviders } from '../testing/renderWithProviders'
import { storageThatFailsToSave, unavailableStorage } from '../testing/storage'
import { DemoBanner } from './DemoBanner'

const BANNER = 'Demo mode: services are simulated in your browser'
const RESET = 'Saved demo data was invalid and has been reset'
const NOT_SAVED = "Changes can't be saved in this browser and will be lost on refresh."

describe('DemoBanner', () => {
  it('T-1.93 shows the banner text, and no reset message, when the saved data was valid', () => {
    localStorage.clear()
    renderWithProviders(<DemoBanner />, new DemoClient(localStorage))

    expect(screen.getByText(BANNER)).toBeInTheDocument()
    expect(screen.queryByText(RESET)).not.toBeInTheDocument()
  })

  it('T-1.93 shows the reset message in a status region after the saved data was reset', () => {
    localStorage.setItem(DEMO_EVENTS_KEY, 'not json {')
    renderWithProviders(<DemoBanner />, new DemoClient(localStorage))

    expect(screen.getByText(BANNER)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(RESET)
  })

  it('T-1.93 shows nothing when the client is not the DemoClient', () => {
    const client = new HttpClient('http://history.test', fakeHistoryFetch(createEngine()))
    const { container } = renderWithProviders(<DemoBanner />, client)

    expect(container).toBeEmptyDOMElement()
  })

  it('T-1.98 shows the "can\'t be saved" notice once, in a status region, after two saves fail', async () => {
    localStorage.clear()
    const client = new DemoClient(storageThatFailsToSave(localStorage))
    renderWithProviders(<DemoBanner />, client)
    expect(screen.queryByText(NOT_SAVED)).not.toBeInTheDocument()

    await act(() => client.createRequest({ title: 'Fix login', actor: 'Alice' }))
    await act(() => client.createRequest({ title: 'Add export', actor: 'Alice' }))

    expect(screen.getAllByText(NOT_SAVED)).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent(NOT_SAVED)
  })

  it('T-1.98 shows the notice once after the first change when storage is unavailable from the start', async () => {
    const client = new DemoClient(unavailableStorage())
    renderWithProviders(<DemoBanner />, client)
    expect(screen.queryByText(NOT_SAVED)).not.toBeInTheDocument()

    await act(() => client.createRequest({ title: 'Fix login', actor: 'Alice' }))
    await act(() => client.createRequest({ title: 'Add export', actor: 'Alice' }))

    expect(screen.getAllByText(NOT_SAVED)).toHaveLength(1)
  })
})
